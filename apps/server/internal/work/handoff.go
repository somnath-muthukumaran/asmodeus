package work

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// rulesOf are the rules of the organisation for the coding tools, or the usual
// ones.
func rulesOf(org contracts.Organisation) contracts.ProviderRules {
	if org.Providers != nil {
		return *org.Providers
	}
	return contracts.ProviderRules{
		WhenUsedUp: contracts.ProviderRulesWhenUsedUpNext, WarnAt: alertAt,
		Order: []string{}, ProvidersOff: []string{}, ModelsOff: []contracts.ModelChoice{},
	}
}

func (s *step) providerRules() (contracts.ProviderRules, error) {
	org, _, err := organisation(s)
	return rulesOf(org), err
}

func isOff(rules contracts.ProviderRules, one contracts.ModelChoice) bool {
	return slices.Contains(rules.ProvidersOff, one.Provider) || slices.Contains(rules.ModelsOff, one)
}

// allowed are the tools of a computer without what is turned off, in the order
// of the organisation. Tools that it does not name keep the order of the person.
func allowed(rules contracts.ProviderRules, here []contracts.ToolHere) []contracts.ToolHere {
	kept := []contracts.ToolHere{}
	for _, t := range here {
		if slices.Contains(rules.ProvidersOff, t.Tool) {
			continue
		}
		off := func(model string) bool { return isOff(rules, contracts.ModelChoice{Provider: t.Tool, Model: model}) }
		if t.Models != nil {
			models := *t.Models
			any := false
			for _, m := range []**string{&models.Small, &models.Standard, &models.Strong} {
				if *m != nil && off(**m) {
					*m = nil
				}
				any = any || *m != nil
			}
			// Without a model that may be used, it takes no work.
			t.Models, t.Ready = &models, t.Ready && any
		}
		if t.Listed != nil {
			listed := slices.DeleteFunc(slices.Clone(*t.Listed), off)
			t.Listed = &listed
		}
		kept = append(kept, t)
	}
	place := func(t contracts.ToolHere) int {
		if i := slices.Index(rules.Order, t.Tool); i >= 0 {
			return i
		}
		return len(rules.Order)
	}
	slices.SortStableFunc(kept, func(a, b contracts.ToolHere) int { return place(a) - place(b) })
	return kept
}

// stillOn are the models that somebody set, without those that are turned off.
func stillOn(rules contracts.ProviderRules, set *contracts.ModelChoices) contracts.ModelChoices {
	if set == nil {
		return contracts.ModelChoices{}
	}
	kept := *set
	for _, one := range []**contracts.ModelChoice{&kept.Small, &kept.Standard, &kept.Strong} {
		if *one != nil && isOff(rules, **one) {
			*one = nil
		}
	}
	return kept
}

func (l *ledger) allowed() []contracts.ToolHere { return allowed(rulesOf(l.org), l.tools()) }

// ProviderRules are the rules of the organisation for the coding tools.
func (s *Service) ProviderRules() (contracts.ProviderRules, error) {
	org, _, err := organisation(s.Store)
	return rulesOf(org), err
}

// SetProviderRules changes them. Work that runs goes on with what it has.
func (s *Service) SetProviderRules(ctx context.Context, person contracts.Person, rules contracts.ProviderRules) (contracts.ProviderRules, error) {
	known := s.toolKeys()
	for _, keys := range [][]string{rules.Order, rules.ProvidersOff} {
		for i, key := range keys {
			if !slices.Contains(known, key) || slices.Contains(keys[:i], key) {
				return rules, invalid("This is not a list of coding tools.")
			}
		}
	}
	for _, one := range rules.ModelsOff {
		if !slices.Contains(known, one.Provider) || one.Model == "" {
			return rules, invalid("This model is not known.")
		}
	}
	if err := checkProfiles(known, &rules); err != nil {
		return rules, err
	}
	switch {
	case !rules.WhenUsedUp.Valid():
		return rules, invalid("Choose what happens when a plan is used up.")
	case !(rules.WarnAt >= 0.5 && rules.WarnAt <= 0.95):
		return rules, invalid("The warning is between 50% and 95%.")
	case !slices.ContainsFunc(known, func(key string) bool { return !slices.Contains(rules.ProvidersOff, key) }):
		return rules, refuse(contracts.ErrorCodeWrongStep, "One coding tool has to stay on. Allow another one first.")
	}
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		org, found, err := organisation(st)
		if err == nil && !found {
			err = store.ErrNotFound
		}
		if err != nil {
			return err
		}
		org.Providers = &rules
		return st.save(&org)
	})
	return rules, err
}

