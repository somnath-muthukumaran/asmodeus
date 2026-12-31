package work

import (
	"context"
	"crypto/subtle"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	// answersFor is how old a chat may be whose messages still get an answer by
	// themselves.
	answersFor = 24 * time.Hour
	// earlierMessages is how much of a chat an agent hears.
	earlierMessages = 20

	noToolText   = "No coding tool can answer now. Settings › Your providers shows why."
	noMoneyText  = "The budget of this month is used up. An answer would cost money."
	brokeOffText = "The agent stopped before it answered."
	noSenseText  = "I could not read this message. Say it in other words."
)

// readTimes are how long an agent may have a message before it counts as lost.
var readTimes = map[contracts.MessageStep]time.Duration{
	contracts.MessageStepReading: 5 * time.Minute, contracts.MessageStepAnswering: 12 * time.Minute,
	contracts.MessageStepDrawing: 32 * time.Minute, contracts.MessageStepChoosing: 5 * time.Minute,
	contracts.MessageStepMapping: 22 * time.Minute, contracts.MessageStepWording: 5 * time.Minute,
}

// carefulAnswer is what an answer counts as when its price is not known.
var carefulAnswer = map[contracts.MessageStep]float64{
	contracts.MessageStepReading: 0.02, contracts.MessageStepAnswering: 0.3, contracts.MessageStepDrawing: 1,
	contracts.MessageStepChoosing: 0.1, contracts.MessageStepMapping: 1, contracts.MessageStepWording: 0.02,
}

func stepOf(m contracts.Message) contracts.MessageStep {
	if m.Step == nil {
		return ""
	}
	return *m.Step
}

func (s *step) setStep(m *contracts.Message, to contracts.MessageStep, because string) error {
	m.Step, m.NoAnswerBecause = &to, optionalText(because)
	return s.save(m)
}

// forget makes the token of a message worthless.
func (s *step) forget(m contracts.Message) error { return s.SetJobToken(m.Id, Hash(newToken())) }

// TakeMessage gives the next message of this person to their runner. It returns
// nil when nothing waits. A message of somebody else is never looked at.
func (s *Service) TakeMessage(ctx context.Context, person contracts.Person, body contracts.TakeMessage) (work *contracts.MessageWork, err error) {
	if err := contracts.CheckRunner(body.Versions, versions); err != nil {
		return nil, err
	}
	// Nearly every question finds nothing, and then nothing is locked.
	if one, _, err := s.waitingMessage(person); err != nil || one == nil {
		return nil, err
	}
	err = s.do(ctx, person, contracts.EventCommandTakeJob, func(st *step) error {
		one, in, err := nextMessage(st, person, st.Now())
		if err != nil || one == nil {
			return err
		}
		if stepOf(*one) != contracts.MessageStepWaiting {
			if err := st.forget(*one); err != nil {
				return err
			}
			return st.setStep(one, contracts.MessageStepFailed, brokeOffText)
		}
		work, err = st.takeMessage(one, in, body.Tools)
		return err
	})
	return work, err
}

// MessageWaits says whether there is something to take.
func (s *Service) MessageWaits(person contracts.Person) (bool, error) {
	one, _, err := s.waitingMessage(person)
	return one != nil, err
}

// waitingMessage is the next one, or none while all agents are paused.
func (s *Service) waitingMessage(person contracts.Person) (*contracts.Message, contracts.Chat, error) {
	if org, _, err := organisation(s.Store); err != nil || org.AgentsPaused != nil {
		return nil, contracts.Chat{}, err
	}
	return nextMessage(s.Store, person, s.Now())
}

