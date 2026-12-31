package api

import (
	"net/http"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// me says who asks and what they may do, so that the app can hide the rest.
func (a *API) me(w http.ResponseWriter, r *http.Request) { a.meOf(w, asker(r)) }

func (a *API) meOf(w http.ResponseWriter, who access.Asker) {
	// What the runner said of its tools is long, and no page needs it here.
	who.Person.Tools = nil
	me := contracts.Me{Person: who.Person, Alone: who.Alone, Access: who.Rules.Table()}
	all, err := store.List[contracts.Organisation](a.work.Store, store.Of{})
	if err == nil && len(all) > 0 {
		me.Organisation = &struct {
			Id        string                `json:"id"`
			Money     *contracts.ShownMoney `json:"money,omitempty"`
			MovedTo   *string               `json:"movedTo,omitempty"`
			Name      string                `json:"name"`
			ShortName string                `json:"shortName"`
		}{Id: all[0].Id, Money: a.work.ShownMoney(all[0]), Name: all[0].Name, ShortName: all[0].ShortName}
		if to := a.transfer.MovedTo(); to != "" {
			me.Organisation.MovedTo = &to
		}
	}
	answer(w, http.StatusOK, me, err)
}

func (a *API) inbox(w http.ResponseWriter, r *http.Request) {
	inbox, err := a.work.Inbox(asker(r))
	answer(w, http.StatusOK, inbox, err)
}

func (a *API) usage(w http.ResponseWriter, r *http.Request) {
	panel, err := a.work.UsagePanel(person(r), r.URL.Query().Get("appId"))
	answer(w, http.StatusOK, panel, err)
}

func (a *API) counts(w http.ResponseWriter, r *http.Request) {
	counts, err := a.work.Counts(person(r))
	answer(w, http.StatusOK, counts, err)
}

func (a *API) lastVisit(w http.ResponseWriter, r *http.Request) {
	from, err := time.Parse(time.RFC3339, r.URL.Query().Get("from"))
	if err != nil {
		fail(w, invalid("from is a time, such as 2026-03-09T00:00:00Z."))
		return
	}
	since, err := a.work.SinceLastVisit(asker(r), from)
	answer(w, http.StatusOK, since, err)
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
	if err != nil {
		answer(w, http.StatusOK, all, err)
		return
	}
	short, err := a.short(all...)
	answer(w, http.StatusOK, short, err)
}

// short is what everybody may know of apps: names, and no places.
func (a *API) short(all ...contracts.App) ([]contracts.AppShort, error) {
	repositories, err := store.List[contracts.Repository](a.work.Store, store.Of{})
	short := make([]contracts.AppShort, len(all))
	for i, app := range all {
		short[i] = contracts.AppShort{Id: app.Id, Name: app.Name, Key: app.Key, Strategy: app.Strategy, Archived: app.Archived, Revision: app.Revision, DecisionRules: app.DecisionRules, Repositories: []struct {
			Id   string `json:"id"`
			Name string `json:"name"`
		}{}}
		for _, r := range repositories {
			if r.AppId == app.Id {
				short[i].Repositories = append(short[i].Repositories, struct {
					Id   string `json:"id"`
					Name string `json:"name"`
				}{r.Id, r.Name})
			}
		}
	}
	return short, err
}

// everyOne is for lists whose feature was asked for and that hide nothing more.
func everyOne[T any](access.Asker, T) error { return nil }

func mayAddTicket(who access.Asker, body contracts.TicketNew) error {
	if body.ReleaseId != nil {
		if err := who.Need(contracts.FeatureReleases, contracts.LevelEdit, false); err != nil {
			return err
		}
	}
	if body.IdeaId == nil {
		return nil
	}
	return who.See(contracts.ObjectKindIdea, *body.IdeaId)
}

// mayGiveIdea: whoever only reads ideas cannot be given one. Their own stay theirs.
func mayGiveIdea(who access.Asker, body contracts.IdeaChange) error {
	if body.OwnerId == nil {
		return nil
	}
	return who.MayOwn(contracts.FeatureIdeas, *body.OwnerId)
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
	see := who.Change
	if body.ItemKind == contracts.ItemKindIdea {
		see = who.See
	}
	if err := see(contracts.ObjectKind(body.ItemKind), body.ItemId); err != nil {
		return err
	}
	return who.Need(contracts.FeatureStart, contracts.LevelOn, false)
}

func mayStartIdea(who access.Asker, id string) error {
	return mayStart(who, contracts.StartCommand{ItemKind: contracts.ItemKindIdea, ItemId: id})
}

func mayTakeBack(who access.Asker, body contracts.TakeBackCommand) error {
	switch {
	case body.TicketId != nil && body.DecisionId == nil && body.CheckId == nil:
		return who.Change(contracts.ObjectKindTicket, *body.TicketId)
	case body.DecisionId != nil && body.TicketId == nil && body.CheckId == nil:
		return who.See(contracts.ObjectKindDecision, *body.DecisionId)
	case body.CheckId != nil && body.TicketId == nil && body.DecisionId == nil:
		// The service asks who may.
		return who.See(contracts.ObjectKindCheck, *body.CheckId)
	case body.RemarkId != nil && body.TicketId == nil && body.DecisionId == nil && body.CheckId == nil:
		// The service lets only the person who said it.
		return who.Change(contracts.ObjectKindTicket, work.RemarkTicket(*body.RemarkId))
	}
	// Refused as wrong right after this: exactly one is named.
	return nil
}