const (
	// optionUse stands before the model that a card offers.
	optionUse     = "use:"
	optionForPlan = "wait_for_plan"
)

// isPlanCard says that a card asks what happens now that a plan is used up.
func isPlanCard(card contracts.Decision) bool {
	return card.Kind == contracts.DecisionKindQuestions && card.Options != nil &&
		slices.ContainsFunc(*card.Options, func(o contracts.DecisionOption) bool { return o.Key == optionForPlan })
}

func (s *Service) toolName(key string) string {
	for _, p := range s.defaults.Providers.Providers {
		if p.Key == key {
			return p.Name
		}
	}
	return key
}

// modelNamed is how texts of the server name a model.
func (s *Service) modelNamed(one contracts.ModelChoice) string {
	return s.toolName(one.Provider) + " · " + one.Model
}

func choiceOf(setup agents.Setup) contracts.ModelChoice {
	return contracts.ModelChoice{Provider: setup.Tool.Value, Model: setup.Model.Value}
}

// choose picks the agent and its model for a job, with the rules for a plan that
// is used up. A smaller model, and in some organisations any other one, needs a
// yes: then a card asks, and the job waits.
func (s *step) choose(m *contracts.JobMaterial, job *contracts.Job, run contracts.StageRun, in agents.Input,
	rules contracts.ProviderRules) (agents.Setup, error) {
	if job.Wants != nil && !isOff(rules, *job.Wants) {
		in.Message.Model = job.Wants
	} else if stay := movedTo(*job); stay != nil && !isOff(rules, *stay) {
		in.Message.Model = stay
	}
	setup, err := s.agents.For(in)
	if err != nil {
		return setup, err
	}
	i := slices.IndexFunc(in.Tools, func(t agents.Tool) bool { return t.UsedUp && t.SpacePassed })
	if i < 0 {
		job.WaitsForPlan = nil
		return setup, nil
	}
	// What it would be with all plans.
	full := in
	full.Tools = slices.Clone(in.Tools)
	for i := range full.Tools {
		full.Tools[i].UsedUp = false
	}
	usual, err := s.agents.For(full)
	if err != nil || usual.Waits != "" || setup.Waits == "" && choiceOf(usual) == choiceOf(setup) {
		job.WaitsForPlan = nil
		return setup, err
	}
	name := s.toolName(usual.Tool.Value)
	wait := func() (agents.Setup, error) {
		setup.Waits = "The plan of " + name + " is used up. The work goes on when it takes work again."
		return setup, nil
	}
	if isTrue(job.WaitsForPlan) {
		return wait()
	}
	reason := "The next tool takes the same size or a higher one."
	switch {
	case setup.Waits == "" && rules.WhenUsedUp == contracts.ProviderRulesWhenUsedUpNext:
		return setup, nil
	case setup.Waits == agents.WaitOnlyLower:
		in.LowerYes = true
		if setup, err = s.agents.For(in); err != nil {
			return setup, err
		}
		if setup.Waits != "" {
			return wait()
		}
		reason = "Only a smaller model is free. It costs less, and may need more tries."
	case setup.Waits != "":
		return wait()
	}
	offer := choiceOf(setup)
	options := []contracts.DecisionOption{
		{Key: optionUse + offer.Provider + "/" + offer.Model, Text: "Go on with " + s.modelNamed(offer)},
		{Key: optionForPlan, Text: "Wait for the plan"},
	}
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return setup, err
	}
	asked := true
	m.WaitsForAnswer = &asked
	setup.Waits = "A person was asked how it goes on."
	// The answer may have been lost on its way. The first card stays.
	if waits, err := s.held(it, *job); err != nil || waits {
		return setup, err
	}
	if _, err := s.openCard(it, contracts.Decision{
		Kind: contracts.DecisionKindQuestions, JobId: &job.Id, Options: &options,
		Question: "The plan of " + name + " is used up. Go on with another model?", Reason: reason,
	}, questionText); err != nil {
		return setup, err
	}
	if job.TaskId != nil {
		if err := s.engine().setTask(*job.TaskId, contracts.TaskStateWaiting); err != nil {
			return setup, err
		}
	}
	return setup, nil
}

