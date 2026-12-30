// Command dev prepares a sample organisation for development. It is not part of
// a release.
package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
)

// identifier is the one of the desktop app, which names its data folder.
const identifier = "io.github.somnath-muthukumaran.asmodeus"

const usage = "go run ./dev fill --data <folder> [--alone] [--people <file>]"

func main() {
	log.SetFlags(0)
	if len(os.Args) < 2 || os.Args[1] != "fill" {
		log.Fatal(usage)
	}
	flags := flag.NewFlagSet("fill", flag.ExitOnError)
	data := flags.String("data", "", "an empty data folder")
	alone := flags.Bool("alone", false, "Niklaus is the only person")
	people := flags.String("people", "", "file for a session of each person")
	_ = flags.Parse(os.Args[2:])
	if *data == "" || flags.NArg() > 0 {
		log.Fatal(usage)
	}
	if err := run(*data, *alone, *people); err != nil {
		log.Fatal(err)
	}
}

// session is how a test signs in as a person.
type session struct {
	ID      string `json:"id"`
	Session string `json:"session"`
}

func run(folder string, alone bool, peopleFile string) (err error) {
	usual, err := usualFolders()
	if err != nil {
		return err
	}
	if err := checkFolder(folder, usual); err != nil {
		return err
	}
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return err
	}
	database, err := store.Open(folder)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, database.Close()) }()

	sessions := map[string]session{}
	err = fill(context.Background(), database, alone, func(tx store.Tx, name, id string) error {
		if peopleFile == "" {
			return nil
		}
		token := newSession()
		sessions[name] = session{id, token}
		return tx.SetSession(work.Hash(token), id)
	})
	if err != nil {
		return err
	}
	// The app sees by this file that no coding tool may be started here.
	if err := os.WriteFile(filepath.Join(folder, "sample"), nil, 0o600); err != nil || peopleFile == "" {
		return err
	}
	return writeSecret(peopleFile, sessions)
}

func newSession() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// writeSecret writes a file that only this user can read, also when there was one.
func writeSecret(path string, value any) error {
	body, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, err = file.Write(append(body, '\n'))
	return errors.Join(err, file.Close())
}

// usualFolders are where the server and the desktop app keep the real data.
func usualFolders() ([]string, error) {
	config, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	folders := []string{
		filepath.Join(config, "asmodeus"),
		// On macOS the app keeps its data here, on Linux under the next one.
		filepath.Join(config, identifier),
		filepath.Join(home, ".local", "share", identifier),
	}
	if share := os.Getenv("XDG_DATA_HOME"); share != "" {
		folders = append(folders, filepath.Join(share, identifier))
	}
	return folders, nil
}

// checkFolder refuses the real data and everything inside it.
func checkFolder(folder string, usual []string) error {
	target, err := resolve(folder)
	if err != nil {
		return err
	}
	for _, one := range usual {
		real, err := resolve(one)
		if err != nil {
			return err
		}
		// The disk of a Mac does not tell capitals apart.
		inside, err := filepath.Rel(strings.ToLower(real), strings.ToLower(target))
		if err == nil && inside != ".." && !strings.HasPrefix(inside, ".."+string(filepath.Separator)) {
			return fmt.Errorf("%s is where Asmodeus keeps real data. Choose another folder", folder)
		}
	}
	return nil
}

// resolve follows the links of the part of a path that exists.
func resolve(path string) (string, error) {
	path, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	rest := ""
	for {
		real, err := filepath.EvalSymlinks(path)
		if err == nil {
			return filepath.Join(real, rest), nil
		}
		parent := filepath.Dir(path)
		if !errors.Is(err, fs.ErrNotExist) || parent == path {
			return "", err
		}
		path, rest = parent, filepath.Join(filepath.Base(path), rest)
	}
}
