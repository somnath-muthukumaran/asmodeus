// Package agents says which agent does a job, with which model, skills, tools
// and text, how the work is checked, and where each of these came from. It only
// works with the values that are handed in.
package agents

import (
	"maps"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Source says where a value came from.
type Source string

const (
	SourceBuiltIn  Source = "built_in"
	SourceStrategy Source = "strategy"
	SourceApp      Source = "app"
	SourceAgent    Source = "agent"
	SourceMessage  Source = "message"
	SourcePerson   Source = "person"
	SourceTicket   Source = "ticket"
	SourceJob      Source = "job"
)

// From is a value with its source.
type From[T any] struct {
	Value T      `json:"value"`
	From  Source `json:"from"`
}

func from[T any](value T, source Source) From[T] { return From[T]{value, source} }

// Catalog is what comes built in.
type Catalog struct{ defaults contracts.Defaults }

// Load reads the built-in agents, sizes and strategies.
func Load() (Catalog, error) {
	d, err := contracts.LoadDefaults()
	return Catalog{d}, err
}

// Agents are the six agents.
func (c Catalog) Agents() []contracts.AgentDefault {
	all := slices.Clone(c.defaults.Agents.Agents)
	for i := range all {
		all[i].Skills, all[i].Stages = slices.Clone(all[i].Skills), slices.Clone(all[i].Stages)
	}
	return all
}

// Sizes are the three model sizes.
func (c Catalog) Sizes() []contracts.SizeDefault { return slices.Clone(c.defaults.Agents.Sizes) }

// Strategies are the built-in ones, by key.
func (c Catalog) Strategies() map[string]contracts.Strategy {
	all := maps.Clone(c.defaults.Strategies.Strategies)
	maps.DeleteFunc(all, func(_ string, s contracts.Strategy) bool { return s.Custom })
	return all
}

// Strategy finds a strategy by its key. An own one cannot take the key of a
// built-in one.
func (c Catalog) Strategy(key string, own map[string]contracts.Strategy) (contracts.Strategy, bool) {
	if s, ok := c.Strategies()[key]; ok {
		return s, true
	}
	s, ok := own[key]
	return s, ok
}

// Copy is how an own strategy starts.
func Copy(strategy contracts.Strategy, name string) contracts.Strategy {
	strategy.Name, strategy.Custom = name, true
	return strategy
}

// ForNewApp is the key of the strategy for an answer to the first question.
func (c Catalog) ForNewApp(answer string) (string, bool) {
	for _, a := range c.defaults.Strategies.FirstQuestion.Answers {
		if a.Answer == answer {
			return a.Strategy, true
		}
	}
	return "", false
}

func (c Catalog) agent(key contracts.AgentKey) contracts.AgentDefault {
	for _, a := range c.defaults.Agents.Agents {
		if a.Key == key {
			return a
		}
	}
	return contracts.AgentDefault{}
}
