package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"os"
	"path/filepath"
)

const (
	defaultAddress = "127.0.0.1:4700"
	settingsName   = "settings.json"
)

type settings struct {
	Address string `json:"address"`
	Data    string `json:"data"`
}

// loadSettings reads the file that is named by path or by the environment, or
// else the one in the data folder. The environment wins over the file.
func loadSettings(path string, env func(string) string) (settings, error) {
	var s settings
	data := env("ASMODEUS_DATA")
	if data == "" {
		config, err := os.UserConfigDir()
		if err == nil {
			data = filepath.Join(config, "asmodeus")
		}
	}
	if path == "" {
		path = env("ASMODEUS_SETTINGS")
	}
	named := path != ""
	if !named && data != "" {
		path = filepath.Join(data, settingsName)
	}
	if path != "" {
		if err := readSettings(path, &s); err != nil && (named || !errors.Is(err, fs.ErrNotExist)) {
			return s, fmt.Errorf("settings file %s: %w", path, err)
		}
	}
	if address := env("ASMODEUS_ADDRESS"); address != "" {
		s.Address = address
	}
	if env("ASMODEUS_DATA") != "" || s.Data == "" {
		s.Data = data
	}
	if s.Address == "" {
		s.Address = defaultAddress
	}
	if s.Data == "" {
		return s, errors.New("there is no data folder: set ASMODEUS_DATA")
	}
	return s, checkAddress(s.Address)
}

func readSettings(path string, into *settings) error {
	content, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	decoder := json.NewDecoder(bytes.NewReader(content))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(into); err != nil {
		return err
	}
	if _, err := decoder.Token(); err != io.EOF {
		return errors.New("there is more after the settings")
	}
	return nil
}

func checkAddress(address string) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return fmt.Errorf("the address %q is not a host and a port: %w", address, err)
	}
	if ip := net.ParseIP(host); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
		return fmt.Errorf("the address %q can be reached from other computers, and there is no sign-in for them yet: use 127.0.0.1", address)
	}
	return nil
}
