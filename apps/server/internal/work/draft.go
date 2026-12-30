package work

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Stages whose document people can read while it is written.
var drafted = []contracts.StageKey{contracts.StageKeyDiscovery, contracts.StageKeyPrd}

// longestDraft is far more than a document has.
const longestDraft = 200_000

// keepDraft keeps the finished sections of a document that an agent writes. They
// stay when the work is stopped, and go when the document is handed in.
func (s *step) keepDraft(run contracts.StageRun, job contracts.Job, draft *contracts.StageDraft) error {
	if draft == nil || job.Copy != nil || job.End != nil || job.BrokeOff != nil ||
		run.State != contracts.StageRunStateRunning || !slices.Contains(drafted, run.Stage) {
		return nil
	}
	if len(draft.Text) > longestDraft {
		return invalid("This draft is too long.")
	}
	kept := contracts.StageDraft{Text: cover(draft.Text)}
	if draft.Section != nil {
		kept.Section = optionalText(short(cover(*draft.Section), 300))
	}
	if run.Draft != nil && run.Draft.Text == kept.Text && text(run.Draft.Section) == text(kept.Section) {
		return nil
	}
	run.Draft = &kept
	return s.save(&run)
}
