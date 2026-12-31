// Command server is the Asmodeus server.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/api"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/gateway"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/notify"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/rates"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/transfer"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// run serves until the context ends. started gets the address it listens on.
func run(ctx context.Context, s settings, app byApp, started func(address string)) (err error) {
	if err := os.MkdirAll(s.Data, 0o700); err != nil {
		return err
	}
	back, err := transfer.ComeBack(s.Data)
	if err != nil {
		return fmt.Errorf("the data that came back from the team server cannot be put in its place: %w", err)
	}
	database, err := store.Open(s.Data)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, database.Close()) }()
	held := store.Hold(database)
	service, err := work.New(held)
	if err != nil {
		return err
	}
	if err := service.KeepFiles(filepath.Join(s.Data, "files")); err != nil {
		return err
	}
	service.ShowMoneyWith(rates.Open(s.Data))
	signIn := identity.New(service, s.Team)
	begin := func(ctx context.Context) error { return service.SetUp(ctx, s.Data, app.Secret) }
	moves, err := transfer.New(ctx, transfer.Options{Data: s.Data, Store: held, Work: service, Team: s.Team != nil,
		Ways: signIn.Ways, Begin: begin, Moved: func(address, session string) {
			// The page hears it first, because the app ends this server then.
			time.AfterFunc(time.Second, func() { fmt.Printf("Moved %s %s\n", address, session) })
		}})
	if err != nil {
		return err
	}
	if s.Team != nil {
		// Nobody is signed in to a team server without having signed in.
		err = service.EndLocal(ctx)
	} else {
		if back != nil {
			service.ThisIs(back.OwnerID)
		}
		err = begin(ctx)
	}
	if err != nil {
		return err
	}
	if back != nil {
		if err := service.LivesOn(ctx, back.OwnerID, contracts.OrganisationStorageLocal, back.Paused); err != nil {
			return err
		}
		if err := transfer.CameBack(s.Data); err != nil {
			return err
		}
	}
	if err := moves.Start(ctx); err != nil {
		return err
	}
	listener, err := net.Listen("tcp", s.Address)
	if err != nil {
		return err
	}
	timers, stopTimers := context.WithCancel(ctx)
	stopped := make(chan struct{})
	tells := notify.New(service, s.Team)
	go func() {
		defer close(stopped)
		var both sync.WaitGroup
		both.Go(func() { service.Run(timers) })
		both.Go(func() { tells.Run(timers) })
		both.Wait()
	}()
	// The database is closed after the timers and the emails have stopped.
	defer func() {
		stopTimers()
		<-stopped
	}()
	handler := api.New(service, app.Origin)
	handler.SignInWith(signIn)
	handler.MoveWith(moves)
	handler.NotifyWith(tells)
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: time.Minute}
	started(listener.Addr().String())

	served := make(chan error, 1)
	go func() { served <- server.Serve(listener) }()

	select {
	case err := <-served:
		handler.Close()
		return err
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	err = server.Shutdown(shutdownCtx)
	handler.Close()
	if errors.Is(err, context.DeadlineExceeded) {
		return server.Close()
	}
	return err
}

// runGateway passes everything on to the server of the team. The app reads each
// new session from the standard output, and keeps it in the key store.
func runGateway(ctx context.Context, s settings, app byApp, started func(address string)) error {
	handler, err := gateway.New(app.Team.Address, app.Secret, app.Origin, app.Team.Session, func(session string) {
		fmt.Printf("Session %s\n", session)
	})
	if err != nil {
		return err
	}
	if app.Team.Home != "" {
		if err := transfer.TakeRunner(app.Team.Home, s.Data, app.Team.Address); err != nil {
			return fmt.Errorf("the saved work of the agents cannot be brought along: %w", err)
		}
		back := &transfer.Back{Home: app.Team.Home, Own: s.Data, Address: app.Team.Address, Session: handler.Session}
		back.Resume(ctx)
		handler.MoveWith(back)
	}
	listener, err := net.Listen("tcp", s.Address)
	if err != nil {
		return err
	}
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	started(listener.Addr().String())
	stop := context.AfterFunc(ctx, func() { _ = server.Close() })
	defer stop()
	if err := server.Serve(listener); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func main() {
	path := flag.String("settings", "", "settings file")
	fromApp := flag.Bool("app", false, "started by the desktop app, which sends a secret and ends the server with the standard input")
	flag.Parse()
	s, err := loadSettings(*path, os.Getenv)
	if err != nil {
		log.Fatal(err)
	}
	if flag.NArg() > 0 {
		if err := command(s, flag.Args(), os.Stdout); err != nil {
			log.Fatal(err)
		}
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	var app byApp
	if *fromApp {
		var gone <-chan struct{}
		if app, gone, err = startedByApp(os.Stdin); err != nil {
			log.Fatal(err)
		}
		go func() {
			<-gone
			stop()
		}()
	}
	serve := run
	if app.Team != nil {
		serve = runGateway
	}
	if err := serve(ctx, s, app, func(address string) { fmt.Printf("Server listening on http://%s\n", address) }); err != nil {
		log.Fatal(err)
	}
}
