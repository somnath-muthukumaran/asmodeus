package agents

import (
	"fmt"
	"maps"
	"slices"
	"strconv"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Job is the work that needs a setup.
type Job struct {
	// Languages are those of the repository it works in, or that it reviews.
	Languages []string
	Stage     contracts.StageKey
	Reader    bool // checks the document of the stage
	Ticket    *contracts.Ticket
	// Tries are the extra tries already used on this stage.
	Tries     int
	Group     bool // one group of a batch
	Protected bool // changes protected files
	// Writer is what wrote the work that is read. Nil when not known.
	Writer *Wrote
	// TriesChoice and Last are those of the idea of the ticket.
	TriesChoice contracts.TriesChoice
	Last        bool
	// Sizes are those that the app set for its agents.
	Sizes map[contracts.AgentKey]contracts.AgentSize
}

// Wrote is the size and model that wrote a piece of work.
type Wrote struct {
	Size  contracts.ModelSize
	Model contracts.ModelChoice
}

// App is what an app sets for itself.
type App struct {
	Models    contracts.ModelChoices
	Rules     string
	SkillsOff []string
	Tools     map[string]bool // by name
	Never     []string        // commands
}

// OwnAgent is an agent as the team changed it: a copy, or one of the six.
type OwnAgent struct {
	contracts.Agent
	Models contracts.ModelChoices
}

// Message is the message of a person, with what was chosen for it.
type Message struct {
	Text   string
	Model  *contracts.ModelChoice
	Effort contracts.Effort
	Tools  map[string]bool
}

// Text is a named piece of text.
type Text struct {
	Title string
	Body  string
}

// Input is everything a setup is made from.
type Input struct {
	Job         Job
	StrategyKey string
	Strategy    contracts.Strategy // the one the work started with
	App         App
	Agent       *OwnAgent
	Message     Message
	Person      contracts.ModelChoices
	Tools       []Tool // in the order of the person
	LowerYes    bool   // a person allowed a smaller model
	Skills      []contracts.Skill
	// Repositories are the AGENTS.md of each repository the task touches.
	Repositories []Text
	// Briefing is the ticket, documents and pages.
	Briefing []Text
}

// Setup is all that one job works with. It can be saved, and does not change
// when what it was made from changes.
type Setup struct {
	Agent  From[string]              `json:"agent"`
	Size   From[contracts.ModelSize] `json:"size"`
	Tool   From[string]              `json:"tool"`
	Model  From[string]              `json:"model"`
	Effort From[contracts.Effort]    `json:"effort"`
	Skills []Skill                   `json:"skills"`
	Tools  []From[string]            `json:"tools"`
	Checks Checks                    `json:"checks"`
	// Waits says why the job cannot start. Empty when it can.
	Waits string   `json:"waits,omitempty"`
	Notes []string `json:"notes,omitempty"`
	// Layers are the text without the base instructions.
	Layers []Layer `json:"layers"`
}

// Skill is one skill of a setup.
type Skill struct {
	Key      string `json:"key"`
	Name     string `json:"name"`
	Baseline bool   `json:"baseline"`
	From     Source `json:"from"`
}

// Checks say how the work is checked.
type Checks struct {
	Strategy     From[string]               `json:"strategy"`
	Depth        From[contracts.StageDepth] `json:"depth"`
	SecondReader From[bool]                 `json:"secondReader"`
	CopiesAtOnce From[int]                  `json:"copiesAtOnce"`
	BudgetUSD    From[float64]              `json:"budgetUSD"`
	Ticket       *TicketChecks              `json:"ticket,omitempty"`
}

// TicketChecks is what happens to the ticket of the job.
type TicketChecks struct {
	Class       From[contracts.TicketClass] `json:"class"`
	Reviewers   From[int]                   `json:"reviewers"`
	PersonTries From[bool]                  `json:"personTries"`
	TesterWalks From[bool]                  `json:"testerWalks"`
	Tests       From[contracts.TestScope]   `json:"tests"`
	TestsBy     From[contracts.AgentKey]    `json:"testsBy"`
	Waits       From[[]contracts.GateKey]   `json:"waits"`
}

// documentStages write a document. gateOf is the gate that it leads to.
var (
	documentStages = []contracts.StageKey{
		contracts.StageKeyDiscovery, contracts.StageKeyPrd, contracts.StageKeyMap, contracts.StageKeyScreens,
		contracts.StageKeySlicing, contracts.StageKeyPlan, contracts.StageKeyTests,
	}
	gateOf = map[contracts.StageKey]contracts.GateKey{
		contracts.StageKeyDiscovery: contracts.GateKeyWhat,
		contracts.StageKeyPrd:       contracts.GateKeyWhat,
		contracts.StageKeyMap:       contracts.GateKeyLook,
		contracts.StageKeyScreens:   contracts.GateKeyLook,
		contracts.StageKeySlicing:   contracts.GateKeyPlanPrice,
	}
)

// For works out the setup of a job.
func (c Catalog) For(in Input) (Setup, error) {
	kind, ok := stageAgent[in.Job.Stage]
	if !ok {
		return Setup{}, fmt.Errorf("unknown stage “%s”", in.Job.Stage)
	}
	if in.Job.Reader {
		kind = contracts.AgentKeyReviewer
	}
	agent := from(string(kind), SourceBuiltIn)
	var own OwnAgent
	if in.Agent != nil {
		own = *in.Agent
		agent = from(own.Key, SourceAgent)
		kind = contracts.AgentKey(own.Key)
		if own.CopyOf != nil {
			kind = *own.CopyOf
		}
	}
	base := c.agent(kind)
	if base.Key == "" {
		return Setup{}, fmt.Errorf("unknown agent “%s”", kind)
	}

	agentSize, sizeSource := base.Size, SourceBuiltIn
	if set := own.Setup.Size; set != nil && *set != base.Size {
		agentSize, sizeSource = *set, SourceAgent
	}
	s := Setup{Agent: agent, Size: c.size(agentSize, sizeSource, in.Job), Effort: from(base.Effort, SourceBuiltIn)}
	if own.Setup.Effort != nil {
		s.Effort = from(*own.Setup.Effort, SourceAgent)
	}
	if in.Message.Effort != "" {
		s.Effort = from(in.Message.Effort, SourceMessage)
	}

	model := c.model(in, s.Size.Value, agentSize, own)
	s.Tool, s.Model = from(model.model.Value.Provider, model.model.From), from(model.model.Value.Model, model.model.From)
	s.Notes, s.Waits = model.notes, model.wait

	s.Skills = c.skills(in, base, own)
	s.Tools = c.tools(in, kind, own)
	s.Checks = checks(in)
	s.Layers = c.layers(in, kind, own, s.Skills)
	return s, nil
}

func (c Catalog) model(in Input, size contracts.ModelSize, agentSize contracts.AgentSize, own OwnAgent) picked {
	set := choices{}
	set.add(in.Person, SourcePerson)
	set.add(in.App.Models, SourceApp)
	standing := maps.Clone(set)
	set.add(own.Models, SourceAgent)

	if agentSize != contracts.AgentSizeOneAboveWriter || c.writerSize(in.Job) != contracts.ModelSizeStrong {
		return c.pick(size, set, in.Message.Model, in.Tools, in.LowerYes)
	}

	var writer contracts.ModelChoice
	if in.Job.Writer != nil {
		writer = in.Job.Writer.Model
	} else {
		writer = c.pick(contracts.ModelSizeStrong, standing, nil, in.Tools, in.LowerYes).model.Value
	}
	var result picked
	found := false
	// A model chosen by name for the message or the agent counts as it is.
	if in.Message.Model == nil && own.Models.Strong == nil && writer.Provider != "" {
		result, found = c.secondOpinion(writer, set, in.Tools)
	}
	if !found {
		result = c.pick(size, set, in.Message.Model, in.Tools, in.LowerYes)
	}
	if result.wait == "" && result.model.Value == writer {
		result.notes = append(result.notes, NoteSameModel)
	}
	return result
}

// skills are the baseline ones of the stage, then those of the agent.
func (c Catalog) skills(in Input, base contracts.AgentDefault, own OwnAgent) []Skill {
	names := map[string]string{}
	for _, d := range c.defaults.Agents.Skills {
		names[d.Key] = d.Name
	}
	var result []Skill
	seen := map[string]bool{}
	add := func(key, name string, baseline bool, source Source) {
		if !seen[key] {
			seen[key] = true
			result = append(result, Skill{key, name, baseline, source})
		}
	}
	for _, key := range c.baseline(in.Job) {
		add(key, names[key], true, SourceBuiltIn)
	}
	for _, one := range ofLanguages(in.Job) {
		add(one.key, one.name, true, SourceBuiltIn)
	}

	for _, s := range in.Skills {
		names[s.Id] = s.Name
	}
	off := func(key string) bool {
		return slices.Contains(in.App.SkillsOff, key) || slices.ContainsFunc(in.Skills, func(s contracts.Skill) bool {
			return s.Id == key && s.State != contracts.SkillStateInUse
		})
	}
	keys, source := base.Skills, SourceBuiltIn
	if own.Setup.Skills != nil {
		keys, source = *own.Setup.Skills, SourceAgent
	}
	for _, key := range keys {
		if name, known := names[key]; known && !off(key) {
			add(key, name, false, source)
		}
	}
	// Skills that the team gave to this agent or to this stage.
	agent := string(base.Key)
	if own.Key != "" {
		agent = own.Key
	}
	for _, s := range in.Skills {
		if !off(s.Id) && (slices.Contains(s.AgentIds, agent) || slices.Contains(s.AlwaysForStage, in.Job.Stage)) {
			add(s.Id, s.Name, false, SourceAgent)
		}
	}
	return result
}

// tools are the tools that are on for the agent. What the app turned off stays
// off.
func (c Catalog) tools(in Input, kind contracts.AgentKey, own OwnAgent) []From[string] {
	var result []From[string]
	for _, t := range c.defaults.Agents.Tools {
		if !t.Connected {
			continue
		}
		on := from(t.EveryAgent || slices.Contains(t.Agents, string(kind)), SourceBuiltIn)
		if t.Default == contracts.ToolDefaultDefaultAlwaysOn {
			on.Value = true
		} else {
			if value, ok := in.App.Tools[t.Name]; ok {
				on = from(value, SourceApp)
			}
			if own.Setup.Tools != nil {
				on = from(slices.Contains(*own.Setup.Tools, t.Name), SourceAgent)
			}
			if value, ok := in.Message.Tools[t.Name]; ok {
				on = from(value, SourceMessage)
			}
			if value, ok := in.App.Tools[t.Name]; ok && !value {
				on = from(false, SourceApp)
			}
		}
		if on.Value {
			result = append(result, from(t.Name, on.From))
		}
	}
	return result
}

func depth(stages contracts.StrategyStages, stage contracts.StageKey) contracts.StageDepth {
	return map[contracts.StageKey]contracts.StageDepth{
		contracts.StageKeyDiscovery: stages.Discovery,
		contracts.StageKeyPrd:       stages.Prd,
		contracts.StageKeyMap:       stages.Ux,
		contracts.StageKeyScreens:   stages.Ux,
		contracts.StageKeySlicing:   stages.Slicing,
		contracts.StageKeyPlan:      stages.Plan,
		contracts.StageKeyTests:     stages.Build,
		contracts.StageKeyBuild:     stages.Build,
		contracts.StageKeyRelease:   stages.Release,
	}[stage]
}

func checks(in Input) Checks {
	strategy, job := in.Strategy, in.Job
	result := Checks{
		Strategy:     from(in.StrategyKey, SourceStrategy),
		Depth:        from(depth(strategy.Stages, job.Stage), SourceStrategy),
		SecondReader: from(slices.Contains(documentStages, job.Stage) && contracts.SecondReader(strategy, gateOf[job.Stage]), SourceStrategy),
		CopiesAtOnce: from(strategy.CopiesAtOnce, SourceStrategy),
		BudgetUSD:    from(strategy.TicketBudgetUSD, SourceStrategy),
	}
	if job.Ticket == nil {
		return result
	}
	rules := contracts.RulesFor(strategy, *job.Ticket, job.TriesChoice, job.Last)
	ticket := TicketChecks{
		Class:       from(rules.Class, SourceTicket),
		Reviewers:   from(rules.Reviewers, SourceStrategy),
		PersonTries: from(rules.PersonTries, SourceStrategy),
		TesterWalks: from(rules.TesterWalks, SourceStrategy),
		Tests:       from(rules.Tests, SourceStrategy),
		TestsBy:     from(rules.TestsBy, SourceStrategy),
		Waits:       from(rules.Waits, SourceStrategy),
	}
	if job.TriesChoice != "" {
		ticket.PersonTries.From = SourcePerson
	}
	set := map[contracts.TicketClass]int{
		contracts.ClassNormal: strategy.Reviewers.Normal,
		contracts.ClassRisky:  strategy.Reviewers.Risky,
		contracts.ClassSmall:  strategy.Reviewers.Small,
	}
	if rules.Reviewers != set[rules.Class] {
		ticket.Reviewers.From = SourceBuiltIn
	}
	if rules.Class == contracts.ClassRisky && strategy.Lands == contracts.LandsMain {
		ticket.PersonTries.From = SourceBuiltIn
	}
	result.Ticket = &ticket
	return result
}

// Origin says where one value of a setup came from. It holds no text of the
// layers, so a page may show it.
type Origin struct {
	Name  string `json:"name"`
	Value string `json:"value"`
	From  Source `json:"from"`
}

// Origins lists every value of a setup with its source.
func (s Setup) Origins() []Origin {
	var all []Origin
	add := func(name string, value any, source Source) {
		all = append(all, Origin{name, fmt.Sprint(value), source})
	}
	add("agent", s.Agent.Value, s.Agent.From)
	add("size", s.Size.Value, s.Size.From)
	add("tool", s.Tool.Value, s.Tool.From)
	add("model", s.Model.Value, s.Model.From)
	add("effort", s.Effort.Value, s.Effort.From)
	for _, skill := range s.Skills {
		add("skill", skill.Name, skill.From)
	}
	for _, tool := range s.Tools {
		add("may use", tool.Value, tool.From)
	}
	k := s.Checks
	add("strategy", k.Strategy.Value, k.Strategy.From)
	add("depth", k.Depth.Value, k.Depth.From)
	add("second reader", k.SecondReader.Value, k.SecondReader.From)
	add("copies at once", k.CopiesAtOnce.Value, k.CopiesAtOnce.From)
	add("budget", strconv.FormatFloat(k.BudgetUSD.Value, 'f', -1, 64), k.BudgetUSD.From)
	if t := k.Ticket; t != nil {
		add("class", t.Class.Value, t.Class.From)
		add("reviewers", t.Reviewers.Value, t.Reviewers.From)
		add("person tries", t.PersonTries.Value, t.PersonTries.From)
		add("tester walks", t.TesterWalks.Value, t.TesterWalks.From)
		add("tests", t.Tests.Value, t.Tests.From)
		add("tests by", t.TestsBy.Value, t.TestsBy.From)
		add("waits at", t.Waits.Value, t.Waits.From)
	}
	add("text", "Base instructions", SourceBuiltIn)
	for _, layer := range s.Layers {
		add("text", layer.Title, layer.From)
	}
	return all
}
