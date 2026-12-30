package work

import (
	"context"
	"encoding/json"
	"path"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	mostFiles   = 5000
	longestDiff = 1_000_000
	// largestValue keeps each value well below what every database takes.
	largestValue = 8 << 20
)

// checkpoint is what is kept of one. The patches are kept apart, so that a list
// never reads them.
type checkpoint struct {
	contracts.Checkpoint
	From string `json:"from"`
	// Own are the files that the job changed itself.
	Own      []string `json:"own"`
	Delivery int      `json:"delivery"`
}

// patch is the lines of one file in one checkpoint.
type patch struct {
	Patch     *string `json:"patch,omitempty"`
	SinceLast *string `json:"sinceLast,omitempty"`
}

func checkpointsKey(jobID string) string       { return "checkpoints/" + jobID }
func patchKey(jobID string, number int) string { return "patches/" + checkpointID(jobID, number) }
func commitKey(jobID, commit string) string    { return "commit/" + jobID + "/" + commit }
func checkpointID(jobID string, n int) string  { return jobID + "." + strconv.Itoa(n) }

// fileNumber is what the lines of a file are kept under, in the order of the list.
func fileNumber(index int) int { return index + 1 }

func isDelivery(number, current int) bool { return number >= 1 && number <= current }

// parseCheckpoint reads the job and the number out of the id of a checkpoint.
func parseCheckpoint(id string) (jobID string, number int, ok bool) {
	jobID, after, found := strings.Cut(id, ".")
	number, err := strconv.Atoi(after)
	return jobID, number, found && err == nil && number > 0 && checkpointID(jobID, number) == id
}

// lastKept is the highest number that something is kept under, when the numbers
// begin with one and have no gaps. It reads only a few of them.
func lastKept(r store.Reader, key string) (int, error) {
	var failed error
	has := func(n int) bool {
		body, err := r.Report(key, n)
		if err != nil {
			failed = err
		}
		return err == nil && body != nil
	}
	if !has(1) {
		return 0, failed
	}
	low, high := 1, 2
	for has(high) {
		low, high = high, high*2
	}
	for high-low > 1 {
		if middle := (low + high) / 2; has(middle) {
			low = middle
		} else {
			high = middle
		}
	}
	return low, failed
}

func keptAs[T any](r store.Reader, key string, number int) (value T, found bool, err error) {
	body, err := r.Report(key, number)
	if err != nil || body == nil {
		return value, false, err
	}
	return value, true, json.Unmarshal(body, &value)
}

// checkpointsOf lists those of a job, the oldest first.
func checkpointsOf(r store.Reader, jobID string) ([]checkpoint, error) {
	all := []checkpoint{}
	for n := 1; ; n++ {
		one, found, err := keptAs[checkpoint](r, checkpointsKey(jobID), n)
		if err != nil || !found {
			return all, err
		}
		all = append(all, one)
	}
}

func shownCheckpoints(all []checkpoint) []contracts.Checkpoint {
	shown := make([]contracts.Checkpoint, len(all))
	for i, one := range all {
		shown[i] = one.Checkpoint
	}
	return shown
}

func checkFiles(files []contracts.FilePatch) error {
	if len(files) > mostFiles {
		return invalid("There are too many files.")
	}
	seen := map[string]bool{}
	for _, one := range files {
		name := one.File.Path
		if name == "" || name == "." || strings.HasPrefix(name, "/") || strings.ContainsRune(name, 0) ||
			path.Clean(name) != name || slices.Contains(strings.Split(name, "/"), "..") {
			return invalid("A file is named by its place in the repository.")
		}
		if seen[name] {
			return invalid("A file is named twice.")
		}
		seen[name] = true
		if one.File.Added < 0 || one.File.Deleted < 0 {
			return invalid("A number of lines cannot be below zero.")
		}
		for _, diff := range []*string{one.Patch, one.SinceLast} {
			if diff != nil && utf8.RuneCountInString(*diff) > longestDiff {
				return invalid("The lines of a file are too long. Leave them out.")
			}
		}
	}
	return nil
}

func coveredPatch(diff *string) *string {
	if diff == nil {
		return nil
	}
	covered := coverPatch(*diff)
	return &covered
}

// KeepCheckpoint keeps what a job has changed so far. The same commit sent again
// gets the one that is kept.
func (s *Service) KeepCheckpoint(ctx context.Context, person contracts.Person, jobID, token string,
	body contracts.NewCheckpoint) (kept contracts.Checkpoint, err error) {
	// Only the job changes, so that open pages load it again.
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		job, err := st.running(jobID, body.Delivery, token)
		if err != nil {
			return err
		}
		if !isDelivery(body.Delivery, job.Delivery) {
			return invalid("Name the delivery.")
		}
		if job.RepositoryId == nil || *job.RepositoryId != body.RepositoryId {
			return invalid("This job does not change this repository.")
		}
		if len(body.Commit) > 100 || len(body.From) > 100 {
			return invalid("This is not a commit.")
		}
		if err := checkFiles(body.Files); err != nil {
			return err
		}
		number, found, err := keptAs[int](st, commitKey(jobID, body.Commit), 1)
		if err != nil {
			return err
		}
		if found {
			one, _, err := keptAs[checkpoint](st, checkpointsKey(jobID), number)
			kept = one.Checkpoint
			return err
		}
		if number, err = lastKept(st, checkpointsKey(jobID)); err != nil {
			return err
		}
		number++
		one := checkpoint{From: body.From, Delivery: body.Delivery, Checkpoint: contracts.Checkpoint{
			Id: checkpointID(jobID, number), JobId: jobID, Number: number, At: st.Now().UTC(),
			RepositoryId: body.RepositoryId, Commit: body.Commit, Files: []contracts.ChangedFile{},
		}}
		for _, file := range body.Files {
			one.Files = append(one.Files, file.File)
			if file.Own {
				one.Own = append(one.Own, file.File.Path)
			}
		}
		encoded, err := json.Marshal(one)
		if err != nil {
			return err
		}
		if len(encoded) > largestValue {
			return invalid("The names of the files are too long.")
		}
		if err := st.KeepReport(checkpointsKey(jobID), number, encoded); err != nil {
			return err
		}
		for i, file := range body.Files {
			if file.Patch == nil && file.SinceLast == nil {
				continue
			}
			encoded, err := json.Marshal(patch{coveredPatch(file.Patch), coveredPatch(file.SinceLast)})
			if err != nil {
				return err
			}
			if err := st.KeepReport(patchKey(jobID, number), fileNumber(i), encoded); err != nil {
				return err
			}
		}
		if err := st.keep(commitKey(jobID, body.Commit), number); err != nil {
			return err
		}
		kept = one.Checkpoint
		return st.save(&job)
	})
	return kept, err
}
