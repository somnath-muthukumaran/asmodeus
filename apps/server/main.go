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
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
)

// run serves until the context ends. started gets the address it listens on.
func run(ctx context.Context, s settings, app byApp, started func(address string)) (err error) {
	if err := os.MkdirAll(s.Data, 0o700); err != nil {
		return err
	}
	database, err := store.Open(s.Data)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, database.Close()) }()
	service, err := work.New(database)
	if err != nil {
		return err
	}
	if err := service.KeepFiles(filepath.Join(s.Data, "files")); err != nil {
		return err
	}
	if err := service.SetUp(ctx, s.Data, app.Secret); err != nil {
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
	handler.SignInWith(identity.New(service, s.Team))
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
