package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// maySeeCosts says whether a person may see amounts of money.
func maySeeCosts(person contracts.Person, access contracts.AccessDefaults) bool {
	for _, f := range access.Features {
		if f.Key != contracts.FeatureCosts {
			continue
		}
		g := f.Default
		levels := map[contracts.Role]contracts.Level{
			contracts.RoleAdmin: g.Admin, contracts.RoleLead: g.Lead, contracts.RoleProduct: g.Product,
			contracts.RoleDesign: g.Design, contracts.RoleDeveloper: g.Developer, contracts.RoleQa: g.Qa,
		}
		// The owner may always do everything.
		return slices.ContainsFunc(person.Roles, func(r contracts.Role) bool {
			return r == contracts.RoleOwner || levels[r] == contracts.LevelView || levels[r] == contracts.LevelEdit
		})
	}
	return false
}

// blind is the answer to a person who may not see costs. Every answer goes
// through reply, which takes the money out of it.
type blind struct{ http.ResponseWriter }

func (b blind) Unwrap() http.ResponseWriter { return b.ResponseWriter }

// moneyFields are the names under which the answers hold amounts.
var moneyFields = []string{"usd", "countsAs", "cost", "spend", "limit", "range", "ticketBudgetUSD", "ticketUSD", "ideaUSD", "monthUSD"}

// withoutMoney takes all amounts out of an encoded answer.
func withoutMoney(encoded []byte) ([]byte, error) {
	decoder := json.NewDecoder(bytes.NewReader(encoded))
	decoder.UseNumber()
	var value any
	if err := decoder.Decode(&value); err != nil {
		return nil, err
	}
	strip(value)
	return json.Marshal(value)
}

func strip(value any) {
	switch v := value.(type) {
	case []any:
		for _, one := range v {
			strip(one)
		}
	case map[string]any:
		// The facts of a card about money name the amounts in words.
		if v["kind"] == string(contracts.DecisionKindBudget) && v["facts"] != nil {
			v["facts"] = []any{}
		}
		for name, one := range v {
			switch one.(type) {
			case json.Number, map[string]any:
				if slices.Contains(moneyFields, name) {
					delete(v, name)
					continue
				}
			}
			strip(one)
		}
	}
}

func costsHidden() error {
	return &contracts.Refusal{Code: contracts.ErrorCodeNotAllowed, Message: "You may not see what work costs."}
}

func (a *API) costs(w http.ResponseWriter, r *http.Request) {
	if _, hidden := w.(blind); hidden {
		fail(w, costsHidden())
		return
	}
	query := r.URL.Query()
	q := work.CostQuery{
		AppID: query.Get("appId"), IdeaID: query.Get("ideaId"), TicketID: query.Get("ticketId"),
		ReleaseID: query.Get("releaseId"), JobID: query.Get("jobId"), By: contracts.CostGroupBy(query.Get("by")),
	}
	if query.Has("by") && !q.By.Valid() {
		fail(w, invalid("by is not a known way to group costs."))
		return
	}
	for name, into := range map[string]*time.Time{"from": &q.From, "to": &q.To} {
		if !query.Has(name) {
			continue
		}
		at, err := time.Parse(time.RFC3339, query.Get(name))
		if err != nil {
			fail(w, invalid(name+" is a time, such as 2026-03-09T00:00:00Z."))
			return
		}
		*into = at
	}
	found, err := a.work.Costs(q)
	answer(w, http.StatusOK, found, err)
}

func (a *API) estimate(w http.ResponseWriter, r *http.Request) {
	if _, hidden := w.(blind); hidden {
		fail(w, costsHidden())
		return
	}
	kind, id := contracts.ItemKind(r.URL.Query().Get("itemKind")), r.URL.Query().Get("itemId")
	if !kind.Valid() || id == "" {
		fail(w, invalid("Name the item with itemKind and itemId."))
		return
	}
	found, err := a.work.Estimate(r.Context(), person(r), kind, id)
	answer(w, http.StatusOK, found, err)
}

// priced fills in what an idea or a ticket has cost.
func (a *API) priced(value any) error {
	switch v := value.(type) {
	case *contracts.Idea:
		return a.work.Spent([]*contracts.Idea{v}, nil)
	case *contracts.Ticket:
		return a.work.Spent(nil, []*contracts.Ticket{v})
	case []contracts.Idea:
		all := make([]*contracts.Idea, len(v))
		for i := range v {
			all[i] = &v[i]
		}
		return a.work.Spent(all, nil)
	case []contracts.Ticket:
		all := make([]*contracts.Ticket, len(v))
		for i := range v {
			all[i] = &v[i]
		}
		return a.work.Spent(nil, all)
	}
	return nil
}

func oneItem[T any](a *API) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		object, err := store.Get[T](a.work.Store, r.PathValue("id"))
		if err == nil {
			err = a.priced(&object)
		}
		answer(w, http.StatusOK, object, err)
	}
}

func allItems[T any](a *API) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		list, err := store.List[T](a.work.Store, store.Of{})
		if err == nil {
			err = a.priced(list)
		}
		answer(w, http.StatusOK, list, err)
	}
}

// pricedChange fills in the cost of what a change answers with.
func pricedChange[B, A any](a *API, do func(context.Context, contracts.Person, string, B) (A, error)) func(context.Context,
	contracts.Person, string, B) (A, error) {
	return func(ctx context.Context, person contracts.Person, id string, body B) (A, error) {
		result, err := do(ctx, person, id, body)
		if err == nil {
			err = a.priced(&result)
		}
		return result, err
	}
}
