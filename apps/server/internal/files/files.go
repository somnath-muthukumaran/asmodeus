// Package files keeps the content of attached files in a folder beside the
// database, each under a random name.
package files

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
)

// Limit is the size of the largest file, in bytes.
const Limit = 25 << 20

// ErrTooLarge says that a file is larger than Limit.
var ErrTooLarge = errors.New("the file is larger than 25 MB")

var (
	kept   = regexp.MustCompile(`^[0-9a-f]{32}$`)
	partly = regexp.MustCompile(`^\.part-`)
)

// Folder holds the files.
type Folder struct{ path string }

// Open makes the folder when it is missing.
func Open(path string) (*Folder, error) {
	return &Folder{path}, os.MkdirAll(path, 0o700)
}

// Kept is a file that is completely on the disk.
type Kept struct {
	ID          string
	Size        int64
	Fingerprint string
}

// Keep reads a file to its end. Nothing stays when it breaks off or is too large.
func (f *Folder) Keep(from io.Reader) (file Kept, err error) {
	part, err := os.CreateTemp(f.path, ".part-")
	if err != nil {
		return file, err
	}
	defer func() {
		_ = part.Close()
		if err != nil {
			_ = os.Remove(part.Name())
		}
	}()
	hash := sha256.New()
	// One byte more than allowed shows that it is too large.
	if file.Size, err = io.Copy(io.MultiWriter(part, hash), io.LimitReader(from, Limit+1)); err != nil {
		return file, err
	}
	if file.Size > Limit {
		return file, ErrTooLarge
	}
	if err := part.Sync(); err != nil {
		return file, err
	}
	id := make([]byte, 16)
	if _, err := rand.Read(id); err != nil {
		return file, err
	}
	file.ID, file.Fingerprint = hex.EncodeToString(id), hex.EncodeToString(hash.Sum(nil))
	return file, os.Rename(part.Name(), filepath.Join(f.path, file.ID))
}

// Put keeps the content of a file that has its id already, because it comes from
// another folder. The fingerprint has to be right.
func (f *Folder) Put(id, fingerprint string, from io.Reader) error {
	if !kept.MatchString(id) {
		return fs.ErrNotExist
	}
	file, err := f.Keep(from)
	if err != nil {
		return err
	}
	if file.Fingerprint != fingerprint {
		return errors.Join(errors.New("a file arrived broken"), f.Remove(file.ID))
	}
	return os.Rename(filepath.Join(f.path, file.ID), filepath.Join(f.path, id))
}

// Fingerprint reads a file and says what is in it.
func (f *Folder) Fingerprint(id string) (string, error) {
	file, err := f.Read(id)
	if err != nil {
		return "", err
	}
	defer func() { _ = file.Close() }()
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

// Read opens a file. An id is only ever one that Keep gave out.
func (f *Folder) Read(id string) (*os.File, error) {
	if !kept.MatchString(id) {
		return nil, fs.ErrNotExist
	}
	return os.Open(filepath.Join(f.path, id))
}

// Remove deletes the content. A file that is gone already is fine.
func (f *Folder) Remove(id string) error {
	if !kept.MatchString(id) {
		return fs.ErrNotExist
	}
	err := os.Remove(filepath.Join(f.path, id))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

// Sweep removes what a stop left behind: files that broke off, and those that
// needed does not know. Other files are left alone.
func (f *Folder) Sweep(needed func(id string) bool) error {
	entries, err := os.ReadDir(f.path)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		name := entry.Name()
		if partly.MatchString(name) || kept.MatchString(name) && !needed(name) {
			if err := os.Remove(filepath.Join(f.path, name)); err != nil {
				return err
			}
		}
	}
	return nil
}
