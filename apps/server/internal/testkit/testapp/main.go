// Command testapp puts an app with one repository into an empty data folder, for
// tests that talk to a real server. It is not part of a release.
package main

import (
	"context"
	"encoding/json"
	"log"
	"os"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func main() {
	if len(os.Args) != 4 {
		log.Fatal("testapp <data folder> <folder of the repository> <commit>")
	}
	database, err := store.Open(os.Args[1])
	if err != nil {
		log.Fatal(err)
	}
	app := contracts.App{Name: "Test", Key: "TST", Strategy: "production", PeopleIds: []string{}}
	repository := contracts.Repository{
		Name: "web", Place: os.Args[2], MainBranch: "main", Languages: []string{}, ProtectedFiles: []string{".env*"}, LastGoodCommit: &os.Args[3],
	}
	err = database.Step(context.Background(), func(tx store.Tx) error {
		save := func(object any) error {
			return tx.Save(store.Change{Object: object, Actor: testkit.Engine, Command: contracts.EventCommandCreate})
		}
		if err := save(&app); err != nil {
			return err
		}
		repository.AppId = app.Id
		return save(&repository)
	})
	if err != nil {
		log.Fatal(err)
	}
	if err := database.Close(); err != nil {
		log.Fatal(err)
	}
	if err := json.NewEncoder(os.Stdout).Encode(map[string]string{"app": app.Id, "repository": repository.Id}); err != nil {
		log.Fatal(err)
	}
}
