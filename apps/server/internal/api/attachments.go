package api

import (
	"errors"
	"io"
	"mime"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/files"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// uploadTime is how long a file may take on a slow connection.
const uploadTime = 15 * time.Minute

// place reads what an attachment belongs to.
func place(r *http.Request) (contracts.AttachedTo, string, error) {
	kind, id := contracts.AttachedTo(r.URL.Query().Get("itemKind")), r.URL.Query().Get("itemId")
	if !kind.Valid() || id == "" {
		return kind, id, invalid("Name an item: itemKind and itemId.")
	}
	return kind, id, nil
}

func (a *API) attachments(w http.ResponseWriter, r *http.Request) {
	kind, id, err := place(r)
	if err != nil {
		fail(w, err)
		return
	}
	list, err := a.work.Attachments(kind, id)
	answer(w, http.StatusOK, list, err)
}

func (a *API) attachFile(w http.ResponseWriter, r *http.Request) {
	kind, id, err := place(r)
	if err != nil {
		fail(w, err)
		return
	}
	forAgent, err := strconv.ParseBool(r.URL.Query().Get("forAgent"))
	if err != nil {
		fail(w, invalid("Say whether the agent may read it: forAgent=true or false."))
		return
	}
	// Refused before a byte of it is read.
	if r.ContentLength > files.Limit {
		w.Header().Set("Connection", "close")
		fail(w, invalid(work.TooLarge))
		return
	}
	// Not every kind of answer can change its deadline. Then the usual one holds.
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(uploadTime))
	to := contracts.Attachment{ItemKind: kind, ItemId: id, Name: r.URL.Query().Get("name"), ForAgent: forAgent}
	kept, err := a.work.AttachFile(r.Context(), person(r), to, broken{r.Body})
	if errors.Is(err, errBroken) {
		// Nobody is there to read an answer.
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	answer(w, http.StatusCreated, kept, err)
}

var errBroken = errors.New("the file did not arrive completely")

// broken names the error of a request that ended early, so that it is not taken
// for an error of the disk.
type broken struct{ io.Reader }

func (b broken) Read(p []byte) (int, error) {
	n, err := b.Reader.Read(p)
	if err != nil && err != io.EOF {
		err = errBroken
	}
	return n, err
}

func (a *API) removeAttachment(w http.ResponseWriter, r *http.Request) {
	if err := a.work.RemoveAttachment(r.Context(), person(r), r.PathValue("id")); err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// attachedFile sends a file so that no browser ever runs or shows it as a page.
func (a *API) attachedFile(w http.ResponseWriter, r *http.Request) {
	one, content, err := a.work.OpenFile(r.PathValue("id"))
	sendFile(w, one, content, err)
}

// keepPicture takes a picture that the tests of a job made.
func (a *API) keepPicture(w http.ResponseWriter, r *http.Request) {
	delivery, err := strconv.Atoi(r.URL.Query().Get("delivery"))
	if err != nil || delivery < 1 {
		fail(w, invalid("Name the delivery."))
		return
	}
	if r.ContentLength > work.LargestPicture {
		w.Header().Set("Connection", "close")
		fail(w, invalid(work.PictureTooLarge))
		return
	}
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(uploadTime))
	kept, err := a.work.KeepPicture(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), delivery,
		r.URL.Query().Get("name"), broken{r.Body})
	if errors.Is(err, errBroken) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	answer(w, http.StatusOK, kept, err)
}

// jobFile sends an attached file to the runner that works on a job of its item.
func (a *API) jobFile(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("attachmentId")
	if id == "" {
		fail(w, invalid("Name the file with attachmentId."))
		return
	}
	one, content, err := a.work.JobFile(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), id)
	sendFile(w, one, content, err)
}

func sendFile(w http.ResponseWriter, one contracts.Attachment, content *os.File, err error) {
	if err != nil {
		fail(w, err)
		return
	}
	defer func() { _ = content.Close() }()
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": one.Name}))
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	if one.Size != nil {
		w.Header().Set("Content-Length", strconv.FormatInt(*one.Size, 10))
	}
	_, _ = io.Copy(w, content)
}