// nextMessage is the oldest one that waits, or that an agent has lost.
func nextMessage(r store.Reader, person contracts.Person, now time.Time) (next *contracts.Message, in contracts.Chat, err error) {
	chats, err := store.List[contracts.Chat](r, store.Of{Kind: string(contracts.ObjectKindPerson), ID: person.Id})
	if err != nil {
		return nil, in, err
	}
	apps, err := unused(r)
	if err != nil {
		return nil, in, err
	}
	for _, c := range chats {
		if isTrue(c.Removed) || apps[text(c.AppId)] || now.Sub(c.LastAt) > answersFor {
			continue
		}
		all, err := messagesOf(r, c.Id)
		if err != nil {
			return nil, in, err
		}
		for _, m := range all {
			most, taken := readTimes[stepOf(m)]
			lost := taken && now.Sub(m.UpdatedAt) > most
			if text(m.PersonId) != person.Id || stepOf(m) != contracts.MessageStepWaiting && !lost {
				continue
			}
			if next == nil || m.CreatedAt.Before(next.CreatedAt) {
				next, in = &m, c
			}
		}
	}
	return next, in, nil
}

func (s *step) takeMessage(m *contracts.Message, in contracts.Chat, here []contracts.ToolHere) (*contracts.MessageWork, error) {
	to, size, instructions := contracts.MessageStepReading, contracts.ModelSizeSmall, s.agents.Sorting()
	if isTrue(m.Asks) {
		to, size, instructions = contracts.MessageStepAnswering, contracts.ModelSizeStandard, s.agents.Answering()
	}
	if m.Document != nil {
		instructions = s.agents.Suggesting()
	}
	about := m.AboutInstructions
	if about != nil {
		to, size, instructions = contracts.MessageStepAnswering, contracts.ModelSizeStandard, s.agents.Changing()
		if about.Tries {
			instructions = s.agents.Trying()
		} else if isTrue(about.Skill) {
			instructions = s.agents.WritingSkill()
		}
	}
	if m.GapId != nil {
		to, size, instructions = contracts.MessageStepAnswering, contracts.ModelSizeStandard, s.agents.WritingPage()
	}
	if isTrue(in.Designs) {
		to, instructions = contracts.MessageStepDrawing, s.agents.Drawing()
	}
	if isTrue(in.NewProduct) {
		to, size, instructions = contracts.MessageStepChoosing, contracts.ModelSizeStandard, s.agents.Choosing()
	}
	if isTrue(in.ReadsCode) {
		to, size, instructions = contracts.MessageStepMapping, contracts.ModelSizeStandard, s.agents.Mapping()
	}
	if in.ReleaseId != nil {
		to, size, instructions = contracts.MessageStepWording, contracts.ModelSizeSmall, s.agents.Wording()
	}
	l, err := s.ledger()
	if err != nil {
		return nil, err
	}
	over, err := l.monthOver(text(in.AppId))
	if err != nil {
		return nil, err
	}
	if over {
		return nil, s.setStep(m, contracts.MessageStepFailed, noMoneyText)
	}
	var app contracts.App
	if in.AppId != nil {
		if app, err = store.Get[contracts.App](s, *in.AppId); err != nil {
			return nil, err
		}
		// An answer reads the code. Until somebody has said yes, no model does.
		if isTrue(app.AskBeforeWork) && to != contracts.MessageStepReading {
			return nil, s.setStep(m, contracts.MessageStepFailed, yesFirstText)
		}
	}
	person, err := store.Get[contracts.Person](s, s.person.Id)
	if err != nil {
		return nil, err
	}
	rules, err := s.providerRules()
	if err != nil {
		return nil, err
	}
	ofPerson, ofApp := stillOn(rules, person.Models), stillOn(rules, app.Models)
	tools, effort := toolsOf(allowed(rules, here)), contracts.EffortLow
	var wanted *contracts.ModelChoice
	// Sorting is always the same small job. What the person chose holds for the answer.
	if way := m.Way; way != nil && to != contracts.MessageStepReading {
		if way.Effort != nil {
			effort = *way.Effort
		}
		if way.Tool != nil {
			tools = slices.DeleteFunc(tools, func(t agents.Tool) bool { return t.Provider != *way.Tool })
			if way.Model != nil {
				if one := (contracts.ModelChoice{Provider: *way.Tool, Model: *way.Model}); !isOff(rules, one) {
					wanted = &one
				}
			}
		}
	}
	choice, ok := s.agents.ForMessage(size, wanted, ofPerson, ofApp, tools)
	if !ok {
		return nil, s.setStep(m, contracts.MessageStepFailed, noToolText)
	}
	work := contracts.MessageWork{
		MessageId: m.Id, Token: newToken(), Step: to, Tool: choice.Provider, Model: choice.Model, Size: size, Effort: effort,
		Instructions: instructions.TextForRunner(), Text: m.Text, Files: []string{},
		Earlier: []contracts.EarlierMessage{}, Repositories: []contracts.Repository{},
	}
	if m.Files != nil {
		work.Files = *m.Files
	}
	if about != nil {
		work.AboutInstructions = &about.Instructions
	}
	if to == contracts.MessageStepReading && in.AppId != nil {
		team, err := s.teamOf(*in.AppId)
		if err != nil {
			return nil, err
		}
		work.Agents = toChoose(team)
	}
	if isTrue(in.Designs) {
		if no, err := s.withScreens(&work, *m, in); err != nil {
			return nil, err
		} else if no != "" {
			return nil, s.setStep(m, contracts.MessageStepFailed, no)
		}
	} else if in.TicketId != nil || in.IdeaId != nil {
		kind, id := contracts.ItemKindTicket, text(in.TicketId)
		if in.IdeaId != nil {
			kind, id = contracts.ItemKindIdea, *in.IdeaId
		}
		it, err := load(s, kind, id)
		if err != nil {
			return nil, err
		}
		about, err := s.aboutItem(it)
		if err != nil {
			return nil, err
		}
		work.Text = about + "\n\nThe question:\n" + m.Text
	}
	if in.ReleaseId != nil {
		if work.Note, err = s.toWord(*in.ReleaseId); err != nil {
			return nil, err
		}
		if work.Note == nil {
			return nil, s.setStep(m, contracts.MessageStepDone, "")
		}
	}
	if m.Document != nil {
		if err := s.withDocument(&work, *m); err != nil {
			return nil, err
		}
	}
	all, err := messagesOf(s, m.ChatId)
	if err != nil {
		return nil, err
	}
	for _, before := range all {
		if before.CreatedAt.Before(m.CreatedAt) && before.Text != "" {
			said := before.Text
			if one := before.Suggestion; one != nil {
				said = "I suggested " + one.Technology + ". " + one.Why
			}
			work.Earlier = append(work.Earlier, contracts.EarlierMessage{FromPerson: before.PersonId != nil, Text: said})
		}
	}
	if isTrue(in.ReadsCode) {
		// What the agent said is in the map, which it gets as it is.
		work.Earlier, work.Map = []contracts.EarlierMessage{}, lastMap(all)
	}
	work.Earlier = work.Earlier[max(0, len(work.Earlier)-earlierMessages):]
	if to != contracts.MessageStepReading && in.AppId != nil && m.Document == nil && about == nil && in.ReleaseId == nil {
		if work.Repositories, err = s.repositoriesOf(*in.AppId); err != nil {
			return nil, err
		}
	}
	if err := s.setStep(m, to, ""); err != nil {
		return nil, err
	}
	return &work, s.SetJobToken(m.Id, Hash(work.Token))
}

