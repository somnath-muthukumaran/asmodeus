package work

import (
	"encoding/json"
	"slices"
	"strconv"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/documents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// textParts are the parts of a document. One that was saved before there were
// parts gets numbers as ids, the same ones each time.
func textParts(document contracts.Document) []contracts.DocumentPart {
	if document.Parts != nil || document.Content == nil {
		if document.Parts == nil {
			return []contracts.DocumentPart{}
		}
		return *document.Parts
	}
	n := 0
	return shown(documents.Parts(nil, *document.Content, func() string { n++; return strconv.Itoa(n) }))
}

// inParts splits a new text of a document. Parts that stay keep their ids. A new
// id comes from the revision, so a step that is done again gives the same one.
func inParts(document contracts.Document, content string) []contracts.DocumentPart {
	n := 0
	return shown(documents.Parts(plainParts(textParts(document)), content, func() string {
		n++
		return fingerprint(document.Id + "/" + strconv.Itoa(document.Revision) + "/" + strconv.Itoa(n))[:12]
	}))
}

func plainParts(parts []contracts.DocumentPart) []documents.Part {
	all := make([]documents.Part, len(parts))
	for i, p := range parts {
		all[i] = documents.Part{ID: p.Id, Text: p.Text}
	}
	return all
}

func shown(parts []documents.Part) []contracts.DocumentPart {
	all := make([]contracts.DocumentPart, len(parts))
	for i, p := range parts {
		all[i] = contracts.DocumentPart{Id: p.ID, Text: p.Text}
	}
	return all
}

func partText(document contracts.Document, id *string) (string, bool) {
	if id != nil && document.Type == contracts.DocumentTypeScreenMap {
		if name, found := mapPart(document, *id); found {
			return name, true
		}
	}
	for _, p := range textParts(document) {
		if id != nil && p.Id == *id {
			return p.Text, true
		}
	}
	return "", false
}

// Document reads a document with its parts, and what it is behind.
func (s *Service) Document(who access.Asker, id string) (contracts.Document, error) {
	document, err := store.Get[contracts.Document](s.Store, id)
	if err != nil {
		return document, err
	}
	parts := textParts(document)
	document.Parts = &parts
	if document.OutdatedBy, err = outdatedBy(s.Store, document); err != nil {
		return document, err
	}
	if document.SameScreens, err = s.sameScreens(who, document); err != nil {
		return document, err
	}
	document.Affects, err = s.affected(who, document)
	return document, err
}

// outdatedBy lists the documents that changed since this version was written
// from them, also those further above.
func outdatedBy(r store.Reader, document contracts.Document) (*[]contracts.DocumentRef, error) {
	runs, err := store.List[contracts.StageRun](r, store.Of{})
	if err != nil {
		return nil, err
	}
	found := []contracts.DocumentRef{}
	seen := map[string]bool{document.Id: true}
	var above func(contracts.Document) error
	above = func(d contracts.Document) error {
		for _, run := range slices.Backward(runs) {
			if !slices.ContainsFunc(run.Wrote, func(w contracts.DocumentRef) bool { return w.DocumentId == d.Id && w.Version == d.Version }) {
				continue
			}
			for _, read := range run.Reads {
				if seen[read.DocumentId] {
					continue
				}
				seen[read.DocumentId] = true
				source, err := store.Get[contracts.Document](r, read.DocumentId)
				if notFound(err) {
					continue
				}
				if err != nil {
					return err
				}
				if source.Fingerprint != read.Fingerprint {
					found = append(found, refOf(source))
					continue
				}
				if err := above(source); err != nil {
					return err
				}
			}
			// Only the run that wrote this version last counts.
			return nil
		}
		return nil
	}
	if err := above(document); err != nil || len(found) == 0 {
		return nil, err
	}
	return &found, nil
}

// versionsOf lists all versions of a document, the newest first.
func versionsOf(r store.Reader, id string) ([]contracts.Document, error) {
	current, err := store.Get[contracts.Document](r, id)
	if err != nil {
		return nil, err
	}
	old, err := r.OldDocuments(id)
	if err != nil {
		return nil, err
	}
	all := []contracts.Document{current}
	for _, body := range old {
		var one contracts.Document
		if err := json.Unmarshal(body, &one); err != nil {
			return nil, err
		}
		all = append(all, one)
	}
	for i := range all {
		parts := textParts(all[i])
		all[i].Parts = &parts
	}
	return all, nil
}

// oldScreens lists the versions of a screen before the current one, the newest
// first.
func oldScreens(r store.Reader, id string) ([]contracts.Screen, error) {
	old, err := r.OldDocuments(id)
	if err != nil {
		return nil, err
	}
	all := make([]contracts.Screen, len(old))
	for i, body := range old {
		if err := json.Unmarshal(body, &all[i]); err != nil {
			return nil, err
		}
	}
	return all, nil
}

// Versions lists the versions of a document without their text.
func (s *Service) Versions(id string) ([]contracts.Document, error) {
	all, err := versionsOf(s.Store, id)
	for i := range all {
		all[i].Content, all[i].Parts = nil, nil
	}
	return all, err
}

// Version reads a document as it was.
func (s *Service) Version(id string, version int) (contracts.Document, error) {
	all, err := versionsOf(s.Store, id)
	if err != nil {
		return contracts.Document{}, err
	}
	at := slices.IndexFunc(all, func(d contracts.Document) bool { return d.Version == version })
	if at < 0 {
		return contracts.Document{}, store.ErrNotFound
	}
	return all[at], nil
}
