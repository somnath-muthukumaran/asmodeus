package contracts

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"maps"
	"slices"
)

//go:embed defaults/*.json
var defaultFiles embed.FS

// Defaults is what a new organisation starts with.
type Defaults struct {
	Access        AccessDefaults
	Decisions     DecisionDefaults
	Strategies    StrategyDefaults
	Agents        AgentDefaults
	Tools         ToolDefaults
	Notifications NotificationDefaults
	Providers     ProviderDefaults
}

// LoadDefaults reads the built-in files and checks that they agree.
func LoadDefaults() (Defaults, error) {
	return loadDefaults(defaultFiles)
}

func loadDefaults(files fs.FS) (Defaults, error) {
	var d Defaults
	for _, file := range []struct {
		name string
		into any
	}{
		{"access.json", &d.Access},
		{"decisions.json", &d.Decisions},
		{"strategies.json", &d.Strategies},
		{"agents.json", &d.Agents},
		{"tools.json", &d.Tools},
		{"notifications.json", &d.Notifications},
		{"providers.json", &d.Providers},
	} {
		if err := decode(files, "defaults/"+file.name, file.into); err != nil {
			return Defaults{}, fmt.Errorf("%s: %w", file.name, err)
		}
	}
	for _, check := range []func() error{d.checkAccess, d.checkDecisions, d.checkStrategies, d.checkAgents, d.checkProviders} {
		if err := check(); err != nil {
			return Defaults{}, err
		}
	}
	return d, nil
}

func decode(files fs.FS, path string, into any) error {
	file, err := files.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	decoder := json.NewDecoder(file)
	decoder.DisallowUnknownFields()
	return decoder.Decode(into)
}

func (d Defaults) checkAccess() error {
	features := map[Feature]bool{}
	for _, f := range d.Access.Features {
		features[f.Key] = true
	}
	for _, f := range d.Access.Features {
		g := f.Default
		levels := map[Role]Level{
			RoleAdmin: g.Admin, RoleLead: g.Lead, RoleProduct: g.Product,
			RoleDesign: g.Design, RoleDeveloper: g.Developer, RoleQa: g.Qa,
		}
		for _, role := range d.Access.Roles {
			if role == RoleOwner {
				continue
			}
			if !slices.Contains(f.Levels, levels[role]) {
				return fmt.Errorf("access.json: %s: %s has level “%s”, which is not one of its levels", f.Key, role, levels[role])
			}
		}
		if f.Needs != nil && !features[*f.Needs] {
			return fmt.Errorf("access.json: %s: needs unknown feature “%s”", f.Key, *f.Needs)
		}
	}
	return nil
}

func (d Defaults) checkDecisions() error {
	for _, decision := range d.Decisions.Decisions {
		for _, role := range decision.Roles {
			if !slices.Contains(d.Access.Roles, role) {
				return fmt.Errorf("decisions.json: %s: unknown role “%s”", decision.Key, role)
			}
		}
		if g := decision.Gate; g != nil && !slices.Contains(d.Decisions.Gates, *g) {
			return fmt.Errorf("decisions.json: %s: unknown gate “%s”", decision.Key, *g)
		}
	}
	for _, gate := range d.Decisions.Gates {
		if !slices.ContainsFunc(d.Decisions.Decisions, func(x DecisionDefault) bool { return x.Gate != nil && *x.Gate == gate }) {
			return fmt.Errorf("decisions.json: gate “%s” has no decision", gate)
		}
	}
	return nil
}

func (d Defaults) agentKeys() map[string]bool {
	keys := map[string]bool{}
	for _, a := range d.Agents.Agents {
		keys[string(a.Key)] = true
	}
	return keys
}

// known returns an error for the first key that is not in the set.
func known(where, kind string, set map[string]bool, keys ...string) error {
	for _, key := range keys {
		if !set[key] {
			return fmt.Errorf("%s: unknown %s “%s”", where, kind, key)
		}
	}
	return nil
}

