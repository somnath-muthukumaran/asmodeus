package work

import (
	"context"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	askFirstText = "Nobody has said yes yet to the first work in this app."
	noReadyText  = "No coding tool is ready. Check them in Setup first."
	readerText   = "Another tool than you saw would read the hardest work. Look again at what will work."
	yesFirstText = "Say yes first to what will work in this app."
	changedText  = "A coding tool that you chose is not ready any more. Look again at what will work."
)

var allSizes = []contracts.ModelSize{contracts.ModelSizeSmall, contracts.ModelSizeStandard, contracts.ModelSizeStrong}

func (s *step) asksFirst(it item) (bool, error) {
	id, err := it.appID(s)
	if err != nil {
		return false, err
	}
	app, err := store.Get[contracts.App](s, id)
	return isTrue(app.AskBeforeWork), err
}

// FirstWork says which tool and model will work in an app, and what it may
// cost. Chosen are the models that somebody only looks at.
func (s *Service) FirstWork(person contracts.Person, appID string, chosen contracts.ModelChoices) (contracts.FirstWork, error) {
	// A step, so that all of it is read at one moment. Nothing is written.
	return (&step{Tx: onlyReads{s.Store}, Service: s, person: person}).firstWork(appID, chosen)
}

// toolModels are the ready tools with every model that they have.
func toolModels(here []contracts.ToolHere) []contracts.ToolModels {
	all := []contracts.ToolModels{}
	for _, t := range here {
		one := contracts.ToolModels{Provider: t.Tool, Models: []string{}}
		if t.Listed != nil {
			one.Models = *t.Listed
		} else if m := t.Models; m != nil {
			for _, model := range []string{text(m.Small), text(m.Standard), text(m.Strong)} {
				if model != "" && !slices.Contains(one.Models, model) {
					one.Models = append(one.Models, model)
				}
			}
		}
		all = append(all, one)
	}
	return all
}

// withReaders adds which other tool reads the hardest work of each.
func (l *ledger) withReaders(all []contracts.ToolModels) []contracts.ToolModels {
	for i := range all {
		if reader, ok := l.s.agents.Reader(all[i].Provider, toolsOf(l.allowed())); ok {
			all[i].Reader = &contracts.WorkOfSize{Size: contracts.ModelSizeStrong, Provider: reader.Provider, Model: reader.Model,
				PriceKnown: l.named(reader.Provider, reader.Model).Price != nil}
		}
	}
	return all
}

func (s *step) firstWork(appID string, chosen contracts.ModelChoices) (contracts.FirstWork, error) {
	first := contracts.FirstWork{Work: []contracts.WorkOfSize{}}
	app, err := store.Get[contracts.App](s, appID)
	if err != nil {
		return first, err
	}
	l, err := s.ledger()
	if err != nil {
		return first, err
	}
	return s.firstWorkIn(l, app, chosen)
}

func (s *step) firstWorkIn(l *ledger, app contracts.App, chosen contracts.ModelChoices) (contracts.FirstWork, error) {
	first := contracts.FirstWork{Work: []contracts.WorkOfSize{}}
	if chosen != (contracts.ModelChoices{}) {
		app.Models = &chosen
	}
	l.apps[app.Id] = app
	first.Needed = isTrue(app.AskBeforeWork)
	first.Tools = l.withReaders(toolModels(l.allowed()))
	if len(first.Tools) == 0 {
		waits := noReadyText
		first.Waits = &waits
		return first, nil
	}
	for _, size := range allSizes {
		model, err := l.model(app.Id, size)
		if err != nil {
			return first, err
		}
		if model == nil {
			continue
		}
		known := model.Price != nil
		if !known {
			notKnown := true
			first.PriceNotKnown = &notKnown
		}
		first.Work = append(first.Work, contracts.WorkOfSize{Size: size, Provider: model.Provider, Model: model.Name, PriceKnown: known})
	}
	path := contracts.TicketPathQuickFix
	var err error
	first.QuickFix, err = s.priceOf(l, app, contracts.Ticket{Kind: contracts.TicketKindSmallChange, Path: &path})
	return first, err
}

// priceOf is what a ticket in one repository of the app will probably cost.
func (s *step) priceOf(l *ledger, app contracts.App, ticket contracts.Ticket) (*contracts.PriceRange, error) {
	price, _, err := s.priceAndUnknown(l, app, ticket)
	return price, err
}

// priceAndUnknown also says that a model has no known price.
func (s *step) priceAndUnknown(l *ledger, app contracts.App, ticket contracts.Ticket) (*contracts.PriceRange, bool, error) {
	key, strategy, err := s.strategyNamed(app.Strategy)
	if err != nil {
		return nil, false, err
	}
	if isBase(app, ticket.Id) {
		strategy = forBase(strategy)
	}
	ticket.AppId, ticket.Repositories = app.Id, []contracts.TicketRepository{{}}
	w := ticketWork{item: item{kind: contracts.ItemKindTicket, ticket: &ticket}, key: key, strategy: strategy,
		rules: contracts.RulesFor(strategy, ticket, "", true)}
	toCome, err := s.toCome(w, ticketStages)
	if err != nil {
		return nil, false, err
	}
	var low, high []float64
	unknown := false
	for _, next := range toCome {
		e, err := l.expected(app.Id, next.stage, next.size)
		if err != nil {
			return nil, false, err
		}
		low, high, unknown = append(low, e.Low), append(high, e.High), unknown || e.noPrice != ""
	}
	return &contracts.PriceRange{Low: costs.Add(low...), High: costs.Add(high...)}, unknown, nil
}

// AgreeFirstWork lets the agents begin in an app, with what the person saw.
func (s *Service) AgreeFirstWork(ctx context.Context, person contracts.Person, appID string,
	body contracts.AgreeFirstWork) (first contracts.FirstWork, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if isTrue(app.AskBeforeWork) {
			l, err := st.ledger()
			if err != nil {
				return err
			}
			if err := s.checkChoices(body, l.withReaders(toolModels(l.allowed()))); err != nil {
				return err
			}
			app.Models, app.AskBeforeWork = &body.Models, nil
			if err := st.save(&app); err != nil {
				return err
			}
		}
		first, err = st.firstWork(appID, contracts.ModelChoices{})
		return err
	})
	return first, err
}

func (s *Service) checkChoices(body contracts.AgreeFirstWork, ready []contracts.ToolModels) error {
	choices := []*contracts.ModelChoice{body.Models.Small, body.Models.Standard, body.Models.Strong}
	if slices.Contains(choices, nil) {
		return invalid("Choose a model for each size.")
	}
	for _, choice := range choices {
		if !slices.Contains(s.toolKeys(), choice.Provider) {
			return invalid("This coding tool is not known.")
		}
		i := slices.IndexFunc(ready, func(t contracts.ToolModels) bool { return t.Provider == choice.Provider })
		if i < 0 {
			return refuse(contracts.ErrorCodeOutOfDate, changedText)
		}
		if !slices.Contains(ready[i].Models, choice.Model) {
			return invalid("This tool does not have this model.")
		}
	}
	i := slices.IndexFunc(ready, func(t contracts.ToolModels) bool { return t.Provider == body.Models.Strong.Provider })
	var seen contracts.ModelChoice
	if body.Reader != nil {
		seen = *body.Reader
	}
	var reads contracts.ModelChoice
	if reader := ready[i].Reader; reader != nil {
		reads = contracts.ModelChoice{Provider: reader.Provider, Model: reader.Model}
	}
	if seen != reads {
		return refuse(contracts.ErrorCodeOutOfDate, readerText)
	}
	return nil
}
