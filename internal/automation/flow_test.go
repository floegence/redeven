package automation

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func flowFixture(t *testing.T, nodes []Node) (*Store, *Engine, Run) {
	t.Helper()
	s, err := Open(filepath.Join(t.TempDir(), "flows.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	d := Definition{Format: FlowFormat, Title: "Generic work", Goal: "Complete arbitrary work", Model: "test/model", WorkingDirectory: t.TempDir(), Nodes: nodes, MaxConcurrent: 3, TimeoutSeconds: 300}
	w, err := s.Create(t.Context(), testOwner, "flow", d)
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.Publish(t.Context(), testOwner, w.ID, w.Revision, Grant{Enabled: true, Model: d.Model, WorkingDirectory: d.WorkingDirectory, ExpiresAt: time.Now().Add(time.Hour), Authority: GrantAuthority{Namespace: "n", App: "a", Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	entry := ""
	for _, n := range nodes {
		if n.Kind == "trigger" {
			entry = n.ID
			break
		}
	}
	r, err := s.CreateRunWithInput(t.Context(), testOwner, w.ID, "run", p.Version, "test", time.Now(), entry, nil)
	if err != nil {
		t.Fatal(err)
	}
	return s, &Engine{Store: s, Executor: &testExecutor{states: map[string]ExecutionStatus{}}}, r
}
func task(id string, deps ...string) Node {
	return Node{ID: id, Kind: "task", Title: id, Instruction: "Perform assigned work and save files.", DependsOn: deps}
}
func settleTasks(t *testing.T, e *Engine, r Run) Run {
	t.Helper()
	for n := 0; n < 60 && !terminal(r.Status); n++ {
		r = step(t, e, r.ID)
		for _, a := range r.Attempts {
			node, _ := r.Node(a.NodeID)
			if a.State == "submitted" && node.Kind == "task" {
				if _, err := e.Store.SubmitResult(t.Context(), testOwner, r.ID, a.ID, json.RawMessage(`{"ok":true}`)); err != nil {
					t.Fatal(err)
				}
				e.Executor.(*testExecutor).states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "completed"}
			}
		}
	}
	return r
}
func TestFlowNestedParallelMultistepAndWorkspace(t *testing.T) {
	block := Node{ID: "targets", Kind: "parallel", Title: "Each target", Concurrency: 2, Items: []Item{{ID: "a", Data: json.RawMessage(`1`)}, {ID: "b", Data: json.RawMessage(`2`)}}, Steps: []Node{task("read"), task("verify", "read")}}
	s, e, r := flowFixture(t, []Node{block, task("finish", "targets")})
	r = settleTasks(t, e, r)
	if r.Status != "completed" {
		t.Fatalf("%+v", r)
	}
	paths := map[string]bool{}
	for _, a := range r.Attempts {
		if a.Directory == "" || paths[a.Directory] {
			t.Fatalf("not isolated: %+v", a)
		}
		paths[a.Directory] = true
	}
	if len(e.Executor.(*testExecutor).starts) != 5 {
		t.Fatal("nested tasks missing")
	}
	if err := os.WriteFile(filepath.Join(r.Directory, "outputs", "answer.txt"), []byte("answer"), 0600); err != nil {
		t.Fatal(err)
	}
	files, err := s.Files(t.Context(), testOwner, r.ID, "outputs")
	if err != nil || len(files) != 1 {
		t.Fatal(files, err)
	}
	r2, err := s.CreateRun(t.Context(), testOwner, r.WorkflowID, "other", r.DefinitionVersion, "test", time.Now())
	if err != nil || r2.Directory == r.Directory {
		t.Fatal(r2, err)
	}
	if _, err = s.File(t.Context(), testOwner, r.ID, "../flows.sqlite"); err == nil {
		t.Fatal("escaped workspace")
	}
}
func TestFlowConditionElseAndBoundedLoop(t *testing.T) {
	condition := Node{ID: "choice", Title: "Choose", Kind: "condition", DependsOn: []string{"check"}, Condition: &Condition{NodeID: "check", Field: "ok", Equals: json.RawMessage(`false`)}}
	yes, no := task("yes", "choice"), task("no", "choice")
	yes.Branches = map[string]string{"choice": "true"}
	no.Branches = map[string]string{"choice": "false"}
	loop := Node{ID: "repeat", Title: "Repeat", Kind: "loop", Concurrency: 1, Loop: &Loop{MaxIterations: 3}, Steps: []Node{task("work")}}
	_, e, r := flowFixture(t, []Node{task("check"), condition, yes, no, loop})
	r = settleTasks(t, e, r)
	if r.Status != "completed" {
		t.Fatal(r.Status)
	}
	if latestAttempts(r, "yes")[0].State != "skipped" || latestAttempts(r, "no")[0].State != "completed" {
		t.Fatal(r.Attempts)
	}
	if latestAttempts(r, "repeat")[0].Iteration != 3 {
		t.Fatal("loop did not retain iterations")
	}
}
func TestFlowWaitResumeAndEmptyParallel(t *testing.T) {
	wait := Node{ID: "approval", Title: "Approve", Kind: "wait", Wait: &Wait{Mode: "approval"}}
	empty := Node{ID: "empty", Title: "Empty", Kind: "parallel", Concurrency: 2, Items: []Item{}, Steps: []Node{task("work")}}
	s, e, r := flowFixture(t, []Node{empty, wait, task("after", "approval")})
	r = step(t, e, r.ID)
	if len(e.Executor.(*testExecutor).starts) != 0 {
		t.Fatal("wait admitted successor")
	}
	a := latestAttempts(r, "approval")[0]
	if _, err := s.ResumeWait(context.Background(), testOwner, r.ID, a.ID, "", json.RawMessage(`{}`)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.ResumeWait(t.Context(), testOwner, r.ID, a.ID, "", json.RawMessage(`{}`)); err != nil {
		t.Fatal("duplicate resume", err)
	}
	r = settleTasks(t, e, r)
	if r.Status != "completed" {
		t.Fatal(r.Status)
	}
	if len(e.Executor.(*testExecutor).starts) != 1 {
		t.Fatal("empty item list executed its body", e.Executor.(*testExecutor).starts)
	}
}

func TestFlowConditionPreservesExactNumbers(t *testing.T) {
	r := Run{Attempts: []Attempt{{NodeID: "source", State: "completed", Result: json.RawMessage(`{"value":{"id":9007199254740993,"nested":[9007199254740993]}}`)}}}
	for _, tc := range []struct {
		name, field, expected string
		match                 bool
	}{
		{"same integer", "value.id", `9007199254740993`, true},
		{"same decimal value", "value.id", `9007199254740993.0`, true},
		{"different integer", "value.id", `9007199254740992`, false},
		{"same object", "value", `{"nested":[9007199254740993],"id":9007199254740993}`, true},
		{"different nested integer", "value", `{"id":9007199254740993,"nested":[9007199254740992]}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got, valid := conditionMatch(r, &Condition{NodeID: "source", Field: tc.field, Equals: json.RawMessage(tc.expected)}); !valid || got != tc.match {
				t.Fatalf("condition match = %v, want %v", got, tc.match)
			}
		})
	}
}

func TestFlowWaitResumePreservesExactInputIdentity(t *testing.T) {
	wait := Node{ID: "ready", Title: "Ready", Kind: "wait", Wait: &Wait{Mode: "event", Event: "received"}}
	s, e, r := flowFixture(t, []Node{wait})
	r = step(t, e, r.ID)
	a := latestAttempts(r, "ready")[0]
	first, err := s.ResumeWait(t.Context(), testOwner, r.ID, a.ID, "received", json.RawMessage(`{"id":9007199254740993,"ok":true}`))
	if err != nil {
		t.Fatal(err)
	}
	repeated, err := s.ResumeWait(t.Context(), testOwner, r.ID, a.ID, "received", json.RawMessage(`{"ok":true,"id":9007199254740993}`))
	if err != nil || repeated.Revision != first.Revision {
		t.Fatal("identical event must be idempotent", repeated.Revision, first.Revision, err)
	}
	if _, err := s.ResumeWait(t.Context(), testOwner, r.ID, a.ID, "received", json.RawMessage(`{"ok":true,"id":9007199254740992}`)); err != ErrConflict {
		t.Fatal("different event must conflict", err)
	}
}

func TestFlowTriggerQueueDedupePauseAndCapacity(t *testing.T) {
	trigger := Node{ID: "event", Title: "On event", Kind: "trigger", Trigger: &Trigger{Mode: "event", Overlap: "queue", Capacity: 1, QueueLimit: 1}}
	s, e, first := flowFixture(t, []Node{trigger, task("work", "event")})
	first = settleTasks(t, e, first)
	if _, err := s.SetTrigger(t.Context(), testOwner, first.WorkflowID, "event", 1, true); err != nil {
		t.Fatal(err)
	}
	at := time.Now()
	one, err := s.TriggerRun(t.Context(), testOwner, first.WorkflowID, "event", "event-1", 1, "event", at, json.RawMessage(`{"build":1}`))
	if err != nil {
		t.Fatal(err)
	}
	same, err := s.TriggerRun(t.Context(), testOwner, first.WorkflowID, "event", "event-1", 1, "event", at, json.RawMessage(`{"build":1}`))
	if err != nil || same.ID != one.ID {
		t.Fatal(same, err)
	}
	if _, err = s.TriggerRun(t.Context(), testOwner, first.WorkflowID, "event", "event-1", 1, "event", at, json.RawMessage(`{"build":2}`)); err != ErrConflict {
		t.Fatal("changed input accepted", err)
	}
	queued, err := s.TriggerRun(t.Context(), testOwner, first.WorkflowID, "event", "event-2", 1, "event", at, json.RawMessage(`{"build":2}`))
	if err != nil || queued.Status != "queued" {
		t.Fatal(queued, err)
	}
	if _, err = s.TriggerRun(t.Context(), testOwner, first.WorkflowID, "event", "event-3", 1, "event", at, json.RawMessage(`{}`)); err != ErrConflict {
		t.Fatal("queue overflow admitted", err)
	}
	if _, err = s.SetTrigger(t.Context(), testOwner, first.WorkflowID, "event", 1, false); err != nil {
		t.Fatal(err)
	}
	if _, err = s.TriggerRun(t.Context(), testOwner, first.WorkflowID, "event", "event-4", 1, "event", at, json.RawMessage(`{}`)); err != ErrUnauthorized {
		t.Fatal("paused entry admitted", err)
	}
	same, err = s.TriggerRun(t.Context(), testOwner, first.WorkflowID, "event", "event-1", 1, "event", at, json.RawMessage(`{"build":1}`))
	if err != nil || same.ID != one.ID {
		t.Fatal("pause erased receipt", err)
	}
}
func TestFlowWorkspaceSnapshotAndMissingRoot(t *testing.T) {
	input := filepath.Join(t.TempDir(), "reference.txt")
	if err := os.WriteFile(input, []byte("fixed evidence"), 0600); err != nil {
		t.Fatal(err)
	}
	n := task("read")
	n.References = []Reference{{ID: "reference", Label: "Evidence", Kind: "file", Mode: "fixed", Value: input}}
	s, e, r := flowFixture(t, []Node{n})
	if err := os.WriteFile(input, []byte("changed later"), 0600); err != nil {
		t.Fatal(err)
	}
	r = step(t, e, r.ID)
	data, err := os.ReadFile(filepath.Join(r.Directory, "inputs", referenceFilename("nodes/read", "reference")))
	if err != nil || string(data) != "fixed evidence" {
		t.Fatal(string(data), err)
	}
	if err = os.Rename(r.Directory, r.Directory+"-removed"); err != nil {
		t.Fatal(err)
	}
	r = step(t, e, r.ID)
	if r.Status != "blocked" || r.Error == "" {
		t.Fatal("missing workspace not surfaced", r.Status, r.Error)
	}
	if _, err = s.Files(t.Context(), testOwner, r.ID, ""); err == nil {
		t.Fatal("silently substituted directory")
	}
}
func TestFixedInvocationRejectsChangedArgumentsAndDuplicateEffects(t *testing.T) {
	n := task("exact")
	n.Tool = "file_read"
	n.Parameters = json.RawMessage(`{"path":"/work/data.txt"}`)
	s, e, r := flowFixture(t, []Node{n})
	r = step(t, e, r.ID)
	a := r.Attempts[0]
	inv := FixedInvocation{TurnID: "turn", RunID: "canonical", CallID: "one"}
	if err := s.BindInvocation(t.Context(), testOwner, r.ID, a.ID, n.Tool, json.RawMessage(`{"path":"/other"}`), inv); err != ErrUnauthorized {
		t.Fatal(err)
	}
	if err := s.BindInvocation(t.Context(), testOwner, r.ID, a.ID, n.Tool, n.Parameters, inv); err != nil {
		t.Fatal(err)
	}
	if err := s.BindInvocation(t.Context(), testOwner, r.ID, a.ID, n.Tool, n.Parameters, inv); err != nil {
		t.Fatal("same canonical receipt rejected", err)
	}
	inv.CallID = "two"
	if err := s.BindInvocation(t.Context(), testOwner, r.ID, a.ID, n.Tool, n.Parameters, inv); err != ErrConflict {
		t.Fatal("second invocation admitted", err)
	}
}

func TestFlowRetryKeepsSuccessfulParallelWork(t *testing.T) {
	block := Node{ID: "batch", Title: "Each item", Kind: "parallel", Concurrency: 2, Items: []Item{{ID: "one", Data: json.RawMessage(`1`)}, {ID: "two", Data: json.RawMessage(`2`)}}, Steps: []Node{task("work")}}
	s, e, r := flowFixture(t, []Node{block, task("finish", "batch")})
	for i := 0; i < 3; i++ {
		r = step(t, e, r.ID)
	}
	x := e.Executor.(*testExecutor)
	if len(x.starts) != 2 {
		t.Fatal(x.starts)
	}
	succeeded := x.starts[0]
	failed := x.starts[1]
	if _, err := s.SubmitResult(t.Context(), testOwner, r.ID, succeeded.ID, json.RawMessage(`{"ok":true}`)); err != nil {
		t.Fatal(err)
	}
	x.states[succeeded.ID] = ExecutionStatus{Terminal: true, Outcome: "completed"}
	x.states[failed.ID] = ExecutionStatus{Terminal: true, Outcome: "failed"}
	for i := 0; i < 5 && !terminal(r.Status); i++ {
		r = step(t, e, r.ID)
	}
	if r.Status != "failed" {
		t.Fatal(r.Status)
	}
	var err error
	r, err = retryRun(t.Context(), s, testOwner, r.ID)
	if err != nil {
		t.Fatal(err)
	}
	r = settleTasks(t, e, r)
	if r.Status != "completed" {
		t.Fatalf("retry did not converge: %s %+v", r.Status, r.Attempts)
	}
	if len(x.starts) != 4 {
		t.Fatalf("expected one failed item and the successor only: %d admissions", len(x.starts))
	}
	count := 0
	for _, a := range x.starts {
		if a.NodeID == succeeded.NodeID {
			count++
		}
	}
	if count != 1 {
		t.Fatal("successful sibling replayed", count)
	}
}

func TestFlowConditionRejoinsSelectedPath(t *testing.T) {
	choice := Node{ID: "choice", Title: "Choose", Kind: "condition", DependsOn: []string{"check"}, Condition: &Condition{NodeID: "check", Field: "ok", Equals: json.RawMessage(`true`)}}
	yes, no := task("yes", "choice"), task("no", "choice")
	yes.Branches = map[string]string{"choice": "true"}
	no.Branches = map[string]string{"choice": "false"}
	_, e, r := flowFixture(t, []Node{task("check"), choice, yes, no, task("after", "yes", "no")})
	r = settleTasks(t, e, r)
	if r.Status != "completed" || latestAttempts(r, "after")[0].State != "completed" {
		t.Fatal("selected path did not rejoin", r.Status, r.Attempts)
	}
}
func TestFlowInvokedTriggerSelectsOnlyItsReachableWork(t *testing.T) {
	a := Node{ID: "a", Title: "A", Kind: "trigger", Trigger: &Trigger{Mode: "event", Overlap: "skip", Capacity: 1, QueueLimit: 1}}
	b := a
	b.ID = "b"
	b.Title = "B"
	s, e, r := flowFixture(t, []Node{a, b, task("from_a", "a"), task("from_b", "b"), task("merge", "from_a", "from_b")})
	_, err := s.UpdateRun(t.Context(), testOwner, r.ID, func(r *Run) error { r.Entry = "a"; r.Source = "event"; return nil })
	if err != nil {
		t.Fatal(err)
	}
	r = settleTasks(t, e, r)
	if latestAttempts(r, "from_b")[0].State != "skipped" || latestAttempts(r, "from_a")[0].State != "completed" || latestAttempts(r, "merge")[0].State != "completed" {
		t.Fatal(r.Attempts)
	}
}

func TestFlowWaitRestartIdentityAndTimedResume(t *testing.T) {
	for _, mode := range []string{"event", "duration"} {
		t.Run(mode, func(t *testing.T) {
			wait := Node{ID: "wait", Title: "Wait", Kind: "wait", Wait: &Wait{Mode: mode, Event: "ready", Seconds: 60}}
			s, e, r := flowFixture(t, []Node{wait, task("after", "wait")})
			r = step(t, e, r.ID)
			a := latestAttempts(r, "wait")[0]
			// Reopen the real database and rebuild the engine, retaining the workspace.
			var seq int
			var name, path string
			if err := s.db.QueryRow("PRAGMA database_list").Scan(&seq, &name, &path); err != nil {
				t.Fatal(err)
			}
			if err := s.Close(); err != nil {
				t.Fatal(err)
			}
			reopened, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer reopened.Close()
			e.Store = reopened
			r = step(t, e, r.ID)
			if len(e.Executor.(*testExecutor).starts) != 0 {
				t.Fatal("wait replayed work")
			}
			if mode == "event" {
				if _, err = reopened.ResumeWait(t.Context(), testOwner, r.ID, a.ID, "wrong", json.RawMessage(`{}`)); err != ErrConflict {
					t.Fatal(err)
				}
				if _, err = reopened.ResumeWait(t.Context(), testOwner, r.ID, a.ID, "ready", json.RawMessage(`{"value":1}`)); err != nil {
					t.Fatal(err)
				}
				if _, err = reopened.ResumeWait(t.Context(), testOwner, r.ID, a.ID, "ready", json.RawMessage(`{"value":2}`)); err != ErrConflict {
					t.Fatal("resume payload changed", err)
				}
			} else {
				if _, err = reopened.ResumeWait(t.Context(), testOwner, r.ID, a.ID, "", json.RawMessage(`{}`)); err != ErrConflict {
					t.Fatal(err)
				}
				_, err = reopened.UpdateRun(t.Context(), testOwner, r.ID, func(r *Run) error { r.Attempts[0].WakeAt = time.Now().Add(-time.Second); return nil })
				if err != nil {
					t.Fatal(err)
				}
			}
			r = settleTasks(t, e, r)
			if r.Status != "completed" || len(e.Executor.(*testExecutor).starts) != 1 {
				t.Fatal(r.Status, r.Attempts)
			}
		})
	}
}
func TestFlowLoopUntilAndIterationLimit(t *testing.T) {
	for _, expected := range []string{"true", "false"} {
		t.Run(expected, func(t *testing.T) {
			loop := Node{ID: "repeat", Title: "Repeat", Kind: "loop", Concurrency: 1, Loop: &Loop{MaxIterations: 2, Until: &Condition{NodeID: "check", Field: "ok", Equals: json.RawMessage(expected)}}, Steps: []Node{task("check")}}
			_, e, r := flowFixture(t, []Node{loop})
			r = settleTasks(t, e, r)
			a := latestAttempts(r, "repeat")[0]
			if expected == "true" {
				if r.Status != "completed" || a.Iteration != 1 {
					t.Fatal(r.Status, a)
				}
			} else {
				if r.Status != "failed" || a.Error != "loop_limit" || a.Iteration != 2 {
					t.Fatal(r.Status, a)
				}
			}
		})
	}
}
func TestFlowNestedUnknownBlocksRetryAndCancellation(t *testing.T) {
	inner := Node{ID: "inner", Kind: "parallel", Title: "Nested", Concurrency: 1, Steps: []Node{task("work")}}
	block := Node{ID: "outer", Kind: "parallel", Title: "Outer", Concurrency: 2, Steps: []Node{inner}}
	s, e, r := flowFixture(t, []Node{block})
	for len(e.Executor.(*testExecutor).starts) == 0 {
		r = step(t, e, r.ID)
	}
	var a Attempt
	for _, candidate := range r.Attempts {
		if candidate.ThreadID != "" {
			a = candidate
		}
	}
	e.Executor.(*testExecutor).states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "unknown"}
	r = step(t, e, r.ID)
	if _, err := retryRun(t.Context(), s, testOwner, r.ID); err == nil {
		t.Fatal("unknown effect replayed")
	}
	if _, err := s.RequestCancel(t.Context(), testOwner, r.ID); err != nil {
		t.Fatal(err)
	}
	r = step(t, e, r.ID)
	if terminal(r.Status) {
		t.Fatal("uncertain nested effect reported settled")
	}
	if len(e.Executor.(*testExecutor).starts) != 1 {
		t.Fatal("unknown work replayed")
	}
}
func TestFlowReferenceManifestAvoidsScopeAndFilenameCollisions(t *testing.T) {
	a, b := task("a_b"), task("a")
	shared := task("workflow")
	a.References = []Reference{{ID: "c", Kind: "text", Label: "One", Value: "first", Mode: "fixed"}}
	b.References = []Reference{{ID: "b_c", Kind: "text", Label: "Two", Value: "second", Mode: "fixed"}}
	shared.References = []Reference{{ID: "input", Kind: "text", Label: "Three", Value: "third", Mode: "fixed"}}
	s, e, r := flowFixture(t, []Node{a, b, shared})
	r = step(t, e, r.ID)
	file, err := s.File(t.Context(), testOwner, r.ID, "inputs/references.json")
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	var refs []ReferenceReceipt
	if err = json.NewDecoder(file).Decode(&refs); err != nil || len(refs) != 3 {
		t.Fatal(refs, err)
	}
	paths := map[string]bool{}
	for _, ref := range refs {
		if paths[ref.Path] || ref.Digest == "" || ref.CapturedAt.IsZero() {
			t.Fatal(ref)
		}
		paths[ref.Path] = true
	}
	if first, second := r.ReferenceBrief(), r.ReferenceBrief(); first != second {
		t.Fatal("nondeterministic context")
	}
}

func TestFlowBlockResultDoesNotDuplicateChildEvidence(t *testing.T) {
	block := Node{ID: "group", Title: "Parallel work", Kind: "parallel", Concurrency: 3, Items: []Item{{ID: "one", Data: json.RawMessage(`{}`)}, {ID: "two", Data: json.RawMessage(`{}`)}, {ID: "three", Data: json.RawMessage(`{}`)}}, Steps: []Node{task("work")}}
	store, engine, run := flowFixture(t, []Node{block})
	data, _ := json.Marshal(map[string]string{"evidence": strings.Repeat("x", 60000)})
	for i := 0; i < 30 && !terminal(run.Status); i++ {
		run = step(t, engine, run.ID)
		for _, attempt := range run.Attempts {
			node, _ := run.Node(attempt.NodeID)
			if node.Kind == "task" && attempt.State == "submitted" {
				if _, err := store.SubmitResult(t.Context(), testOwner, run.ID, attempt.ID, data); err != nil {
					t.Fatal(err)
				}
				engine.Executor.(*testExecutor).states[attempt.ID] = ExecutionStatus{Terminal: true, Outcome: "completed"}
			}
		}
	}
	if run.Status != "completed" {
		t.Fatal(run.Status)
	}
	result := latestAttempts(run, "group")[0].Result
	if len(result) > 1024 {
		t.Fatalf("block duplicated %d bytes of child evidence", len(result))
	}
	cursor, seen := int64(0), 0
	for {
		page, err := store.ReadContext(t.Context(), testOwner, run.ID, cursor, 100)
		if err != nil {
			t.Fatal(err)
		}
		for _, c := range page.Contributions {
			if c.BodyBytes > 50000 {
				body := readEvidence(t, run, c.ID)
				var full Contribution
				if json.Unmarshal(body, &full) != nil || string(full.Data) != string(data) {
					t.Fatal("invalid child evidence")
				}
				seen++
			}
		}
		if !page.HasMore {
			break
		}
		cursor = page.NextAfterRevision
	}
	if seen != 3 {
		t.Fatal("original child results lost", seen)
	}
}

func TestFixedToolResultFileRetainsLargeCanonicalEvidence(t *testing.T) {
	store, engine, run := flowFixture(t, []Node{task("work")})
	run = step(t, engine, run.ID)
	attempt := run.Attempts[0]
	attempt.FixedInvocation = &FixedInvocation{TurnID: "turn", RunID: "run", CallID: "call"}
	data, _ := json.Marshal(map[string]string{"output": strings.Repeat("x", 200000)})
	name, err := store.RetainFixedToolResult(run, attempt, data)
	if err != nil {
		t.Fatal(err)
	}
	again, err := store.RetainFixedToolResult(run, attempt, data)
	if err != nil || name != again {
		t.Fatal("receipt recovery changed identity", err)
	}
	got, err := os.ReadFile(filepath.Join(run.Directory, name))
	if err != nil || string(got) != string(data) {
		t.Fatal("receipt truncated", err)
	}
	if _, err := store.RetainFixedToolResult(run, attempt, json.RawMessage(`{}`)); err != ErrConflict {
		t.Fatal("changed receipt accepted", err)
	}
}

func TestFixedInvocationDoesNotRoundLargeNumericArguments(t *testing.T) {
	n := task("fixed")
	n.Tool = "example"
	n.Parameters = json.RawMessage(`{"id":9007199254740993}`)
	store, engine, run := flowFixture(t, []Node{n})
	run = step(t, engine, run.ID)
	invocation := FixedInvocation{TurnID: "turn", RunID: "run", CallID: "call"}
	if err := store.BindInvocation(t.Context(), testOwner, run.ID, run.Attempts[0].ID, n.Tool, json.RawMessage(`{"id":9007199254740992}`), invocation); err != ErrUnauthorized {
		t.Fatal("rounded arguments accepted", err)
	}
	if err := store.BindInvocation(t.Context(), testOwner, run.ID, run.Attempts[0].ID, n.Tool, n.Parameters, invocation); err != nil {
		t.Fatal(err)
	}
}
