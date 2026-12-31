package work

import (
	"context"
	"crypto/subtle"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	readCodeText  = "Read the code and draw the first map."
	mapReadyText  = "I read the code and drew a first map. Nothing is saved until you say so."
	mapAgainText  = "Here is the changed map. Nothing is saved until you say so."
	noMapText     = "I could not read what the agent found. Try it again."
	newerMapText  = "There is a newer message about this map. Look at the last one."
	noCodeText    = "This app has no code to read yet."
	mostMapParts  = 100
	mostMapAreas  = 30
	mostScreens   = 300
	mapQuestions  = 3
	mapTitle      = "The map of the app"
	mapSource     = "Knowledge, read from the code and confirmed by a person"
	mostMapSigns  = 5000
	mostPlaceSign = 300
)

// CodeReading says what reading the code of an app would take, and how far the
// person is with it.
func (s *Service) CodeReading(person contracts.Person, appID string) (contracts.CodeReading, error) {
	return (&step{Tx: onlyReads{s.Store}, Service: s, person: person}).codeReading(appID)
}

func (s *step) codeReading(appID string) (contracts.CodeReading, error) {
	var found contracts.CodeReading
	app, err := store.Get[contracts.App](s, appID)
	if err != nil {
		return found, err
	}
	found.Needed, found.Map = isTrue(app.AskBeforeWork), app.Map
	in, err := s.openReading(app)
	if err != nil {
		return found, err
	}
	if in != nil {
		found.ChatId = &in.Id
	}
	repositories, err := s.repositoriesOf(appID)
	if err != nil {
		return found, err
	}
	l, err := s.ledger()
	if err != nil {
		return found, err
	}
	model, err := l.model(appID, contracts.ModelSizeStandard)
	if err != nil {
		return found, err
	}
	switch {
	case len(repositories) == 0:
		found.Waits = new(noCodeText)
		return found, nil
	case model == nil:
		found.Waits = new(noReadyText)
		return found, nil
	}
	found.Work = &contracts.WorkOfSize{Size: contracts.ModelSizeStandard, Provider: model.Provider, Model: model.Name, PriceKnown: model.Price != nil}
	if model.Price != nil {
		found.ReadPrice = new(l.expectedWith(appID, contracts.StageKeyMap, contracts.ModelSizeStandard, model).PriceRange)
	}
	return found, nil
}

// openReading is the newest chat of the person in which the code of the app is
// read, or in which a map waits for a yes.
func (s *step) openReading(app contracts.App) (*contracts.Chat, error) {
	chats, err := store.List[contracts.Chat](s, store.Of{Kind: string(contracts.ObjectKindPerson), ID: s.person.Id})
	if err != nil {
		return nil, err
	}
	var newest *contracts.Chat
	for _, c := range chats {
		if isTrue(c.ReadsCode) && !isTrue(c.Removed) && text(c.AppId) == app.Id && (newest == nil || c.LastAt.After(newest.LastAt)) {
			newest = &c
		}
	}
	if newest == nil || app.Map != nil && !newest.LastAt.After(app.Map.At) {
		return nil, nil
	}
	all, err := messagesOf(s, newest.Id)
	if err != nil || len(all) == 0 {
		return nil, err
	}
	// Stopped before there was a map: nothing is left of it.
	if stepOf(all[0]) == contracts.MessageStepStopped {
		return nil, nil
	}
	return newest, nil
}

// ReadCode begins a chat in which an agent reads the code of an app. One that
// goes on is not begun twice.
func (s *Service) ReadCode(ctx context.Context, person contracts.Person, appID string, body contracts.ReadCode) (one contracts.Chat, err error) {
	err = s.once(ctx, person, &body.CommandId, map[string]any{appID: body}, s.readChat(&one), func(st *step) error {
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if app.Archived {
			return refuse(contracts.ErrorCodeWrongStep, app.Name+" is archived.")
		}
		if isTrue(app.AskBeforeWork) {
			return refuse(contracts.ErrorCodeWrongStep, yesFirstText)
		}
		now, err := st.codeReading(appID)
		if err != nil {
			return err
		}
		if now.ChatId != nil {
			one, err = chat(st, *now.ChatId)
			return err
		}
		if now.Waits != nil {
			return refuse(contracts.ErrorCodeWrongStep, *now.Waits)
		}
		one = contracts.Chat{PersonId: person.Id, AppId: &appID, ReadsCode: new(true), LastAt: st.Now().UTC()}
		if err := st.save(&one); err != nil {
			return err
		}
		_, err = st.write(&one, readCodeText, nil, nil)
		return err
	}, func() string { return one.Id })
	return one, err
}

// ReportReading shows what an agent has found so far.
func (s *Service) ReportReading(ctx context.Context, person contracts.Person, id, token string, body contracts.ReadSoFar) error {
	return s.do(ctx, person, contracts.EventCommandHandIn, func(st *step) error {
		one, err := store.Get[contracts.Message](st, id)
		if err != nil {
			return err
		}
		kept, err := st.JobToken(id)
		if err != nil {
			return err
		}
		if token == "" || subtle.ConstantTimeCompare(kept, Hash(token)) != 1 || stepOf(one) != contracts.MessageStepMapping {
			return refuse(contracts.ErrorCodeNotAllowed, "This token does not belong to this message.")
		}
		in, err := chat(st, one.ChatId)
		if err != nil {
			return err
		}
		if body.Agreements, err = st.agreementsIn(text(in.AppId)); err != nil {
			return err
		}
		one.ReadSoFar = &body
		return st.save(&one)
	})
}

// agreementsIn counts what code found between the repositories of an app.
func (s *step) agreementsIn(appID string) (*int, error) {
	repositories, err := s.repositoriesOf(appID)
	if err != nil {
		return nil, err
	}
	all, err := s.agreementsOf(repositories)
	return new(len(all)), err
}

