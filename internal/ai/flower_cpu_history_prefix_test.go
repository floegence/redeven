package ai

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type qualificationHistoryPrefix struct {
	Profile string            `json:"profile"`
	Thread  string            `json:"thread"`
	Turns   int               `json:"turns"`
	Files   map[string]string `json:"files"`
}

func copyQualificationHistoryPrefix(source, state string) (qualificationHistoryPrefix, error) {
	var prefix qualificationHistoryPrefix
	if source == "" {
		return prefix, nil
	}
	root, err := os.OpenRoot(source)
	if err != nil {
		return prefix, err
	}
	defer root.Close()
	manifest, err := root.ReadFile("seed.json")
	if err != nil {
		return prefix, err
	}
	if err := json.Unmarshal(manifest, &prefix); err != nil {
		return prefix, err
	}
	if prefix.Profile != "flower-cpu-history-v1" || prefix.Thread == "" || prefix.Turns < 1 || prefix.Turns > 500 || len(prefix.Files) != 4 || prefix.Files["threads.sqlite"] == "" || prefix.Files["floret_threads.sqlite"] == "" {
		return prefix, errors.New("invalid canonical history prefix")
	}
	for name, digest := range prefix.Files {
		if !fs.ValidPath(name) || name != "threads.sqlite" && name != "floret_threads.sqlite" && !(strings.HasPrefix(name, "floret_threads.sqlite.d/") && strings.HasSuffix(name, ".sqlite")) {
			return prefix, fmt.Errorf("unexpected qualification file %q", name)
		}
		if err := copyQualificationFile(root, filepath.Join(state, "ai"), name, digest); err != nil {
			return prefix, err
		}
	}
	return prefix, nil
}

func copyQualificationFile(source *os.Root, destination, name, digest string) error {
	file, err := source.Open(name)
	if err != nil {
		return err
	}
	defer file.Close()
	if info, err := file.Stat(); err != nil || !info.Mode().IsRegular() {
		return fmt.Errorf("invalid canonical history file %q", name)
	}
	target := filepath.Join(destination, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
		return err
	}
	output, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	hash := sha256.New()
	_, err = io.Copy(io.MultiWriter(hash, output), file)
	if err := errors.Join(err, output.Close()); err != nil {
		return err
	}
	if hex.EncodeToString(hash.Sum(nil)) != digest {
		return fmt.Errorf("canonical history digest changed for %q", name)
	}
	return nil
}

func TestQualificationHistoryPrefixRejectsUnverifiedInput(t *testing.T) {
	source := t.TempDir()
	if err := os.WriteFile(filepath.Join(source, "seed.json"), []byte(`{"profile":"flower-cpu-history-v1","thread":"seed","turns":500,"files":{}}`), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := copyQualificationHistoryPrefix(source, t.TempDir()); err == nil {
		t.Fatal("accepted an unsealed history prefix")
	}
}

func TestQualificationFileChecksCopiedBytes(t *testing.T) {
	source := t.TempDir()
	const name = "threads.sqlite"
	contents := []byte("isolated seed")
	if err := os.WriteFile(filepath.Join(source, name), contents, 0600); err != nil {
		t.Fatal(err)
	}
	root, err := os.OpenRoot(source)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	digest := fmt.Sprintf("%x", sha256.Sum256(contents))
	if err := copyQualificationFile(root, t.TempDir(), name, digest); err != nil {
		t.Fatal(err)
	}
	if err := copyQualificationFile(root, t.TempDir(), name, strings.Repeat("0", 64)); err == nil {
		t.Fatal("accepted changed history bytes")
	}
}
