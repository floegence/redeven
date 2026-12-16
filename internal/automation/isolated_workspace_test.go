package automation

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/filesystemscope"
)

func TestParallelAttemptWorkspaceIsolation(t *testing.T) {
	n := agent("inspect")
	n.Kind, n.Concurrency = "parallel", 2
	n.Items = []Item{{ID: "Alpha", Data: []byte("1")}, {ID: "alpha", Data: []byte("2")}}
	_, e, r := fixture(t, []Node{n})
	r = step(t, e, r.ID)
	if len(r.Attempts) != 2 {
		t.Fatal(r.Attempts)
	}
	for _, a := range r.Attempts {
		if !a.HasWorkspaceIn(r) || a.Number != 1 {
			t.Fatal(a)
		}
		ckReview(t, os.WriteFile(filepath.Join(a.Directory, "observed.json"), a.Item.Data, 0600))
	}
	for _, a := range r.Attempts {
		data, err := os.ReadFile(filepath.Join(a.Directory, "observed.json"))
		ckReview(t, err)
		if string(data) != string(a.Item.Data) {
			t.Fatalf("parallel item %s read sibling output in %s", a.Item.ID, a.Directory)
		}
	}
}

func TestRetainedAttemptDirectory(t *testing.T) {
	r := Run{Directory: t.TempDir()}
	a := Attempt{ID: "attempt_one", NodeID: "inspect", Number: 1}
	a.Directory = filepath.Join(r.Directory, "steps", a.NodeID, "attempt-1")
	if !a.HasWorkspaceIn(r) {
		t.Fatal("lost retained workspace")
	}
	for _, leaf := range []string{"attempt-2", "attempt_other", ".."} {
		a.Directory = filepath.Join(r.Directory, "steps", a.NodeID, leaf)
		if a.HasWorkspaceIn(r) {
			t.Fatal("accepted unrelated workspace", leaf)
		}
	}
}