// movedTo is where a job went when a plan was used up. It stays there, so that
// it does not start from a handover once more when the plan is back.
func movedTo(job contracts.Job) *contracts.ModelChoice {
	if job.Moves == nil || len(*job.Moves) == 0 {
		return nil
	}
	last := (*job.Moves)[len(*job.Moves)-1]
	if last.Why != contracts.JobMoveWhyPlanUsedUp {
		return nil
	}
	return &last.To
}

// answerPlan lets the answer about a plan that is used up take effect.
func (s *step) answerPlan(card contracts.Decision) error {
	if card.JobId == nil || card.State != contracts.DecisionStateDone {
		return nil
	}
	job, _, err := s.jobRun(card)
	if err != nil || job.End != nil {
		return err
	}
	if use, ok := strings.CutPrefix(text(card.Answer), optionUse); ok {
		provider, model, _ := strings.Cut(use, "/")
		job.Wants, job.WaitsForPlan = &contracts.ModelChoice{Provider: provider, Model: model}, nil
		if n := len(card.Signatures); n > 0 {
			job.WantedBy = &card.Signatures[n-1].PersonId
		}
		return s.save(&job)
	}
	yes := true
	job.WaitsForPlan = &yes
	return s.save(&job)
}

// worksOn writes down which model works on a job, and the move when it is not the
// one from before. It says whether something changed.
func (s *step) worksOn(job *contracts.Job, now contracts.ModelChoice, usedUp func(provider string) bool, kept bool) (*contracts.JobMove, bool) {
	before := job.WorksOn
	if before != nil && *before == now {
		return nil, false
	}
	job.WorksOn = &now
	if before == nil {
		return nil, true
	}
	move := contracts.JobMove{At: s.Now().UTC(), From: *before, To: now, Why: contracts.JobMoveWhyNotAvailable}
	switch {
	case job.Wants != nil && *job.Wants == now && !usedUp(before.Provider):
		move.Why, move.PersonId = contracts.JobMoveWhyByHand, job.WantedBy
	case usedUp(before.Provider):
		move.Why = contracts.JobMoveWhyPlanUsedUp
		if job.Wants != nil && *job.Wants == now {
			move.PersonId = job.WantedBy
		}
	}
	if kept {
		move.KeptConversation = &kept
	}
	moves := []contracts.JobMove{}
	if job.Moves != nil {
		moves = *job.Moves
	}
	moves = append(moves, move)
	job.Moves = &moves
	return &move, true
}

// moveText says in one line where a run went, and why.
func (s *step) moveText(move contracts.JobMove) (string, error) {
	words := fmt.Sprintf("It moved from %s to %s. ", s.modelNamed(move.From), s.modelNamed(move.To))
	name := ""
	if move.PersonId != nil {
		person, err := store.Get[contracts.Person](s, *move.PersonId)
		if err != nil && !notFound(err) {
			return "", err
		}
		if name = person.Name; name == "" {
			name = "A person"
		}
	}
	switch move.Why {
	case contracts.JobMoveWhyPlanUsedUp:
		words += "The plan of " + s.toolName(move.From.Provider) + " is used up."
		if name != "" {
			words += " " + name + " chose this."
		}
	case contracts.JobMoveWhyByHand:
		words += name + " chose this."
		if name == "" {
			words = strings.TrimSuffix(words, " chose this.") + "A person chose this."
		}
	default:
		words += "The model before cannot take this work now."
	}
	return words, nil
}

