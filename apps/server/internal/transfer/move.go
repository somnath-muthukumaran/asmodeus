package transfer

import (
	"context"
	"errors"
	"io"
	"log"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// move is what this computer knows of a move to a team server.
type move struct {
	step     contracts.MoveStep
	problem  string
	email    string
	computer string
	ways     contracts.SignInWays
	// secret belongs to the sign-in that goes on, session to the one that
	// succeeded. Both stay in memory.
	secret, session string
}

const (
	beat  = time.Minute
	askIn = 5 * time.Second
)

// Now says where the data lives and how far a move is.
func (t *Transfer) Now() contracts.Move {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.show()
}

// given leaves an empty text out.
func given(text string) *string {
	if text == "" {
		return nil
	}
	return &text
}

func (t *Transfer) show() contracts.Move {
	now := contracts.Move{Step: t.move.step}
	if now.Step == "" {
		now.Step = contracts.MoveStepNone
	}
	now.Problem = given(t.move.problem)
	if now.Step == contracts.MoveStepNone {
		return now
	}
	now.Address, now.Email = given(t.place.Address), given(t.move.email)
	if now.Step == contracts.MoveStepSignIn || now.Step == contracts.MoveStepReady {
		ways := t.move.ways
		now.Ways = &ways
	}
	if now.Step == contracts.MoveStepMoved {
		now.OldData = oldData(t.Data)
	}
	return now
}

// MovedTo is the team server to which the data goes or went, or empty.
func (t *Transfer) MovedTo() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	switch t.place.Step {
	case copying, finishing, moved:
		return t.place.Address
	}
	return ""
}

// BeginMove asks the team server to let the organisation in, and copies everything
// in the background.
func (t *Transfer) BeginMove(ctx context.Context, person contracts.Person, body contracts.MoveStart) (contracts.Move, error) {
	var none contracts.Move
	if t.Team {
		return none, wrongStep("The data is on a team server already.")
	}
	if err := onlyOwner(t.Store, person); err != nil {
		return none, err
	}
	address := strings.TrimSuffix(strings.TrimSpace(body.Address), "/")
	if err := identity.CheckURL(address); err != nil {
		return none, refuse(contracts.ErrorCodeInvalid, "Enter the address of the team server. It begins with https://, or it is on this computer.")
	}
	if _, ok := work.EmailOf(body.Email); !ok {
		return none, refuse(contracts.ErrorCodeInvalid, "Enter a full email address, such as name@company.com.")
	}
	t.acting.Lock()
	defer t.acting.Unlock()
	if err := t.Store.Stopped(); err != nil {
		return none, err
	}
	if t.noted().Step != "" {
		return none, wrongStep("The organisation is moving already.")
	}
	// Who closes the page now does not leave the other side waiting.
	ctx = context.WithoutCancel(ctx)
	if o, found, err := t.Work.Organisation(); err != nil {
		return none, err
	} else if !found || o.Name == "" {
		return none, wrongStep("Give the organisation a name first.")
	}
	paused, err := t.Work.AllPaused()
	if err != nil {
		return none, err
	}
	if err := t.Work.NameEmail(ctx, person, body.Email); err != nil {
		return none, err
	}
	var started contracts.ArrivalStarted
	if err := t.other(address, "", "").ask(ctx, "POST", "/arrival", contracts.ArrivalStart{Code: body.Code, Paused: !paused}, &started); err != nil {
		if isAway(err) {
			return none, wrongStep("The team server does not answer. Check the address.")
		}
		return none, err
	}
	p := place{Step: copying, Address: address, Token: started.Token, OwnerID: person.Id, Paused: !paused}
	t.mu.Lock()
	defer t.mu.Unlock()
	if err := t.note(p); err != nil {
		_, _ = t.other(address, started.Token, "").arrival(ctx, "DELETE")
		return none, err
	}
	email, _ := work.EmailOf(body.Email)
	t.move = move{step: contracts.MoveStepStopping, email: email, ways: started.Ways}
	var background context.Context
	background, t.halt = context.WithCancel(t.life)
	if err := t.pause(ctx, person, p); err != nil {
		t.undo(ctx, "")
		return none, err
	}
	go t.carry(background, p)
	return t.show(), nil
}

