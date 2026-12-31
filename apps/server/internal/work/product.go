package work

import (
	"context"
	"errors"
	"slices"
	"strings"
	"unicode"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	suggestedText   = "Here is how I would build it. Nothing is made until you say so."
	notNewestText   = "There is a newer message about this product. Look at the last suggestion."
	baseWaitsText   = "It begins when the base of the app is there, with {number}."
	baseGoneText    = "The base of the app was stopped with {number}. Start that ticket again first."
	baseTitle       = "Build the base"
	noRecipeText    = "The base of a product needs a way to start it, and tests that pass."
	noFolderText    = "Name the whole folder, such as ~/code/shop."
	baseCheckText   = "It opens or runs, and its tests pass."
	mostNeeds       = 20
	folderStaysText = "The folder was made and stays. You can connect it as code that you have."
	suggestedSigns  = 1000
)

// agreedProduct is what a person said yes to, until its folder is made.
type agreedProduct struct {
	body       contracts.BeginProduct
	make       contracts.ProductToMake
	suggestion contracts.ProductSuggestion
	// wanted is what the person wrote about it.
	wanted string
}

// isBase says whether a ticket builds what a new product stands on.
func isBase(app contracts.App, ticketID string) bool {
	return app.Base != nil && ticketID != "" && text(app.Base.TicketId) == ticketID
}

// forBase is the strategy for that ticket. Everything else is built on it, so it
// goes into main, also where other work stays out.
func forBase(strategy contracts.Strategy) contracts.Strategy {
	strategy.Lands = contracts.LandsMain
	if strategy.Stages.Release == contracts.StageDepthOff {
		strategy.Stages.Release = contracts.StageDepthLight
	}
	return strategy
}

// waitsForBase says why a ticket cannot be worked on yet, if the app has nothing
// in main that it could stand on.
func (s *step) waitsForBase(app contracts.App, it item) (string, error) {
	if it.ticket == nil || app.Base == nil || app.Base.TicketId == nil || isBase(app, it.ticket.Id) {
		return "", nil
	}
	base, err := store.Get[contracts.Ticket](s, *app.Base.TicketId)
	if err != nil || inMain(base) {
		return "", err
	}
	words := baseWaitsText
	if base.State == contracts.TicketStateCancelled {
		words = baseGoneText
	}
	return strings.Replace(words, "{number}", base.Number, 1), nil
}

// checkBase refuses a base that nobody could start or test.
func checkBase(cmd contracts.HandInCommand) error {
	if cmd.TestRuns != nil {
		for _, run := range *cmd.TestRuns {
			if run.Outcome == contracts.CheckOutcomeFailed || run.Outcome == contracts.CheckOutcomePassed && startsAndTests(run.Recipe) {
				return nil
			}
		}
	}
	return invalid(noRecipeText)
}

func startsAndTests(run *contracts.FoundRun) bool {
	return run != nil && run.Kind != contracts.RunKindTestsOnly && text(run.Start) != "" && text(run.Test) != ""
}

// withoutBaseRules leaves out a text that the Builder of a base proposes for
// AGENTS.md. Code writes that file, so nobody has to say yes to another one, and
// a reviewer does not compare the two.
func (s *step) withoutBaseRules(run contracts.StageRun, cmd *contracts.HandInCommand) error {
	if run.ItemKind != contracts.ItemKindTicket || cmd.RuleChanges == nil {
		return nil
	}
	ticket, err := store.Get[contracts.Ticket](s, run.ItemId)
	if err != nil {
		return err
	}
	app, err := store.Get[contracts.App](s, ticket.AppId)
	if err != nil || !isBase(app, ticket.Id) {
		return err
	}
	left := slices.DeleteFunc(slices.Clone(*cmd.RuleChanges), func(c contracts.RuleChange) bool { return c.Path == "AGENTS.md" })
	cmd.RuleChanges = &left
	if len(left) == 0 {
		cmd.RuleChanges = nil
	}
	return nil
}

