package work

import (
	"context"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/documents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	suggestionOpen     = contracts.SuggestionStateOpen
	suggestionAccepted = contracts.SuggestionStateAccepted
	suggestionRejected = contracts.SuggestionStateRejected
	suggestionReplaced = contracts.SuggestionStateReplaced
)

// SuggestChange keeps changes that somebody has to accept first.
func (s *Service) SuggestChange(ctx context.Context, person contracts.Person, cmd contracts.SuggestChangeCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameSuggestChange, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		document, err := store.Get[contracts.Document](st, cmd.DocumentId)
		if err != nil {
			return none, err
		}
		if len(cmd.Changes) == 0 || len(cmd.Changes) > 100 || len([]rune(text(cmd.Why))) > 5000 {
			return none, invalid("Suggest between 1 and 100 changes.")
		}
		if err := st.suggest(document, cmd.Changes, contracts.Suggestion{
			SuggestedBy: contracts.SuggestedByPerson, PersonId: &person.Id, Why: cover(strings.TrimSpace(text(cmd.Why))),
		}); err != nil {
			return none, err
		}
		return done(contracts.ObjectKindDocument, document.Id, document.Revision, contracts.EffectDone), nil
	})
}

func (s *step) suggest(document contracts.Document, changes []contracts.SuggestedChange, by contracts.Suggestion) error {
	for _, change := range changes {
		one, err := suggestionOf(document, change, by)
		if err != nil {
			return err
		}
		if err := s.save(&one); err != nil {
			return err
		}
	}
	return nil
}

// suggestionOf is a change of one part, when it fits the text.
func suggestionOf(document contracts.Document, change contracts.SuggestedChange, one contracts.Suggestion) (contracts.Suggestion, error) {
	was, found := partText(document, change.PartId)
	words := strings.Trim(cover(text(change.Text)), "\n")
	switch change.Kind {
	case contracts.SuggestionKindAdd:
		if words == "" {
			return one, invalid("Write what is new.")
		}
		found = found || change.PartId == nil
	case contracts.SuggestionKindChange:
		if words == "" || words == was {
			return one, invalid("Write what is different.")
		}
	case contracts.SuggestionKindRemove:
		words = ""
	default:
		return one, invalid("A suggestion changes, adds or removes a part.")
	}
	if !found {
		return one, refuse(contracts.ErrorCodeWrongStep, "This part is no longer in the text.")
	}
	one.DocumentId, one.Kind, one.PartId, one.State = document.Id, change.Kind, change.PartId, suggestionOpen
	if words != "" {
		one.Text = &words
	}
	if change.PartId != nil && change.Kind != contracts.SuggestionKindAdd {
		one.Was = &was
	}
	return one, nil
}

// behind says whether the part of an open suggestion has changed since.
func behind(document contracts.Document, one contracts.Suggestion) bool {
	if one.State != suggestionOpen || one.PartId == nil {
		return false
	}
	now, found := partText(document, one.PartId)
	return !found || one.Was != nil && *one.Was != now
}

// AnswerSuggestion puts a suggestion into the text, or leaves it out.
func (s *Service) AnswerSuggestion(ctx context.Context, person contracts.Person, cmd contracts.AnswerSuggestionCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameAnswerSuggestion, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		one, err := store.Get[contracts.Suggestion](st, cmd.SuggestionId)
		if err != nil {
			return none, err
		}
		if one.State != suggestionOpen {
			return none, refuse(contracts.ErrorCodeWrongStep, "Somebody has already answered this suggestion.")
		}
		document, err := store.Get[contracts.Document](st, one.DocumentId)
		if err != nil {
			return none, err
		}
		at := st.Now().UTC()
		one.DecidedById, one.DecidedAt, one.State = &person.Id, &at, suggestionRejected
		if !cmd.Accept {
			if cmd.Why != nil {
				why := cover(strings.TrimSpace(*cmd.Why))
				one.RejectedWhy = &why
			}
			if err := st.save(&one); err != nil {
				return none, err
			}
			return done(contracts.ObjectKindSuggestion, one.Id, one.Revision, contracts.EffectDone), nil
		}
		if one.State = suggestionOpen; behind(document, one) || document.Content == nil {
			return none, refuse(contracts.ErrorCodeWrongStep, "The text has changed since. Reject it, or change the text yourself.")
		}
		parts := plainParts(textParts(document))
		content, ok := "", false
		if one.Kind == contracts.SuggestionKindAdd {
			content, ok = documents.After(*document.Content, parts, text(one.PartId), text(one.Text))
		} else {
			content, ok = documents.Replace(*document.Content, parts, text(one.PartId), text(one.Text))
		}
		if !ok {
			return none, refuse(contracts.ErrorCodeWrongStep, "The text has changed since. Reject it, or change the text yourself.")
		}
		version, err := contracts.CheckChangeDocument(document, document.Revision)
		if err != nil {
			return none, err
		}
		one.State = suggestionAccepted
		if err := st.save(&one); err != nil {
			return none, err
		}
		return st.byPerson(document, version, content)
	})
}

// Suggestions lists what was suggested for a document.
func (s *Service) Suggestions(id string) ([]contracts.Suggestion, error) {
	document, err := store.Get[contracts.Document](s.Store, id)
	if err != nil {
		return nil, err
	}
	all, err := store.List[contracts.Suggestion](s.Store, ofDocument(id))
	for i := range all {
		all[i].Outdated = behind(document, all[i])
	}
	return all, err
}

// openOutside are the suggestions that came from a file and wait for an answer.
func openOutside(r store.Reader, documentID string) ([]contracts.Suggestion, error) {
	all, err := store.List[contracts.Suggestion](r, ofDocument(documentID))
	return slices.DeleteFunc(all, func(one contracts.Suggestion) bool {
		return one.State != suggestionOpen || one.SuggestedBy != contracts.SuggestedByOutside
	}), err
}
