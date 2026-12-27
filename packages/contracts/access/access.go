// Package access answers one question: may these people see or change something?
// The app answers it in the same way, from the same table.
package access

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Rules hold the built-in table together with what an organisation changed.
type Rules struct {
	features []contracts.AccessFeature
	table    contracts.AccessTable
}

// New puts the changes of an organisation over the defaults.
func New(defaults contracts.AccessDefaults, changes *contracts.AccessTable) Rules {
	r := Rules{defaults.Features, contracts.AccessTable{}}
	for _, f := range defaults.Features {
		g := f.Default
		row := contracts.AccessRow{
			string(contracts.RoleAdmin): g.Admin, string(contracts.RoleLead): g.Lead, string(contracts.RoleProduct): g.Product,
			string(contracts.RoleDesign): g.Design, string(contracts.RoleDeveloper): g.Developer, string(contracts.RoleQa): g.Qa,
		}
		if changes != nil {
			for role, level := range (*changes)[string(f.Key)] {
				if _, known := row[role]; known && slices.Contains(f.Levels, level) {
					row[role] = level
				}
			}
		}
		r.table[string(f.Key)] = row
	}
	return r
}

// Table is the whole table, with the changes in it.
func (r Rules) Table() contracts.AccessTable { return r.table }

// Feature finds a feature by its key.
func (r Rules) Feature(key contracts.Feature) (contracts.AccessFeature, bool) {
	i := slices.IndexFunc(r.features, func(f contracts.AccessFeature) bool { return f.Key == key })
	if i < 0 {
		return contracts.AccessFeature{}, false
	}
	return r.features[i], true
}

var order = []contracts.Level{contracts.LevelOff, contracts.LevelView, contracts.LevelEdit, contracts.LevelOn}

// OfRole is the level of one role. What needs a feature that is off is off too.
func (r Rules) OfRole(role contracts.Role, key contracts.Feature) contracts.Level {
	f, known := r.Feature(key)
	if !known {
		return contracts.LevelOff
	}
	if role == contracts.RoleOwner {
		return f.Levels[len(f.Levels)-1]
	}
	level, known := r.table[string(key)][string(role)]
	if !known || f.Needs != nil && r.OfRole(role, *f.Needs) == contracts.LevelOff {
		return contracts.LevelOff
	}
	return level
}

// Who is a person as far as access goes.
type Who struct {
	Roles []contracts.Role
	// Alone means that nobody else has joined yet. Then everything is allowed.
	Alone bool
}

// Level is the highest one of all roles of a person.
func (r Rules) Level(who Who, key contracts.Feature) contracts.Level {
	roles := who.Roles
	if who.Alone {
		roles = []contracts.Role{contracts.RoleOwner}
	}
	highest := contracts.LevelOff
	for _, role := range roles {
		if level := r.OfRole(role, key); slices.Index(order, level) > slices.Index(order, highest) {
			highest = level
		}
	}
	return highest
}

// May says whether a person may do something: view, edit, or do a single action
// that is on or off. View also allows changing what the person owns.
func (r Rules) May(who Who, key contracts.Feature, wanted contracts.Level, own bool) bool {
	has := r.Level(who, key)
	switch wanted {
	case contracts.LevelView:
		return has != contracts.LevelOff
	case contracts.LevelEdit:
		return has == contracts.LevelEdit || has == contracts.LevelView && own
	case contracts.LevelOn:
		return has == contracts.LevelOn
	}
	return false
}

// RolesWith lists the roles that may do something with the work of others. A
// text that says who may do it names them.
func (r Rules) RolesWith(key contracts.Feature, wanted contracts.Level) []contracts.Role {
	all := []contracts.Role{
		contracts.RoleOwner, contracts.RoleAdmin, contracts.RoleLead, contracts.RoleProduct, contracts.RoleDesign,
		contracts.RoleDeveloper, contracts.RoleQa,
	}
	return slices.DeleteFunc(all, func(role contracts.Role) bool {
		return !r.May(Who{Roles: []contracts.Role{role}}, key, wanted, false)
	})
}

// Change sets one level and what follows from it, and returns what now differs
// from the defaults. It does not ask who may do that.
func (r Rules) Change(defaults contracts.AccessDefaults, key contracts.Feature, role contracts.Role, level contracts.Level) (contracts.AccessTable, bool) {
	f, known := r.Feature(key)
	if _, column := r.table[string(key)][string(role)]; !known || !column || !slices.Contains(f.Levels, level) {
		return nil, false
	}
	r.table[string(key)][string(role)] = level
	if level == contracts.LevelOff {
		for _, other := range r.features {
			if other.Needs != nil && *other.Needs == key {
				r.table[string(other.Key)][string(role)] = contracts.LevelOff
			}
		}
	} else if f.Needs != nil && r.table[string(*f.Needs)][string(role)] == contracts.LevelOff {
		r.table[string(*f.Needs)][string(role)] = contracts.LevelView
	}
	changes := contracts.AccessTable{}
	for name, row := range New(defaults, nil).table {
		for column, before := range row {
			if now := r.table[name][column]; now != before {
				if changes[name] == nil {
					changes[name] = contracts.AccessRow{}
				}
				changes[name][column] = now
			}
		}
	}
	return changes, true
}
