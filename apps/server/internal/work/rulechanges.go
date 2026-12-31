package work

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// rulesAccepted is the reason of a build that only puts accepted texts of files
// with rules in.
const rulesAccepted = "A person accepted new rules."

const longestRules = 200_000

func rulesKey(ticketID string) string { return "rules/" + ticketID }

// acceptedRules is one yes for proposed texts.
type acceptedRules struct {
	Ids      []string  `json:"ids"`
	PersonID string    `json:"personId"`
	At       time.Time `json:"at"`
}

// ruleChangeID stands for a file and its exact text, so a yes holds for nothing
// else.
func ruleChangeID(repository, name, content string) string {
	return fingerprint(repository + "\x00" + name + "\x00" + content)
}

func (s *step) keepNumber(key string, number int, value any) error {
	body, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return s.KeepReport(key, number, body)
}

func acceptedRulesOf(r store.Reader, ticketID string) (all []acceptedRules, err error) {
	for {
		one, found, err := keptAs[acceptedRules](r, rulesKey(ticketID), len(all)+1)
		if err != nil || !found {
			return all, err
		}
		all = append(all, one)
	}
}

// checkRuleChanges refuses texts that no person could say yes to: of other files,
// of files with secrets, and with secrets in them.
func (s *step) checkRuleChanges(run contracts.StageRun, job contracts.Job, cmd contracts.HandInCommand) error {
	if cmd.RuleChanges == nil || len(*cmd.RuleChanges) == 0 {
		return nil
	}
	if run.Stage != contracts.StageKeyBuild || job.RepositoryId == nil || isTrue(job.RulesOnly) {
		return invalid("Only a build proposes texts of files with rules.")
	}
	repository, err := store.Get[contracts.Repository](s, *job.RepositoryId)
	if err != nil {
		return err
	}
	patterns, err := s.protectedPatterns(repository)
	if err != nil {
		return err
	}
	isRule, closed := protects(ruleFiles), protects(patterns)
	seen := map[string]bool{}
	for _, c := range *cmd.RuleChanges {
		switch {
		case !cleanPath(c.Path) || !isRule(c.Path) || seen[c.Path]:
			return invalid("This is not a file with rules.")
		case closed(c.Path):
			return invalid("This file stays closed.")
		case len(c.Text) > longestRules || cover(c.Text) != c.Text:
			return invalid("A proposed text is too long or holds a secret.")
		}
		seen[c.Path] = true
	}
	return nil
}

// protectedPatterns are the files that agents never change in a repository.
func (s *step) protectedPatterns(repository contracts.Repository) ([]string, error) {
	app, err := store.Get[contracts.App](s, repository.AppId)
	if err != nil {
		return nil, err
	}
	patterns := s.defaults.Tools.ProtectedFiles
	if app.ToolRules != nil {
		patterns = app.ToolRules.ProtectedFiles
	}
	return slices.Concat(patterns, repository.ProtectedFiles), nil
}

// ruleChanges are the proposed texts that count now: those of the latest round
// of each piece of work, and what was accepted before.
func (s *step) ruleChanges(it item, runs []contracts.StageRun) ([]contracts.ProposedRuleChange, error) {
	yes, err := acceptedRulesOf(s, it.id())
	if err != nil {
		return nil, err
	}
	saidYes := func(id string) *string {
		for _, one := range yes {
			if slices.Contains(one.Ids, id) {
				return &one.PersonID
			}
		}
		return nil
	}
	rule, err := s.ruleFor(it.ticket.AppId, contracts.DecisionKindFile)
	if err != nil {
		return nil, err
	}
	builds := slices.DeleteFunc(slices.Clone(runs), func(r contracts.StageRun) bool { return r.Stage != contracts.StageKeyBuild })
	slices.SortStableFunc(builds, func(a, b contracts.StageRun) int { return a.Attempt - b.Attempt })
	type proposal struct {
		contracts.ProposedRuleChange
		by string
	}
	var all []proposal
	inCode := false
	for _, run := range builds {
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return nil, err
		}
		reports, err := s.reports(jobs)
		if err != nil {
			return nil, err
		}
		if text(run.Reason) == rulesAccepted {
			inCode = len(reports) > 0
		}
		for _, r := range reports {
			if isTrue(r.job.RulesOnly) || partBuild(run) && r.RuleChanges == nil {
				continue
			}
			by := text(r.job.RepositoryId) + "/" + text(r.job.TaskId)
			all = slices.DeleteFunc(all, func(p proposal) bool { return p.by == by && p.PersonId == nil })
			if r.RuleChanges == nil {
				continue
			}
			for _, c := range *r.RuleChanges {
				one := contracts.ProposedRuleChange{
					Id: ruleChangeID(*r.job.RepositoryId, c.Path, c.Text), RepositoryId: *r.job.RepositoryId, Change: c,
					State: contracts.ProposedRuleChangeStateProposed, MayApprove: rule.Roles,
				}
				one.PersonId = saidYes(one.Id)
				// A newer text of the same file takes the place of the older one.
				all = slices.DeleteFunc(all, func(p proposal) bool { return p.RepositoryId == one.RepositoryId && p.Change.Path == c.Path })
				all = append(all, proposal{one, by})
			}
		}
	}
	found := []contracts.ProposedRuleChange{}
	for _, p := range all {
		if p.PersonId != nil {
			p.State = contracts.ProposedRuleChangeStateAccepted
			if inCode {
				p.State = contracts.ProposedRuleChangeStateInCode
			}
		}
		found = append(found, p.ProposedRuleChange)
	}
	return found, nil
}