// keepBaseRecipe keeps how the base starts and is tested, as the runner found it
// out on the code that passed. From then on the app has it as any other.
func (s *step) keepBaseRecipe(run contracts.StageRun, cmd contracts.HandInCommand) error {
	if run.ItemKind != contracts.ItemKindTicket || run.Stage != contracts.StageKeyBuild || cmd.TestRuns == nil {
		return nil
	}
	ticket, err := store.Get[contracts.Ticket](s, run.ItemId)
	if err != nil {
		return err
	}
	app, err := store.Get[contracts.App](s, ticket.AppId)
	if err != nil || !isBase(app, ticket.Id) {
		return err
	}
	for _, tested := range *cmd.TestRuns {
		if tested.Outcome != contracts.CheckOutcomePassed || !startsAndTests(tested.Recipe) {
			continue
		}
		repository, err := store.Get[contracts.Repository](s, tested.RepositoryId)
		if err != nil {
			return err
		}
		found := cutRun(*tested.Recipe)
		if repository.AppId != app.Id {
			return invalid("This repository belongs to another app.")
		}
		if err := checkRun(repository.Name, found); err != nil {
			return err
		}
		if tested.Languages != nil {
			repository.Languages = cutAll(*tested.Languages, mostNeeds, 80)
		}
		runsAs(&repository, found)
		app.RunRecipe = &contracts.RunRecipe{Parts: []contracts.RunPart{partOf(repository.Id, found)}}
		if err := s.save(&repository); err != nil {
			return err
		}
		return s.save(&app)
	}
	return nil
}

// takeSuggestion writes what the Planner suggests, or asks.
func (s *step) takeSuggestion(in *contracts.Chat, one *contracts.Message, body contracts.MessageAnswer) error {
	reply := contracts.Message{}
	switch {
	case body.Suggestion != nil:
		found, ok := checkSuggestion(*body.Suggestion)
		if !ok {
			return s.setStep(one, contracts.MessageStepFailed, noSenseText)
		}
		reply.Text, reply.Suggestion = suggestedText, &found
	case body.Text != nil:
		words, err := written(*body.Text)
		if err != nil {
			return err
		}
		reply.Text = words
	}
	if reply.Text == "" {
		return s.setStep(one, contracts.MessageStepFailed, noSenseText)
	}
	if err := s.reply(in, *one, reply); err != nil {
		return err
	}
	return s.setStep(one, contracts.MessageStepDone, "")
}

func checkSuggestion(one contracts.ProductSuggestion) (contracts.ProductSuggestion, bool) {
	for value, signs := range map[*string]int{&one.Name: 80, &one.Understood: suggestedSigns, &one.Technology: 200, &one.Why: 500} {
		if *value = cover(short(*value, signs)); *value == "" {
			return one, false
		}
	}
	one.Cannot = cutOptional(one.Cannot, 500)
	one.Needs = cutAll(one.Needs, mostNeeds, 80)
	missing := []contracts.MissingTool{}
	for _, tool := range one.Missing[:min(len(one.Missing), mostNeeds)] {
		missing = append(missing, contracts.MissingTool{Name: cut(tool.Name, 80), Command: cutOptional(tool.Command, 200)})
	}
	one.Missing = missing
	return one, one.Kind.Valid()
}

// NewProductWork says which tool and model will work on a new product, and what
// the ticket that builds its base will probably cost. There is no app yet.
func (s *Service) NewProductWork(person contracts.Person, strategy string, chosen contracts.ModelChoices) (contracts.FirstWork, error) {
	st := &step{Tx: onlyReads{s.Store}, Service: s, person: person}
	if _, ok := s.defaults.Strategies.Strategies[strategy]; !ok {
		return contracts.FirstWork{}, invalid(noStrategyText)
	}
	l, err := st.ledger()
	if err != nil {
		return contracts.FirstWork{}, err
	}
	yes, id := true, "base"
	app := contracts.App{Strategy: strategy, AskBeforeWork: &yes, Base: &contracts.AppBase{TicketId: &id}}
	first, err := st.firstWorkIn(l, app, chosen)
	if err != nil || first.Waits != nil {
		return first, err
	}
	if chosen != (contracts.ModelChoices{}) {
		app.Models = &chosen
	}
	ticket := baseTicket()
	ticket.Id = id
	first.BasePrice, err = st.priceOf(l, app, ticket)
	return first, err
}

