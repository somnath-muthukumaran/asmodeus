package agents

import "github.com/somnath-muthukumaran/asmodeus/packages/contracts"

var sizes = []contracts.ModelSize{contracts.ModelSizeSmall, contracts.ModelSizeStandard, contracts.ModelSizeStrong}

// stageAgent does the work of a stage.
var stageAgent = map[contracts.StageKey]contracts.AgentKey{
	contracts.StageKeyDiscovery: contracts.AgentKeyShaper,
	contracts.StageKeyPrd:       contracts.AgentKeyShaper,
	contracts.StageKeyMap:       contracts.AgentKeyDesigner,
	contracts.StageKeyScreens:   contracts.AgentKeyDesigner,
	contracts.StageKeySlicing:   contracts.AgentKeyPlanner,
	contracts.StageKeyPlan:      contracts.AgentKeyPlanner,
	contracts.StageKeyTests:     contracts.AgentKeyTester,
	contracts.StageKeyBuild:     contracts.AgentKeyBuilder,
	contracts.StageKeyReview:    contracts.AgentKeyReviewer,
	contracts.StageKeyTesting:   contracts.AgentKeyTester,
	contracts.StageKeyRelease:   contracts.AgentKeyBuilder,
}

func above(size contracts.ModelSize) contracts.ModelSize {
	for i, one := range sizes[:len(sizes)-1] {
		if one == size {
			return sizes[i+1]
		}
	}
	return contracts.ModelSizeStrong
}

func risky(job Job) bool { return job.Ticket != nil && len(job.Ticket.Risks) > 0 }

// writerSize is the size of the work that a reviewer reads.
func (c Catalog) writerSize(job Job) contracts.ModelSize {
	if job.Writer != nil {
		return job.Writer.Size
	}
	writer := stageAgent[job.Stage]
	if job.Stage == contracts.StageKeyReview {
		writer = contracts.AgentKeyBuilder
	}
	return c.plannedSize(c.sizeOf(writer, job), SourceBuiltIn, job).Value
}

// sizeOf is the size that the app set for an agent, or the built-in one.
func (c Catalog) sizeOf(agent contracts.AgentKey, job Job) contracts.AgentSize {
	if set, ok := job.Sizes[agent]; ok {
		return set
	}
	return c.agent(agent).Size
}

// plannedSize is the size of a job before a failed try.
func (c Catalog) plannedSize(agent contracts.AgentSize, source Source, job Job) From[contracts.ModelSize] {
	var size From[contracts.ModelSize]
	switch agent {
	case contracts.AgentSizeByTicket:
		switch {
		case job.Group:
			size = from(contracts.ModelSizeSmall, SourceJob)
		case job.Ticket != nil && job.Ticket.Size != nil:
			size = from(*job.Ticket.Size, SourceTicket)
		default:
			size = from(contracts.ModelSizeStandard, source)
		}
	case contracts.AgentSizeOneAboveWriter:
		size = from(above(c.writerSize(job)), source)
	default:
		size = from(contracts.ModelSize(agent), source)
	}
	if (risky(job) || job.Protected) && size.Value == contracts.ModelSizeSmall {
		size = from(contracts.ModelSizeStandard, SourceBuiltIn)
	}
	return size
}

// size moves a small job that failed its check one size up.
func (c Catalog) size(agent contracts.AgentSize, source Source, job Job) From[contracts.ModelSize] {
	size := c.plannedSize(agent, source, job)
	if size.Value == contracts.ModelSizeSmall && job.Tries > 0 {
		return from(contracts.ModelSizeStandard, SourceJob)
	}
	return size
}

// Work is the agent and the size of a job.
func (c Catalog) Work(job Job) (contracts.AgentKey, contracts.ModelSize) {
	agent := stageAgent[job.Stage]
	if job.Reader {
		agent = contracts.AgentKeyReviewer
	}
	return agent, c.size(c.sizeOf(agent, job), SourceBuiltIn, job).Value
}
