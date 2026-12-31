package work

import (
	"cmp"
	"reflect"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
	table "github.com/somnath-muthukumaran/asmodeus/packages/contracts/access"
)

// setting is one setting with its value, nil when there is none.
type setting struct {
	key   contracts.SettingKey
	part  string
	value any
}

// value is what a pointer points to, or nothing.
func value[T any](p *T) any {
	if p == nil {
		return nil
	}
	return *p
}

// settingsOf lists what holds for an organisation, an app or an agent, also where it is
// the usual value that nobody has set.
func (s *Service) settingsOf(object any) []setting {
	switch o := object.(type) {
	case *contracts.App:
		all := []setting{
			{contracts.SettingKeyAppName, "", o.Name},
			{contracts.SettingKeyAppKey, "", o.Key},
			{contracts.SettingKeyDocsRepository, "", value(o.DocsRepositoryId)},
			{contracts.SettingKeyAppStrategy, "", o.Strategy},
			{contracts.SettingKeyArchived, "", o.Archived},
			{contracts.SettingKeyMonthLimit, "", monthLimit(o.Limits)},
		}
		for _, one := range modelParts(o.Models) {
			all = append(all, setting{contracts.SettingKeyModels, one.name, one.value})
		}
		for _, one := range toolParts(s.toolRules(*o)) {
			all = append(all, setting{contracts.SettingKeyToolRules, one.name, one.value})
		}
		for _, one := range s.builtInSkills() {
			all = append(all, setting{contracts.SettingKeySkill, one.Key, slices.Contains(orNone(o.SkillsOff), one.Key)})
		}
		for _, d := range s.defaults.Decisions.Decisions {
			rule := contracts.RoleRule{Roles: d.Roles, Rule: d.Rule}
			if o.DecisionRules != nil {
				if own, ok := (*o.DecisionRules)[string(d.Key)]; ok {
					rule = own
				}
			}
			all = append(all, setting{contracts.SettingKeyDecisionRule, string(d.Key), rule})
		}
		return all
	case *contracts.Person:
		all := []setting{
			{contracts.SettingKeyPersonRole, "", o.Roles},
			{contracts.SettingKeyPersonStatus, "", o.Status},
			{contracts.SettingKeyPersonApps, "", o.AppIds},
		}
		if o.StandIn != nil {
			all = append(all, setting{contracts.SettingKeyStandIn, "", *o.StandIn})
		}
		return all
	case *contracts.Skill:
		return skillSettings(*o)
	case *contracts.Agent:
		all := []setting{}
		if o.CopyOf != nil {
			all = append(all, setting{contracts.SettingKeyAgent, "added", o.State != contracts.AgentStateDraft})
		}
		for _, one := range s.agentParts(*o) {
			all = append(all, setting{contracts.SettingKeyAgent, one.name, one.value})
		}
		return all
	case *contracts.Organisation:
		chosen := usualStrategy
		if o.DefaultStrategy != nil {
			chosen = *o.DefaultStrategy
		}
		all := []setting{
			{contracts.SettingKeyOrganisationName, "", o.Name},
			{contracts.SettingKeyOrganisationShortName, "", o.ShortName},
			{contracts.SettingKeyTimeZone, "", o.TimeZone},
			{contracts.SettingKeyWorkDays, "", workDays(*o)},
			{contracts.SettingKeyCurrency, "", o.Currency},
			{contracts.SettingKeyLogTime, "", o.LogTime},
			{contracts.SettingKeyDocsPlace, "", value(o.DocsRepository)},
			{contracts.SettingKeyStorage, "", o.Storage},
			{contracts.SettingKeyOrganisationOwner, "asked", offeredTo(*o)},
			{contracts.SettingKeyDefaultStrategy, "", chosen},
			{contracts.SettingKeyMonthLimit, "", monthLimit(o.Limits)},
		}
		days := signedInDays
		if o.SignedInDays != nil {
			days = *o.SignedInDays
		}
		all = append(all, setting{contracts.SettingKeySignedInDays, "", days})
		rules := rulesOf(*o)
		for _, one := range providerParts {
			all = append(all, setting{contracts.SettingKeyProviders, one.name, one.get(rules)})
		}
		own := orNone(o.Strategies)
		for _, key := range builtInStrategies {
			if !slices.ContainsFunc(own, func(k contracts.KeptStrategy) bool { return k.Key == key }) {
				all = append(all, setting{contracts.SettingKeyStrategy, key, s.defaults.Strategies.Strategies[key]})
			}
		}
		for _, one := range own {
			all = append(all, setting{contracts.SettingKeyStrategy, one.Key, one.Strategy})
		}
		return append(all, s.accessOf(*o)...)
	}
	return nil
}

// offeredTo is who is asked to become the Owner.
func offeredTo(o contracts.Organisation) any {
	if o.Offer == nil {
		return nil
	}
	return o.Offer.PersonId
}

func monthLimit(limits *contracts.Limits) any {
	if limits == nil {
		return nil
	}
	return value(limits.MonthUSD)
}