// monthOver says whether nothing more may be spent this month.
func (l *ledger) monthOver(appID string) (bool, error) {
	var limits []limit
	if appID != "" {
		all, err := l.limitsOf(owner{app: appID})
		if err != nil {
			return false, err
		}
		limits = all
	} else if l.hasOrg && l.org.Limits != nil && l.org.Limits.MonthUSD != nil {
		scope := "organisation/" + l.org.Id + "/" + l.month
		more, _, err := l.s.allowed(scope)
		if err != nil {
			return false, err
		}
		limits = append(limits, limit{contracts.LimitKindOrganisationMonth, scope, l.org.Id,
			max(*l.org.Limits.MonthUSD, more), true, func(owner) bool { return true }})
	}
	return slices.ContainsFunc(limits, func(m limit) bool { return l.spent(m) >= m.max }), nil
}

// AnswerMessage takes what an agent found out about a message.
func (s *Service) AnswerMessage(ctx context.Context, person contracts.Person, id, token string, body contracts.MessageAnswer) (one contracts.Message, err error) {
	for _, u := range body.Usage {
		if err := contracts.CheckUsage(u); err != nil {
			return one, err
		}
	}
	var guesses []guess
	if body.Wishes != nil {
		before, err := store.Get[contracts.Message](s.Store, id)
		if err != nil {
			return one, err
		}
		in, err := chat(s.Store, before.ChatId)
		if err != nil {
			return one, err
		}
		for _, w := range *body.Wishes {
			g, err := s.guess(ctx, person, in, before, wishOf(w), w.Kind)
			if err != nil {
				return one, err
			}
			guesses = append(guesses, g)
		}
	}
	err = s.do(ctx, person, contracts.EventCommandHandIn, func(st *step) error {
		if one, err = store.Get[contracts.Message](st, id); err != nil {
			return err
		}
		kept, err := st.JobToken(id)
		if err != nil {
			return err
		}
		if token == "" || subtle.ConstantTimeCompare(kept, Hash(token)) != 1 {
			return refuse(contracts.ErrorCodeNotAllowed, "This token does not belong to this message.")
		}
		at := stepOf(one)
		if readTimes[at] == 0 {
			// The first answer stays.
			return nil
		}
		in, err := chat(st, one.ChatId)
		if err != nil {
			return err
		}
		if err := st.spendOnMessage(one, in, at, body.Usage); err != nil {
			return err
		}
		if body.Failed != nil {
			return st.setStep(&one, contracts.MessageStepFailed, cover(short(*body.Failed, lastSigns)))
		}
		if one.Document != nil {
			return st.takeChanges(&in, &one, body)
		}
		if isTrue(in.Designs) {
			return st.takeDrawing(&in, &one, body)
		}
		if isTrue(in.NewProduct) {
			return st.takeSuggestion(&in, &one, body)
		}
		if isTrue(in.ReadsCode) {
			return st.takeMap(&in, &one, body)
		}
		if in.ReleaseId != nil {
			return st.takeWords(*in.ReleaseId, &one, body)
		}
		if at == contracts.MessageStepAnswering {
			words := ""
			if body.Text != nil {
				if words, err = written(*body.Text); err != nil {
					return err
				}
			}
			if words == "" {
				return st.setStep(&one, contracts.MessageStepFailed, noSenseText)
			}
			if one.GapId != nil {
				return st.takePage(in, &one, words)
			}
			if one.AboutInstructions != nil {
				if err := st.reply(&in, one, contracts.Message{Text: words}); err != nil {
					return err
				}
				return st.setStep(&one, contracts.MessageStepDone, "")
			}
			yes := true
			question := contracts.Wish{Kind: contracts.WishKindQuestion, Understood: short(one.Text, lastSigns), Risks: []contracts.RiskKind{},
				State: contracts.WishStateAnswered}
			if err := st.reply(&in, one, contracts.Message{Text: words, NothingChanged: &yes, Wishes: &[]contracts.Wish{question}}); err != nil {
				return err
			}
			return st.setStep(&one, contracts.MessageStepDone, "")
		}
		if body.Wishes == nil || len(*body.Wishes) == 0 {
			return st.setStep(&one, contracts.MessageStepFailed, noSenseText)
		}
		var wishes []contracts.Wish
		for i, sorted := range *body.Wishes {
			if sorted.Kind == contracts.WishKindQuestion {
				yes := true
				one.Asks = &yes
				continue
			}
			wish := wishOf(sorted)
			guesses[i].into(&wish)
			wishes = append(wishes, wish)
		}
		if len(wishes) > 0 {
			if err := st.reply(&in, one, contracts.Message{Text: readText(len(wishes), in), Wishes: &wishes}); err != nil {
				return err
			}
		}
		if isTrue(one.Asks) {
			// The question is answered next, with the code at hand.
			return st.setStep(&one, contracts.MessageStepWaiting, "")
		}
		return st.setStep(&one, contracts.MessageStepDone, "")
	})
	return one, err
}