// carry stops the agents, copies and compares. Then it waits for the Owner and
// tells the other side that somebody is still here.
func (t *Transfer) carry(ctx context.Context, p place) {
	to := t.other(p.Address, p.Token, "")
	err := t.copyTo(ctx, to)
	for err == nil {
		select {
		case <-ctx.Done():
			return
		case <-time.After(t.beat):
		}
		// A server that is away for a moment may come back.
		if _, asked := to.arrival(ctx, "GET"); isOver(asked) {
			err = wrongStep("The team server did not hear from this computer for too long, and emptied itself. Move again.")
		}
	}
	if ctx.Err() != nil {
		return
	}
	if !isOver(err) {
		log.Printf("the move broke off: %v", err)
	}
	t.acting.Lock()
	defer t.acting.Unlock()
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.place.Token != p.Token || t.place.Step != copying {
		return
	}
	t.undo(context.WithoutCancel(ctx), sentence(err)+" Nothing was moved. You work on this computer as before.")
}

// step moves on, unless the move broke off meanwhile.
func (t *Transfer) step(ctx context.Context, next contracts.MoveStep) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if next == contracts.MoveStepCopying {
		// Nothing changes any more from here on.
		t.Store.Stop(reads(copyingText(t.place.Address)))
	}
	t.move.step = next
	return nil
}

func (t *Transfer) copyTo(ctx context.Context, to other) error {
	if err := t.untilStopped(ctx); err != nil {
		return err
	}
	if err := t.step(ctx, contracts.MoveStepCopying); err != nil {
		return err
	}
	files, err := t.Work.FilesInUse()
	if err != nil {
		return err
	}
	for _, id := range files {
		if err := t.sendFile(ctx, to, id); err != nil {
			return err
		}
	}
	out, in := io.Pipe()
	var sent store.Sums
	go func() {
		var err error
		sent, err = writeEntries(ctx, t.Store, in)
		_ = in.CloseWithError(err)
	}()
	var got store.Sums
	response, err := to.open(ctx, "PUT", "/arrival/records", out, http.Header{"Content-Type": {"application/octet-stream"}})
	_ = out.Close()
	if err != nil {
		return err
	}
	err = readJSON(response.Body, &got)
	if err != nil {
		return err
	}
	if !got.Equal(sent) {
		return wrongStep("What arrived on the team server is not the same as here.")
	}
	return t.step(ctx, contracts.MoveStepSignIn)
}

func (t *Transfer) sendFile(ctx context.Context, to other, id string) error {
	fingerprint, err := t.Work.Files().Fingerprint(id)
	if err != nil {
		return err
	}
	file, err := t.Work.Files().Read(id)
	if err != nil {
		return err
	}
	defer func() { _ = file.Close() }()
	response, err := to.open(ctx, "PUT", "/arrival/files/"+id, file,
		http.Header{"Content-Type": {"application/octet-stream"}, FingerprintHeader: {fingerprint}})
	if err != nil {
		return err
	}
	return response.Body.Close()
}

// noted is what is written down now, without a wait for the other side.
func (t *Transfer) noted() place {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.place
}

// undo goes back to working here. Both locks are held.
func (t *Transfer) undo(ctx context.Context, problem string) {
	p := t.place
	if t.halt != nil {
		t.halt()
	}
	t.move = move{problem: problem}
	go func() { _, _ = t.other(p.Address, p.Token, "").arrival(ctx, "DELETE") }()
	if err := t.forget(); err != nil {
		log.Printf("the end of a move could not be written down: %v", err)
	}
	t.Store.Go()
	if err := t.goOn(ctx, p); err != nil {
		log.Printf("the agents could not go on after a move: %v", err)
	}
}

