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
	if len(os.Args) != 4 && len(os.Args) != 5 {
		log.Fatal("testapp <data folder> <folder of the repository> <commit> [<file with more about the app>]")
	}
	var more struct {
		Strategy string
		Models   *contracts.ModelChoices
		// Run is how it starts. The id of the repository is filled in here.
		Run      *contracts.RunPart
		Commands json.RawMessage
	}
	if len(os.Args) == 5 {
		body, err := os.ReadFile(os.Args[4])
		if err != nil {
			log.Fatal(err)
		}
		if err := json.Unmarshal(body, &more); err != nil {
			log.Fatal(err)
		}
	}
	database, err := store.Open(os.Args[1])
	if err != nil {
		log.Fatal(err)
	}
	app := contracts.App{Name: "Test", Key: "TST", Strategy: "production", PeopleIds: []string{}}
	repository := contracts.Repository{
		Name: "web", Place: os.Args[2], MainBranch: "main", Languages: []string{}, ProtectedFiles: []string{".env*"}, LastGoodCommit: &os.Args[3],
	}
	if more.Strategy != "" {
		app.Strategy = more.Strategy
	}
	app.Models = more.Models
	if len(more.Commands) > 0 {
		if err := json.Unmarshal(more.Commands, &repository.Commands); err != nil {
			log.Fatal(err)
		}
	}
	err = database.Step(context.Background(), func(tx store.Tx) error {
		save := func(object any) error {
			return tx.Save(store.Change{Object: object, Actor: testkit.Engine, Command: contracts.EventCommandCreate})
		}
		if err := save(&app); err != nil {
			return err
		}
		repository.AppId = app.Id
		if err := save(&repository); err != nil || more.Run == nil {
			return err
		}
		more.Run.RepositoryId = repository.Id
		app.RunRecipe = &contracts.RunRecipe{Parts: []contracts.RunPart{*more.Run}}
		return save(&app)
	})
	if err != nil {
		log.Fatal(err)
	}
	if err := database.Close(); err != nil {
		log.Fatal(err)
	}
	if err := json.NewEncoder(os.Stdout).Encode(map[string]any{"app": app.Id, "repository": repository.Id, "recipe": app.RunRecipe}); err != nil {
		log.Fatal(err)
	}
}
