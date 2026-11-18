package automation

import (
	"errors"
	"github.com/floegence/redeven/internal/filesystemscope"
	"os"
	"path/filepath"
	"testing"
	"time"
)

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
	if err = s.copyOutputs(ctx, runs[0], g.ExportDirectory); !errors.Is(err, os.ErrExist) {
		t.Fatal("overwrote existing export", err)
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
