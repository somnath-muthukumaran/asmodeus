package work

import (
	"context"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/documents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// said is what a person wrote, without secrets.
func said(words string, most int, missing string) (string, error) {
	words = cover(strings.TrimSpace(words))
	if words == "" || len([]rune(words)) > most {
		return "", invalid(missing)
	}
	return words, nil
}

func ofDocument(id string) store.Of {
	return store.Of{Kind: string(contracts.ObjectKindDocument), ID: id}
}

func done(object contracts.ObjectKind, id string, revision int, effect contracts.Effect) contracts.CommandAnswer {
	return contracts.CommandAnswer{Effect: effect, Object: object, Id: id, Revision: revision, VoidedDecisionIds: []string{}}
}

// CommentOnDocument keeps a comment on words of a document.
func (s *Service) CommentOnDocument(ctx context.Context, person contracts.Person, cmd contracts.CommentOnDocumentCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameCommentOnDocument, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		document, err := store.Get[contracts.Document](st, cmd.DocumentId)
		if err != nil {
			return none, err
		}
		words, err := said(cmd.Text, 5000, "Write a comment first.")
		if err != nil {
			return none, err
		}
		if part, found := partText(document, &cmd.PartId); !found || !documents.Has(part, cmd.Words) {
			return none, refuse(contracts.ErrorCodeWrongStep, "These words are no longer in the text. Select them again.")
		}
		one := contracts.DocumentComment{
			DocumentId: document.Id, PartId: cmd.PartId, Words: cmd.Words, Before: cmd.Before, Version: document.Version,
			PersonId: person.Id, Text: words, Replies: []contracts.DocumentReply{},
		}
		if isTrue(cmd.NotRight) {
			one.NotRight, one.ForClient = cmd.NotRight, cmd.ForClient
		}
		if err := st.save(&one); err != nil {
			return none, err
		}
		return done(contracts.ObjectKindDocumentComment, one.Id, one.Revision, contracts.EffectDone), nil
	})
}

// AnswerComment adds an answer to a comment.
func (s *Service) AnswerComment(ctx context.Context, person contracts.Person, cmd contracts.AnswerCommentCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameAnswerComment, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		one, err := store.Get[contracts.DocumentComment](st, cmd.CommentId)
		if err != nil {
			return none, err
		}
		words, err := said(cmd.Text, 5000, "Write an answer first.")
		if err != nil {
			return none, err
		}
		one.Replies = append(one.Replies, contracts.DocumentReply{PersonId: person.Id, At: st.Now().UTC(), Text: words})
		if err := st.save(&one); err != nil {
			return none, err
		}
		return done(contracts.ObjectKindDocumentComment, one.Id, one.Revision, contracts.EffectDone), nil
	})
}

// ResolveComment marks a comment as resolved, or opens it again.
func (s *Service) ResolveComment(ctx context.Context, person contracts.Person, cmd contracts.ResolveCommentCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameResolveComment, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		one, err := store.Get[contracts.DocumentComment](st, cmd.CommentId)
		if err != nil {
			return none, err
		}
		if cmd.Resolved == (one.ResolvedById != nil) {
			return done(contracts.ObjectKindDocumentComment, one.Id, one.Revision, contracts.EffectNothing), nil
		}
		one.ResolvedById, one.ResolvedAt = nil, nil
		if cmd.Resolved {
			at := st.Now().UTC()
			one.ResolvedById, one.ResolvedAt = &person.Id, &at
		}
		if err := st.save(&one); err != nil {
			return none, err
		}
		return done(contracts.ObjectKindDocumentComment, one.Id, one.Revision, contracts.EffectDone), nil
	})
}

// DocumentComments lists the comments on a document, and which of them lost
// their words.
func (s *Service) DocumentComments(id string) ([]contracts.DocumentComment, error) {
	document, err := store.Get[contracts.Document](s.Store, id)
	if err != nil {
		return nil, err
	}
	all, err := store.List[contracts.DocumentComment](s.Store, ofDocument(id))
	for i := range all {
		part, found := partText(document, &all[i].PartId)
		all[i].Outdated = !found || !documents.Has(part, all[i].Words)
	}
	return all, err
}