// choices are the models that a person can move a job to, from the tools of their
// own computer.
func (s *step) choices(job contracts.Job) (contracts.HandOffChoices, error) {
	to := contracts.HandOffChoices{Now: job.WorksOn, Models: []contracts.HandOffModel{}}
	to.KeepsConversation = job.BrokeOff == nil && job.LeaseUntil != nil && job.LeaseUntil.After(s.Now())
	person, err := store.Get[contracts.Person](s, s.person.Id)
	if err != nil || person.Tools == nil {
		return to, err
	}
	rules, err := s.providerRules()
	if err != nil {
		return to, err
	}
	for _, t := range allowed(rules, *person.Tools) {
		if !t.Ready || t.Models == nil {
			continue
		}
		used := usedUpNow(t, s.Now())
		for i, model := range []*string{t.Models.Small, t.Models.Standard, t.Models.Strong} {
			if model == nil {
				continue
			}
			size := allSizes[i]
			j := slices.IndexFunc(to.Models, func(one contracts.HandOffModel) bool { return one.Provider == t.Tool && one.Model == *model })
			if j < 0 {
				to.Models = append(to.Models, contracts.HandOffModel{Provider: t.Tool, Model: *model, UsedUp: &used})
				j = len(to.Models) - 1
			}
			to.Models[j].Sizes = append(to.Models[j].Sizes, size)
			smaller := i < slices.Index(allSizes, job.Size)
			to.Models[j].Smaller = &smaller
		}
	}
	return to, nil
}

func usedUpNow(t contracts.ToolHere, now time.Time) bool {
	return t.UsedUntil != nil && t.UsedUntil.After(now)
}

// nextTool is where work goes when the plan of a tool is used up, or nothing when
// it waits.
func nextTool(rules contracts.ProviderRules, person contracts.Person, key string, now time.Time) *string {
	if person.Tools == nil || rules.WhenUsedUp != contracts.ProviderRulesWhenUsedUpNext {
		return nil
	}
	tools := allowed(rules, *person.Tools)
	i := slices.IndexFunc(tools, func(t contracts.ToolHere) bool { return t.Tool == key })
	if i < 0 {
		return nil
	}
	for _, t := range slices.Concat(tools[i+1:], tools[:i]) {
		if t.Ready && !usedUpNow(t, now) {
			return &t.Tool
		}
	}
	return nil
}

// HandOffChoices are the models that a run can be moved to by who asks.
func (s *Service) HandOffChoices(who access.Asker, jobID string) (contracts.HandOffChoices, error) {
	st := &step{Tx: onlyReads{s.Store}, Service: s, person: who.Person}
	job, err := store.Get[contracts.Job](st, jobID)
	if err != nil {
		return contracts.HandOffChoices{}, err
	}
	run, err := store.Get[contracts.StageRun](st, job.StageRunId)
	if err == nil {
		err = contracts.CheckHandOff(job, run, who.Person.Id)
	}
	if err != nil {
		return contracts.HandOffChoices{}, err
	}
	return st.choices(job)
}

// HandOff moves a run to another model. Its computer does it at the end of the
// step that runs now.
func (s *Service) HandOff(ctx context.Context, person contracts.Person, cmd contracts.HandOffCommand) (contracts.CommandAnswer, error) {
	return s.onJob(ctx, person, contracts.CommandNameHandOff, cmd.CommandId, cmd.JobId, cmd,
		func(st *step, job *contracts.Job, run contracts.StageRun) (contracts.Effect, []string, error) {
			if err := contracts.CheckHandOff(*job, run, person.Id); err != nil {
				return "", nil, err
			}
			if job.Wants != nil && *job.Wants == cmd.Choice || job.Wants == nil && job.WorksOn != nil && *job.WorksOn == cmd.Choice {
				return contracts.EffectNothing, nil, nil
			}
			it, err := load(st, run.ItemKind, run.ItemId)
			if err != nil {
				return "", nil, err
			}
			if waits, err := st.held(it, *job); err != nil {
				return "", nil, err
			} else if waits {
				return "", nil, refuse(contracts.ErrorCodeWrongStep, "It waits for an answer first.")
			}
			to, err := st.choices(*job)
			if err != nil {
				return "", nil, err
			}
			if !slices.ContainsFunc(to.Models, func(one contracts.HandOffModel) bool {
				return one.Provider == cmd.Choice.Provider && one.Model == cmd.Choice.Model
			}) {
				return "", nil, refuse(contracts.ErrorCodeWrongStep, "This model is not ready on your computer, or it is turned off.")
			}
			job.Wants, job.WantedBy, job.WaitsForPlan = &cmd.Choice, &person.Id, nil
			return contracts.EffectDone, nil, st.save(job)
		})
}
