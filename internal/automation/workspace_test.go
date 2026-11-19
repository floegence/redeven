package automation

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestFlowWorkspaceListsEveryExpandedStep(t *testing.T) {
	s, engine, run := flowFixture(t, []Node{task("work")})
	run = settleTasks(t, engine, run)
	for i := range 10000 {
		if err := os.Mkdir(filepath.Join(run.Directory, "steps", fmt.Sprintf("step-%05d", i)), 0700); err != nil {
			t.Fatal(err)
		}
	}
	// The fixture's original task directory counts toward the same bound.
	if err := os.RemoveAll(filepath.Join(run.Directory, "steps", "work")); err != nil {
		t.Fatal(err)
	}
	files, err := s.Files(t.Context(), testOwner, run.ID, "steps")
	if err != nil || len(files) != 10000 {
		t.Fatalf("expanded step directories unavailable: count=%d error=%v", len(files), err)
	}
	if err := os.Mkdir(filepath.Join(run.Directory, "steps", "over-limit"), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Files(t.Context(), testOwner, run.ID, "steps"); err == nil {
		t.Fatal("unbounded directory listing accepted")
	}
}

func TestWorkspaceRejectsUnmigratedExternalDirectory(t *testing.T) {
	s, _, run := flowFixture(t, []Node{task("work")})
	run.Directory = t.TempDir()
	if err := s.checkWorkspacePath(run); err == nil {
		t.Fatal("retired external run directory accepted")
	}
}

func TestReboundWorkspacePathsResolveAsReadOnlyAliases(t *testing.T) {
	root := t.TempDir()
	run := Run{
		Directory:         filepath.Join(root, "current", "run"),
		PreviousDirectory: filepath.Join(root, "external", "run"),
		PreviousRunRoots:  []string{filepath.Join(root, "old-managed", "run")},
	}
	for _, directory := range []string{run.Directory, run.PreviousDirectory, run.PreviousRunRoots[0]} {
		if relative, ok := run.FileRelativePath(filepath.Join(directory, "outputs", "report.html")); !ok || relative != "outputs/report.html" {
			t.Fatalf("resolve %s: got %q, %v", directory, relative, ok)
		}
		if _, ok := run.FileRelativePath(filepath.Join(filepath.Dir(directory), "another-run", "report.html")); ok {
			t.Fatalf("accepted a sibling of %s", directory)
		}
	}
}