func readText(wishes int, in contracts.Chat) string {
	said := "I read this wish. Nothing starts until you say so."
	switch {
	case wishes == 2:
		said = "I read two wishes. Each one goes its own way, and nothing starts until you say so."
	case wishes > 2:
		said = "I read several wishes. Each one goes its own way, and nothing starts until you say so."
	}
	if in.AppId == nil {
		said += " This chat is in no app yet. Which one is it about?"
	}
	return said
}

// reply writes a message of the agent into a chat.
func (s *step) reply(in *contracts.Chat, to, one contracts.Message) error {
	one.ChatId, one.AnswersId = in.Id, &to.Id
	if err := s.save(&one); err != nil {
		return err
	}
	in.Last, in.LastAt = short(one.Text, lastSigns), s.Now().UTC()
	return s.save(in)
}

// spendOnMessage writes the cost lines of an answer. The id of the message
// stands for the job.
func (s *step) spendOnMessage(m contracts.Message, in contracts.Chat, at contracts.MessageStep, usage []contracts.Usage) error {
	if len(usage) == 0 {
		return nil
	}
	l, err := s.ledger()
	if err != nil {
		return err
	}
	usage = byModel(usage)
	for _, u := range usage {
		u, countsAs := costs.Line(u, l.tools(), carefulAnswer[at]/float64(len(usage)))
		line := contracts.CostLine{
			JobId: m.Id, Delivery: 1, AppId: text(in.AppId), PersonId: s.person.Id, Time: s.Now().UTC(),
			Provider: u.Provider, Model: u.Model, Size: u.Size, CoveredByPlan: u.CoveredByPlan, Windows: u.Windows,
			Input: u.Input, Output: u.Output, CacheRead: u.CacheRead, CacheWrite: u.CacheWrite,
			HowKnown: u.HowKnown, Usd: u.Usd, CountsAs: &countsAs,
		}
		if err := s.save(&line); err != nil {
			return err
		}
	}
	if in.AppId == nil {
		return nil
	}
	return s.engine().warn(*in.AppId)
}

