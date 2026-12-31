package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"strings"
)

// byApp is what the desktop app sends in the first line of the standard input.
// There it is in no file, no environment and no list of programs.
type byApp struct {
	// Secret is new at every start. Nothing is answered without it.
	Secret string `json:"secret"`
	// Origin is the one of the pages of the app.
	Origin string `json:"origin"`
	// Team is the server of the organisation, when it has one. Nothing is kept
	// on this computer then.
	Team *teamOfApp `json:"team"`
}

type teamOfApp struct {
	Address string `json:"address"`
	// Session is what an earlier sign-in left. It is empty before the first.
	Session string `json:"session"`
	// Home is the folder in which this computer keeps data without a team server.
	Home string `json:"home"`
}

// startedByApp reads that line. ended is closed when the input is: the app is
// gone then, also when it crashed.
func startedByApp(input io.Reader) (app byApp, ended <-chan struct{}, err error) {
	lines := bufio.NewReader(io.LimitReader(input, 1<<20))
	line, err := lines.ReadString('\n')
	if err != nil {
		return app, nil, errors.New("the app sent no line at the start")
	}
	if err := json.Unmarshal([]byte(line), &app); err != nil {
		return app, nil, errors.New("the first line of the app cannot be read")
	}
	if len(app.Secret) < 32 || strings.ContainsAny(app.Secret, " \t\r\n,") {
		return app, nil, errors.New("the secret of the app is too short")
	}
	gone := make(chan struct{})
	go func() {
		defer close(gone)
		_, _ = io.Copy(io.Discard, input)
	}()
	return app, gone, nil
}
