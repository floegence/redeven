package automation

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestStoreReopenPreservesLocalDefinitionsAndRejectsFutureUnchanged(t *testing.T) {
	path := filepath.Join(t.TempDir(), "automation.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	d := Definition{Title: "Saved", Goal: "Retain local work", Nodes: []Node{agent("one")}, MaxConcurrent: 1, TimeoutSeconds: 60}
	w, err := s.Create(t.Context(), testOwner, "one", d)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	actual, err := s.Get(t.Context(), testOwner, w.ID)
	if err != nil || actual.ID != w.ID || actual.Definition.Title != "Saved" {
		t.Fatal(actual, err)
	}
	_ = s.Close()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec("PRAGMA user_version=999")
	if err != nil {
		t.Fatal(err)
	}
	_ = db.Close()
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err == nil {
		_ = s.Close()
		t.Fatal("future store accepted")
	}
	after, _ := os.ReadFile(path)
	if string(before) != string(after) {
		t.Fatal("unsupported store mutated")
	}
}
func TestContributionAuthorityAndIdempotence(t *testing.T) {
	s, e, r := fixture(t, []Node{agent("one")})
	r = step(t, e, r.ID)
	ctx := context.Background()
	a := r.Attempts[0]
	c := Contribution{ID: "fact", Kind: "finding", NodeID: a.NodeID, AttemptID: a.ID, Basis: r.ContextRevision, Text: "Observed fact"}
	r, err := s.Contribute(ctx, testOwner, r.ID, c)
	if err != nil {
		t.Fatal(err)
	}
	before := r.ContextRevision
	r, err = s.Contribute(ctx, testOwner, r.ID, c)
	if err != nil || r.ContextRevision != before {
		t.Fatal("duplicate contribution", err)
	}
	c.Kind = "result"
	if _, err = s.Contribute(ctx, testOwner, r.ID, c); !errors.Is(err, ErrInvalid) {
		t.Fatal("forged result accepted", err)
	}
	c.Kind = "finding"
	c.ID = "future"
	c.Basis = r.ContextRevision + 1
	if _, err = s.Contribute(ctx, testOwner, r.ID, c); !errors.Is(err, ErrInvalid) {
		t.Fatal("future basis accepted", err)
	}
	c.Basis = 1
	c.AttemptID = "foreign"
	if _, err = s.Contribute(ctx, testOwner, r.ID, c); !errors.Is(err, ErrConflict) {
		t.Fatal("foreign attempt accepted", err)
	}
	_, err = s.UpdateRun(ctx, testOwner, r.ID, func(r *Run) error { r.DeadlineAt = time.Now().Add(-time.Minute); return nil })
	if err != nil {
		t.Fatal(err)
	}
	r = step(t, e, r.ID)
	if !r.CancelRequested {
		t.Fatal("deadline ignored")
	}
}

func TestPublicationKeepsRunningVersionGrant(t *testing.T) {
	s, _, r := fixture(t, []Node{agent("one")})
	ctx := t.Context()
	w, _ := s.Get(ctx, testOwner, r.WorkflowID)
	g, _ := s.Grant(ctx, testOwner, w.ID)
	if _, err := s.Publish(ctx, testOwner, w.ID, w.Revision, g); err != nil {
		t.Fatal(err)
	}
	old, err := s.GrantVersion(ctx, testOwner, w.ID, r.DefinitionVersion)
	if err != nil || !old.Enabled {
		t.Fatal("running grant replaced", err)
	}
	if err := s.Revoke(ctx, testOwner, w.ID); err != nil {
		t.Fatal(err)
	}
	for _, version := range []int64{1, 2} {
		g, err = s.GrantVersion(ctx, testOwner, w.ID, version)
		if err != nil || g.Enabled {
			t.Fatal("revocation missed publication", version, err)
		}
	}
}

func TestLocalV1MigrationPreservesVersionedGrants(t *testing.T) {
	path := filepath.Join(t.TempDir(), "automation.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	d := Definition{Title: "Local", Goal: "Keep data", Model: "test/model", WorkingDirectory: "/work", Nodes: []Node{agent("one")}, MaxConcurrent: 1, TimeoutSeconds: 60}
	w, err := s.Create(t.Context(), testOwner, "local", d)
	if err != nil {
		t.Fatal(err)
	}
	g := Grant{Model: d.Model, WorkingDirectory: d.WorkingDirectory, Enabled: true, Authority: GrantAuthority{Namespace: "n", App: "a", Read: true, Write: true, Execute: true}, ExpiresAt: time.Now().Add(time.Hour)}
	p, err := s.Publish(t.Context(), testOwner, w.ID, w.Revision, g)
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`ALTER TABLE grants RENAME TO grants_new; CREATE TABLE grants(workflow_id TEXT PRIMARY KEY, body TEXT NOT NULL); INSERT INTO grants SELECT workflow_id,body FROM grants_new; DROP TABLE grants_new; DROP TABLE closed_requests; DROP TABLE run_records; DROP INDEX runs_entry; DROP TABLE timer_receipts; DROP TABLE timer_plans; DROP INDEX IF EXISTS runs_active; DROP TABLE workflow_edits; PRAGMA user_version=1;`)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	kept, err := s.GrantVersion(t.Context(), testOwner, w.ID, p.Version)
	if err != nil || kept.Enabled || kept.Model != g.Model {
		t.Fatal(kept, err)
	}
	if _, err = s.Get(t.Context(), testOwner, w.ID); err != nil {
		t.Fatal(err)
	}
}

func TestStoreExcludesCompetingController(t *testing.T) {
	path := filepath.Join(t.TempDir(), "automation.sqlite")
	first, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if second, err := Open(path); err == nil {
		second.Close()
		t.Fatal("second controller admitted")
	}
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	next, err := Open(path)
	if err != nil {
		t.Fatal("restart lock retained", err)
	}
	next.Close()
}

func TestLocalV2MigrationDistinguishesPublishedAndChangedDrafts(t *testing.T) {
	for _, changed := range []bool{false, true} {
		t.Run(map[bool]string{false: "published", true: "changed"}[changed], func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "workflows.sqlite")
			s, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			d := Definition{Title: "Retained", Goal: "Preserve publication identity", Model: "test/model", WorkingDirectory: "/work", Nodes: []Node{agent("one")}, MaxConcurrent: 1, TimeoutSeconds: 60}
			w, err := s.Create(t.Context(), testOwner, "retained", d)
			if err != nil {
				t.Fatal(err)
			}
			g := Grant{Model: d.Model, WorkingDirectory: d.WorkingDirectory, Enabled: true, Authority: GrantAuthority{Namespace: "n", App: "a", Read: true, Write: true, Execute: true}, ExpiresAt: time.Now().Add(time.Hour)}
			if _, err = s.Publish(t.Context(), testOwner, w.ID, w.Revision, g); err != nil {
				t.Fatal(err)
			}
			w, err = s.Get(t.Context(), testOwner, w.ID)
			if err != nil {
				t.Fatal(err)
			}
			if changed {
				d.Goal = "Unpublished change"
				w, err = s.Save(t.Context(), testOwner, w.ID, w.Revision, d)
				if err != nil {
					t.Fatal(err)
				}
			}
			if err = s.Close(); err != nil {
				t.Fatal(err)
			}
			db, err := sql.Open("sqlite", path)
			if err != nil {
				t.Fatal(err)
			}
			_, err = db.Exec("UPDATE workflows SET body=json_remove(body,'$.published_revision'); DROP TABLE closed_requests; DROP TABLE run_records; DROP INDEX runs_entry; DROP TABLE timer_receipts; DROP TABLE timer_plans; DROP INDEX IF EXISTS runs_active; DROP TABLE workflow_edits; PRAGMA user_version=2")
			if err != nil {
				t.Fatal(err)
			}
			if err = db.Close(); err != nil {
				t.Fatal(err)
			}
			s, err = Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			retained, err := s.Get(t.Context(), testOwner, w.ID)
			if err != nil || retained.Revision != w.Revision+1 || retained.Definition.Goal != d.Goal || retained.Definition.Format != FlowFormat {
				t.Fatal(retained, err)
			}
			if retained.PublishedRevision != 0 {
				t.Fatal("publication identity lost", retained)
			}
			p, err := s.Publication(t.Context(), testOwner, w.ID, 1)
			if err != nil || p.Definition.Goal != "Preserve publication identity" {
				t.Fatal(p, err)
			}
		})
	}
}

