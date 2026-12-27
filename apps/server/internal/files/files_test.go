package files

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
	"testing/iotest"
)

func open(t *testing.T) (*Folder, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "files")
	f, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	return f, path
}

func names(t *testing.T, path string) (names []string) {
	t.Helper()
	entries, err := os.ReadDir(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	return names
}

func TestKeepAndRemove(t *testing.T) {
	f, path := open(t)
	content := []byte("some text")
	file, err := f.Keep(bytes.NewReader(content))
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(content)
	if file.Size != 9 || file.Fingerprint != hex.EncodeToString(sum[:]) {
		t.Errorf("%+v", file)
	}
	read, err := f.Read(file.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer read.Close()
	if got, _ := io.ReadAll(read); !bytes.Equal(got, content) {
		t.Errorf("%s", got)
	}
	if info, _ := os.Stat(filepath.Join(path, file.ID)); info.Mode().Perm() != 0o600 {
		t.Error(info.Mode())
	}
	if err := errors.Join(f.Remove(file.ID), f.Remove(file.ID)); err != nil || len(names(t, path)) != 0 {
		t.Error(err, names(t, path))
	}
	for _, id := range []string{"", ".", "..", "../secret", "/etc/hosts", file.ID + "/x"} {
		if _, err := f.Read(id); err == nil {
			t.Error("read", id)
		}
		if err := f.Remove(id); err == nil {
			t.Error("removed", id)
		}
	}
}

func TestNothingStaysOfAFileThatIsNotComplete(t *testing.T) {
	f, path := open(t)
	if _, err := f.Keep(io.LimitReader(zeros{}, Limit+1)); !errors.Is(err, ErrTooLarge) {
		t.Error(err)
	}
	if _, err := f.Keep(io.MultiReader(bytes.NewReader([]byte("half")), iotest.ErrReader(io.ErrUnexpectedEOF))); err == nil {
		t.Error("half a file was kept")
	}
	if left := names(t, path); len(left) != 0 {
		t.Error(left)
	}
	if file, err := f.Keep(io.LimitReader(zeros{}, Limit)); err != nil || file.Size != Limit {
		t.Error("exactly 25 MB", file, err)
	}
}

func TestSweep(t *testing.T) {
	f, path := open(t)
	needed, _ := f.Keep(bytes.NewReader([]byte("a")))
	lost, _ := f.Keep(bytes.NewReader([]byte("b")))
	for _, name := range []string{".part-1", "notes.txt"} {
		if err := os.WriteFile(filepath.Join(path, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := f.Sweep(func(id string) bool { return id == needed.ID }); err != nil {
		t.Fatal(err)
	}
	if left := names(t, path); len(left) != 2 || lost.ID == "" {
		t.Error(left)
	}
	if read, err := f.Read(needed.ID); err != nil {
		t.Error(err)
	} else {
		read.Close()
	}
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) { return len(p), nil }