func baseTicket() contracts.Ticket {
	path, size := contracts.TicketPathQuickFix, contracts.ModelSizeStandard
	return contracts.Ticket{Title: baseTitle, Kind: contracts.TicketKindFeature, Path: &path, Size: &size}
}

// BeginProduct takes the yes to a suggestion. The runner of the person makes the
// folder first, so that no app is there without its code.
func (s *Service) BeginProduct(ctx context.Context, person contracts.Person, body contracts.BeginProduct) (contracts.Connection, error) {
	var none contracts.Connection
	place := strings.TrimSpace(body.Place)
	if !strings.HasPrefix(place, "/") && !strings.HasPrefix(place, "~/") || len([]rune(place)) > suggestedSigns ||
		strings.ContainsFunc(place, unicode.IsControl) {
		return none, invalid(noFolderText)
	}
	st := &step{Tx: onlyReads{s.Store}, Service: s, person: person}
	suggested, err := store.Get[contracts.Message](st, body.MessageId)
	if err != nil {
		return none, err
	}
	in, err := chat(st, suggested.ChatId)
	if err != nil {
		return none, err
	}
	if in.PersonId != person.Id {
		return none, store.ErrNotFound
	}
	if suggested.Suggestion == nil {
		return none, invalid("This message suggests no product.")
	}
	if text(suggested.Suggestion.Cannot) != "" {
		return none, refuse(contracts.ErrorCodeWrongStep, *suggested.Suggestion.Cannot)
	}
	all, err := messagesOf(st, in.Id)
	if err != nil {
		return none, err
	}
	if all[len(all)-1].Id != suggested.Id {
		return none, refuse(contracts.ErrorCodeOutOfDate, notNewestText)
	}
	if _, err := st.checkNewApp(contracts.NewApp{Name: body.Name, Key: body.Key, Strategy: body.Strategy}); err != nil {
		return none, err
	}
	l, err := st.ledger()
	if err != nil {
		return none, err
	}
	if err := s.checkChoices(contracts.AgreeFirstWork{Models: body.Models, Reader: body.Reader},
		l.withReaders(toolModels(l.person.Tools))); err != nil {
		return none, err
	}
	var wanted []string
	for _, m := range all {
		if m.PersonId != nil && m.Text != "" {
			wanted = append(wanted, m.Text)
		}
	}
	one := *suggested.Suggestion
	product := &agreedProduct{body: body, suggestion: one, wanted: strings.Join(wanted, "\n\n"),
		make: contracts.ProductToMake{Name: strings.Join(strings.Fields(body.Name), " "), About: one.Understood, Starter: one.Starter, Needs: one.Needs}}
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.connections[person.Id]; c != nil && c.do == contracts.ConnectionWorkDoMakeProduct && c.AppId == nil &&
		c.at(s.Now()).State == contracts.ConnectionStateChanging {
		return none, refuse(contracts.ErrorCodeWrongStep, "Another product is being made. Wait until it is there.")
	}
	s.forget(person.Id)
	c := &connection{Connection: contracts.Connection{Id: newToken(), From: cover(place),
		Repositories: []contracts.FoundRepository{}}, from: place, product: product}
	s.ask(c, contracts.ConnectionWorkDoMakeProduct, contracts.ConnectionStateChanging, []contracts.FoundRepository{})
	s.connections[person.Id] = c
	return c.Connection, nil
}

