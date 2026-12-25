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
	} {
		if err := decode(files, "defaults/"+file.name, file.into); err != nil {
			return Defaults{}, fmt.Errorf("%s: %w", file.name, err)
		}
	}
	for _, check := range []func() error{d.checkAccess, d.checkDecisions, d.checkStrategies, d.checkAgents} {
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
	stages := map[StrategyStageKey]bool{}
	for _, s := range d.Strategies.Stages {
		stages[s.Key] = true
	}
	for _, decision := range d.Decisions.Decisions {
		for _, role := range decision.Roles {
			if !slices.Contains(d.Access.Roles, role) {
				return fmt.Errorf("decisions.json: %s: unknown role “%s”", decision.Key, role)
			}
		}
		if s := decision.StrategyStage; s != nil && !stages[*s] {
			return fmt.Errorf("decisions.json: %s: unknown strategy stage “%s”", decision.Key, *s)
		}
	}
	return nil
}

func (d Defaults) agentKeys() map[string]bool {
	keys := map[string]bool{}
	for _, a := range d.Agents.Agents {
		keys[a.Key] = true
	}
	return keys
}

func (d Defaults) checkStrategies() error {
	agents := d.agentKeys()
	known := func(where string, keys []string) error {
		for _, key := range keys {
			if !agents[key] {
				return fmt.Errorf("strategies.json: %s: unknown agent “%s”", where, key)
			}
		}
		return nil
	}
	for _, stage := range d.Strategies.Stages {
		if err := known(string(stage.Key), stage.Agents); err != nil {
			return err
		}
	}
	for _, name := range slices.Sorted(maps.Keys(d.Strategies.Strategies)) {
		strategy := d.Strategies.Strategies[name]
		if err := known(name, strategy.AgentsOff); err != nil {
			return err
		}
		var depths, decidedBy map[string]string
		if err := convert(strategy.Stages, &depths); err != nil {
			return err
		}
		if err := convert(strategy.DecidedBy, &decidedBy); err != nil {
			return err
		}
		for _, stage := range slices.Sorted(maps.Keys(depths)) {
			if _, decided := decidedBy[stage]; decided && depths[stage] == string(StageDepthOff) {
				return fmt.Errorf("strategies.json: %s: stage “%s” is off and must not have decidedBy", name, stage)
			}
		}
	}
	return nil
}

// convert turns a struct of named stages into a map that can be walked.
func convert(from, into any) error {
	data, err := json.Marshal(from)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, into)
}

func (d Defaults) checkAgents() error {
	agents := d.agentKeys()
	skills, groups := map[string]bool{}, map[string]bool{}
	for _, s := range d.Agents.Skills {
		skills[s.Key] = true
	}
	for _, g := range d.Agents.Groups {
		groups[g.Key] = true
	}
	model := func(where, key string) error {
		if _, ok := d.Agents.Models[key]; !ok {
			return fmt.Errorf("agents.json: %s: unknown model “%s”", where, key)
		}
		return nil
	}
	known := func(where, kind string, set map[string]bool, keys ...string) error {
		for _, key := range keys {
			if !set[key] {
				return fmt.Errorf("agents.json: %s: unknown %s “%s”", where, kind, key)
			}
		}
		return nil
	}

	for _, a := range d.Agents.Agents {
		models := []string{a.Model, a.Fallback}
		for _, sub := range a.SubAgents {
			if sub.Model != nil {
				models = append(models, *sub.Model)
			}
		}
		for _, key := range models {
			if err := model(a.Key, key); err != nil {
				return err
			}
		}
		if err := known(a.Key, "group", groups, a.Group); err != nil {
			return err
		}
		if err := known(a.Key, "skill", skills, a.Skills...); err != nil {
			return err
		}
	}
	for _, s := range d.Agents.Skills {
		if err := known(s.Key, "agent", agents, s.AlwaysFor...); err != nil {
			return err
		}
	}
	for _, t := range d.Agents.Tools {
		if err := known(t.Name, "agent", agents, t.Agents...); err != nil {
			return err
		}
	}
	return known("permissionDefaults", "agent", agents, slices.Sorted(maps.Keys(d.Agents.PermissionDefaults))...)
}