func TestIsolatedInputsAndExplicitExport(t *testing.T) {
	s, _, first := flowFixture(t, []Node{task("write")})
	ctx := t.Context()
	home := t.TempDir()
	var err error
	s.sourceScope, err = filesystemscope.NewDefaultRegistry(home)
	if err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(home, "selected")
	out := filepath.Join(home, "exports")
	for _, path := range []string{source, out} {
		if err = os.Mkdir(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	write := func(path, text string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	check := func(path, text string) {
		t.Helper()
		b, err := os.ReadFile(path)
		if err != nil || string(b) != text {
			t.Fatal(path, string(b), err)
		}
	}
	file := filepath.Join(source, "brief.md")
	write(file, "fixed")
	w, err := s.Get(ctx, testOwner, first.WorkflowID)
	if err != nil {
		t.Fatal(err)
	}
	d := w.Definition
	d.References = []Reference{{ID: "fixed", Kind: "directory", Label: "fixed", Value: source, Mode: "fixed"}, {ID: "latest", Kind: "directory", Label: "latest", Value: source, Mode: "latest"}}
	w, err = s.Save(ctx, testOwner, w.ID, w.Revision, d)
	if err != nil {
		t.Fatal(err)
	}
	g, err := s.GrantVersion(ctx, testOwner, w.ID, first.DefinitionVersion)
	if err != nil {
		t.Fatal(err)
	}
	g.ExportDirectory = out
	p, err := s.Publish(ctx, testOwner, w.ID, w.Revision, g)
	if err != nil {
		t.Fatal(err)
	}
	g, err = s.GrantVersion(ctx, testOwner, w.ID, p.Version)
	if err != nil {
		t.Fatal(err)
	}
	var runs []Run
	for _, id := range []string{"one", "two"} {
		write(file, id)
		r, err := s.CreateRun(ctx, testOwner, w.ID, id, p.Version, "test", time.Now())
		if err != nil {
			t.Fatal(err)
		}
		if err = s.prepareWorkspace(ctx, testOwner, r); err != nil {
			t.Fatal(err)
		}
		for k, text := range map[string]string{"fixed": "fixed", "latest": id} {
			check(filepath.Join(r.Directory, "inputs", referenceFilename("workflow", k), "brief.md"), text)
		}
		write(filepath.Join(r.Directory, "outputs", "report.md"), id)
		if err = s.exportOutputs(ctx, testOwner, r, g.ExportDirectory); err != nil {
			t.Fatal(err)
		}
		runs = append(runs, r)
	}
	for i, id := range []string{"one", "two"} {
		check(filepath.Join(out, filepath.Base(runs[i].Directory), "report.md"), id)
	}
	if err = s.copyOutputs(ctx, runs[0], g); !errors.Is(err, os.ErrExist) {
		t.Fatal("overwrote existing export", err)
	}
	// A replacement at the same path is not the selected destination.
	third, err := s.CreateRun(ctx, testOwner, w.ID, "replacement", p.Version, "test", time.Now())
	ckReview(t, err)
	ckReview(t, s.prepareWorkspace(ctx, testOwner, third))
	ckReview(t, os.Rename(out, out+"-original"))
	ckReview(t, os.Mkdir(out, 0700))
	if err = s.exportOutputs(ctx, testOwner, third, g.ExportDirectory); !errors.Is(err, ErrConflict) {
		t.Fatal("exported to replacement", err)
	}
	ckReview(t, os.Remove(out))
	ckReview(t, os.Rename(out+"-original", out))
	failed, err := s.Run(ctx, testOwner, third.ID)
	ckReview(t, err)
	detail, err := s.Detail(ctx, testOwner, failed)
	ckReview(t, err)
	if failed.Status != "failed" || failed.ExportState != "incomplete" || detail.Actions.Retry {
		t.Fatal(failed.Status, failed.ExportState, detail.Actions)
	}
	if err = s.exportOutputs(ctx, testOwner, third, g.ExportDirectory); !errors.Is(err, ErrConflict) {
		t.Fatal("stale request replayed")
	}
	if _, err = os.Stat(filepath.Join(out, filepath.Base(third.Directory))); !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	if err = os.Symlink(out, filepath.Join(source, "link")); err != nil {
		t.Fatal(err)
	}
	r, err := s.CreateRun(ctx, testOwner, w.ID, "three", p.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if err = s.prepareWorkspace(ctx, testOwner, r); err == nil {
		t.Fatal("followed link in directory input")
	}
}

func TestOldPublishedProjectRequiresReviewWithoutChangingHistory(t *testing.T) {
	s, _, first := flowFixture(t, []Node{task("work")})
	if _, err := s.db.Exec(`UPDATE publications SET body=json_set(body,'$.definition.working_directory','/historical-project')`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateRun(t.Context(), testOwner, first.WorkflowID, "new", first.DefinitionVersion, "test", time.Now()); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	old, err := s.Publication(t.Context(), testOwner, first.WorkflowID, first.DefinitionVersion)
	if err != nil || old.Definition.WorkingDirectory != "/historical-project" {
		t.Fatal("historical publication lost", err)
	}
}

func TestAutomationInterruptedPreparationReusesCapturedInput(t *testing.T) {
	s, _, first := flowFixture(t, []Node{task("read")})
	ctx := t.Context()
	file := filepath.Join(t.TempDir(), "source")
	ckReview(t, os.WriteFile(file, []byte("one"), 0600))
	w, err := s.Get(ctx, testOwner, first.WorkflowID)
	ckReview(t, err)
	w.Definition.References = []Reference{{ID: "latest", Label: "Latest", Kind: "file", Mode: "latest", Value: file}}
	w, err = s.Save(ctx, testOwner, w.ID, w.Revision, w.Definition)
	ckReview(t, err)
	g, err := s.Grant(ctx, testOwner, w.ID)
	ckReview(t, err)
	p, err := s.Publish(ctx, testOwner, w.ID, w.Revision, g)
	ckReview(t, err)
	r, err := s.CreateRun(ctx, testOwner, w.ID, "capture", p.Version, "test", time.Now())
	ckReview(t, err)
	_, err = s.db.Exec("CREATE TRIGGER offline BEFORE UPDATE ON runs BEGIN SELECT RAISE(ABORT,'offline'); END")
	ckReview(t, err)
	if err = s.prepareWorkspace(ctx, testOwner, r); err == nil {
		t.Fatal("missing interrupted commit")
	}
	_, err = s.db.Exec("DROP TRIGGER offline")
	ckReview(t, err)
	ckReview(t, os.Remove(file))
	ckReview(t, s.prepareWorkspace(ctx, testOwner, r))
	snapshot := filepath.Join(r.Directory, "inputs", referenceFilename("workflow", "latest"))
	data, err := os.ReadFile(snapshot)
	ckReview(t, err)
	if string(data) != "one" {
		t.Fatal("inputs changed")
	}
	ckReview(t, os.WriteFile(snapshot, []byte("bad"), 0600))
	if err = s.prepareWorkspace(ctx, testOwner, r); err == nil {
		t.Fatal("corrupt input accepted")
	}
}
