package work

import (
	"context"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// ownStages are the stages whose document a person may hand in.
var ownStages = map[contracts.OwnDocument]contracts.StageKey{
	contracts.OwnDocumentRequirements: contracts.StageKeyPrd,
	contracts.OwnDocumentScreenMap:    contracts.StageKeyMap,
	contracts.OwnDocumentSplit:        contracts.StageKeySlicing,
}

// isOwn says whether a person wrote the document of a stage.
func isOwn(idea contracts.Idea, stage contracts.StageKey) bool {
	return idea.OwnDocuments != nil && slices.ContainsFunc(*idea.OwnDocuments, func(d contracts.OwnDocument) bool { return ownStages[d] == stage })
}

// BringDocument takes a document that a person wrote. The agent of its stage
// checks it and does not write it again.
func (s *Service) BringDocument(ctx context.Context, person contracts.Person, cmd contracts.BringDocumentCommand) (contracts.CommandAnswer, error) {
	content, err := said(cmd.Content, 200_000, "Put in the text of the document, up to 200,000 signs.")
	if err != nil {
		return contracts.CommandAnswer{}, err
	}
	stage, known := ownStages[cmd.Type]
	if !known {
		return contracts.CommandAnswer{}, invalid("Hand in requirements, a screen map or a list of tickets.")
	}
	return s.run(ctx, person, contracts.CommandNameBringDocument, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		it, err := load(st, contracts.ItemKindIdea, cmd.IdeaId)
		if err != nil {
			return none, err
		}
		w, err := workOf(st, it)
		if err != nil {
			return none, err
		}
		runs, err := runsOf(st, it.kind, it.id())
		if err != nil {
			return none, err
		}
		run, ran := latestRun(runs, stage)
		effect, err := contracts.CheckBring(w, ran && !run.SentBack)
		if err != nil {
			return none, err
		}
		if it.idea.OwnDocuments == nil {
			it.idea.OwnDocuments = &[]contracts.OwnDocument{}
		}
		if !slices.Contains(*it.idea.OwnDocuments, cmd.Type) {
			*it.idea.OwnDocuments = append(*it.idea.OwnDocuments, cmd.Type)
		}
		_, strategy, err := st.strategyFor(it, runs, stage)
		if err != nil {
			return none, err
		}
		if !ideaStageOn(*it.idea, strategy, stage) {
			return none, refuse(contracts.ErrorCodeWrongStep, "The strategy “"+strategy.Name+"” works without this document.")
		}
		if err := st.save(it.idea); err != nil {
			return none, err
		}
		ref, err := st.writeDocument(it.kind, it.id(), contracts.HandedDocument{Type: contracts.DocumentType(cmd.Type), Content: content})
		if err != nil {
			return none, err
		}
		document, err := store.Get[contracts.Document](st, ref.DocumentId)
		if err != nil {
			return none, err
		}
		document.AuthorId = &person.Id
		if err := st.save(&document); err != nil {
			return none, err
		}
		voided, err := st.outdate(document, "")
		if err != nil {
			return none, err
		}
		if len(runs) > 0 {
			if err := st.advance(it.kind, it.id()); err != nil {
				return none, err
			}
		}
		answer := done(contracts.ObjectKindDocument, document.Id, document.Revision, effect)
		answer.VoidedDecisionIds = append(answer.VoidedDecisionIds, voided...)
		return answer, nil
	})
}

// keepOwn puts the text of a person in the place of what an agent hands in for
// it. Points, facts, screens and tickets are what the agent read out of it.
func (s *step) keepOwn(run contracts.StageRun, handed contracts.HandedDocument) (contracts.HandedDocument, error) {
	if run.ItemKind != contracts.ItemKindIdea || handed.Type != stageDocument[run.Stage] {
		return handed, nil
	}
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil || !isOwn(*it.idea, run.Stage) {
		return handed, err
	}
	documents, err := store.List[contracts.Document](s, of(run.ItemKind, run.ItemId))
	if err != nil {
		return handed, err
	}
	for _, d := range documents {
		if d.Type == handed.Type && d.Content != nil {
			handed.Content = *d.Content
		}
	}
	return handed, nil
}

// missing is what agents did not find in the documents of a person that a gate
// covers.
func (s *step) missing(it item, gate contracts.GateKey) ([]string, error) {
	lines := []string{}
	if it.idea == nil {
		return lines, nil
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return nil, err
	}
	for _, stage := range ideaOrder {
		run, ok := latestRun(runs, stage)
		if !ok || !isOwn(*it.idea, stage) || !slices.Contains(covered[gate], stageDocument[stage]) {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return nil, err
		}
		reports, err := s.reports(jobs)
		if err != nil {
			return nil, err
		}
		for _, r := range reports {
			if r.Findings == nil {
				continue
			}
			for _, f := range *r.Findings {
				lines = append(lines, "Missing: "+f.Text)
			}
		}
	}
	return lines, nil
}

// agentWrites lets the agent of a stage change the text of a person: they sent it
// back and said what they want.
func (s *step) agentWrites(it item, stage contracts.StageKey) error {
	if it.idea == nil || !isOwn(*it.idea, stage) {
		return nil
	}
	left := slices.DeleteFunc(slices.Clone(*it.idea.OwnDocuments), func(d contracts.OwnDocument) bool { return ownStages[d] == stage })
	it.idea.OwnDocuments = &left
	return s.save(it.idea)
}