func TestSharedContextPaginationDoesNotSkipUnseenEvidence(t *testing.T) {
	s, _, r := fixture(t, []Node{agent("one")})
	for i := range 5 {
		var err error
		r, err = s.Contribute(t.Context(), testOwner, r.ID, Contribution{ID: fmt.Sprintf("fact_%d", i), Kind: "finding", Text: "Observed material", Data: json.RawMessage(`{"body":"` + strings.Repeat("x", 60000) + `"}`), Basis: r.ContextRevision})
		if err != nil {
			t.Fatal(err)
		}
	}
	cursor := int64(0)
	ids := map[string]bool{}
	for {
		page, err := s.ReadContext(t.Context(), testOwner, r.ID, cursor, 100)
		if err != nil {
			t.Fatal(err)
		}
		if len(page.Contributions) == 0 || len(jsonText(page)) > 8192 || page.Revision != r.ContextRevision {
			t.Fatal("page bounds or snapshot", page.Revision, len(page.Contributions))
		}
		for _, c := range page.Contributions {
			if ids[c.ID] {
				t.Fatal("duplicate evidence", c.ID)
			}
			ids[c.ID] = true
		}
		if page.NextAfterRevision <= cursor {
			t.Fatal("cursor did not advance")
		}
		cursor = page.NextAfterRevision
		if !page.HasMore {
			break
		}
	}
	if len(ids) != 5 {
		t.Fatal("unseen evidence skipped", len(ids))
	}
}