// mayChangeRules judges a yes for a proposed text. It is asked like about any
// protected file: who may approve those, and never for code of their own.
func (s *step) mayAcceptRules(ticket contracts.Ticket) (*contracts.Decision, error) {
	cards, err := decisionsOf(s, contracts.ItemKindTicket, ticket.Id)
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(cards, func(c contracts.Decision) bool {
		return c.Kind == contracts.DecisionKindAccept && isOpen(c) && sameCommits(c.Commits, commitsOf(ticket))
	})
	if i < 0 || beyondTests(ticket) {
		return nil, refuse(contracts.ErrorCodeWrongStep, "New rules are decided while the ticket waits for Try and accept.")
	}
	rule, err := s.ruleFor(ticket.AppId, contracts.DecisionKindFile)
	if err != nil {
		return nil, err
	}
	people, err := store.List[contracts.Person](s, store.Of{})
	if err != nil {
		return nil, err
	}
	authors, err := authorsOf(s, cards[i])
	if err != nil {
		return nil, err
	}
	_, err = contracts.MayDecide(rule.Roles, s.person, people, authors)
	return &cards[i], err
}

// ChangeRules lets proposed texts into the code. The runner puts them in without
// an agent. Then tests and review run, and the ticket asks again.
func (s *Service) ChangeRules(ctx context.Context, person contracts.Person, cmd contracts.ChangeRulesCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameChangeRules, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		w, err := st.ticketWork(cmd.TicketId)
		if err != nil {
			return none, err
		}
		all, err := st.ruleChanges(w.item, w.runs)
		if err != nil {
			return none, err
		}
		var wanted []contracts.ProposedRuleChange
		for _, id := range cmd.ChangeIds {
			i := slices.IndexFunc(all, func(c contracts.ProposedRuleChange) bool { return c.Id == id })
			if i < 0 {
				return none, refuse(contracts.ErrorCodeOutOfDate, "The proposed text has changed since you looked. Look again.")
			}
			if all[i].State == contracts.ProposedRuleChangeStateProposed &&
				!slices.ContainsFunc(wanted, func(c contracts.ProposedRuleChange) bool { return c.Id == id }) {
				wanted = append(wanted, all[i])
			}
		}
		if len(cmd.ChangeIds) == 0 {
			return none, invalid("Name the texts that you say yes to.")
		}
		if len(wanted) == 0 {
			return st.ticketAnswer(w.id(), contracts.EffectNothing)
		}
		if w.paused() || w.idea != nil && (item{kind: contracts.ItemKindIdea, idea: w.idea}).paused() {
			return none, refuse(contracts.ErrorCodeWrongStep, "This ticket is paused.")
		}
		card, err := st.mayAcceptRules(*w.ticket)
		if err != nil {
			return none, err
		}
		if err := codeMoved(cmd.Commits, *w.ticket); err != nil {
			return none, err
		}
		yes, err := acceptedRulesOf(st, w.id())
		if err != nil {
			return none, err
		}
		one := acceptedRules{PersonID: person.Id, At: st.Now().UTC()}
		changes := map[string][]contracts.RuleChange{}
		var repositories []string
		for _, c := range wanted {
			one.Ids = append(one.Ids, c.Id)
			if changes[c.RepositoryId] == nil {
				repositories = append(repositories, c.RepositoryId)
			}
			changes[c.RepositoryId] = append(changes[c.RepositoryId], c.Change)
		}
		if err := st.keepNumber(rulesKey(w.id()), len(yes)+1, one); err != nil {
			return none, err
		}
		ticket := *w.ticket
		if err := st.change(store.Change{Object: &ticket, Note: rulesAccepted}); err != nil {
			return none, err
		}
		w.ticket = &ticket
		e := st.engine()
		answer := contracts.CommandAnswer{Effect: contracts.EffectDone, Object: contracts.ObjectKindTicket, Id: w.id()}
		if answer.VoidedDecisionIds, err = e.void([]contracts.Decision{*card}); err != nil {
			return none, err
		}
		run, err := e.newRun(w.item, contracts.StageKeyBuild, w.key, w.strategy, rulesAccepted)
		if err != nil {
			return none, err
		}
		only := true
		for _, id := range repositories {
			if err := e.newJob(w.item, run, contracts.Job{RepositoryId: &id, RulesOnly: &only}); err != nil {
				return none, err
			}
			if err := e.keep(ruleTextsKey(run.Id, id), changes[id]); err != nil {
				return none, err
			}
		}
		if err := st.advance(w.kind, w.id()); err != nil {
			return none, err
		}
		it, err := load(st, w.kind, w.id())
		if err != nil {
			return none, err
		}
		answer.Revision = it.revision()
		return answer, nil
	})
}

func ruleTextsKey(runID, repository string) string { return "rule-texts/" + runID + "/" + repository }