// settingsChanged compares what is saved with what stands there now. A person
// did it: the engine changes no setting.
func (s *step) settingsChanged(object any) ([]contracts.SettingChange, error) {
	if s.actor.Kind != contracts.ActorKindPerson {
		return nil, nil
	}
	var before any
	switch o := object.(type) {
	case *contracts.App:
		if o.Revision == 0 {
			return nil, nil
		}
		old, err := store.Get[contracts.App](s, o.Id)
		if err != nil {
			return nil, err
		}
		before = &old
	case *contracts.Person:
		if o.Revision == 0 {
			return nil, nil
		}
		old, err := store.Get[contracts.Person](s, o.Id)
		if err != nil {
			return nil, err
		}
		before = &old
	case *contracts.Skill:
		if o.State == contracts.SkillStateDraft || o.Revision == 0 {
			return nil, nil
		}
		old, err := store.Get[contracts.Skill](s, o.Id)
		if err != nil {
			return nil, err
		}
		if old.State == contracts.SkillStateDraft {
			// What stood in the draft was for its maker alone.
			old, old.State = *o, contracts.SkillStateDraft
		}
		before = &old
	case *contracts.Agent:
		// A draft is for its maker alone.
		if o.State == contracts.AgentStateDraft {
			return nil, nil
		}
		// The first change of one that is built in is a change too.
		old := contracts.Agent{Key: o.Key}
		if o.Revision > 0 {
			var err error
			if old, err = store.Get[contracts.Agent](s, o.Id); err != nil {
				return nil, err
			}
		} else if o.CopyOf != nil {
			return nil, nil
		}
		before = &old
	case *contracts.Organisation:
		if o.Revision == 0 {
			return nil, nil
		}
		old, err := store.Get[contracts.Organisation](s, o.Id)
		if err != nil {
			return nil, err
		}
		before = &old
	default:
		return nil, nil
	}
	return compare(s.settingsOf(before), s.settingsOf(object)), nil
}

// accessOf lists the levels of all roles.
func (s *Service) accessOf(org contracts.Organisation) (all []setting) {
	for feature, row := range table.New(s.defaults.Access, org.Access).Table() {
		for role, level := range row {
			all = append(all, setting{contracts.SettingKeyAccess, feature + "/" + role, level})
		}
	}
	slices.SortFunc(all, func(a, b setting) int { return cmp.Compare(a.part, b.part) })
	return all
}

func compare(before, after []setting) []contracts.SettingChange {
	var changes []contracts.SettingChange
	at := func(list []setting, one setting) any {
		i := slices.IndexFunc(list, func(x setting) bool { return x.key == one.key && x.part == one.part })
		if i < 0 {
			return nil
		}
		return list[i].value
	}
	add := func(one setting, was, is any) {
		changes = append(changes, contracts.SettingChange{Setting: one.key, Part: optionalText(one.part), Before: was, After: is})
	}
	for _, one := range after {
		if was := at(before, one); !reflect.DeepEqual(was, one.value) {
			add(one, was, one.value)
		}
	}
	for _, one := range before {
		if one.value != nil && !slices.ContainsFunc(after, func(x setting) bool { return x.key == one.key && x.part == one.part }) {
			add(one, one.value, nil)
		}
	}
	return changes
}

type providerPart struct {
	name  string
	money bool
	get   func(contracts.ProviderRules) any
	set   func(to *contracts.ProviderRules, from contracts.ProviderRules)
}

// providerParts are the rules for the coding tools, each one a setting.
var providerParts = []providerPart{
	{"whenUsedUp", false, func(r contracts.ProviderRules) any { return r.WhenUsedUp },
		func(to *contracts.ProviderRules, from contracts.ProviderRules) { to.WhenUsedUp = from.WhenUsedUp }},
	{"warnAt", false, func(r contracts.ProviderRules) any { return r.WarnAt },
		func(to *contracts.ProviderRules, from contracts.ProviderRules) { to.WarnAt = from.WarnAt }},
	{"order", false, func(r contracts.ProviderRules) any { return r.Order },
		func(to *contracts.ProviderRules, from contracts.ProviderRules) { to.Order = from.Order }},
	{"providersOff", false, func(r contracts.ProviderRules) any { return r.ProvidersOff },
		func(to *contracts.ProviderRules, from contracts.ProviderRules) { to.ProvidersOff = from.ProvidersOff }},
	{"modelsOff", false, func(r contracts.ProviderRules) any { return r.ModelsOff },
		func(to *contracts.ProviderRules, from contracts.ProviderRules) { to.ModelsOff = from.ModelsOff }},
	{"profiles", true, func(r contracts.ProviderRules) any { return value(r.Profiles) },
		func(to *contracts.ProviderRules, from contracts.ProviderRules) { to.Profiles = from.Profiles }},
	{"caps", true, func(r contracts.ProviderRules) any { return value(r.Caps) },
		func(to *contracts.ProviderRules, from contracts.ProviderRules) { to.Caps = from.Caps }},
}
