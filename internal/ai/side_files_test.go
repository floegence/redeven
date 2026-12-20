package ai

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/ai/threadstore"
)

// Replace the source after the file descriptor opens and before the first read.
type sideFileReplacement struct {
	context.Context
	replace func()
}

func (c *sideFileReplacement) Err() error {
	if c.replace != nil {
		c.replace()
		c.replace = nil
	}
	return c.Context.Err()
}

func TestSideFileCopyScopeAndPublication(t *testing.T) {
	s := &Service{stateDir: t.TempDir()}
	workspace := func(id string) taskFileSpace {
		t.Helper()
		if err := s.prepareThreadWorkspace(&threadstore.ThreadSettings{ThreadID: id}); err != nil {
			t.Fatal(err)
		}
		space, err := existingTaskFiles(s.stateDir, id)
		if err != nil {
			t.Fatal(err)
		}
		return space
	}
	parent, child := workspace("parent"), workspace("child")
	fetch := func(ctx context.Context, path string) (map[string]any, error) {
		return copySideFile(ctx, s.stateDir, "parent", "child", path)
	}
	folder := filepath.Join(parent.Scratch, "exports")
	if err := os.Mkdir(folder, 0700); err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(folder, "result.csv")
	if err := os.WriteFile(source, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(child.Scratch, "other.txt")
	if err := os.WriteFile(outside, []byte("private"), 0600); err != nil {
		t.Fatal(err)
	}
	for link, target := range map[string]string{"alias": folder, "external": outside, "internal": source} {
		if err := os.Symlink(target, filepath.Join(parent.Scratch, link)); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Link(outside, filepath.Join(parent.Scratch, "linked")); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"", ".", "../.workspace-owner", "exports", "missing", "alias/result.csv", "internal", "external", "linked", outside, filepath.Join(parent.Root, threadWorkspaceOwnerFile)} {
		if _, err := fetch(t.Context(), path); err == nil {
			t.Errorf("unexpected work copy of %q", path)
		}
	}
	replaced := &sideFileReplacement{Context: t.Context(), replace: func() {
		if err := os.Rename(source, source+".old"); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(source, []byte("original"), 0600); err != nil {
			t.Fatal(err)
		}
	}}
	if _, err := fetch(replaced, source); err == nil || replaced.replace != nil {
		t.Fatal("published a copy of a replaced parent file")
	}
	canceled, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := fetch(canceled, source); !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled copy: %v", err)
	}
	if entries, err := os.ReadDir(child.Scratch); err != nil || len(entries) != 1 || entries[0].Name() != "other.txt" {
		t.Fatalf("rejected copy left files behind: %v %v", entries, err)
	}
	first, err := fetch(t.Context(), source)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("latest"), 0600); err != nil {
		t.Fatal(err)
	}
	second, err := fetch(t.Context(), "exports/result.csv")
	if err != nil {
		t.Fatal(err)
	}
	for want, result := range map[string]map[string]any{"original": first, "latest": second} {
		path := result["file_path"].(string)
		if got, err := os.ReadFile(path); err != nil || string(got) != want || !taskPathWithin(path, child.Scratch) {
			t.Fatalf("work copy %q: %q %v", path, got, err)
		}
	}
	if err := os.WriteFile(filepath.Join(parent.Root, threadWorkspaceOwnerFile), []byte("foreign"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := fetch(t.Context(), source); !errors.Is(err, ErrThreadWorkspaceUnavailable) {
		t.Fatalf("unverified parent workspace: %v", err)
	}
}
