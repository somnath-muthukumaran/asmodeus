package work

import (
	"context"
	"encoding/json"
	"math"
	"reflect"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// ActivityQuery narrows the activity. The zero value is all of it.
type ActivityQuery struct {
	Kind            contracts.ActivityKind
	AppID, PersonID string
	Before          int64
}

const (
	activityAtOnce = 50
	// noApp stands for what is about the organisation.
	noApp = "organisation"
)

// ActivityList lists what people decided and changed, the newest first.
func (s *Service) ActivityList(who access.Asker, q ActivityQuery) (contracts.ActivityList, error) {
	list := contracts.ActivityList{Entries: []contracts.ActivityEntry{}}
	if q.Kind != "" && !q.Kind.Valid() {
		return list, invalid("Ask for decisions, settings, agents or people.")
	}
	if q.Before <= 0 {
		q.Before = math.MaxInt64
	}
	about, err := s.activityAbout()
	if err != nil {
		return list, err
	}
	for {
		events, err := s.Store.Activity(q.Before, 4*activityAtOnce)
		if err != nil {
			return list, err
		}
		for _, event := range events {
			q.Before = event.Number
			entries, err := about.entries(who, event)
			if err != nil {
				return list, err
			}
			for _, e := range entries {
				app := noApp
				if e.AppId != nil {
					app = *e.AppId
				}
				if (q.Kind == "" || q.Kind == e.Kind) && (q.AppID == "" || q.AppID == app) && (q.PersonID == "" || q.PersonID == e.PersonId) {
					list.Entries = append(list.Entries, e)
				}
			}
			if len(list.Entries) >= activityAtOnce {
				list.Next = &q.Before
				return list, nil
			}
		}
		if len(events) < 4*activityAtOnce {
			return list, nil
		}
	}
}

// aboutActivity is what the entries need to know, read once.
type aboutActivity struct {
	*Service
	now    map[string][]setting
	names  map[string]string
	people map[string]contracts.Person
	agents map[string]contracts.Agent
	skills map[string]contracts.Skill
}

func (s *Service) activityAbout() (*aboutActivity, error) {
	a := &aboutActivity{Service: s, now: map[string][]setting{}, names: map[string]string{}, people: map[string]contracts.Person{}, agents: map[string]contracts.Agent{}, skills: map[string]contracts.Skill{}}
	org, _, err := organisation(s.Store)
	if err != nil {
		return nil, err
	}
	a.now[org.Id] = s.settingsOf(&org)
	apps, err := store.List[contracts.App](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	for i := range apps {
		a.now[apps[i].Id] = s.settingsOf(&apps[i])
	}
	all, err := s.strategies(s.Store, false)
	if err != nil {
		return nil, err
	}
	for _, row := range all.Strategies {
		a.names[row.Key] = row.Strategy.Name
	}
	repositories, err := store.List[contracts.Repository](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	for _, r := range repositories {
		a.names[r.Id] = r.Name
	}
	team, err := store.List[contracts.Agent](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	for i, agent := range team {
		a.agents[agent.Id], a.now[agent.Id] = agent, s.settingsOf(&team[i])
	}
	skills, err := store.List[contracts.Skill](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	for i, skill := range skills {
		a.skills[skill.Id], a.now[skill.Id], a.names[skill.Id] = skill, s.settingsOf(&skills[i]), skill.Name
	}
	people, err := store.List[contracts.Person](s.Store, store.Of{})
	for _, p := range people {
		a.people[p.Id] = p
	}
	return a, err
}

func (a *aboutActivity) entries(who access.Asker, event contracts.Event) ([]contracts.ActivityEntry, error) {
	base := contracts.ActivityEntry{
		Number: event.Number, At: event.At, PersonId: text(event.Actor.Id), Note: event.Note, StandingInForId: event.StandingInForId,
	}
	if event.Object == contracts.ObjectKindDecision {
		return a.answered(who, event, base)
	}
	if event.Settings == nil {
		invited, ok := a.people[event.Id]
		if !ok {
			return nil, nil
		}
		base.Kind = contracts.ActivityKindPeople
		base.Invited = &contracts.PersonShort{Id: invited.Id, Name: invited.Name, Roles: invited.Roles, Status: contracts.PersonShortStatus(invited.Status)}
		return []contracts.ActivityEntry{base}, nil
	}
	if event.Object == contracts.ObjectKindPerson {
		p, ok := a.people[event.Id]
		if !ok {
			return nil, nil
		}
		base.About = &contracts.PersonShort{Id: p.Id, Name: p.Name, Roles: p.Roles, Status: contracts.PersonShortStatus(p.Status)}
	}
	if event.Object == contracts.ObjectKindApp {
		base.AppId = &event.Id
	}
	if event.Object == contracts.ObjectKindAgent {
		agent, ok := a.agents[event.Id]
		if !ok {
			return nil, nil
		}
		base.AppId, base.Agent = &agent.AppId, &agent.Name
	}
	if event.Object == contracts.ObjectKindSkill {
		skill, ok := a.skills[event.Id]
		if !ok {
			return nil, nil
		}
		base.AppId, base.Skill = &skill.AppId, &skill.Name
	}
	var all []contracts.ActivityEntry
	for i, change := range *event.Settings {
		one := base
		one.Change, one.Kind = &i, contracts.ActivityKindSettings
		if needs := rightsFor(change); slices.Contains(needs, contracts.FeaturePeople) {
			one.Kind = contracts.ActivityKindPeople
		} else if aboutAgents(change) {
			one.Kind = contracts.ActivityKindAgents
			if !who.May(needs[0], contracts.LevelView, false) {
				continue
			}
		}
		if built, ok := a.builtInSkill(text(change.Part)); ok && change.Setting == contracts.SettingKeySkill {
			one.Skill = &built.Name
		}
		names := map[string]string{}
		for _, value := range []any{change.Before, change.After} {
			if key, ok := value.(string); ok && a.names[key] != "" {
				names[key] = a.names[key]
			}
			if list, ok := value.([]any); ok && text(change.Part) == "skills" {
				for _, one := range list {
					if key, ok := one.(string); ok && a.names[key] != "" {
						names[key] = a.names[key]
					}
				}
			}
		}
		if len(names) > 0 {
			one.Names = &names
		}
		if canGoBack(change) {
			needs := rightsFor(change)
			one.Needs = &needs
			one.Current = new(a.already(event.Id, change))
		}
		if aboutMoney(change) && !who.May(contracts.FeatureCosts, contracts.LevelView, false) {
			change.Before, change.After = nil, nil
		}
		one.Setting = &change
		all = append(all, one)
	}
	return all, nil
}

// answered is one answer to a card that the person may see.
func (a *aboutActivity) answered(who access.Asker, event contracts.Event, entry contracts.ActivityEntry) ([]contracts.ActivityEntry, error) {
	card, err := store.Get[contracts.Decision](a.Store, event.Id)
	if err == nil {
		err = who.SeeCard(card)
	}
	if notFound(err) || access.Refused(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	entry.Kind, entry.AppId = contracts.ActivityKindDecisions, card.AppId
	entry.Decision = &contracts.ActivityDecision{Did: contracts.ActivityDecisionDid(event.Command), Kind: card.Kind, Question: card.Question}
	if entry.Note == nil && card.Kind == contracts.DecisionKindQuestions && event.Command == contracts.EventCommandDecide {
		entry.Note = card.Answer
	}
	item := contracts.InboxItem{Kind: card.ItemKind, Id: card.ItemId}
	switch card.ItemKind {
	case contracts.ObjectKindIdea:
		var idea contracts.Idea
		if idea, err = store.Get[contracts.Idea](a.Store, card.ItemId); err == nil {
			item.Number, item.Title = &idea.Number, idea.Title
		}
	case contracts.ObjectKindTicket:
		var ticket contracts.Ticket
		if ticket, err = store.Get[contracts.Ticket](a.Store, card.ItemId); err == nil {
			item.Number, item.Title = &ticket.Number, ticket.Title
		}
	case contracts.ObjectKindRelease:
		var release contracts.Release
		if release, err = store.Get[contracts.Release](a.Store, card.ItemId); err == nil {
			item.Number, item.Title = &release.Number, release.Name
		}
	}
	if err != nil && !notFound(err) {
		return nil, err
	}
	if item.Number != nil {
		entry.Decision.Item = &item
	}
	return []contracts.ActivityEntry{entry}, nil
}

// aboutMoney says that a setting is an amount.
func aboutMoney(change contracts.SettingChange) bool {
	return change.Setting == contracts.SettingKeyMonthLimit || change.Setting == contracts.SettingKeyProviders &&
		slices.ContainsFunc(providerParts, func(p providerPart) bool { return p.name == text(change.Part) && p.money })
}

// aboutAgents says that a setting is about how agents work.
func aboutAgents(change contracts.SettingChange) bool {
	return change.Setting == contracts.SettingKeyModels || change.Setting == contracts.SettingKeyAgent || change.Setting == contracts.SettingKeySkill
}

// aboutPeople says that a setting belongs to a person. It is changed where the
// people are, with what that needs.
func aboutPeople(change contracts.SettingChange) bool {
	return slices.Contains([]contracts.SettingKey{contracts.SettingKeyPersonRole, contracts.SettingKeyPersonStatus,
		contracts.SettingKeyPersonApps, contracts.SettingKeyStandIn}, change.Setting)
}

// rightsFor is who may set this setting, like at the address that is made for it.
func rightsFor(change contracts.SettingChange) []contracts.Feature {
	switch {
	case change.Setting == contracts.SettingKeyAccess || change.Setting == contracts.SettingKeyDecisionRule || aboutPeople(change):
		return []contracts.Feature{contracts.FeaturePeople}
	case change.Setting == contracts.SettingKeyModels:
		return []contracts.Feature{contracts.FeatureModels}
	case change.Setting == contracts.SettingKeySkill:
		return []contracts.Feature{contracts.FeatureSkills}
	case change.Setting == contracts.SettingKeyAgent:
		switch text(change.Part) {
		case "skills":
			return []contracts.Feature{contracts.FeatureSkills}
		case "tools":
			return []contracts.Feature{contracts.FeatureTools}
		case "instructions", "when", "added":
			return []contracts.Feature{contracts.FeatureInstr}
		}
		return []contracts.Feature{contracts.FeatureModels}
	case aboutMoney(change):
		return []contracts.Feature{contracts.FeatureSettings, contracts.FeatureCosts}
	}
	return []contracts.Feature{contracts.FeatureSettings}
}

// canGoBack says that there was something before that can be set again. A
// strategy that was copied or deleted has no way back.
func canGoBack(change contracts.SettingChange) bool {
	if aboutPeople(change) {
		return false
	}
	switch change.Setting {
	case contracts.SettingKeyStrategy:
		return change.Before != nil && change.After != nil
	case contracts.SettingKeyOrganisationOwner, contracts.SettingKeyStorage, contracts.SettingKeySignInCode:
		// Another person has to agree, or the data itself would have to move.
		return false
	case contracts.SettingKeyMonthLimit, contracts.SettingKeyDocsRepository, contracts.SettingKeyDocsPlace, contracts.SettingKeyProviders, contracts.SettingKeyModels:
		return true
	}
	// An agent that was added is turned off, and does not become a draft again.
	return change.Before != nil && !(text(change.Part) == "added" && (change.Setting == contracts.SettingKeyAgent || change.Setting == contracts.SettingKeySkill))
}

// already says that a setting stands where it stood before a change.
func (a *aboutActivity) already(object string, change contracts.SettingChange) bool {
	for _, now := range a.now[object] {
		if now.key == change.Setting && now.part == text(change.Part) {
			return same(now.value, change.Before)
		}
	}
	return false
}

// same compares a value with one that was stored.
func same(now, stored any) bool {
	encoded, err := json.Marshal(now)
	if err != nil {
		return false
	}
	var read any
	return json.Unmarshal(encoded, &read) == nil && reflect.DeepEqual(read, stored)
}

// before reads the old value as what it was.
func before[T any](change contracts.SettingChange) (T, error) {
	var old T
	encoded, err := json.Marshal(change.Before)
	if err == nil {
		err = json.Unmarshal(encoded, &old)
	}
	return old, err
}

// RestoreSetting sets one setting to what it was before a change. It goes the
// same way as a change by hand, with the same checks and its own entry.
func (s *Service) RestoreSetting(ctx context.Context, who access.Asker, number int64, at int) error {
	events, err := s.Store.Activity(number+1, 1)
	if err != nil {
		return err
	}
	if len(events) == 0 || events[0].Number != number || events[0].Settings == nil || at < 0 || at >= len(*events[0].Settings) {
		return store.ErrNotFound
	}
	event := events[0]
	change := (*event.Settings)[at]
	for _, feature := range rightsFor(change) {
		wanted := contracts.LevelEdit
		if feature == contracts.FeatureCosts {
			wanted = contracts.LevelView
		}
		if err := who.Need(feature, wanted, false); err != nil {
			return err
		}
	}
	if !canGoBack(change) {
		return refuse(contracts.ErrorCodeWrongStep, "There is nothing to go back to.")
	}
	about, err := s.activityAbout()
	if err != nil {
		return err
	}
	if about.already(event.Id, change) {
		return refuse(contracts.ErrorCodeWrongStep, "It is already set like this.")
	}
	return s.restore(ctx, who, event, change)
}

func (s *Service) restore(ctx context.Context, who access.Asker, event contracts.Event, change contracts.SettingChange) error {
	person, part := who.Person, text(change.Part)
	switch change.Setting {
	case contracts.SettingKeyMonthLimit:
		usd, err := before[*float64](change)
		if err != nil {
			return err
		}
		limit := contracts.MonthLimit{MonthUSD: usd}
		if event.Object == contracts.ObjectKindApp {
			limit.AppId = &event.Id
		}
		_, err = s.SetMonthLimit(ctx, person, limit)
		return err
	case contracts.SettingKeyArchived:
		archived, err := before[bool](change)
		if err == nil {
			_, err = s.ArchiveApp(ctx, person, event.Id, contracts.ArchiveApp{Archived: archived})
		}
		return err
	case contracts.SettingKeyStrategy:
		strategy, err := before[contracts.Strategy](change)
		if err == nil {
			_, err = s.ChangeStrategy(ctx, person, part, strategy)
		}
		return err
	case contracts.SettingKeyProviders:
		return s.restoreProviders(ctx, person, change)
	case contracts.SettingKeyOrganisationName, contracts.SettingKeyOrganisationShortName, contracts.SettingKeyTimeZone, contracts.SettingKeyWorkDays, contracts.SettingKeyCurrency,
		contracts.SettingKeyLogTime, contracts.SettingKeyDocsPlace, contracts.SettingKeySignedInDays:
		return s.restoreGeneral(ctx, person, change)
	case contracts.SettingKeyToolRules:
		return s.restoreToolRules(ctx, person, event.Id, change)
	case contracts.SettingKeyModels:
		return s.restoreModels(ctx, who, event.Id, change)
	case contracts.SettingKeySkill:
		return s.restoreSkill(ctx, who, event, change)
	case contracts.SettingKeyAgent:
		return s.restoreAgent(ctx, who, event.Id, change)
	case contracts.SettingKeyDecisionRule:
		rule, err := before[contracts.RoleRule](change)
		if err != nil {
			return err
		}
		app, err := store.Get[contracts.App](s.Store, event.Id)
		if err == nil {
			_, err = s.ChangeDecisionRule(ctx, person, app.Id, contracts.DecisionKind(part),
				contracts.DecisionRuleChange{Revision: app.Revision, Roles: rule.Roles, Rule: rule.Rule})
		}
		return err
	}

	old, err := before[*string](change)
	if err != nil {
		return err
	}
	switch change.Setting {
	case contracts.SettingKeyDefaultStrategy:
		_, err = s.SetDefaultStrategy(ctx, person, text(old))
	case contracts.SettingKeyAppStrategy:
		_, err = s.MoveApp(ctx, person, event.Id, text(old))
	case contracts.SettingKeyAccess:
		feature, role, _ := strings.Cut(part, "/")
		_, err = s.ChangeAccess(ctx, person, []contracts.AccessChange{
			{Feature: contracts.Feature(feature), Role: contracts.Role(role), Level: contracts.Level(text(old))},
		})
	default:
		var app contracts.App
		if app, err = store.Get[contracts.App](s.Store, event.Id); err != nil {
			return err
		}
		to := contracts.AppChange{Revision: app.Revision, Name: app.Name, Key: app.Key, DocsRepositoryId: app.DocsRepositoryId}
		switch change.Setting {
		case contracts.SettingKeyAppName:
			to.Name = text(old)
		case contracts.SettingKeyAppKey:
			to.Key = contracts.AppKey(text(old))
		case contracts.SettingKeyDocsRepository:
			to.DocsRepositoryId = old
		default:
			return store.ErrNotFound
		}
		_, err = s.ChangeApp(ctx, person, app.Id, to)
	}
	return err
}

func (s *Service) restoreGeneral(ctx context.Context, person contracts.Person, change contracts.SettingChange) error {
	o, _, err := organisation(s.Store)
	if err != nil {
		return err
	}
	to := contracts.OrganisationChange{Revision: o.Revision}
	switch change.Setting {
	case contracts.SettingKeyOrganisationName:
		to.Name, err = before[*string](change)
	case contracts.SettingKeyOrganisationShortName:
		to.ShortName, err = before[*string](change)
	case contracts.SettingKeyTimeZone:
		to.TimeZone, err = before[*string](change)
	case contracts.SettingKeyWorkDays:
		to.WorkDays, err = before[*[]contracts.WorkDay](change)
	case contracts.SettingKeyCurrency:
		to.Currency, err = before[*contracts.Currency](change)
	case contracts.SettingKeyLogTime:
		to.LogTime, err = before[*contracts.LogTime](change)
	case contracts.SettingKeyDocsPlace:
		to.DocsRepository, err = before[*contracts.DocsRepository](change)
		to.DocsInApps = new(to.DocsRepository == nil)
	case contracts.SettingKeySignedInDays:
		to.SignedInDays, err = before[*contracts.OrganisationChangeSignedInDays](change)
	}
	if err != nil {
		return err
	}
	return s.ChangeOrganisation(ctx, person, to)
}

// restoreProviders sets one of the rules back and leaves the others.
func (s *Service) restoreProviders(ctx context.Context, person contracts.Person, change contracts.SettingChange) error {
	rules, err := s.ProviderRules()
	if err != nil {
		return err
	}
	i := slices.IndexFunc(providerParts, func(p providerPart) bool { return p.name == text(change.Part) })
	if i < 0 {
		return store.ErrNotFound
	}
	encoded, err := json.Marshal(map[string]any{text(change.Part): change.Before})
	if err != nil {
		return err
	}
	var old contracts.ProviderRules
	if err := json.Unmarshal(encoded, &old); err != nil {
		return err
	}
	providerParts[i].set(&rules, old)
	_, err = s.SetProviderRules(ctx, person, rules)
	return err
}