// at gives what is known of the move when it is at a step.
func (t *Transfer) at(step contracts.MoveStep) (place, move, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.move.step != step {
		return place{}, move{}, wrongStep("The move is not at this point.")
	}
	return t.place, t.move, nil
}

// change notes something about the move, unless it broke off while the other
// side was asked.
func (t *Transfer) change(p place, do func(*move)) (contracts.Move, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.place.Step != p.Step || t.place.Token != p.Token {
		return t.show(), wrongStep("The move is over.")
	}
	do(&t.move)
	return t.show(), nil
}

// ProveSignIn begins a sign-in on the team server. page is what the browser has
// to open, or empty after an email.
func (t *Transfer) ProveSignIn(ctx context.Context, way contracts.SignInWay) (contracts.MovePage, error) {
	var page contracts.MovePage
	t.acting.Lock()
	defer t.acting.Unlock()
	p, m, err := t.at(contracts.MoveStepSignIn)
	if err != nil {
		return page, err
	}
	body := contracts.SignInStart{Way: way, Computer: work.ThisComputer()}
	if way == contracts.SignInWayEmail {
		body.Email = given(m.email)
	}
	var started contracts.SignInStarted
	if err := t.other(p.Address, p.Token, "").ask(ctx, "POST", "/sign-in", body, &started); err != nil {
		return page, wrongStep(sentence(err))
	}
	page.Page = started.Page
	_, err = t.change(p, func(m *move) { m.secret = started.Secret })
	return page, err
}

// ProvenSignIn takes the link that leads back from an email or the browser.
func (t *Transfer) ProvenSignIn(ctx context.Context, link string) (contracts.Move, error) {
	t.acting.Lock()
	defer t.acting.Unlock()
	p, m, err := t.at(contracts.MoveStepSignIn)
	if err != nil {
		return t.Now(), err
	}
	if m.secret == "" {
		return t.Now(), wrongStep("This link belongs to a sign-in that is over. Ask for a new one.")
	}
	var signedIn contracts.SignedIn
	if err := t.other(p.Address, p.Token, "").ask(ctx, "POST", "/sign-in/finish", contracts.SignInFinish{Secret: m.secret, Link: link}, &signedIn); err != nil {
		return t.Now(), wrongStep(sentence(err))
	}
	right := signedIn.Session != nil && strings.EqualFold(signedIn.Email, m.email)
	now, err := t.change(p, func(m *move) {
		m.secret = ""
		if right {
			m.session, m.step = *signedIn.Session, contracts.MoveStepReady
		}
	})
	if err == nil && !right {
		err = wrongStep("You signed in as " + signedIn.Email + ". It has to be " + m.email + ", because that is the Owner who moves.")
	}
	return now, err
}

// FinishMove asks the team server to take over. From before the question until
// the answer only that server knows who has the data.
func (t *Transfer) FinishMove(ctx context.Context) (contracts.Move, error) {
	t.acting.Lock()
	defer t.acting.Unlock()
	p, _, err := t.at(contracts.MoveStepReady)
	if err != nil {
		return t.Now(), err
	}
	p.Step = finishing
	t.mu.Lock()
	if err := t.note(p); err != nil {
		defer t.mu.Unlock()
		return t.show(), err
	}
	t.halt()
	t.move.step = contracts.MoveStepFinishing
	t.mu.Unlock()
	ctx = context.WithoutCancel(ctx)
	t.settle(ctx)
	if t.noted().Step == finishing {
		go t.askUntilKnown(t.life)
	}
	return t.Now(), nil
}

