package api

import (
	"net/http"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// me says who asks and what they may do, so that the app can hide the rest.
func (a *API) me(w http.ResponseWriter, r *http.Request) {
	who := asker(r)
	// What the runner said of its tools is long, and no page needs it here.
	who.Person.Tools = nil
	reply(w, http.StatusOK, contracts.Me{Person: who.Person, Alone: who.Alone, Access: who.Rules.Table()})
}

func (a *API) counts(w http.ResponseWriter, r *http.Request) {
	counts, err := a.work.Counts(person(r))
	answer(w, http.StatusOK, counts, err)
}

func (a *API) people(w http.ResponseWriter, _ *http.Request) {
	all, err := store.List[contracts.Person](a.work.Store, store.Of{})
	short := make([]contracts.PersonShort, len(all))
	for i, p := range all {
		short[i] = contracts.PersonShort{Id: p.Id, Name: p.Name, Roles: p.Roles, Status: contracts.PersonShortStatus(p.Status)}
	}
	answer(w, http.StatusOK, short, err)
}

func (a *API) apps(w http.ResponseWriter, _ *http.Request) {
	all, err := store.List[contracts.App](a.work.Store, store.Of{})
	short := make([]contracts.AppShort, len(all))
	for i, app := range all {
		short[i] = contracts.AppShort{Id: app.Id, Name: app.Name, Key: app.Key, Archived: app.Archived}
	}
	answer(w, http.StatusOK, short, err)
}

// everyOne is for lists whose feature was asked for and that hide nothing more.
func everyOne[T any](access.Asker, T) error { return nil }

func mayAddTicket(who access.Asker, body contracts.TicketNew) error {
	if body.IdeaId == nil {
		return nil
	}
	return who.See(contracts.ObjectKindIdea, *body.IdeaId)
}

// mayMoveTicket: moving a ticket to a release belongs to the releases, also for
// the owner of the ticket.
func mayMoveTicket(who access.Asker, body contracts.TicketChange) error {
	if body.ReleaseId == nil {
		return nil
	}
	return who.Need(contracts.FeatureReleases, contracts.LevelEdit, false)
}

func mayStart(who access.Asker, body contracts.StartCommand) error {
	if body.ItemKind != contracts.ItemKindIdea {
		return who.Change(contracts.ObjectKind(body.ItemKind), body.ItemId)
	}
	if err := who.See(contracts.ObjectKindIdea, body.ItemId); err != nil {
		return err
	}
	return who.Need(contracts.FeatureStart, contracts.LevelOn, false)
}

func mayTakeBack(who access.Asker, body contracts.TakeBackCommand) error {
	switch {
	case (body.TicketId == nil) == (body.DecisionId == nil):
		// Refused as wrong right after this: exactly one is named.
		return nil
	case body.TicketId != nil:
		return who.Change(contracts.ObjectKindTicket, *body.TicketId)
	}
	return who.See(contracts.ObjectKindDecision, *body.DecisionId)
}
