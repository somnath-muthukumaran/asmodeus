package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/transfer"
)

const usage = `these commands exist, both only on the computer of the team server:
  setup-code [--replace]  makes a code with which an organisation moves here
  let-in EMAIL            makes a code with which an Owner signs in who has no other way`

// command does what only somebody on the computer of the server may do. The
// server may run beside it.
func command(s settings, args []string, out io.Writer) (err error) {
	if s.Team == nil {
		return errors.New("this is no team server: its settings have no \"team\"")
	}
	flags := flag.NewFlagSet(args[0], flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	replace := false
	if args[0] == "setup-code" {
		flags.BoolVar(&replace, "replace", false, "")
	}
	if err := flags.Parse(args[1:]); err != nil {
		return errors.New(usage)
	}
	if err := os.MkdirAll(s.Data, 0o700); err != nil {
		return err
	}
	database, err := store.Open(s.Data)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, database.Close()) }()

	var code, what string
	switch {
	case args[0] == "setup-code" && flags.NArg() == 0:
		what = "Enter it in the app under Settings, General, Team server."
		code, err = transfer.SetupCode(s.Data, database, replace, time.Now())
	case args[0] == "let-in" && flags.NArg() == 1:
		what = "Enter it in the app where you sign in, under “Use a code from the server”. Activity shows that it was used."
		code, err = transfer.OwnerCode(s.Data, database, flags.Arg(0), time.Now())
	default:
		return errors.New(usage)
	}
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(out, "%s\n\n%s\nIt works for 24 hours, and an earlier code does not work any more.\n", code, what)
	return err
}
