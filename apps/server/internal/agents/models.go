package agents

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Tool is a coding tool as this computer sees it.
type Tool struct {
	Provider    string
	Connected   bool
	SignedIn    bool
	SpacePassed bool // its closed space passed the test on this computer
	UsedUp      bool // its plan is used up
	// Models are its own models by size. Empty means the built-in ones.
	Models map[contracts.ModelSize]string
}

// Why a setup differs from what was chosen, or cannot start.
const (
	NoteNextSize   = "No model is set for this size, so the next size up is used."
	NoteOtherTool  = "The chosen tool cannot take the work, so another one does."
	NoteLower      = "A smaller model is used, as a person allowed."
	NoteSameModel  = "The same model reads its own size of work, with a new context."
	WaitNoTool     = "No coding tool is connected, signed in and tested on this computer."
	WaitAllUsedUp  = "The plan of every tool that could do this is used up."
	WaitOnlyLower  = "Only a smaller model is free. That needs a yes."
	WaitNoneOfSize = "No ready tool has a model of this size."
)

type picked struct {
	model From[contracts.ModelChoice]
	notes []string
	wait  string
}

// choices are the models set by size.
type choices map[contracts.ModelSize]From[contracts.ModelChoice]

// add puts a set of choices over the ones before.
func (c choices) add(set contracts.ModelChoices, source Source) {
	for i, one := range []*contracts.ModelChoice{set.Small, set.Standard, set.Strong} {
		if one != nil {
			c[sizes[i]] = from(*one, source)
		}
	}
}

func ready(t Tool) bool { return t.Connected && t.SignedIn && t.SpacePassed }

func free(t Tool) bool { return ready(t) && !t.UsedUp }

func usable(tools []Tool, provider string) bool {
	return slices.ContainsFunc(tools, func(t Tool) bool { return t.Provider == provider && free(t) })
}

// modelOf is the own model of a tool for a size, or "". A tool with one default
// model has it for every size when no other tool is ready. Next to other tools
// it does not count as strong, so that strong work never gets less in silence.
func (c Catalog) modelOf(tool Tool, size contracts.ModelSize, tools []Tool) string {
	if len(tool.Models) > 0 {
		return tool.Models[size]
	}
	defaults := c.defaults.Providers.Sizes.Default
	choice := []contracts.ProviderAndModel{defaults.Small, defaults.Standard, defaults.Strong}[slices.Index(sizes, size)]
	if choice[0] == tool.Provider {
		return choice[1]
	}
	others := slices.ContainsFunc(tools, func(t Tool) bool { return t.Provider != tool.Provider && ready(t) })
	if size == contracts.ModelSizeStrong && others {
		return ""
	}
	for _, p := range c.defaults.Providers.Providers {
		if p.Key == tool.Provider {
			return p.Default
		}
	}
	return ""
}

// pick takes the choice for a size, or the next one up. When its tool cannot
// take the work, the next tool does, with the same size or a higher one. The
// tools are in the order of the person.
func (c Catalog) pick(size contracts.ModelSize, set choices, message *contracts.ModelChoice, tools []Tool, lower bool) picked {
	var want *From[contracts.ModelChoice]
	var notes []string
	first := slices.Index(sizes, size)
	if message != nil {
		chosen := from(*message, SourceMessage)
		want = &chosen
	} else {
		for _, s := range sizes[first:] {
			if chosen, ok := set[s]; ok {
				want = &chosen
				if s != size {
					notes = append(notes, NoteNextSize)
				}
				break
			}
		}
	}

	order, skip := tools, ""
	if want != nil {
		if usable(tools, want.Value.Provider) {
			return picked{model: *want, notes: notes}
		}
		skip = want.Value.Provider
		// The tools after the chosen one come first.
		after := slices.IndexFunc(tools, func(t Tool) bool { return t.Provider == skip }) + 1
		order = slices.Concat(tools[after:], tools[:after])
		notes = []string{NoteOtherTool}
	}

	for _, t := range order {
		if t.Provider == skip || !free(t) {
			continue
		}
		for _, s := range sizes[first:] {
			if model := c.modelOf(t, s, tools); model != "" {
				if s != size {
					notes = append(notes, NoteNextSize)
				}
				return picked{model: from(contracts.ModelChoice{Provider: t.Provider, Model: model}, SourceBuiltIn), notes: notes}
			}
		}
	}

	for i := first - 1; i >= 0; i-- {
		for _, t := range order {
			if model := c.modelOf(t, sizes[i], tools); model != "" && free(t) {
				if !lower {
					return picked{wait: WaitOnlyLower}
				}
				return picked{model: from(contracts.ModelChoice{Provider: t.Provider, Model: model}, SourcePerson), notes: []string{NoteLower}}
			}
		}
	}

	switch {
	case !slices.ContainsFunc(tools, ready):
		return picked{wait: WaitNoTool}
	case slices.ContainsFunc(tools, func(t Tool) bool { return ready(t) && t.UsedUp }):
		return picked{wait: WaitAllUsedUp}
	}
	return picked{wait: WaitNoneOfSize}
}

// Choice is the model that work of a size would get from the ready tools, or
// nothing when none can do it.
func (c Catalog) Choice(size contracts.ModelSize, person, app contracts.ModelChoices, tools []Tool) (contracts.ModelChoice, bool) {
	set := choices{}
	set.add(person, SourcePerson)
	set.add(app, SourceApp)
	chosen := c.pick(size, set, nil, tools, true)
	return chosen.model.Value, chosen.wait == ""
}

// Reader is the strong model of another tool that reads the strong work of this
// one, or nothing when there is none.
func (c Catalog) Reader(writer string, tools []Tool) (contracts.ModelChoice, bool) {
	chosen, ok := c.secondOpinion(contracts.ModelChoice{Provider: writer}, choices{}, tools)
	return chosen.model.Value, ok && chosen.model.Value.Provider != writer
}

// secondOpinion picks the model that reads work of the strong size: the strong
// model of another tool, otherwise the one of the writer.
func (c Catalog) secondOpinion(writer contracts.ModelChoice, set choices, tools []Tool) (picked, bool) {
	strong := contracts.ModelSizeStrong
	if chosen, ok := set[strong]; ok && chosen.Value.Provider != writer.Provider && usable(tools, chosen.Value.Provider) {
		return picked{model: chosen}, true
	}
	for _, t := range tools {
		if model := c.modelOf(t, strong, tools); model != "" && t.Provider != writer.Provider && free(t) {
			return picked{model: from(contracts.ModelChoice{Provider: t.Provider, Model: model}, SourceBuiltIn)}, true
		}
	}
	if usable(tools, writer.Provider) {
		return picked{model: from(writer, SourceJob)}, true
	}
	return picked{}, false
}