func TestIncompleteDraftRemainsEditableButCannotPublish(t *testing.T) {
	path := filepath.Join(t.TempDir(), "automation.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	d := Definition{Title: "Draft", Goal: "Configure targets", Nodes: []Node{{ID: "targets", Title: "Targets", Kind: "parallel", Concurrency: 2}}, MaxConcurrent: 2, TimeoutSeconds: 60}
	w, err := s.Create(t.Context(), testOwner, "draft", d)
	if err != nil {
		t.Fatal("draft rejected", err)
	}
	if _, err = s.Publish(t.Context(), testOwner, w.ID, w.Revision, Grant{}); err == nil {
		t.Fatal("incomplete publication accepted")
	}
	d.Nodes[0].Instruction = "Inspect targets"
	if _, err = s.Save(t.Context(), testOwner, w.ID, w.Revision, d); err != nil {
		t.Fatal("incremental edit blocked", err)
	}
}

func TestBlankCanvasCanBeSavedAndResumedWithoutAuthorizingExecution(t *testing.T) {
	path := filepath.Join(t.TempDir(), "automation.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	d := Definition{Title: "Draft", Goal: "Design with Redi", Nodes: []Node{}, MaxConcurrent: 2, TimeoutSeconds: 60}
	w, err := s.Create(t.Context(), testOwner, "blank", d)
	if err != nil {
		t.Fatal("blank draft rejected", err)
	}
	d.Goal = "Prepare a daily report"
	w, err = s.Save(t.Context(), testOwner, w.ID, w.Revision, d)
	if err != nil {
		t.Fatal("blank draft edit rejected", err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	w, err = s.Get(t.Context(), testOwner, w.ID)
	if err != nil || len(w.Definition.Nodes) != 0 || w.Definition.Goal != d.Goal {
		t.Fatal("blank draft was not retained", w, err)
	}
	if _, err = s.Publish(t.Context(), testOwner, w.ID, w.Revision, Grant{}); !errors.Is(err, ErrInvalid) {
		t.Fatal("blank draft must fail definition validation before authorization", err)
	}
	d.Nodes = []Node{agent("research")}
	if _, err = s.Save(t.Context(), testOwner, w.ID, w.Revision, d); err != nil {
		t.Fatal("adding the first step failed", err)
	}
}

func TestDuplicateContributionRemainsQueryableAfterCompletion(t *testing.T) {
	s, e, r := fixture(t, []Node{agent("one")})
	r = step(t, e, r.ID)
	a := r.Attempts[0]
	c := Contribution{ID: "fact", Kind: "finding", NodeID: a.NodeID, AttemptID: a.ID, Basis: r.ContextRevision, Text: "Observed"}
	if _, err := s.Contribute(t.Context(), testOwner, r.ID, c); err != nil {
		t.Fatal(err)
	}
	e.Executor.(*testExecutor).states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "completed", Result: []byte(`{"ok":true}`)}
	r = step(t, e, r.ID)
	if r.Status != "completed" {
		t.Fatal(r.Status)
	}
	got, err := s.Contribute(t.Context(), testOwner, r.ID, c)
	if err != nil || got.ContextRevision != r.ContextRevision {
		t.Fatal("lost receipt after completion", err)
	}
	c.Text = "Changed"
	if _, err = s.Contribute(t.Context(), testOwner, r.ID, c); !errors.Is(err, ErrConflict) {
		t.Fatal("changed request accepted", err)
	}
}

func TestGenericMigrationRetainsUnknownAttemptsAndRollsBackUnsupportedDrafts(t *testing.T) {
	for _, invalid := range []string{"", "format", "node", "json"} {
		t.Run("invalid="+invalid, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "automation.sqlite")
			store, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			d := Definition{Title: "Retained", Goal: "Preserve uncertain effects", Model: "test/model", WorkingDirectory: t.TempDir(), Nodes: []Node{agent("work")}, MaxConcurrent: 1, TimeoutSeconds: 60}
			flow, err := store.Create(t.Context(), testOwner, "migration", d)
			if err != nil {
				t.Fatal(err)
			}
			publication, err := store.Publish(t.Context(), testOwner, flow.ID, flow.Revision, Grant{Model: d.Model, WorkingDirectory: d.WorkingDirectory, Enabled: true, Authority: GrantAuthority{Namespace: "n", App: "a", Read: true, Write: true, Execute: true}, ExpiresAt: time.Now().Add(time.Hour)})
			if err != nil {
				t.Fatal(err)
			}
			run, err := store.CreateRun(t.Context(), testOwner, flow.ID, "unknown", publication.Version, "test", time.Now())
			if err != nil {
				t.Fatal(err)
			}
			run, err = store.UpdateRun(t.Context(), testOwner, run.ID, func(r *Run) error {
				r.Status = "blocked"
				r.Attempts = []Attempt{{ID: "retained", NodeID: "work", State: "unknown", RequestID: "original", ThreadID: "canonical-thread"}}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			if err := store.Close(); err != nil {
				t.Fatal(err)
			}
			db, err := sql.Open("sqlite", path)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec("UPDATE runs SET body=? WHERE id=?", jsonText(run), run.ID); err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec("DROP TABLE closed_requests; DROP TABLE run_records; DROP INDEX runs_entry; DROP TABLE timer_receipts; DROP TABLE timer_plans; DROP INDEX IF EXISTS runs_active; DROP TABLE workflow_edits; PRAGMA user_version=3"); err != nil {
				t.Fatal(err)
			}
			switch invalid {
			case "format":
				_, err = db.Exec("UPDATE workflows SET body=json_set(body,'$.definition.format',999)")
			case "node":
				_, err = db.Exec("UPDATE workflows SET body=json_set(body,'$.definition.nodes[0].kind','future-node')")
			case "json":
				_, err = db.Exec("UPDATE workflows SET body='not-json'")
			}
			if err != nil {
				t.Fatal(err)
			}
			if err := db.Close(); err != nil {
				t.Fatal(err)
			}
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			store, err = Open(path)
			if invalid != "" {
				if err == nil {
					store.Close()
					t.Fatal("unsupported draft accepted")
				}
				after, readErr := os.ReadFile(path)
				if readErr != nil || string(before) != string(after) {
					t.Fatal("failed migration changed original data", readErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()
			kept, err := store.Run(t.Context(), testOwner, run.ID)
			if err != nil || !kept.CancelRequested || kept.Status != "canceling" || jsonText(kept.Attempts) != jsonText(run.Attempts) || jsonText(kept.Definition) != jsonText(run.Definition) {
				t.Fatal("migration rewrote uncertain execution", kept, err)
			}
			retained, err := store.Publication(t.Context(), testOwner, flow.ID, publication.Version)
			if err != nil || jsonText(retained) != jsonText(publication) {
				t.Fatal("publication changed", err)
			}
		})
	}
}

func TestWorkflowOverviewProjectsActiveAndLatestRunsWithoutChangingDraft(t *testing.T) {
	s, _, running := fixture(t, []Node{agent("one")})
	ctx := t.Context()
	running, err := s.UpdateRun(ctx, testOwner, running.ID, func(r *Run) error { r.Status = "running"; return nil })
	if err != nil {
		t.Fatal(err)
	}
	newer, err := s.CreateRun(ctx, testOwner, running.WorkflowID, "newer", 1, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.UpdateRun(ctx, testOwner, newer.ID, func(r *Run) error { r.Status = "completed"; return nil })
	if err != nil {
		t.Fatal(err)
	}
	w, _ := s.Get(ctx, testOwner, running.WorkflowID)
	w.Definition.Title = "Unpublished change"
	w, err = s.Save(ctx, testOwner, w.ID, w.Revision, w.Definition)
	if err != nil {
		t.Fatal(err)
	}
	overview, err := s.ListOverview(ctx, testOwner)
	if err != nil || len(overview) != 1 {
		t.Fatal(overview, err)
	}
	got := overview[0]
	if got.Activity == nil || got.Activity.ID != running.ID || got.Activity.Status != "running" || got.ActiveRuns != 1 || got.PublishedRevision == got.Revision || got.Definition.Title != w.Definition.Title {
		t.Fatal(got)
	}
	raw, _ := json.Marshal(got)
	if strings.Contains(string(raw), "contributions") || strings.Contains(string(raw), "attempts") {
		t.Fatal("overview leaked full execution payload")
	}
	other, err := s.ListOverview(ctx, Owner{User: "other", Environment: "env"})
	if err != nil || len(other) != 0 {
		t.Fatal("owner boundary", other, err)
	}
	_, err = s.UpdateRun(ctx, testOwner, running.ID, func(r *Run) error { r.Status = "failed"; return nil })
	if err != nil {
		t.Fatal(err)
	}
	overview, err = s.ListOverview(ctx, testOwner)
	if err != nil || overview[0].ActiveRuns != 0 || overview[0].Activity.ID != newer.ID {
		t.Fatal(overview, err)
	}
	_, err = s.Archive(ctx, testOwner, w.ID, w.Revision)
	if err != nil {
		t.Fatal(err)
	}
	overview, err = s.ListOverview(ctx, testOwner)
	if err != nil || len(overview) != 0 {
		t.Fatal(overview, err)
	}
}

func TestRunHistoryDoesNotHideOlderInstances(t *testing.T) {
	s, _, first := fixture(t, []Node{agent("one")})
	for i := 0; i < 116; i++ {
		if _, err := s.CreateRun(t.Context(), testOwner, first.WorkflowID, fmt.Sprintf("history-%d", i), 1, "test", time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	seen := map[string]bool{}
	cursor := ""
	for pageNumber := 0; pageNumber < 3; pageNumber++ {
		page, err := s.RunSummaries(t.Context(), testOwner, first.WorkflowID, cursor)
		if err != nil || len(page.Items) == 0 || len(page.Items) > 50 {
			t.Fatal(page, err)
		}
		for _, row := range page.Items {
			if seen[row.ID] {
				t.Fatalf("duplicate instance %s", row.ID)
			}
			seen[row.ID] = true
		}
		if pageNumber == 0 {
			// Concurrent creation must not shift the next page or duplicate an instance.
			if _, err := s.CreateRun(t.Context(), testOwner, first.WorkflowID, "new-arrival", 1, "test", time.Now()); err != nil {
				t.Fatal(err)
			}
		}
		cursor = page.NextCursor
		if pageNumber < 2 && cursor == "" {
			t.Fatal("history truncated")
		}
	}
	if len(seen) != 117 || !seen[first.ID] || cursor != "" {
		t.Fatal("incomplete history", len(seen), cursor)
	}
	if _, err := s.RunSummaries(t.Context(), Owner{User: "other", Environment: "env"}, first.WorkflowID, first.ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("owner boundary", err)
	}
	other, err := s.Create(t.Context(), testOwner, "other-history", first.Definition)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.RunSummaries(t.Context(), testOwner, other.ID, first.ID); !errors.Is(err, ErrInvalid) {
		t.Fatal("foreign cursor accepted", err)
	}
	empty, err := s.RunSummaries(t.Context(), testOwner, other.ID, "")
	if err != nil || empty.Items == nil || len(empty.Items) != 0 || empty.NextCursor != "" {
		t.Fatal(empty, err)
	}
}

func TestAllRunSummariesRetainOwnerHistoryAndFilterBeforePaging(t *testing.T) {
	s, _, first := fixture(t, []Node{agent("one")})
	makeWorkflow := func(owner Owner, request, title string) Workflow {
		t.Helper()
		definition := first.Definition
		definition.Title = title
		w, err := s.Create(t.Context(), owner, request, definition)
		if err != nil {
			t.Fatal(err)
		}
		_, err = s.Publish(t.Context(), owner, w.ID, w.Revision, Grant{Enabled: true, Model: definition.Model, WorkingDirectory: definition.WorkingDirectory, ExpiresAt: time.Now().Add(time.Hour), Authority: GrantAuthority{Namespace: "namespace", App: "app", Read: true, Write: true, Execute: true}})
		if err != nil {
			t.Fatal(err)
		}
		return w
	}
	second := makeWorkflow(testOwner, "daily", "Daily news 100%")
	for i := range 116 {
		workflow := first.WorkflowID
		if i%2 == 0 {
			workflow = second.ID
		}
		r, err := s.CreateRun(t.Context(), testOwner, workflow, fmt.Sprintf("global-%d", i), 1, "test", time.Now())
		if err != nil {
			t.Fatal(err)
		}
		if _, err := s.UpdateRun(t.Context(), testOwner, r.ID, func(run *Run) error { run.Status = "completed"; return nil }); err != nil {
			t.Fatal(err)
		}
	}
	// Draft renames and archival must not rewrite execution identity or hide history.
	renamed := second.Definition
	renamed.Title = "Renamed workflow"
	current, err := s.Get(t.Context(), testOwner, second.ID)
	if err != nil {
		t.Fatal(err)
	}
	changed, err := s.Save(t.Context(), testOwner, second.ID, current.Revision, renamed)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Archive(t.Context(), testOwner, second.ID, changed.Revision); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	cursor := ""
	for {
		page, err := s.AllRunSummaries(t.Context(), testOwner, cursor, "", "")
		if err != nil || len(page.Items) > 50 {
			t.Fatal(page, err)
		}
		for _, row := range page.Items {
			if seen[row.ID] || row.WorkflowID == "" || row.WorkflowTitle == "" {
				t.Fatal(row)
			}
			seen[row.ID] = true
			if row.WorkflowID == second.ID && row.WorkflowTitle != "Daily news 100%" {
				t.Fatal("snapshot title replaced", row)
			}
		}
		cursor = page.NextCursor
		if cursor == "" {
			break
		}
	}
	if len(seen) != 117 {
		t.Fatal("history truncated", len(seen))
	}
	page, err := s.AllRunSummaries(t.Context(), testOwner, "", "completed", "news 100%")
	if err != nil || len(page.Items) != 50 || page.NextCursor == "" {
		t.Fatal(page, err)
	}
	page, err = s.AllRunSummaries(t.Context(), testOwner, page.NextCursor, "completed", "news 100%")
	if err != nil || len(page.Items) != 8 || page.NextCursor != "" {
		t.Fatal(page, err)
	}
	page, err = s.AllRunSummaries(t.Context(), testOwner, "", "active", "")
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != first.ID {
		t.Fatal(page, err)
	}
	for _, owner := range []Owner{{User: "other", Environment: "env"}, {User: "user", Environment: "other-env"}} {
		page, err := s.AllRunSummaries(t.Context(), owner, "", "", "")
		if err != nil || len(page.Items) != 0 {
			t.Fatal("owner leak", page, err)
		}
		if _, err := s.AllRunSummaries(t.Context(), owner, first.ID, "", ""); !errors.Is(err, ErrInvalid) {
			t.Fatal("foreign cursor", err)
		}
	}
	if _, err := s.AllRunSummaries(t.Context(), testOwner, "", "invented", ""); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	if _, err := s.AllRunSummaries(t.Context(), testOwner, "", "", strings.Repeat("x", 513)); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	page, err = s.AllRunSummaries(t.Context(), testOwner, "", "", first.ID)
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != first.ID {
		t.Fatal(page, err)
	}
}

func TestAutomationUsageAuthorizationAndBaseline(t *testing.T) {
	s, _, first := fixture(t, []Node{agent("one")})
	ctx := t.Context()
	_, err := s.UpdateRun(ctx, testOwner, first.ID, func(r *Run) error {
		r.Status = "completed"
		r.Attempts = []Attempt{{ID: "a", NodeID: "one", Number: 1, State: "completed", ThreadID: "untrusted", Item: &Item{ID: "west", Label: "West"}}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.BindThread(ctx, testOwner, first.WorkflowID, first.ID, "a", "bound"); err != nil {
		t.Fatal(err)
	}
	current, err := s.CreateRun(ctx, testOwner, first.WorkflowID, "next", 1, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	flow, prev, when, err := s.UsageReference(ctx, testOwner, current.ID)
	if err != nil || flow != first.WorkflowID || prev != first.ID || !when.Equal(first.ScheduledAt) {
		t.Fatal(flow, prev, when, err)
	}
	rows, err := s.UsageBindings(ctx, testOwner, flow, []string{prev, current.ID})
	if err != nil || len(rows) != 1 || rows[0].ThreadID != "bound" || rows[0].ItemID != "west" {
		t.Fatal(rows, err)
	}
	for _, o := range []Owner{{User: "other", Environment: testOwner.Environment}, {User: testOwner.User, Environment: "other"}, {User: testOwner.User, Environment: testOwner.Environment, ProjectID: "another", Namespace: "space"}} {
		if _, _, _, err := s.UsageReference(ctx, o, current.ID); !errors.Is(err, ErrNotFound) {
			t.Fatal(err)
		}
		if rows, _ := s.UsageBindings(ctx, o, flow, []string{prev}); len(rows) != 0 {
			t.Fatal("unauthorized usage")
		}
	}
	if _, err := s.UpdateRun(ctx, testOwner, current.ID, func(r *Run) error { r.Source = "schedule"; return nil }); err != nil {
		t.Fatal(err)
	}
	if _, prev, _, err := s.UsageReference(ctx, testOwner, current.ID); prev != "" || err != nil {
		t.Fatal(prev, err)
	}
}
