package work

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func fingerprint(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

// write gives a document new text. A signed version is never changed, and a
// review starts over.
func write(document *contracts.Document, version int, content string) {
	if version != document.Version || document.State == contracts.DocumentStateInReview {
		document.State = contracts.DocumentStateWriting
	}
	document.Version, document.Content, document.Fingerprint = version, &content, fingerprint(content)
}

// ChangeDocument saves a document that a person changed.
func (s *Service) ChangeDocument(ctx context.Context, person contracts.Person, cmd contracts.ChangeDocumentCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameChangeDocument, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		document, err := store.Get[contracts.Document](st, cmd.DocumentId)
		if err != nil {
			return none, err
		}
		version, err := contracts.CheckChangeDocument(document, cmd.Revision)
		var refusal *contracts.Refusal
		if errors.As(err, &refusal) && refusal.Code == contracts.ErrorCodeConflict {
			return none, &Conflict{Message: refusal.Message, Sent: cmd, Saved: document}
		}
		if err != nil {
			return none, err
		}
		write(&document, version, cmd.Content)
		document.AuthorId = &person.Id
		if cmd.Facts != nil {
			document.Facts = *cmd.Facts
		}
		if err := st.save(&document); err != nil {
			return none, err
		}
		voided, err := st.outdate(refOf(document), "")
		if err != nil {
			return none, err
		}
		return contracts.CommandAnswer{
			Effect: contracts.EffectDone, Object: contracts.ObjectKindDocument, Id: document.Id,
			Revision: document.Revision, VoidedDecisionIds: voided,
		}, nil
	})
}

// outdate voids every yes that covers the old text, and marks the work that was
// built on it, except in the stage run that wrote the new text.
func (s *step) outdate(changed contracts.DocumentRef, writer string) ([]string, error) {
	cards, err := store.List[contracts.Decision](s, store.Of{})
	if err != nil {
		return nil, err
	}
	voided, err := s.void(contracts.VoidedBy(cards, changed))
	if err != nil {
		return nil, err
	}
	runs, err := store.List[contracts.StageRun](s, store.Of{})
	if err != nil {
		return nil, err
	}
	for _, run := range contracts.ReadOld(runs, changed) {
		if run.Id == writer {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return nil, err
		}
		waitingMerge := run.Stage == contracts.StageKeyRelease && run.State == contracts.StageRunStateWaiting
		for _, job := range jobs {
			switch {
			case job.End != nil:
				continue
			case waitingMerge:
				err = s.endJob(job, contracts.JobEndCancelled)
			case job.Computer != nil:
				job.OutOfDate = true
				err = s.save(&job)
			}
			if err != nil {
				return nil, err
			}
		}
		if waitingMerge {
			if err := s.sendBackRun(run, "A document it was built on has changed."); err != nil {
				return nil, err
			}
		}
	}
	return voided, nil
}