// productMade makes the app of a new product as soon as its folder is there, and
// lets its first idea and its base begin. It says whether the report was about one.
func (s *Service) productMade(ctx context.Context, person contracts.Person, id string, found []contracts.FoundRepository) (bool, contracts.Connection, error) {
	s.mu.Lock()
	c, err := s.connectionOf(person.Id, id)
	if err != nil || c.product == nil || c.do != contracts.ConnectionWorkDoMakeProduct || c.pending || c.AppId != nil {
		s.mu.Unlock()
		return false, contracts.Connection{}, nil
	}
	product := *c.product
	s.mu.Unlock()
	var app contracts.App
	err = s.do(ctx, person, contracts.EventCommandCreate, func(st *step) error {
		made := ""
		if err := st.kept(appMadeKey(person.Id, id), &made); err != nil {
			return err
		}
		if made != "" {
			app, err = store.Get[contracts.App](st, made)
			return err
		}
		if app, err = st.makeProduct(product, found); err != nil {
			return err
		}
		return st.keep(appMadeKey(person.Id, id), app.Id)
	})
	s.mu.Lock()
	defer s.mu.Unlock()
	c, gone := s.connectionOf(person.Id, id)
	if err != nil {
		var refused *contracts.Refusal
		if gone == nil && errors.As(err, &refused) {
			// The folder is there. The person can connect it like any other.
			reason := refused.Error() + " " + folderStaysText
			c.State, c.Reason = contracts.ConnectionStateFailed, &reason
		}
		return true, contracts.Connection{}, err
	}
	if gone != nil {
		return true, contracts.Connection{Id: id, Repositories: found, State: contracts.ConnectionStateFound, AppId: &app.Id}, nil
	}
	c.Repositories, c.State, c.Reason, c.AppId, c.since = found, contracts.ConnectionStateFound, nil, &app.Id, s.Now()
	return true, c.Connection, nil
}

func (s *step) makeProduct(product agreedProduct, found []contracts.FoundRepository) (contracts.App, error) {
	body, suggestion := product.body, product.suggestion
	if len(found) != 1 {
		return contracts.App{}, invalid("A new product has one repository.")
	}
	places, err := takenPlaces(s)
	if err != nil {
		return contracts.App{}, err
	}
	picked, err := chosen(found, []contracts.ChosenRepository{{Key: found[0].Key, Run: found[0].Run}}, places)
	if err != nil {
		return contracts.App{}, err
	}
	app, err := s.newApp(contracts.NewApp{Name: body.Name, Key: body.Key, Strategy: body.Strategy})
	if err != nil {
		return app, err
	}
	// The person saw what will work and what it may cost before the yes.
	app.Models, app.AskBeforeWork = &body.Models, nil
	app.Base = &contracts.AppBase{Technology: suggestion.Technology, Starter: suggestion.Starter}
	ids, err := s.addRepositories(&app, picked, nil, false)
	if err != nil {
		return app, err
	}
	if !suggestion.Starter {
		ticket := baseTicket()
		ticket.AppId, ticket.OwnerId = app.Id, s.person.Id
		if err := s.newTicket(&ticket, ids); err != nil {
			return app, err
		}
		if _, err := s.writeDocument(contracts.ItemKindTicket, ticket.Id, noteDocument(baseNote(suggestion, picked[0].Name))); err != nil {
			return app, err
		}
		app.Base.TicketId = &ticket.Id
		if err := s.save(&app); err != nil {
			return app, err
		}
		if _, err := s.begin(item{kind: contracts.ItemKindTicket, ticket: &ticket}); err != nil {
			return app, err
		}
	}
	idea, err := s.makeWish(app.Id, contracts.Message{Text: product.wanted},
		contracts.Wish{Kind: contracts.WishKindIdea, Understood: suggestion.Understood}, "", nil)
	if err != nil {
		return app, err
	}
	_, err = s.begin(idea)
	return app, err
}

// baseNote is what the Builder of a base gets to read.
func baseNote(one contracts.ProductSuggestion, repository string) contracts.NoteText {
	starts := "It is a program in the terminal. It starts without a question and without a network, and with --help it says what it can do and ends without an error."
	if one.Kind == contracts.RunKindOpens {
		starts = "It opens at an address on this computer. It takes its port from the setting PORT, and its first page or answer says what it is."
	}
	return contracts.NoteText{
		Text: "Build the base of a new product with " + one.Technology + ". No feature yet: only what every later change stands on.\n\n" +
			"What the product is, only to know where it goes: " + one.Understood + "\n\n" + starts + "\n\n" +
			"Use the usual folders, files and commands of this technology, so that it can be seen from the files how to install, start and test it. " +
			"Add a few real tests of what is there, and one that goes through it as a person would. " +
			"Say in README.md how to install, start and test it. Add an ignore file for Git. Take as few packages as possible, and keep the file with their exact versions. " +
			"Leave out AGENTS.md, and propose no text for it: the app writes it from what the files say.",
		Where:      "In the repository " + repository + ", which is new and nearly empty.",
		HowToCheck: baseCheckText,
	}
}