// lastMap is the newest map of a chat, if there is one.
func lastMap(all []contracts.Message) *contracts.CodeMap {
	for _, one := range slices.Backward(all) {
		if one.Map != nil {
			return one.Map
		}
	}
	return nil
}

// takeMap writes the map that an agent drew, with its questions.
func (s *step) takeMap(in *contracts.Chat, one *contracts.Message, body contracts.MessageAnswer) error {
	if body.Map == nil {
		return s.setStep(one, contracts.MessageStepFailed, noMapText)
	}
	found, ok := checkCodeMap(*body.Map)
	if !ok {
		return s.setStep(one, contracts.MessageStepFailed, noMapText)
	}
	var err error
	if found.Found.Agreements, err = s.agreementsIn(text(in.AppId)); err != nil {
		return err
	}
	all, err := messagesOf(s, in.Id)
	if err != nil {
		return err
	}
	reply := contracts.Message{Text: mapReadyText, Map: &found}
	if lastMap(all) != nil {
		reply.Text = mapAgainText
	} else if body.Questions != nil {
		questions := []contracts.AgentQuestion{}
		for _, q := range (*body.Questions)[:min(len(*body.Questions), mapQuestions)] {
			if words := cut(q.Text, 500); words != "" {
				questions = append(questions, contracts.AgentQuestion{Text: words, Answers: cutAll(q.Answers, 4, 200)})
			}
		}
		reply.Questions = &questions
	}
	one.ReadSoFar = &found.Found
	if err := s.reply(in, *one, reply); err != nil {
		return err
	}
	return s.setStep(one, contracts.MessageStepDone, "")
}

func checkCodeMap(one contracts.CodeMap) (contracts.CodeMap, bool) {
	parts := func(all []contracts.MapPart, most int) []contracts.MapPart {
		kept := []contracts.MapPart{}
		for _, p := range all[:min(len(all), most)] {
			p.Name, p.About, p.Place = cut(p.Name, 80), cut(p.About, 300), cutOptional(p.Place, mostPlaceSign)
			if p.Name != "" {
				kept = append(kept, p)
			}
		}
		return kept
	}
	one.Parts, one.Areas = parts(one.Parts, mostMapParts), parts(one.Areas, mostMapAreas)
	if len(one.Areas) == 0 || len(one.Screens) > mostScreens {
		return one, false
	}
	screens := []contracts.MenuScreen{}
	for _, screen := range one.Screens {
		screen.Name, screen.From = cut(screen.Name, 200), nil
		screens = append(screens, screen)
	}
	one.Screens = screens
	one.Found.Parts, one.Found.Areas, one.Found.Screens = new(len(one.Parts)), new(len(one.Areas)), new(len(screens))
	return one, contracts.CheckMenu(screens) == nil
}

// KeepCodeMap takes the yes to a map. Only then the app has it.
func (s *Service) KeepCodeMap(ctx context.Context, person contracts.Person, appID string, body contracts.KeepCodeMap) (now contracts.CodeReading, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		one, err := store.Get[contracts.Message](st, body.MessageId)
		if err != nil {
			return err
		}
		in, err := chat(st, one.ChatId)
		if err != nil {
			return err
		}
		if in.PersonId != person.Id || text(in.AppId) != appID {
			return store.ErrNotFound
		}
		if one.Map == nil {
			return invalid("This message has no map.")
		}
		all, err := messagesOf(st, in.Id)
		if err != nil {
			return err
		}
		// What was stopped or failed has changed nothing.
		for len(all) > 1 && slices.Contains([]contracts.MessageStep{contracts.MessageStepStopped, contracts.MessageStepFailed}, stepOf(all[len(all)-1])) {
			all = all[:len(all)-1]
		}
		if all[len(all)-1].Id != one.Id {
			return refuse(contracts.ErrorCodeOutOfDate, newerMapText)
		}
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		answers := []contracts.AnsweredQuestion{}
		for _, a := range body.Answers[:min(len(body.Answers), mapQuestions)] {
			a.Question, a.Answer = cut(strings.TrimSpace(a.Question), 500), cut(strings.TrimSpace(a.Answer), 1000)
			if a.Question != "" && a.Answer != "" {
				answers = append(answers, a)
			}
		}
		app.Map = &contracts.AppMap{Parts: one.Map.Parts, Areas: one.Map.Areas, Answers: answers, PersonId: person.Id, At: st.Now().UTC()}
		learnMenu(&app, one.Map.Screens)
		if err := st.save(&app); err != nil {
			return err
		}
		now, err = st.codeReading(appID)
		return err
	})
	return now, err
}

// mapExtract is the map as every agent reads it, the answers of the person first.
func mapExtract(app contracts.App) []contracts.KnowledgeExtract {
	if app.Map == nil {
		return []contracts.KnowledgeExtract{}
	}
	var b strings.Builder
	for _, a := range app.Map.Answers {
		b.WriteString("- " + a.Question + " " + a.Answer + "\n")
	}
	list := func(title string, all []contracts.MapPart) {
		if len(all) == 0 {
			return
		}
		b.WriteString("\n" + title + ":\n")
		for _, p := range all {
			b.WriteString("- " + p.Name)
			if p.Place != nil {
				b.WriteString(" (" + *p.Place + ")")
			}
			b.WriteString(": " + p.About + "\n")
		}
	}
	list("Areas", app.Map.Areas)
	list("Parts", app.Map.Parts)
	return []contracts.KnowledgeExtract{{Title: mapTitle, Source: mapSource, Text: short(strings.TrimSpace(b.String()), mostMapSigns)}}
}
