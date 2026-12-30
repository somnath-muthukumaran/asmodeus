package work

import (
	"context"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/documents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// fileOf is where a document stands below the folder of the documents.
func fileOf(_ contracts.ItemKind, number string, kind contracts.DocumentType) string {
	return number + "/" + string(kind) + ".md"
}

const filedIn = "docs/ideas/"

// filed are the documents that outlive the work on them.
var filed = []contracts.DocumentType{
	contracts.DocumentTypeBrief, contracts.DocumentTypeRequirements, contracts.DocumentTypeScreenMap, contracts.DocumentTypeScreen,
}

func filedKey(documentID string) string { return "filed/" + documentID }

// lastFiled is the fingerprint of what last stood in the file of a document.
func lastFiled(r store.Reader, documentID string) (last string, number int, err error) {
	for number = 1; ; number++ {
		one, found, err := keptAs[string](r, filedKey(documentID), number)
		if err != nil || !found {
			return last, number, err
		}
		last = one
	}
}

// FiledDocuments lists what belongs into the repositories of the documents, as
// far as the person may read it. A document waits while somebody has to answer
// to a change that was made in its file.
func (s *Service) FiledDocuments(who access.Asker) ([]contracts.FiledDocument, error) {
	apps, err := store.List[contracts.App](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	places := map[string]string{}
	for _, app := range apps {
		if app.DocsRepositoryId != nil && !app.Archived {
			places[app.Id] = *app.DocsRepositoryId
		}
	}
	all := []contracts.FiledDocument{}
	if len(places) == 0 {
		return all, nil
	}
	ideas, err := store.List[contracts.Idea](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	for _, idea := range ideas {
		repository, found := places[idea.AppId]
		if !found || who.SeeIdea(idea) != nil {
			continue
		}
		written, err := store.List[contracts.Document](s.Store, of(contracts.ItemKindIdea, idea.Id))
		if err != nil {
			return nil, err
		}
		for _, d := range written {
			if d.State != contracts.DocumentStateSigned || d.Content == nil || !slices.Contains(filed, d.Type) {
				continue
			}
			waiting, err := openOutside(s.Store, d.Id)
			if err != nil {
				return nil, err
			}
			if len(waiting) > 0 {
				continue
			}
			last, _, err := lastFiled(s.Store, d.Id)
			if err != nil {
				return nil, err
			}
			one := contracts.FiledDocument{
				DocumentId: d.Id, RepositoryId: repository, File: filedIn + d.File, Content: *d.Content, Title: idea.Number + " " + idea.Title,
			}
			if last != "" {
				one.Filed = &last
			}
			all = append(all, one)
		}
	}
	return all, nil
}

// ReportFiled hears what stands in the files. What a person changed there
// becomes suggestions, so nothing that was signed changes by itself.
func (s *Service) ReportFiled(ctx context.Context, person contracts.Person, who access.Asker, body contracts.FiledReport) ([]contracts.FiledDocument, error) {
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		for _, file := range body.Files {
			if err := who.See(contracts.ObjectKindDocument, file.DocumentId); err != nil {
				return err
			}
			document, err := store.Get[contracts.Document](st, file.DocumentId)
			if err != nil {
				return err
			}
			last, next, err := lastFiled(st, document.Id)
			if err != nil {
				return err
			}
			now := fingerprint(file.Content)
			if now == last {
				continue
			}
			if err := st.keepNumber(filedKey(document.Id), next, now); err != nil {
				return err
			}
			if document.Content != nil && *document.Content == file.Content {
				continue
			}
			if err := st.suggestFromFile(document, file.Content); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.FiledDocuments(who)
}

func (s *step) suggestFromFile(document contracts.Document, content string) error {
	before, err := openOutside(s, document.Id)
	if err != nil {
		return err
	}
	for _, one := range before {
		one.State = suggestionReplaced
		if err := s.save(&one); err != nil {
			return err
		}
	}
	changes := []contracts.SuggestedChange{}
	for _, one := range documents.Changes(plainParts(textParts(document)), content) {
		change := contracts.SuggestedChange{Kind: contracts.SuggestionKind(one.Kind)}
		if one.ID != "" {
			change.PartId = &one.ID
		}
		if one.Text != "" {
			change.Text = &one.Text
		}
		changes = append(changes, change)
	}
	return s.suggest(document, changes, contracts.Suggestion{
		SuggestedBy: contracts.SuggestedByOutside, Why: "The file was changed in the repository.",
	})
}
