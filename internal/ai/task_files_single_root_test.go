package ai

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestTaskFilesCleanupCoversRootAndHistoricalDirectories(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Files", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	space, err := prepareTaskFiles(svc.stateDir, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	for i := range 260 {
		if err := os.WriteFile(filepath.Join(space.Root, fmt.Sprintf("file-%03d", i)), []byte("temporary"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"scratch/old", "staging/old", ".hidden/notes"} {
		path := filepath.Join(space.Root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(name), 0600); err != nil {
			t.Fatal(err)
		}
	}
	marker := filepath.Join(space.Root, taskForkSourceFile)
	if err := os.WriteFile(marker, []byte("reserved"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := svc.CleanTaskFiles(t.Context(), meta, thread.ThreadID); err != nil {
		t.Fatal(err)
	}
	entries, err := os.ReadDir(space.Root)
	if err != nil || len(entries) != 3 {
		t.Fatalf("cleanup left working files: %v %v", entries, err)
	}
	for _, entry := range entries {
		if entry.Name() != taskForkSourceFile && entry.Name() != threadWorkspaceOwnerFile && entry.Name() != "scratch" {
			t.Fatalf("unexpected retained file: %s", entry.Name())
		}
	}
}

func TestTaskFilesSingleScratchRoot(t *testing.T) {
	r := taskFilesTestRun(t)
	space, err := r.prepareTaskFiles()
	if err != nil {
		t.Fatal(err)
	}
	entries, err := os.ReadDir(space.Scratch)
	if err != nil || len(entries) != 0 {
		t.Fatalf("fresh scratch must have no prescribed subdirectories: %v %v", entries, err)
	}
	if _, err := os.Stat(filepath.Join(space.Root, "staging")); !os.IsNotExist(err) {
		t.Fatalf("fresh task created obsolete staging: %v", err)
	}
	env, err := r.taskEnvironment([]string{"FLOWER_SCRATCH_DIR=stale", "FLOWER_STAGING_DIR=stale", "FLOWER_OUTPUT_DIR=stale", "HOME=home", "TMPDIR=temp"})
	if err != nil {
		t.Fatal(err)
	}
	text := strings.Join(env, "\n")
	for _, want := range []string{"FLOWER_SCRATCH_DIR=" + space.Scratch, "HOME=home", "TMPDIR=temp"} {
		if !strings.Contains(text, want) {
			t.Fatalf("missing environment %q: %s", want, text)
		}
	}
	for _, absent := range []string{"FLOWER_STAGING_DIR=", "FLOWER_OUTPUT_DIR=", "stale"} {
		if strings.Contains(text, absent) {
			t.Fatalf("obsolete environment %q: %s", absent, text)
		}
	}
}

func TestTaskFilesListSingleRootAndHistoricalPaths(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Files", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(svc.stateDir, "task-files", thread.ThreadID)
	state, err := filepath.EvalSymlinks(svc.stateDir)
	if err != nil {
		t.Fatal(err)
	}
	root = filepath.Join(state, "task-files", thread.ThreadID)
	// Released layouts may contain identically named files in both directories.
	paths := []string{"scratch/data.txt", "staging/data.txt", "data.txt", "nested/.notes"}
	before := map[string]os.FileInfo{}
	for _, name := range paths {
		path := filepath.Join(root, name)
		if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(path, []byte(name), 0600); err != nil {
			t.Fatal(err)
		}
		before[name], err = os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
	}
	for range 2 {
		space, err := prepareTaskFiles(svc.stateDir, thread.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		files, err := svc.GetTaskFiles(t.Context(), meta, thread.ThreadID, "")
		if err != nil || files.WorkingFiles != len(paths) || files.WorkingPath != space.Root {
			t.Fatalf("incomplete user-visible files: %+v %v", files, err)
		}
		listed := map[string]bool{}
		for _, file := range files.Working {
			listed[file.Name] = true
		}
		for _, name := range paths {
			path := filepath.Join(root, name)
			after, err := os.Stat(path)
			if err != nil || !sameTaskFile(before[name], after) || !listed[name] {
				t.Fatalf("historical file changed or disappeared: %s %v", path, err)
			}
			file, err := svc.OpenTaskFile(t.Context(), meta, thread.ThreadID, path, true)
			if err != nil {
				t.Fatal(err)
			}
			file.Close()
		}
	}
}
