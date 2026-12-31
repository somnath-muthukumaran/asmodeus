package work

import (
	"context"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// foundState is what a check of a tool says about the connection to it.
var foundState = map[contracts.ToolCheckResultFound]contracts.ToolConnectionState{
	contracts.ToolCheckResultFoundWorks:        contracts.ToolConnectionStateConnected,
	contracts.ToolCheckResultFoundNotInstalled: contracts.ToolConnectionStateNotInstalled,
	contracts.ToolCheckResultFoundNeedsSignIn:  contracts.ToolConnectionStateNotConnected,
	contracts.ToolCheckResultFoundFailed:       contracts.ToolConnectionStateNotReady,
}

// connect writes down what was found out about a tool of a person, and says
// whether it is something new.
func connect(person *contracts.Person, tool string, state contracts.ToolConnectionState, now time.Time) bool {
	all := slices.Clone(orNone(person.Connections))
	i := slices.IndexFunc(all, func(c contracts.ToolConnection) bool { return c.Tool == tool })
	if i < 0 {
		all, i = append(all, contracts.ToolConnection{Tool: tool}), len(all)
	}
	before := all[i].State
	if state == contracts.ToolConnectionStateNotConnected &&
		(before == contracts.ToolConnectionStateConnected || before == contracts.ToolConnectionStateExpired) {
		state = contracts.ToolConnectionStateExpired
	}
	if before == state {
		return false
	}
	all[i].State, all[i].Since = state, &now
	person.Connections = &all
	if state == contracts.ToolConnectionStateConnected {
		forget(person, tool)
	}
	return true
}

func forget(person *contracts.Person, tool string) {
	left := slices.DeleteFunc(slices.Clone(orNone(person.SignInReminders)), func(r contracts.SignInReminder) bool { return r.Tool == tool })
	person.SignInReminders = &left
}

// connectionTo is how a person stands with a tool.
func connectionTo(person contracts.Person, tool string) contracts.ToolConnectionState {
	if person.Tools != nil && slices.ContainsFunc(*person.Tools, func(t contracts.ToolHere) bool { return t.Tool == tool && t.Ready }) {
		return contracts.ToolConnectionStateConnected
	}
	for _, c := range orNone(person.Connections) {
		if c.Tool != tool {
			continue
		}
		// It passed once, and their computer no longer gives it work.
		if c.State == contracts.ToolConnectionStateConnected && person.Tools != nil {
			return contracts.ToolConnectionStateNotReady
		}
		return c.State
	}
	return contracts.ToolConnectionStateNotConnected
}

// Providers are the coding tools of the organisation. Which agents use them is
// worked out for the computer of the person who asks.
func (s *Service) Providers(person contracts.Person) (contracts.ProviderList, error) {
	list := contracts.ProviderList{Providers: []contracts.ProviderRow{}, People: []contracts.ProviderPerson{}}
	org, _, err := organisation(s.Store)
	if err != nil {
		return list, err
	}
	list.Rules = rulesOf(org)
	people, err := store.List[contracts.Person](s.Store, store.Of{})
	if err != nil {
		return list, err
	}
	keys := s.toolKeys()
	people = slices.DeleteFunc(people, func(p contracts.Person) bool { return p.Status != contracts.PersonStatusActive })
	for _, p := range people {
		row := contracts.ProviderPerson{Id: p.Id, Name: p.Name, Roles: p.Roles, Tools: []contracts.ToolConnection{}, Reminded: []string{}}
		for _, key := range keys {
			row.Tools = append(row.Tools, contracts.ToolConnection{Tool: key, State: connectionTo(p, key)})
		}
		for _, r := range orNone(p.SignInReminders) {
			row.Reminded = append(row.Reminded, r.Tool)
		}
		list.People = append(list.People, row)
	}

	here := orNone(person.Tools)
	routes := func(rules contracts.ProviderRules) []agents.Route {
		return s.agents.Routes(stillOn(rules, person.Models), toolsOf(allowed(rules, here)))
	}
	now := routes(list.Rules)
	// moves are the agents that use something, and where they go without it.
	moves := func(uses func(contracts.ModelChoice) bool, without func(*contracts.ProviderRules)) []contracts.AgentMove {
		found := []contracts.AgentMove{}
		if !slices.ContainsFunc(now, func(r agents.Route) bool { return uses(r.Model) }) {
			return found
		}
		rules := list.Rules
		without(&rules)
		after := routes(rules)
		for i, r := range now {
			if !uses(r.Model) {
				continue
			}
			move := contracts.AgentMove{Agent: r.Agent}
			if after[i].Model.Provider != "" {
				move.GoesTo = &after[i].Model
			}
			if !slices.ContainsFunc(found, func(m contracts.AgentMove) bool {
				return m.Agent == move.Agent && (m.GoesTo == nil) == (move.GoesTo == nil) && (m.GoesTo == nil || *m.GoesTo == *move.GoesTo)
			}) {
				found = append(found, move)
			}
		}
		return found
	}

	for _, key := range inOrder(list.Rules, keys) {
		row := contracts.ProviderRow{Key: key, Off: slices.Contains(list.Rules.ProvidersOff, key), Models: []contracts.ProviderModelRow{}}
		for _, p := range list.People {
			if slices.Contains(p.Tools, contracts.ToolConnection{Tool: key, State: contracts.ToolConnectionStateConnected}) {
				row.Connected++
			}
		}
		row.Moves = moves(func(m contracts.ModelChoice) bool { return m.Provider == key },
			func(r *contracts.ProviderRules) { r.ProvidersOff = append(slices.Clone(r.ProvidersOff), key) })
		for _, model := range modelsOf(people, list.Rules, key) {
			one := contracts.ModelChoice{Provider: key, Model: model}
			line := contracts.ProviderModelRow{Model: model, Off: slices.Contains(list.Rules.ModelsOff, one), Sizes: sizesOf(here, one)}
			line.Moves = moves(func(m contracts.ModelChoice) bool { return m == one },
				func(r *contracts.ProviderRules) { r.ModelsOff = append(slices.Clone(r.ModelsOff), one) })
			row.Models = append(row.Models, line)
		}
		list.Providers = append(list.Providers, row)
	}
	return list, nil
}

// inOrder are all tools, as the organisation orders them.
func inOrder(rules contracts.ProviderRules, keys []string) []string {
	all := slices.DeleteFunc(slices.Clone(rules.Order), func(key string) bool { return !slices.Contains(keys, key) })
	for _, key := range keys {
		if !slices.Contains(all, key) {
			all = append(all, key)
		}
	}
	return all
}

// modelsOf are the models that the computers of the people named for a tool, and
// those that are turned off. What does the work of a size comes first.
func modelsOf(people []contracts.Person, rules contracts.ProviderRules, tool string) []string {
	models, listed := []string{}, []string{}
	for _, p := range people {
		for _, t := range orNone(p.Tools) {
			if t.Tool != tool {
				continue
			}
			if t.Models != nil {
				models = append(models, text(t.Models.Strong), text(t.Models.Standard), text(t.Models.Small))
			}
			listed = append(listed, orNone(t.Listed)...)
		}
	}
	for _, off := range rules.ModelsOff {
		if off.Provider == tool {
			listed = append(listed, off.Model)
		}
	}
	all, seen := []string{}, map[string]bool{"": true}
	for _, model := range slices.Concat(models, listed) {
		if !seen[model] {
			seen[model] = true
			all = append(all, model)
		}
	}
	return all
}

// sizesOf are the sizes of work that a tool uses a model for.
func sizesOf(here []contracts.ToolHere, one contracts.ModelChoice) []contracts.ModelSize {
	found := []contracts.ModelSize{}
	for _, t := range here {
		if t.Tool != one.Provider || t.Models == nil {
			continue
		}
		for i, model := range []*string{t.Models.Small, t.Models.Standard, t.Models.Strong} {
			if text(model) == one.Model {
				found = append(found, allSizes[i])
			}
		}
	}
	return found
}

// RemindToSignIn asks a person to sign in to a tool, or takes that back.
func (s *Service) RemindToSignIn(ctx context.Context, person contracts.Person, tool, personID string, asked bool) (contracts.ProviderList, error) {
	if !slices.Contains(s.toolKeys(), tool) {
		return contracts.ProviderList{}, store.ErrNotFound
	}
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		other, err := store.Get[contracts.Person](st, personID)
		if err != nil {
			return err
		}
		there := slices.ContainsFunc(orNone(other.SignInReminders), func(r contracts.SignInReminder) bool { return r.Tool == tool })
		if there == asked {
			return nil
		}
		if !asked {
			forget(&other, tool)
			return st.save(&other)
		}
		org, _, err := organisation(st)
		if err != nil {
			return err
		}
		switch {
		case other.Id == person.Id:
			return refuse(contracts.ErrorCodeWrongStep, "You can sign in yourself.")
		case other.Status != contracts.PersonStatusActive:
			return refuse(contracts.ErrorCodeWrongStep, other.Name+" has not joined yet.")
		case connectionTo(other, tool) == contracts.ToolConnectionStateConnected:
			return refuse(contracts.ErrorCodeWrongStep, other.Name+" is connected already.")
		case slices.Contains(rulesOf(org).ProvidersOff, tool):
			return refuse(contracts.ErrorCodeWrongStep, s.toolName(tool)+" is off for the organisation.")
		}
		all := append(slices.Clone(orNone(other.SignInReminders)), contracts.SignInReminder{Tool: tool, ById: person.Id, At: st.Now().UTC()})
		other.SignInReminders = &all
		return st.save(&other)
	})
	if err != nil {
		return contracts.ProviderList{}, err
	}
	return s.Providers(person)
}

