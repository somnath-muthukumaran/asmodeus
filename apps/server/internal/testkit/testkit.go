// Package testkit prepares data for tests. Only tests import it.
package testkit

import (
	"context"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Engine is who writes the data of a test.
var Engine = contracts.Actor{Kind: contracts.ActorKindEngine}

// Save stores new or changed objects in one step.
func Save(t testing.TB, s store.Store, objects ...any) {
	t.Helper()
	err := s.Step(context.Background(), func(tx store.Tx) error {
		for _, object := range objects {
			if err := tx.Save(store.Change{Object: object, Actor: Engine, Command: contracts.EventCommandCreate}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// Get reads one object.
func Get[T any](t testing.TB, r store.Reader, id string) T {
	t.Helper()
	object, err := store.Get[T](r, id)
	if err != nil {
		t.Fatal(err)
	}
	return object
}

// List reads all objects of one type.
func List[T any](t testing.TB, r store.Reader) []T {
	t.Helper()
	list, err := store.List[T](r, store.Of{})
	if err != nil {
		t.Fatal(err)
	}
	return list
}

// Person adds an active person with the roles.
func Person(t testing.TB, s store.Store, name string, roles ...contracts.Role) contracts.Person {
	t.Helper()
	p := contracts.Person{Name: name, Roles: roles, Status: contracts.PersonStatusActive, AppIds: []string{}}
	Save(t, s, &p)
	return p
}

// App adds an app with one repository.
func App(t testing.TB, s store.Store, key, strategy string) (contracts.App, contracts.Repository) {
	t.Helper()
	app := contracts.App{Name: "App " + key, Key: key, Strategy: strategy, PeopleIds: []string{}}
	Save(t, s, &app)
	commit := "abc123"
	repository := contracts.Repository{
		AppId: app.Id, Name: "server", Place: "/code", MainBranch: "main", Languages: []string{},
		ProtectedFiles: []string{}, LastGoodCommit: &commit,
	}
	test := "npm test"
	repository.Commands.Test = &test
	Save(t, s, &repository)
	return app, repository
}

// Document adds a document of an item.
func Document(t testing.TB, s store.Store, kind contracts.ItemKind, itemID string, content string) contracts.Document {
	t.Helper()
	d := contracts.Document{
		ItemKind: kind, ItemId: itemID, Type: contracts.DocumentTypeRequirements, Version: 1, File: "x/requirements.md",
		Content: &content, Fingerprint: "before", State: contracts.DocumentStateWriting, Facts: []contracts.Fact{},
	}
	Save(t, s, &d)
	return d
}

// Card adds an open card about an item.
func Card(t testing.TB, s store.Store, kind contracts.DecisionKind, itemKind contracts.ItemKind, itemID string,
	roles []contracts.Role, documents ...contracts.Document) contracts.Decision {
	t.Helper()
	d := contracts.Decision{
		Kind: kind, ItemKind: contracts.ObjectKind(itemKind), ItemId: itemID, Question: "Is this right?", Reason: "A test",
		Facts: []string{}, Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{},
		Rule: contracts.DecisionRuleOneIsEnough, MayDecide: roles, Signatures: []contracts.Signature{},
		AfterYes: "yes", AfterNo: "no", State: contracts.DecisionStateWaiting,
	}
	for _, doc := range documents {
		d.Versions = append(d.Versions, contracts.DocumentRef{DocumentId: doc.Id, Version: doc.Version, Fingerprint: doc.Fingerprint})
	}
	Save(t, s, &d)
	return d
}