// settle asks for the switch, or for its end when the session of the Owner is
// gone. Only a definite answer settles it. The other side answers a repeated
// question in the same way. acting is held.
func (t *Transfer) settle(ctx context.Context) {
	t.mu.Lock()
	p, session := t.place, t.move.session
	t.mu.Unlock()
	var now contracts.ArrivalNow
	var err error
	if session != "" {
		err = t.other(p.Address, p.Token, session).ask(ctx, "POST", "/arrival/finish", nil, &now)
		if err != nil && !isAway(err) && !isOver(err) {
			// It said no, so the move ends, if the switch has not been made before.
			no := err
			if now, err = t.other(p.Address, p.Token, "").arrival(ctx, "DELETE"); err == nil && !now.Done || isOver(err) {
				t.mu.Lock()
				defer t.mu.Unlock()
				t.undo(ctx, sentence(no)+" Nothing was moved. You work on this computer as before.")
				return
			}
		}
	} else {
		now, err = t.other(p.Address, p.Token, "").arrival(ctx, "DELETE")
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	switch {
	case err == nil && now.Done:
		p.Step, p.Token = moved, ""
		if err := t.note(p); err != nil {
			log.Printf("the end of a move could not be written down: %v", err)
			return
		}
		t.Store.Stop(reads(movedText(p.Address)))
		t.move = move{step: contracts.MoveStepMoved}
		if t.Moved != nil && session != "" {
			t.Moved(p.Address, session)
		}
	case err == nil || isOver(err):
		t.undo(ctx, "The switch did not happen. Nothing was moved. You work on this computer as before.")
	default:
		t.move.problem = "The team server has not answered yet, so nobody knows if the switch happened. This computer keeps asking. Until then nothing can be changed here."
	}
}

func (t *Transfer) askUntilKnown(ctx context.Context) {
	for ctx.Err() == nil {
		t.acting.Lock()
		if t.noted().Step != finishing {
			t.acting.Unlock()
			return
		}
		t.settle(ctx)
		t.acting.Unlock()
		select {
		case <-ctx.Done():
		case <-time.After(t.again):
		}
	}
}

// BreakOffMove goes back to working here. After the switch was asked for, the
// team server says whether that is still possible.
func (t *Transfer) BreakOffMove(ctx context.Context, person contracts.Person) (contracts.Move, error) {
	if err := onlyOwner(t.Store, person); err != nil {
		return t.Now(), err
	}
	t.acting.Lock()
	defer t.acting.Unlock()
	ctx = context.WithoutCancel(ctx)
	switch t.noted().Step {
	case copying:
		t.mu.Lock()
		defer t.mu.Unlock()
		t.undo(ctx, "")
		return t.show(), nil
	case finishing:
		// From now on its end is asked for. The switch may have happened already.
		t.mu.Lock()
		t.move.session = ""
		t.mu.Unlock()
		t.settle(ctx)
		if t.noted().Step == finishing {
			return t.Now(), wrongStep("The team server does not answer, so nobody knows if the switch happened. This computer keeps asking.")
		}
		return t.Now(), nil
	}
	return t.Now(), wrongStep("Nothing is being moved.")
}

// DeleteOldData removes what stayed here after a move. A new start follows.
func (t *Transfer) DeleteOldData(ctx context.Context, person contracts.Person) (contracts.Move, error) {
	if err := onlyOwner(t.Store, person); err != nil {
		return t.Now(), err
	}
	t.acting.Lock()
	defer t.acting.Unlock()
	if t.noted().Step != moved {
		return t.Now(), wrongStep("The data here is in use. It is no old copy.")
	}
	ctx = context.WithoutCancel(ctx)
	if err := errors.Join(t.Store.Store.Clear(ctx), removeFiles(t.Work.Files()), removeAll(earlier(t.Data))); err != nil {
		return t.Now(), err
	}
	t.mu.Lock()
	if err := t.forget(); err != nil {
		defer t.mu.Unlock()
		return t.show(), err
	}
	t.move = move{}
	t.mu.Unlock()
	t.Store.Go()
	return t.Now(), t.Begin(ctx)
}

// oldData names what a move left in a folder.
func oldData(folder string) *contracts.OldData {
	old := &contracts.OldData{Folder: folder, Names: []string{}}
	for _, name := range append([]string{store.FileName, "files"}, names(earlier(folder))...) {
		if exists(filepath.Join(folder, name)) {
			old.Names = append(old.Names, name)
		}
	}
	return old
}