// toSignIn adds the questions to this person to sign in to a tool.
func (s *Service) toSignIn(personID string, inbox *contracts.Inbox) error {
	person, err := store.Get[contracts.Person](s.Store, personID)
	if err != nil {
		return err
	}
	for _, r := range orNone(person.SignInReminders) {
		if connectionTo(person, r.Tool) == contracts.ToolConnectionStateConnected {
			continue
		}
		by, err := store.Get[contracts.Person](s.Store, r.ById)
		if err != nil && !notFound(err) {
			return err
		}
		inbox.News = append(inbox.News, contracts.InboxNews{
			Kind: contracts.InboxNewsKindSignIn, At: r.At, By: optionalText(by.Name),
			Item: contracts.InboxItem{Kind: contracts.ObjectKindPerson, Id: r.Tool, Title: s.toolName(r.Tool), OwnerId: &person.Id},
		})
	}
	return nil
}

// checkProfiles looks at the profiles and their caps before they are kept.
func checkProfiles(known []string, rules *contracts.ProviderRules) error {
	profiles := slices.Clone(orNone(rules.Profiles))
	if len(profiles) > 20 {
		return invalid("20 profiles are the most.")
	}
	for i := range profiles {
		p := &profiles[i]
		p.Name = strings.TrimSpace(p.Name)
		same := func(o contracts.ProviderProfile) bool { return o.Key == p.Key || strings.EqualFold(o.Name, p.Name) }
		switch n := utf8.RuneCountInString(p.Name); {
		case n < 3 || n > 60:
			return invalid("The name of a profile has 3 to 60 characters.")
		case p.Key == "" || len(p.Key) > 60 || slices.Contains(known, p.Key) || !slices.Contains(known, p.Base):
			return invalid("This is not a profile of a coding tool.")
		case slices.ContainsFunc(profiles[:i], same):
			return invalid("There is a profile with this name already.")
		}
		if p.Endpoint = optionalText(strings.TrimSpace(text(p.Endpoint))); p.Endpoint != nil {
			if err := checkEndpoint(*p.Endpoint); err != nil {
				return err
			}
		}
	}
	if rules.Profiles != nil {
		rules.Profiles = &profiles
	}
	if c := rules.Caps; c != nil && !(c.PersonUSD >= 1 && c.PersonUSD <= 100_000 && c.OrganisationUSD >= 1 && c.OrganisationUSD <= 1_000_000) {
		return invalid("A cap is at least $1.")
	}
	return nil
}

// checkEndpoint lets no address pass that holds a key, or that sends one in the
// open.
func checkEndpoint(address string) error {
	u, err := url.Parse(address)
	if err != nil || u.Hostname() == "" || len(address) > 300 {
		return invalid("Write the endpoint as a full address, such as https://ai.example.com.")
	}
	if u.User != nil || u.RawQuery != "" || u.Fragment != "" || cover(address) != address {
		return invalid("An endpoint holds no name, password or key. Each person signs in on their own computer.")
	}
	local := slices.Contains([]string{"localhost", "127.0.0.1", "::1"}, u.Hostname())
	if u.Scheme != "https" && !(u.Scheme == "http" && local) {
		return invalid("An endpoint begins with https://, or it is on this computer.")
	}
	return nil
}