func (d Defaults) checkStrategies() error {
	agents, stages := d.agentKeys(), map[string]bool{}
	for _, stage := range d.Strategies.Stages {
		stages[string(stage.Key)] = true
		for _, agent := range stage.Agents {
			if err := known("strategies.json: "+string(stage.Key), "agent", agents, string(agent)); err != nil {
				return err
			}
		}
	}
	var gates []GateKey
	for _, gate := range d.Strategies.Gates {
		if err := known("strategies.json: "+string(gate.Key), "stage", stages, string(gate.After)); err != nil {
			return err
		}
		if !slices.Contains(d.Decisions.Gates, gate.Key) {
			return fmt.Errorf("strategies.json: unknown gate “%s”", gate.Key)
		}
		gates = append(gates, gate.Key)
	}
	for _, gate := range d.Decisions.Gates {
		if !slices.Contains(gates, gate) {
			return fmt.Errorf("strategies.json: gate “%s” is missing", gate)
		}
	}
	for _, answer := range d.Strategies.FirstQuestion.Answers {
		if _, ok := d.Strategies.Strategies[answer.Strategy]; !ok {
			return fmt.Errorf("strategies.json: firstQuestion: unknown strategy “%s”", answer.Strategy)
		}
	}
	return nil
}

func (d Defaults) checkAgents() error {
	agents, skills, permissions, stages := d.agentKeys(), map[string]bool{}, map[string]bool{}, map[string]bool{}
	// Tools and skills may also belong to the built-in agent.
	everyone := maps.Clone(agents)
	everyone[d.Agents.BuiltIn.Key] = true
	for _, s := range d.Agents.Skills {
		skills[s.Key] = true
	}
	for _, p := range d.Agents.Permissions {
		permissions[string(p.Key)] = true
	}
	// Reading documents is work of an agent, but no stage of a strategy.
	stages[string(AgentStageDocuments)] = true
	for _, s := range d.Strategies.Stages {
		stages[string(s.Key)] = true
	}

	for _, a := range d.Agents.Agents {
		where := "agents.json: " + string(a.Key)
		if err := known(where, "skill", skills, a.Skills...); err != nil {
			return err
		}
		for _, stage := range a.Stages {
			if err := known(where, "stage", stages, string(stage)); err != nil {
				return err
			}
		}
	}
	for _, s := range d.Agents.Skills {
		for _, stage := range s.AlwaysForStage {
			if !stage.Valid() {
				return fmt.Errorf("agents.json: %s: unknown stage “%s”", s.Key, stage)
			}
		}
		if s.Agent != nil {
			if err := known("agents.json: "+s.Key, "agent", everyone, *s.Agent); err != nil {
				return err
			}
		}
	}
	for _, t := range d.Agents.Tools {
		if err := known("agents.json: "+t.Name, "agent", everyone, t.Agents...); err != nil {
			return err
		}
	}
	for _, agent := range slices.Sorted(maps.Keys(d.Agents.PermissionDefaults)) {
		if err := known("agents.json: permissionDefaults", "agent", agents, agent); err != nil {
			return err
		}
		var answers map[string]string
		if err := convert(d.Agents.PermissionDefaults[agent], &answers); err != nil {
			return err
		}
		if err := known("agents.json: "+agent, "permission", permissions, slices.Sorted(maps.Keys(answers))...); err != nil {
			return err
		}
	}
	return nil
}

// convert turns a struct of named fields into a map that can be walked.
func convert(from, into any) error {
	data, err := json.Marshal(from)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, into)
}

func (d Defaults) checkProviders() error {
	models := map[string]map[string]bool{}
	for _, p := range d.Providers.Providers {
		models[p.Key] = map[string]bool{}
		for _, m := range p.Models {
			models[p.Key][m.Key] = true
		}
		if err := known("providers.json: "+p.Key, "model", models[p.Key], p.Default); err != nil {
			return err
		}
	}
	sizes := d.Providers.Sizes.Default
	for _, choice := range []ProviderAndModel{sizes.Small, sizes.Standard, sizes.Strong} {
		if len(choice) != 2 {
			return fmt.Errorf("providers.json: sizes: a choice is a provider and a model, not %q", choice)
		}
		if models[choice[0]] == nil {
			return fmt.Errorf("providers.json: sizes: unknown provider “%s”", choice[0])
		}
		if err := known("providers.json: sizes", "model", models[choice[0]], choice[1]); err != nil {
			return err
		}
	}
	return nil
}
