package work

import (
	"context"
	"reflect"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const packageManager = "Package manager"

// teamOf are the agents that an app changed or made.
func (s *step) teamOf(appID string) ([]contracts.Agent, error) {
	team, err := store.List[contracts.Agent](s, store.Of{Kind: string(contracts.ObjectKindApp), ID: appID})
	return slices.DeleteFunc(team, func(a contracts.Agent) bool { return isTrue(a.Removed) }), err
}

// sizesOf are the sizes that an app set for its agents. chosen are the own
// agents that work on an item in the place of those that are built in.
func (s *step) sizesOf(appID string, chosen *[]string) (map[contracts.AgentKey]contracts.AgentSize, error) {
	if sizes, ok := s.sizes[appID]; ok {
		return sizes, nil
	}
	team, err := s.teamOf(appID)
	return s.sizesWith(team, chosen), err
}

func sizesIn(team []contracts.Agent) map[contracts.AgentKey]contracts.AgentSize {
	sizes := map[contracts.AgentKey]contracts.AgentSize{}
	for _, a := range team {
		if a.CopyOf == nil && a.Setup.Size != nil {
			sizes[contracts.AgentKey(a.Key)] = *a.Setup.Size
		}
	}
	return sizes
}

// withoutTools are the rules of an app for an agent that has these tools.
func withoutTools(rules contracts.ToolRules, tools []agents.From[string]) contracts.ToolRules {
	off := slices.Clone(orNone(rules.ToolsOff))
	if !slices.Contains(off, packageManager) &&
		!slices.ContainsFunc(tools, func(t agents.From[string]) bool { return t.Value == packageManager }) {
		off = append(off, packageManager)
		rules.ToolsOff = &off
	}
	return rules
}

// builtIn is the agent that comes with the app, for one of the six or a copy.
func (s *Service) builtIn(agent contracts.Agent) (contracts.AgentDefault, bool) {
	key := agent.Key
	if agent.CopyOf != nil {
		key = string(*agent.CopyOf)
	}
	for _, a := range s.agents.Agents() {
		if string(a.Key) == key {
			return a, true
		}
	}
	return contracts.AgentDefault{}, false
}

// offeredTools are the tools that can be turned on and off for an agent, and
// whether this one has it built in.
func (s *Service) offeredTools(agent contracts.AgentKey) map[string]bool {
	offered := map[string]bool{}
	for _, t := range s.defaults.Agents.Tools {
		if t.Connected && t.Default != contracts.ToolDefaultDefaultAlwaysOn {
			offered[t.Name] = t.EveryAgent || slices.Contains(t.Agents, string(agent))
		}
	}
	return offered
}

// agentPart is one thing about an agent, with the right that it needs.
type agentPart struct {
	name  string
	needs contracts.Feature
	value any
}

// agentParts say how an agent works, also where nobody changed it.
func (s *Service) agentParts(agent contracts.Agent) []agentPart {
	base, _ := s.builtIn(agent)
	size, effort, skills := base.Size, base.Effort, base.Skills
	if set := agent.Setup.Size; set != nil {
		size = *set
	}
	if set := agent.Setup.Effort; set != nil {
		effort = *set
	}
	if set := agent.Setup.Skills; set != nil {
		skills = *set
	}
	tools := s.usualTools(base.Key)
	if set := agent.Setup.Tools; set != nil {
		tools = *set
	}
	return []agentPart{
		{"size", contracts.FeatureModels, string(size)},
		{"effort", contracts.FeatureModels, string(effort)},
		{"skills", contracts.FeatureSkills, append([]string{}, skills...)},
		{"tools", contracts.FeatureTools, append([]string{}, tools...)},
		{"off", contracts.FeatureModels, agent.State == contracts.AgentStateOff},
		{"instructions", contracts.FeatureInstr, agent.Instructions},
		{"when", contracts.FeatureInstr, text(agent.When)},
	}
}

func (s *Service) usualTools(agent contracts.AgentKey) []string {
	tools := []string{}
	for name, on := range s.offeredTools(agent) {
		if on {
			tools = append(tools, name)
		}
	}
	slices.Sort(tools)
	return tools
}

// modelParts are the models that an app chose, each size a setting.
func modelParts(models *contracts.ModelChoices) []toolPart {
	var set contracts.ModelChoices
	if models != nil {
		set = *models
	}
	return []toolPart{{"small", value(set.Small)}, {"standard", value(set.Standard)}, {"strong", value(set.Strong)}}
}

// AiTeam says how the agents of an app work, as far as the person may see it.
func (s *Service) AiTeam(who access.Asker, appID string) (contracts.AiTeam, error) {
	st := s.looksAt(who.Person)
	app, err := store.Get[contracts.App](st, appID)
	if err != nil {
		return contracts.AiTeam{}, err
	}
	return st.aiTeam(who, app)
}

func (s *Service) looksAt(person contracts.Person) *step {
	return &step{Tx: onlyReads{s.Store}, Service: s, person: person}
}

func (s *step) aiTeam(who access.Asker, app contracts.App) (contracts.AiTeam, error) {
	sees := func(f contracts.Feature) bool { return who.May(f, contracts.LevelView, false) }
	all := contracts.AiTeam{Agents: []contracts.TeamAgent{}, ToolsOff: append([]string{}, orNone(s.toolRules(app).ToolsOff)...)}
	team, err := s.teamOf(app.Id)
	if err != nil {
		return all, err
	}
	for _, base := range s.agents.Agents() {
		agent := contracts.Agent{Key: string(base.Key), Name: base.Name, State: contracts.AgentStateInUse}
		if i := slices.IndexFunc(team, func(a contracts.Agent) bool { return a.Key == agent.Key }); i >= 0 {
			agent = team[i]
		}
		all.Agents = append(all.Agents, s.shown(sees, agent))
	}
	for _, agent := range team {
		if agent.CopyOf != nil && (agent.State != contracts.AgentStateDraft || seesDraft(who, agent)) {
			all.Agents = append(all.Agents, s.shown(sees, agent))
		}
	}
	models, costs := sees(contracts.FeatureModels), sees(contracts.FeatureCosts)
	if !models && !costs {
		return all, nil
	}
	l, err := s.ledger()
	if err != nil {
		return all, err
	}
	if models {
		chosen := contracts.ModelChoices{}
		if app.Models != nil {
			chosen = *app.Models
		}
		asks := rulesOf(l.org).WhenUsedUp == contracts.ProviderRulesWhenUsedUpAsk
		tools, does := toolModels(l.allowed()), []contracts.WorkOfSize{}
		for _, size := range allSizes {
			model, err := l.model(app.Id, size)
			if err != nil {
				return all, err
			}
			if model != nil {
				does = append(does, contracts.WorkOfSize{Size: size, Provider: model.Provider, Model: model.Name, PriceKnown: model.Price != nil})
			}
		}
		all.Models, all.AsksWhenUsedUp, all.Tools, all.Work = &chosen, &asks, &tools, &does
	}
	if costs {
		price, unknown, err := s.ticketPrice(l, app)
		if err != nil {
			return all, err
		}
		all.Price = &contracts.TeamPrice{Now: price, After: price}
		if unknown {
			all.Price.NotKnown = &unknown
		}
	}
	return all, nil
}

// shown is an agent without what the person may not see.
func (s *Service) shown(sees func(contracts.Feature) bool, agent contracts.Agent) contracts.TeamAgent {
	one := contracts.TeamAgent{
		Key: agent.Key, Name: agent.Name, CopyOf: agent.CopyOf, State: agent.State, Revision: agent.Revision,
		When: agent.When, ById: agent.ById, AskedAt: agent.AskedAt,
	}
	models, skills, tools := sees(contracts.FeatureModels), sees(contracts.FeatureSkills), sees(contracts.FeatureTools)
	if models {
		one.Setup.Size, one.Setup.Effort = agent.Setup.Size, agent.Setup.Effort
	}
	if skills {
		one.Setup.Skills = agent.Setup.Skills
	}
	if tools {
		one.Setup.Tools = agent.Setup.Tools
	}
	words := sees(contracts.FeatureInstr)
	if words {
		base, _ := s.builtIn(agent)
		usual := s.agents.Text(base.Key)
		one.Instructions = &usual
		if own := agent.Instructions; own != "" {
			one.Instructions, one.UsualInstructions = &own, &usual
		}
	}
	if models && skills && tools {
		versions := slices.Clone(agent.Versions)
		if versions == nil {
			versions = []contracts.AgentVersion{}
		}
		for i := range versions {
			if !words {
				versions[i].Instructions, versions[i].Note = nil, nil
			}
		}
		one.Versions = &versions
	}
	return one
}

// ticketPrice is what a normal ticket will probably cost.
func (s *step) ticketPrice(l *ledger, app contracts.App) (contracts.PriceRange, bool, error) {
	size := contracts.ModelSizeStandard
	price, unknown, err := s.priceAndUnknown(l, app, contracts.Ticket{Kind: contracts.TicketKindFeature, Size: &size})
	if err != nil {
		return contracts.PriceRange{}, false, err
	}
	return *price, unknown, nil
}

// PriceAiTeam says what a ticket would cost with changes that are not saved.
func (s *Service) PriceAiTeam(who access.Asker, appID string, change contracts.AiTeamChange) (price contracts.TeamPrice, err error) {
	st := s.looksAt(who.Person)
	app, err := store.Get[contracts.App](st, appID)
	if err != nil {
		return price, err
	}
	l, err := st.ledger()
	if err != nil {
		return price, err
	}
	if price.Now, _, err = st.ticketPrice(l, app); err != nil {
		return price, err
	}
	team, err := st.teamOf(appID)
	if err != nil {
		return price, err
	}
	after, changed, err := st.changeTeam(who, app, team, change)
	if err != nil {
		return price, err
	}
	for _, one := range changed {
		if i := slices.IndexFunc(team, func(a contracts.Agent) bool { return a.Key == one.Key }); i >= 0 {
			team[i] = one
		} else {
			team = append(team, one)
		}
	}
	st.sizes = map[string]map[contracts.AgentKey]contracts.AgentSize{appID: sizesIn(team)}
	l.apps[appID] = after
	var unknown bool
	if price.After, unknown, err = st.ticketPrice(l, after); unknown {
		price.NotKnown = &unknown
	}
	return price, err
}

// SetAiTeam takes all changes that were collected, or none.
func (s *Service) SetAiTeam(ctx context.Context, who access.Asker, appID string, change contracts.AiTeamChange) (now contracts.AiTeam, err error) {
	err = s.do(ctx, who.Person, contracts.EventCommandChange, func(st *step) error {
		app, err := store.Get[contracts.App](st, appID)
		if err != nil {
			return err
		}
		if app.Archived {
			return archivedNow(app)
		}
		team, err := st.teamOf(appID)
		if err != nil {
			return err
		}
		after, changed, err := st.changeTeam(who, app, team, change)
		if err != nil {
			return err
		}
		if !reflect.DeepEqual(modelParts(app.Models), modelParts(after.Models)) {
			if err := st.save(&after); err != nil {
				return err
			}
		}
		for _, agent := range changed {
			if err := st.save(&agent); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return now, err
	}
	return s.AiTeam(who, appID)
}

// changeTeam works out the app and the agents after a change, and saves
// nothing. Each part that differs needs its own right.
func (s *step) changeTeam(who access.Asker, app contracts.App, team []contracts.Agent, change contracts.AiTeamChange) (
	after contracts.App, changed []contracts.Agent, err error) {
	after = app
	if m := change.Models; m != nil && !reflect.DeepEqual(modelParts(&m.Before), modelParts(&m.After)) {
		if err := who.Need(contracts.FeatureModels, contracts.LevelEdit, false); err != nil {
			return after, nil, err
		}
		if !reflect.DeepEqual(modelParts(app.Models), modelParts(&m.Before)) {
			return after, nil, changedMeanwhile()
		}
		if err := s.checkModels(m.Before, m.After); err != nil {
			return after, nil, err
		}
		after.Models = &m.After
	}
	for i, one := range change.Agents {
		if slices.ContainsFunc(change.Agents[:i], func(c contracts.TeamAgentChange) bool { return c.Key == one.Key }) {
			return after, nil, invalid("One agent stands here twice.")
		}
		agent, differs, err := s.changeAgent(who, app, team, one)
		if err != nil {
			return after, nil, err
		}
		if differs {
			changed = append(changed, agent)
		}
	}
	return after, changed, nil
}

func changedMeanwhile() error {
	return refuse(contracts.ErrorCodeWrongStep, "Somebody else changed the AI team in the meantime. Look at it again.")
}

// checkModels looks only at what was chosen now: an older choice may be turned
// off since.
func (s *step) checkModels(before, after contracts.ModelChoices) error {
	rules, err := s.providerRules()
	if err != nil {
		return err
	}
	old := modelParts(&before)
	for i, size := range modelParts(&after) {
		one, ok := size.value.(contracts.ModelChoice)
		if !ok || reflect.DeepEqual(size.value, old[i].value) {
			continue
		}
		if !slices.Contains(s.toolKeys(), one.Provider) || strings.TrimSpace(one.Model) != one.Model || one.Model == "" || len(one.Model) > 200 {
			return invalid("This is not a model of a coding tool.")
		}
		if isOff(rules, one) {
			return refuse(contracts.ErrorCodeNotAllowed, "This model is turned off in the settings.")
		}
	}
	return nil
}

func (s *step) changeAgent(who access.Asker, app contracts.App, team []contracts.Agent, change contracts.TeamAgentChange) (
	agent contracts.Agent, differs bool, err error) {
	agent = contracts.Agent{AppId: app.Id, Key: change.Key, State: contracts.AgentStateInUse, Versions: []contracts.AgentVersion{}}
	if i := slices.IndexFunc(team, func(a contracts.Agent) bool { return a.Key == change.Key }); i >= 0 {
		agent = team[i]
	}
	base, ok := s.builtIn(agent)
	draft := agent.State == contracts.AgentStateDraft
	if !ok || draft && !seesDraft(who, agent) {
		return agent, false, store.ErrNotFound
	}
	if draft && text(agent.ById) != who.Person.Id {
		return agent, false, refuse(contracts.ErrorCodeWrongStep, "Only its maker changes a draft. Add it first.")
	}
	if agent.Revision == 0 {
		agent.Name = base.Name
	}
	if change.Revision != agent.Revision {
		return agent, false, changedMeanwhile()
	}
	before := s.agentParts(agent)
	// Nobody changes what they were not shown.
	setup, old := change.Setup, agent.Setup
	if !who.May(contracts.FeatureModels, contracts.LevelView, false) {
		setup.Size, setup.Effort = old.Size, old.Effort
	}
	if !who.May(contracts.FeatureSkills, contracts.LevelView, false) {
		setup.Skills = old.Skills
	}
	if !who.May(contracts.FeatureTools, contracts.LevelView, false) {
		setup.Tools = old.Tools
	}
	if agent.Setup, err = s.cleanSetup(app.Id, base, setup); err != nil {
		return agent, false, err
	}
	if err := s.changeWords(&agent, base, change); err != nil {
		return agent, false, err
	}
	if off := change.TurnedOff; off != nil {
		if agent.CopyOf == nil || draft {
			return agent, false, invalid("Only an agent of your own can be turned off.")
		}
		agent.State = contracts.AgentStateInUse
		if *off {
			agent.State = contracts.AgentStateOff
		}
	}
	for i, part := range s.agentParts(agent) {
		if reflect.DeepEqual(part.value, before[i].value) {
			continue
		}
		// A draft gets no work, so its maker may try everything. Whoever adds it
		// needs the rights.
		if !draft {
			if err := s.mayDiffer(who, app, before[i], part); err != nil {
				return agent, false, err
			}
		}
		differs = true
	}
	if !differs || draft {
		return agent, differs, nil
	}
	if n := change.Restored; n != nil {
		was := contracts.AgentSetup{}
		if *n > 0 {
			i := slices.IndexFunc(agent.Versions, func(v contracts.AgentVersion) bool { return v.Number == *n })
			if i < 0 {
				return agent, false, store.ErrNotFound
			}
			was = agent.Versions[i].Setup
		}
		if !reflect.DeepEqual(was, agent.Setup) {
			return agent, false, invalid("This is not how that version was.")
		}
	}
	s.addVersion(&agent, optionalText(cover(strings.TrimSpace(text(change.Note)))), change.Restored)
	return agent, true, nil
}

func (s *step) addVersion(agent *contracts.Agent, note *string, restored *int) {
	agent.Versions = append(slices.Clone(agent.Versions), contracts.AgentVersion{
		Number: len(agent.Versions) + 1, At: s.Now(), ById: s.person.Id, Setup: agent.Setup,
		Instructions: optionalText(agent.Instructions), Note: note, Restored: restored,
	})
}

// mayDiffer asks for the right that a part of an agent needs.
func (s *step) mayDiffer(who access.Asker, app contracts.App, before, after agentPart) error {
	if err := who.Need(after.needs, contracts.LevelEdit, false); err != nil {
		return err
	}
	if after.name != "tools" {
		return nil
	}
	had := before.value.([]string)
	for _, tool := range after.value.([]string) {
		if !slices.Contains(had, tool) && slices.Contains(orNone(s.toolRules(app).ToolsOff), tool) {
			return refuse(contracts.ErrorCodeNotAllowed, tool+" is off for this app. It is turned on in Tools and isolation.")
		}
	}
	return nil
}

// cleanSetup refuses what does not exist, and leaves out what is as built in.
func (s *step) cleanSetup(appID string, base contracts.AgentDefault, setup contracts.AgentSetup) (clean contracts.AgentSetup, err error) {
	if size := setup.Size; size != nil && *size != base.Size {
		if !size.Valid() || base.Size == contracts.AgentSizeOneAboveWriter ||
			*size == contracts.AgentSizeByTicket || *size == contracts.AgentSizeOneAboveWriter {
			return clean, invalid("This agent cannot have this size of model.")
		}
		clean.Size = size
	}
	if effort := setup.Effort; effort != nil && *effort != base.Effort {
		if !effort.Valid() {
			return clean, invalid("The effort is low, medium or high.")
		}
		clean.Effort = effort
	}
	if setup.Skills != nil {
		// Those that are built in come first, the others as they stand in the list.
		order := slices.Clone(base.Skills)
		for _, skill := range s.defaults.Agents.Skills {
			if skill.Agent == nil && !slices.Contains(order, skill.Key) {
				order = append(order, skill.Key)
			}
		}
		own, err := s.skillsOf(appID)
		if err != nil {
			return clean, err
		}
		for _, skill := range own {
			if skill.State != contracts.SkillStateDraft {
				order = append(order, skill.Id)
			}
		}
		skills, err := picked(*setup.Skills, order, "skill")
		if err != nil {
			return clean, err
		}
		if !slices.Equal(skills, base.Skills) {
			clean.Skills = &skills
		}
	}
	if setup.Tools != nil {
		offered := []string{}
		for name := range s.offeredTools(base.Key) {
			offered = append(offered, name)
		}
		slices.Sort(offered)
		tools, err := picked(*setup.Tools, offered, "tool")
		if err != nil {
			return clean, err
		}
		if !slices.Equal(tools, s.usualTools(base.Key)) {
			clean.Tools = &tools
		}
	}
	return clean, nil
}

// picked are the ones that were chosen, in the order of the list.
func picked(chosen, list []string, what string) ([]string, error) {
	for _, one := range chosen {
		if !slices.Contains(list, one) {
			return nil, invalid("There is no " + what + " “" + one + "” to give to this agent.")
		}
	}
	return slices.DeleteFunc(slices.Clone(list), func(one string) bool { return !slices.Contains(chosen, one) }), nil
}

// restoreModels sets the model of one size back.
func (s *Service) restoreModels(ctx context.Context, who access.Asker, appID string, change contracts.SettingChange) error {
	app, err := store.Get[contracts.App](s.Store, appID)
	if err != nil {
		return err
	}
	old, err := before[*contracts.ModelChoice](change)
	if err != nil {
		return err
	}
	now := contracts.ModelChoices{}
	if app.Models != nil {
		now = *app.Models
	}
	after := now
	switch contracts.ModelSize(text(change.Part)) {
	case contracts.ModelSizeSmall:
		after.Small = old
	case contracts.ModelSizeStandard:
		after.Standard = old
	case contracts.ModelSizeStrong:
		after.Strong = old
	default:
		return store.ErrNotFound
	}
	_, err = s.SetAiTeam(ctx, who, appID, contracts.AiTeamChange{
		Models: &contracts.TeamModelsChange{Before: now, After: after}, Agents: []contracts.TeamAgentChange{},
	})
	return err
}

// restoreAgent sets one thing about an agent back and leaves the rest.
func (s *Service) restoreAgent(ctx context.Context, who access.Asker, id string, change contracts.SettingChange) error {
	agent, err := store.Get[contracts.Agent](s.Store, id)
	if err != nil {
		return err
	}
	to := contracts.TeamAgentChange{Key: agent.Key, Revision: agent.Revision, Setup: agent.Setup}
	switch text(change.Part) {
	case "size":
		to.Setup.Size, err = before[*contracts.AgentSize](change)
	case "effort":
		to.Setup.Effort, err = before[*contracts.Effort](change)
	case "skills":
		to.Setup.Skills, err = before[*[]string](change)
	case "tools":
		to.Setup.Tools, err = before[*[]string](change)
	case "off":
		to.TurnedOff, err = before[*bool](change)
	case "instructions":
		to.Instructions, err = before[*string](change)
	case "when":
		to.When, err = before[*string](change)
	default:
		return store.ErrNotFound
	}
	if err != nil {
		return err
	}
	_, err = s.SetAiTeam(ctx, who, agent.AppId, contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{to}})
	return err
}
