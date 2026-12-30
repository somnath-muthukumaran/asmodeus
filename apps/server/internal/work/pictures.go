package work

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/files"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	// LargestPicture is the most bytes that a picture of a test may have.
	LargestPicture = 5 << 20
	mostPictures   = 20
	// PictureTooLarge is the answer to one above that.
	PictureTooLarge = "This picture is larger than 5 MB."
)

var pictureTypes = []string{"image/png", "image/jpeg", "image/webp"}

// testPicture is what is kept of a picture. Its content is a file.
type testPicture struct {
	contracts.TestPicture
	Delivery    int    `json:"delivery"`
	Content     string `json:"content"`
	Size        int64  `json:"size"`
	Fingerprint string `json:"fingerprint"`
}

func picturesKey(jobID string) string { return "pictures/" + jobID }

// picture finds one by its id, which holds the job that made it.
func (s *step) picture(id string) (testPicture, bool, error) {
	jobID, number, ok := parseCheckpoint(id)
	if !ok {
		return testPicture{}, false, nil
	}
	return keptAs[testPicture](s, picturesKey(jobID), number)
}

// KeepPicture keeps a picture that the tests of a job made.
func (s *Service) KeepPicture(ctx context.Context, person contracts.Person, jobID, token string, delivery int, name string,
	content io.Reader) (one contracts.TestPicture, err error) {
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < ' ' || r == 0x7f {
			return -1
		}
		return r
	}, name))
	if name == "" || utf8.RuneCountInString(name) > 500 || !utf8.ValidString(name) {
		return one, invalid("The picture has no name, or one that is too long.")
	}
	// Asked before anything is read.
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		_, err := st.running(jobID, delivery, token)
		return err
	})
	if err != nil {
		return one, err
	}
	if s.files == nil {
		return one, errors.New("there is no folder for files")
	}
	kept, err := s.files.Keep(io.LimitReader(content, LargestPicture+1))
	if errors.Is(err, files.ErrTooLarge) || err == nil && kept.Size > LargestPicture {
		return one, errors.Join(invalid(PictureTooLarge), s.files.Remove(kept.ID))
	}
	if err != nil {
		return one, err
	}
	used := false
	err = s.isPicture(kept.ID)
	if err == nil {
		err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
			used = false
			if _, err := st.running(jobID, delivery, token); err != nil {
				return err
			}
			key := picturesKey(jobID)
			last, err := lastKept(st, key)
			if err != nil {
				return err
			}
			count := 0
			for n := 1; n <= last; n++ {
				before, _, err := keptAs[testPicture](st, key, n)
				if err != nil {
					return err
				}
				if before.Delivery != delivery {
					continue
				}
				if before.Name == cover(name) && before.Fingerprint == kept.Fingerprint {
					one = before.TestPicture
					return nil
				}
				count++
			}
			if count >= mostPictures {
				return invalid("There are too many pictures.")
			}
			next := testPicture{
				TestPicture: contracts.TestPicture{Id: checkpointID(jobID, last+1), Name: cover(name)},
				Delivery:    delivery, Content: kept.ID, Size: kept.Size, Fingerprint: kept.Fingerprint,
			}
			body, err := json.Marshal(next)
			if err != nil {
				return err
			}
			one, used = next.TestPicture, true
			return st.KeepReport(key, last+1, body)
		})
	}
	if err != nil || !used {
		err = errors.Join(err, s.files.Remove(kept.ID))
	}
	return one, err
}

// isPicture looks at the content. A name says nothing.
func (s *Service) isPicture(id string) error {
	content, err := s.files.Read(id)
	if err != nil {
		return err
	}
	defer func() { _ = content.Close() }()
	first := make([]byte, 512)
	n, err := io.ReadFull(content, first)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		return err
	}
	if !slices.Contains(pictureTypes, http.DetectContentType(first[:n])) {
		return invalid("This is not a PNG, JPEG or WebP picture.")
	}
	return nil
}

// OpenPicture opens a picture, if the tests of this ticket made it.
func (s *Service) OpenPicture(ticketID, id string) (one contracts.Attachment, content *os.File, err error) {
	st := &step{Tx: onlyReads{s.Store}, Service: s}
	found, ok, err := st.picture(id)
	if err != nil {
		return one, nil, err
	}
	if !ok || s.files == nil {
		return one, nil, store.ErrNotFound
	}
	jobID, _, _ := parseCheckpoint(id)
	job, err := store.Get[contracts.Job](st, jobID)
	if err != nil {
		return one, nil, err
	}
	run, err := store.Get[contracts.StageRun](st, job.StageRunId)
	if err != nil {
		return one, nil, err
	}
	if run.ItemKind != contracts.ItemKindTicket || run.ItemId != ticketID {
		return one, nil, store.ErrNotFound
	}
	content, err = s.files.Read(found.Content)
	return contracts.Attachment{Name: fileName(found.Name), Size: &found.Size}, content, err
}

// picturesInUse are the files of all pictures, so that they are not cleared away.
func (s *Service) picturesInUse(needed map[string]bool) error {
	jobs, err := store.List[contracts.Job](s.Store, store.Of{})
	if err != nil {
		return err
	}
	for _, job := range jobs {
		for n := 1; job.RepositoryId != nil; n++ {
			one, found, err := keptAs[testPicture](s.Store, picturesKey(job.Id), n)
			if err != nil {
				return err
			}
			if !found {
				break
			}
			needed[one.Content] = true
		}
	}
	return nil
}
