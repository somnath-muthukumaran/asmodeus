package agents

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Route is the model that an agent gets for work of one size. Without a
// provider its work waits.
type Route struct {
	Agent contracts.AgentKey
	Size  contracts.ModelSize
	Model contracts.ModelChoice
}

// Routes says which models the agents use, with the models that a person chose
// and these tools. A smaller model is never taken: that needs a yes.
func (c Catalog) Routes(person contracts.ModelChoices, tools []Tool) []Route {
	set := choices{}
	set.add(person, SourcePerson)
	routes := []Route{}
	for _, agent := range c.Agents() {
		own := []contracts.ModelSize{contracts.ModelSize(agent.Size)}
		switch agent.Size {
		case contracts.AgentSizeByTicket:
			own = sizes
		case contracts.AgentSizeOneAboveWriter:
			own = sizes[1:]
		}
		for _, size := range own {
			chosen := c.pick(size, set, nil, tools, false).model.Value
			// The hardest work is read by another tool, if there is one.
			if agent.Size == contracts.AgentSizeOneAboveWriter && size == contracts.ModelSizeStrong && chosen.Provider != "" {
				if reader, ok := c.secondOpinion(chosen, set, tools); ok {
					chosen = reader.model.Value
				}
			}
			routes = append(routes, Route{Agent: contracts.AgentKey(agent.Key), Size: size, Model: chosen})
		}
	}
	return slices.Clip(routes)
}