// StopMessage stops the agent that reads a message. What it says later is refused.
func (s *Service) StopMessage(ctx context.Context, person contracts.Person, id string) (one contracts.Message, err error) {
	err = s.do(ctx, person, contracts.EventCommandCancel, func(st *step) error {
		if one, err = store.Get[contracts.Message](st, id); err != nil {
			return err
		}
		switch stepOf(one) {
		case contracts.MessageStepStopped:
			return nil
		case contracts.MessageStepWaiting, contracts.MessageStepReading, contracts.MessageStepAnswering,
			contracts.MessageStepDrawing, contracts.MessageStepChoosing, contracts.MessageStepMapping, contracts.MessageStepWording:
		default:
			return refuse(contracts.ErrorCodeWrongStep, "No agent works on this message.")
		}
		if err := st.forget(one); err != nil {
			return err
		}
		return st.setStep(&one, contracts.MessageStepStopped, "")
	})
	return one, err
}

// ReadAgain lets an agent try once more.
func (s *Service) ReadAgain(ctx context.Context, person contracts.Person, id string) (one contracts.Message, err error) {
	err = s.do(ctx, person, contracts.EventCommandContinue, func(st *step) error {
		if one, err = store.Get[contracts.Message](st, id); err != nil {
			return err
		}
		if at := stepOf(one); at != contracts.MessageStepStopped && at != contracts.MessageStepFailed {
			return refuse(contracts.ErrorCodeWrongStep, "This message was not stopped.")
		}
		return st.waitAgain(&one)
	})
	return one, err
}

// waitAgain puts a message before the agents, also in an old chat.
func (s *step) waitAgain(one *contracts.Message) error {
	in, err := chat(s, one.ChatId)
	if err != nil {
		return err
	}
	in.LastAt = s.Now().UTC()
	if err := s.save(&in); err != nil {
		return err
	}
	return s.setStep(one, contracts.MessageStepWaiting, "")
}
