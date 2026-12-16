package automation

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
)

func ckReview(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func reviewTrigger() Node {
	return Node{ID: "tick", Title: "tick", Kind: "trigger", Trigger: &Trigger{Mode: "schedule", Cadence: &schedule.Cadence{Kind: "interval", IntervalMS: 2000}, Capacity: 1, Overlap: "queue", QueueLimit: 3}}
}
func TestAutomationBranch(t *testing.T) {
	for _, val := range []string{"9007199254740992", "null"} {
		field := "id"
		if val == "null" {
			field = "missing"
		}
		c := Node{ID: "c", Title: "if", Kind: "condition", DependsOn: []string{"s"}, Condition: &Condition{NodeID: "s", Field: field, Equals: json.RawMessage(val)}}
		yes, no := task("yes", "c"), task("no", "c")
		yes.Branches = map[string]string{"c": "true"}
		no.Branches = map[string]string{"c": "false"}
		s, e, r := flowFixture(t, []Node{task("s"), c, yes, no})
		r = step(t, e, r.ID)
		a := r.Attempts[0]
		_, err := s.SubmitResult(t.Context(), testOwner, r.ID, a.ID, json.RawMessage(`{"id":9007199254740993}`))
		ckReview(t, err)
		e.Executor.(*testExecutor).states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "completed"}
		r = settleTasks(t, e, r)
		if latestAttempts(r, "no")[0].State != "completed" {
			t.Fail()
		}
		t.Logf("compare field=%s expected=%s actualBranch=%s yes=%v no=%v", field, val, latestAttempts(r, "c")[0].Result, latestAttempts(r, "yes")[0].State, latestAttempts(r, "no")[0].State)
	}
}
func TestAutomationQueue(t *testing.T) {
	s, e, r := flowFixture(t, []Node{reviewTrigger(), task("do", "tick")})
	q, err := s.CreateRun(t.Context(), testOwner, r.WorkflowID, "second", 1, "test", time.Now())
	ckReview(t, err)
	r = settleTasks(t, e, r)
	third, err := s.CreateRun(t.Context(), testOwner, r.WorkflowID, "third", 1, "test", time.Now())
	ckReview(t, err)
	q = step(t, e, q.ID)
	if q.Status == "queued" || third.Status != "queued" {
		t.Fail()
	}
	t.Logf("first=%s second=%s third=%s", r.Status, q.Status, third.Status)
}
func TestAutomationArchive(t *testing.T) {
	s, e, r := flowFixture(t, []Node{reviewTrigger(), task("do", "tick")})

	a := &Schedules{Store: s, Authorize: e.Executor.Authorize}
	w, err := a.SetTrigger(t.Context(), testOwner, r.WorkflowID, "tick", 1, true)
	ckReview(t, err)
	_, err = s.Archive(t.Context(), testOwner, w.ID, w.Revision)
	ckReview(t, err)
	pauseErr := a.Pause(t.Context(), testOwner, w.ID)
	wf, err := s.Get(t.Context(), testOwner, w.ID)
	ckReview(t, err)
	plan, err := a.Get(t.Context(), testOwner, w.ID, "tick")
	ckReview(t, err)
	if pauseErr != nil || plan.Enabled {
		t.Fail()
	}
	t.Logf("archive=%v pauseErr=%v planEnabled=%v", wf.Archived, pauseErr, plan.Enabled)
}
func TestAutomationLoop(t *testing.T) {
	n := Node{ID: "loop", Kind: "loop", Title: "L", Concurrency: 1, Loop: &Loop{MaxIterations: 1, Until: &Condition{NodeID: "a", Field: "ok", Equals: json.RawMessage("false")}}, Steps: []Node{task("a")}}
	s, e, r := flowFixture(t, []Node{n})
	r = settleTasks(t, e, r)
	if _, err := retryRun(t.Context(), s, testOwner, r.ID); err == nil {
		t.Fatal("limit cannot create work")
	}
}
func TestAutomationUnknownRequirement(t *testing.T) {
	s, e, r := flowFixture(t, []Node{task("a")})
	r = step(t, e, r.ID)
	x := e.Executor.(*testExecutor)
	x.states[r.Attempts[0].ID] = ExecutionStatus{Terminal: true, Outcome: "unknown"}
	r = step(t, e, r.ID)
	t.Logf("before=%s state=%s", r.Status, r.Attempts[0].State)
	_, err := s.Contribute(t.Context(), testOwner, r.ID, Contribution{ID: "change", Kind: "requirement", Text: "also keep dates", Basis: r.ContextRevision, Data: json.RawMessage("{}")})
	ckReview(t, err)
	r = step(t, e, r.ID)
	t.Logf("after=%s state=%s reason=%s", r.Status, r.Attempts[0].State, r.Attempts[0].Error)
	_, retryErr := retryRun(t.Context(), s, testOwner, r.ID)
	r = step(t, e, r.ID)
	if retryErr == nil || len(x.starts) != 1 || r.Attempts[0].State != "unknown" {
		t.Fail()
	}
	t.Logf("retryErr=%v starts=%d", retryErr, len(x.starts))
}
func TestAutomationPage(t *testing.T) {
	s, e, r := flowFixture(t, []Node{reviewTrigger(), task("do", "tick")})
	r = settleTasks(t, e, r)
	data, _ := json.Marshal(strings.Repeat("w", 64000))
	r, err := s.CreateRunWithInput(t.Context(), testOwner, r.WorkflowID, "second", 1, "test", time.Now(), "tick", data)
	ckReview(t, err)
	r = step(t, e, r.ID)
	for i := 0; i < 3; i++ {
		r, err = s.Contribute(t.Context(), testOwner, r.ID, Contribution{ID: fmt.Sprint("note", i), Kind: "finding", Text: "reading", Data: json.RawMessage(data), Basis: r.ContextRevision})
		ckReview(t, err)
	}
	for cursor := int64(0); ; {
		p, err := s.ReadContext(t.Context(), testOwner, r.ID, cursor, 100)
		ckReview(t, err)
		if len(jsonText(p)) > 8192 || strings.Contains(jsonText(p), "wwwwwwwwww") {
			t.Fail()
		}
		t.Logf("cursor=%d payloadBytes=%d pageContributions=%d includedTrigger=%v", cursor, len(jsonText(p)), len(p.Contributions), p.Contributions[0].NodeID == "tick")
		if !p.HasMore {
			break
		}
		cursor = p.NextAfterRevision
	}
}
func TestAutomationExpansion(t *testing.T) {
	data, _ := json.Marshal(strings.Repeat("x", 120000))
	p := Node{ID: "group", Kind: "parallel", Title: "group", Concurrency: 1, Items: []Item{{ID: "i", Data: data}}}
	for i := 0; i < 75; i++ {
		p.Steps = append(p.Steps, task(fmt.Sprintf("child%d", i)))
	}
	s, e, r := flowFixture(t, []Node{p})
	for range 3 {
		err := e.Step(t.Context(), testOwner, r.ID)
		r, _ = s.Run(t.Context(), testOwner, r.ID)
		ckReview(t, err)
	}
	if len(r.Execution) != 76 || len(e.Executor.(*testExecutor).starts) != 1 {
		t.Fatal(len(r.Execution), r.Status)
	}
	var size, copies int
	ckReview(t, s.db.QueryRow("SELECT sum(length(body)),sum(instr(body,'xxxxxxxxxxxxxxxxxxxx')>0) FROM run_records WHERE run_id=?", r.ID).Scan(&size, &copies))
	if copies != 0 || size >= 120000 {
		t.Fatal(size, copies)
	}
	t.Logf("75 child steps, %d record bytes, %d copies of publication material", size, copies)
	_, err := s.RequestCancel(t.Context(), testOwner, r.ID)
	ckReview(t, err)
	e.Executor.(*testExecutor).states[e.Executor.(*testExecutor).starts[0].ID] = ExecutionStatus{Terminal: true, Outcome: "canceled"}
	if final := step(t, e, r.ID); final.Status != "canceled" {
		t.Fatal(final.Status)
	}
}

func TestAutomationRetryCapacity(t *testing.T) {
	s, e, r := flowFixture(t, []Node{reviewTrigger(), task("do", "tick")})
	r = step(t, e, r.ID)
	r = step(t, e, r.ID)
	x := e.Executor.(*testExecutor)
	x.states[latestAttempts(r, "do")[0].ID] = ExecutionStatus{Terminal: true, Outcome: "failed"}
	r = step(t, e, r.ID)
	q, err := s.CreateRun(t.Context(), testOwner, r.WorkflowID, "second", 1, "test", time.Now())
	ckReview(t, err)
	q = step(t, e, q.ID)
	q = step(t, e, q.ID)
	_, err = retryRun(t.Context(), s, testOwner, r.ID)
	ckReview(t, err)
	r = step(t, e, r.ID)
	if r.Status != "queued" {
		t.Fail()
	}
	t.Logf("capacity=1 firstRetry=%s second=%s", latestAttempts(r, "do")[0].State, latestAttempts(q, "do")[0].State)
}
func TestAutomationFixedTask(t *testing.T) {
	for _, outcome := range []string{"unknown", "completed"} {
		n := task("fixed")
		n.Tool = "file_write"
		n.Parameters = json.RawMessage(`{"file_path":"receipt.txt","content":"example"}`)
		s, e, r := flowFixture(t, []Node{n, {ID: "wait", Kind: "wait", Title: "Review", Wait: &Wait{Mode: "approval"}, DependsOn: []string{"fixed"}}})
		r = step(t, e, r.ID)
		x := e.Executor.(*testExecutor)
		a := latestAttempts(r, "fixed")[0]
		ckReview(t, s.BindInvocation(t.Context(), testOwner, r.ID, a.ID, n.Tool, n.Parameters, FixedInvocation{TurnID: "t1", RunID: "r1", CallID: "c1"}))
		status := ExecutionStatus{Terminal: true, Outcome: outcome}
		if outcome == "completed" {
			status.Result = json.RawMessage(`{"status":"success"}`)
		}
		x.states[a.ID] = status
		r = step(t, e, r.ID)
		before := latestAttempts(r, "fixed")[0].State
		_, err := s.Contribute(t.Context(), testOwner, r.ID, Contribution{ID: "newrule", Kind: "requirement", Text: "also keep dates", Basis: r.ContextRevision, Data: json.RawMessage("{}")})
		ckReview(t, err)
		r = step(t, e, r.ID)
		r = step(t, e, r.ID)
		after := latestAttempts(r, "fixed")[0].State
		_, err = retryRun(t.Context(), s, testOwner, r.ID)
		if err == nil || before != after || len(x.starts) != 1 {
			t.Fail()
		}
		r = step(t, e, r.ID)
		a2 := latestAttempts(r, "fixed")[0]
		bound := s.BindInvocation(t.Context(), testOwner, r.ID, a2.ID, n.Tool, n.Parameters, FixedInvocation{TurnID: "t2", RunID: "r2", CallID: "c2"})
		if bound == nil {
			t.Fatal("second invocation authorized")
		}
		t.Logf("fixed before=%s after=%s starts=%d secondAttempt=%d sameArgumentsBindError=%v", before, after, len(x.starts), a2.Number, bound)
	}
}
func TestAutomationBrief(t *testing.T) {
	p := Node{ID: "group", Kind: "parallel", Title: "items", Concurrency: 1, Items: []Item{{ID: "blue42", Data: json.RawMessage("1")}, {ID: "red15", Data: json.RawMessage("2")}}, Steps: []Node{task("work"), task("merge", "work")}}
	s, e, r := flowFixture(t, []Node{p, task("finish", "group")})
	r = settleTasks(t, e, r)
	b, err := r.TaskBrief(Attempt{NodeID: r.Nodes()[len(r.Nodes())-1].ID, ContextRevision: r.ContextRevision})
	ckReview(t, err)
	page, err := s.ReadContext(t.Context(), testOwner, r.ID, 0, 50)
	ckReview(t, err)
	if !strings.Contains(jsonText(page), "blue42") || strings.Contains(b, "blue42") {
		t.Fail()
	}
	t.Logf("nested contributions=%d briefRefsToItem=%v pageRefsToItem=%v", len(page.Contributions), strings.Contains(b, "blue42"), strings.Contains(jsonText(page), "blue42"))
}
func TestAutomationLateRequirement(t *testing.T) {
	s, _, r := flowFixture(t, []Node{task("work")})
	for i := 0; i < 2; i++ {
		var err error
		r, err = s.Contribute(t.Context(), testOwner, r.ID, Contribution{ID: fmt.Sprint("note", i), Kind: "finding", Text: strings.Repeat("q", 14000), Basis: r.ContextRevision})
		ckReview(t, err)
	}
	r, err := s.Contribute(t.Context(), testOwner, r.ID, Contribution{ID: "rule", Kind: "requirement", Text: "new requirement marker", Basis: r.ContextRevision})
	ckReview(t, err)
	b, err := r.TaskBrief(Attempt{NodeID: r.Nodes()[len(r.Nodes())-1].ID, ContextRevision: r.ContextRevision})
	ckReview(t, err)
	if !strings.Contains(b, "new requirement marker") {
		t.Fail()
	}
	t.Logf("revision=%d briefBytes=%d firstFinding=%v currentRequirementInBrief=%v", r.ContextRevision, len(b), strings.Contains(b, "note0"), strings.Contains(b, "new requirement marker"))
}

func readEvidence(t *testing.T, r Run, id string) []byte {
	t.Helper()
	var b strings.Builder
	for offset := 0; ; {
		p, err := r.Evidence("", ContextQuery{View: "body", ID: id, Limit: 1, Offset: offset})
		if err != nil || len(jsonText(p)) > 8192 || p.NextOffset <= offset {
			t.Fatal("bad evidence page", err)
		}
		b.WriteString(p.Fragment)
		offset = p.NextOffset
		if !p.HasMore {
			if b.Len() != p.Bytes {
				t.Fatal("incomplete body")
			}
			return []byte(b.String())
		}
	}
}

func TestAutomationResolveLostResponse(t *testing.T) {
	s, _, r := flowFixture(t, []Node{task("a")})
	ctx := t.Context()
	for range 2 {
		got, err := s.ResolveRequest(ctx, testOwner, r.WorkflowID, r.TriggerID)
		ckReview(t, err)
		if got == nil || got.ID != r.ID {
			t.Fatal(got)
		}
		missing, err := s.ResolveRequest(ctx, testOwner, r.WorkflowID, "late")
		ckReview(t, err)
		if missing != nil {
			t.Fatal(missing)
		}
		if _, err = s.CreateRun(ctx, testOwner, r.WorkflowID, "late", 1, "test", time.Now()); err != ErrConflict {
			t.Fatal(err)
		}
	}
}

func TestAutomationRepublishBinding(t *testing.T) {
	for _, keep := range []bool{false, true} {
		t.Run(fmt.Sprint(keep), func(t *testing.T) {
			ctx := t.Context()
			s, e, r := flowFixture(t, []Node{reviewTrigger(), task("old", "tick")})
			r = settleTasks(t, e, r)
			a := Schedules{Store: s, Authorize: e.Executor.Authorize}
			w, err := a.SetTrigger(ctx, testOwner, r.WorkflowID, "tick", 1, true, 0)
			ckReview(t, err)
			plan := w.TriggerStates["tick"]
			g, err := s.Grant(ctx, testOwner, w.ID)
			ckReview(t, err)
			w.Definition.Nodes = []Node{task("new")}
			w, err = s.Save(ctx, testOwner, w.ID, w.Revision, w.Definition)
			ckReview(t, err)
			decisions := map[string]PlanDecision{"tick": {Keep: keep, Revision: plan.Revision + 1}}
			if _, err = s.Publish(ctx, testOwner, w.ID, w.Revision, g, decisions); !errors.Is(err, ErrConflict) {
				t.Fatal("stale decision accepted", err)
			}
			decisions["tick"] = PlanDecision{Keep: keep, Revision: plan.Revision}
			_, err = s.Publish(ctx, testOwner, w.ID, w.Revision, g, decisions)
			ckReview(t, err)
			current, err := s.Get(ctx, testOwner, w.ID)
			ckReview(t, err)
			binding := current.TriggerStates["tick"]
			if current.PublishedVersion != 2 || binding.Version != 1 || binding.Enabled != keep {
				t.Fatal(binding)
			}
			ckReview(t, a.Tick(ctx, *plan.NextAt, false))
			runs, err := s.Runs(ctx, testOwner, w.ID)
			ckReview(t, err)
			if !keep {
				if len(runs) != 1 {
					t.Fatal("paused trigger dispatched")
				}
				return
			}
			if len(runs) != 2 || runs[0].DefinitionVersion != 1 || runs[0].Entry != "tick" {
				t.Fatal("pinned admission")
			}
			_, err = a.SetTrigger(ctx, testOwner, w.ID, "tick", 1, false, plan.Revision)
			ckReview(t, err)
		})
	}
}

func TestAutomationHistoricalOrphanAndMerge(t *testing.T) {
	ctx := t.Context()
	other := reviewTrigger()
	other.ID = "other"
	s, e, r := flowFixture(t, []Node{reviewTrigger(), other, task("chosen", "tick"), task("excluded", "other"), task("merge", "chosen", "excluded")})
	g, err := s.Grant(ctx, testOwner, r.WorkflowID)
	ckReview(t, err)
	w, err := s.Get(ctx, testOwner, r.WorkflowID)
	ckReview(t, err)
	w.Definition.Nodes = append(w.Definition.Nodes, task("orphan"))
	w, err = s.Save(ctx, testOwner, w.ID, w.Revision, w.Definition)
	ckReview(t, err)
	if _, err = s.Publish(ctx, testOwner, w.ID, w.Revision, g); !errors.Is(err, ErrInvalid) {
		t.Fatal("orphan published", err)
	}
	_, err = s.db.Exec("UPDATE publications SET body=json_set(body,'$.definition',json(?)) WHERE workflow_id=?", jsonText(w.Definition), w.ID)
	ckReview(t, err)
	r = settleTasks(t, e, r)
	if r.Status != "completed" {
		t.Fatal(r.Status)
	}
	var starts []string
	for _, a := range e.Executor.(*testExecutor).starts {
		starts = append(starts, a.NodeID)
	}
	if strings.Join(starts, ",") != "chosen,merge" {
		t.Fatal(starts)
	}
}

func TestAutomationArchiveRollback(t *testing.T) {
	s, e, r := flowFixture(t, []Node{reviewTrigger(), task("do", "tick")})
	ctx := t.Context()
	a := Schedules{Store: s, Authorize: e.Executor.Authorize}
	w, err := a.SetTrigger(ctx, testOwner, r.WorkflowID, "tick", 1, true)
	ckReview(t, err)
	queued, err := s.CreateRun(ctx, testOwner, w.ID, "next", 1, "test", time.Now())
	ckReview(t, err)
	_, err = s.db.Exec("CREATE TRIGGER reject_archive BEFORE UPDATE ON workflows BEGIN SELECT RAISE(ABORT,'fault'); END")
	ckReview(t, err)
	if _, err = s.Archive(ctx, testOwner, w.ID, w.Revision); err == nil {
		t.Fatal("expected rejection")
	}
	before, err := s.Get(ctx, testOwner, w.ID)
	ckReview(t, err)
	if before.Archived || !before.TriggerStates["tick"].Enabled {
		t.Fatal("partial commit")
	}
	_, err = s.db.Exec("DROP TRIGGER reject_archive")
	ckReview(t, err)
	for range 2 {
		after, err := s.Archive(ctx, testOwner, w.ID, w.Revision)
		ckReview(t, err)
		if !after.Archived || after.TriggerStates["tick"].Enabled {
			t.Fatal("archive did not pause")
		}
	}
	settleTasks(t, e, r)
	if got := step(t, e, queued.ID); got.CancelRequested || got.Status == "queued" {
		t.Fatal(got.Status)
	}
}

func TestAutomationV9TimerMigration(t *testing.T) {
	ctx := t.Context()
	s, e, r := flowFixture(t, []Node{reviewTrigger(), task("work", "tick")})
	dir := filepath.Dir(s.workspaceRoot)
	path := filepath.Join(dir, "flows.sqlite")
	r = settleTasks(t, e, r)
	w, err := s.Get(ctx, testOwner, r.WorkflowID)
	ckReview(t, err)
	_, err = s.db.Exec("UPDATE workflows SET body=json_set(body,'$.trigger_states',json(?)) WHERE id=?", jsonText(map[string]TriggerState{"tick": {Enabled: true, Version: 1}}), w.ID)
	ckReview(t, err)
	_, err = s.db.Exec("UPDATE runs SET body=? WHERE id=?", jsonText(r), r.ID)
	ckReview(t, err)
	_, err = s.db.Exec("DROP TABLE closed_requests; DROP TABLE run_records; DROP INDEX runs_entry; DROP TABLE timer_receipts; DROP TABLE timer_plans; PRAGMA user_version=9")
	ckReview(t, err)
	ckReview(t, s.Close())
	if bad, err := Open(path); err == nil {
		bad.Close()
		t.Fatal("missing timer ledger accepted")
	}
	db, err := sql.Open("sqlite", path)
	ckReview(t, err)
	var version int
	ckReview(t, db.QueryRow("PRAGMA user_version").Scan(&version))
	ckReview(t, db.Close())
	if version != 9 {
		t.Fatal("migration did not roll back")
	}
	timer := filepath.Join(dir, "schedules.sqlite")
	ledger, err := schedule.Open(timer)
	ckReview(t, err)
	tr := reviewTrigger().Trigger
	plan, err := ledger.Put(ctx, schedule.Plan{ID: schedulePlanID(w.ID, "tick"), Owner: scheduleOwner(testOwner), Enabled: true, Payload: json.RawMessage(jsonText(schedulePayload{TriggerID: "tick", WorkflowID: w.ID, Version: 1})), Cadence: *tr.Cadence, Overlap: "queue", QueueLimit: 3, MaxConcurrent: 1, Missed: "latest"}, 0, time.Now().UTC())
	ckReview(t, err)
	ckReview(t, ledger.Close())
	snapshot := plan
	snapshot.NextAt = plan.NextAt.Add(-6 * time.Second)
	occurrences, _, err := snapshot.Due(plan.NextAt.Add(-2*time.Second), false)
	ckReview(t, err)
	if len(occurrences) != 3 {
		t.Fatal(occurrences)
	}
	db, err = sql.Open("sqlite", timer)
	ckReview(t, err)
	linked := stableID("run_", testOwner.User, testOwner.Environment, occurrences[0].ID)
	for i, state := range []string{"accepted", "dispatching", "queued"} {
		c := occurrences[i]
		ref := ""
		if i == 0 {
			ref = linked
		}
		_, err = db.Exec("INSERT INTO timer_receipts(id,plan_id,revision,owner,due,payload,state,reference) VALUES(?,?,?,?,?,?,?,?)", c.ID, plan.ID, plan.Revision, jsonText(plan.Owner), c.ScheduledAt.UnixMilli(), string(c.Payload), state, ref)
		ckReview(t, err)
	}
	ckReview(t, db.Close())
	if bad, err := Open(path); err == nil {
		bad.Close()
		t.Fatal("accepted receipt without original run")
	}
	db, err = sql.Open("sqlite", path)
	ckReview(t, err)
	ckReview(t, db.QueryRow("PRAGMA user_version").Scan(&version))
	if version != 9 {
		t.Fatal("receipt conflict did not roll back")
	}
	historical := r
	historical.ID = linked
	historical.Directory = ""
	historical.WorkspaceReady = false
	historical.Source = "schedule"
	historical.Purpose = "live"
	historical.ScheduledAt = occurrences[0].ScheduledAt
	historical.TriggerID = occurrences[0].ID
	historical.Attempts = nil
	historical.Contributions = nil
	_, err = db.Exec("INSERT INTO runs VALUES(?,?,?,?,?,?,?)", linked, w.ID, testOwner.User, testOwner.Environment, historical.TriggerID, "retained", jsonText(historical))
	ckReview(t, err)
	ckReview(t, db.Close())
	before, err := os.ReadFile(timer)
	ckReview(t, err)
	for range 2 {
		current, err := Open(path)
		ckReview(t, err)
		got, err := current.Run(ctx, testOwner, r.ID)
		ckReview(t, err)
		if jsonText(got) != jsonText(r) {
			t.Fatal("run changed")
		}
		loaded, err := current.Get(ctx, testOwner, w.ID)
		ckReview(t, err)
		state := loaded.TriggerStates["tick"]
		history, err := (&Schedules{Store: current}).Claims(ctx, testOwner, w.ID)
		ckReview(t, err)
		if len(history) != 3 || history[0].State != "queued" || history[1].State != "unknown" || history[2].State != "completed" || history[2].Reference != linked || state.Queued != 1 || state.Unresolved != 1 {
			t.Fatal(history, state)
		}
		if !state.Enabled || state.Revision != 1 || state.NextAt == nil || !state.NextAt.Equal(plan.NextAt) {
			t.Fatal(state)
		}
		ckReview(t, current.Close())
		after, err := os.ReadFile(timer)
		ckReview(t, err)
		if !bytes.Equal(before, after) {
			t.Fatal("legacy source changed")
		}
	}
}

func TestAutomationPinnedEvidence(t *testing.T) {
	r := Run{ContextRevision: 44}
	text := strings.Repeat("汉字😀<&\n", 1500)
	for i := 1; i <= 42; i++ {
		r.Contributions = append(r.Contributions, Contribution{ID: fmt.Sprintf("id%d", i), Kind: "finding", Revision: int64(i), Text: text})
	}
	q := ContextQuery{Limit: 2, View: "body", ID: "id1", Revision: 44, Budget: 1024}
	first, err := r.Evidence("", q)
	ckReview(t, err)
	for i := range r.Contributions {
		r.Contributions[i].Invalidated = true
		r.Contributions[i].WithdrawnAt = 45
	}
	r.ContextRevision = 46
	r.Contributions = append(r.Contributions, Contribution{ID: "new", Kind: "requirement", Revision: 45}, Contribution{ID: "more", Kind: "finding", Revision: 46})
	var restored strings.Builder
	restored.WriteString(first.Fragment)
	q.Offset = first.NextOffset
	for {
		p, err := r.Evidence("", q)
		ckReview(t, err)
		if p.NextOffset <= q.Offset || len(jsonText(p)) > 1024 {
			t.Fatal("fragment overflow")
		}
		restored.WriteString(p.Fragment)
		q.Offset = p.NextOffset
		if !p.HasMore {
			break
		}
	}
	c := r.Contributions[0]
	c.Invalidated = false
	c.WithdrawnAt = 0
	if restored.String() != jsonText(c) {
		t.Fatal("snapshot changed while paging")
	}
	q = ContextQuery{After: 44, Limit: 3, Budget: 1024, Revision: 46}
	seen := map[string]bool{}
	for {
		p, err := r.Evidence("", q)
		ckReview(t, err)
		if len(jsonText(p)) > 1024 {
			t.Fatal("index overflow")
		}
		for _, v := range p.Withdrawn {
			if seen[v] {
				t.Fatal("duplicate", v)
			}
			seen[v] = true
		}
		for _, v := range p.Contributions {
			seen[v.ID] = true
		}
		if !p.HasMore {
			break
		}
		if p.NextAfterRevision == q.After && p.NextOffset <= q.Offset {
			t.Fatal("stalled")
		}
		q.After = p.NextAfterRevision
		q.Offset = p.NextOffset
	}
	if len(seen) != 44 {
		t.Fatal("missing", len(seen))
	}
}

func TestAutomationScopedEvidenceAndLateCompletion(t *testing.T) {
	ctx := t.Context()
	s, e, r := flowFixture(t, []Node{task("producer"), task("reader"), task("independent")})
	r = step(t, e, r.ID)
	x := e.Executor.(*testExecutor)
	producer := latestAttempts(r, "producer")[0]
	reader := latestAttempts(r, "reader")[0]
	_, err := s.SubmitResult(ctx, testOwner, r.ID, producer.ID, json.RawMessage("{}"))
	ckReview(t, err)
	x.states[producer.ID] = ExecutionStatus{Terminal: true, Outcome: "completed"}
	r = step(t, e, r.ID)
	query := ContextQuery{View: "body", ID: r.Contributions[0].ID, Limit: 1, History: true}
	for range 2 {
		_, err = s.DeliverEvidence(ctx, testOwner, r, reader.ID, query)
		ckReview(t, err)
	}
	r, err = s.Run(ctx, testOwner, r.ID)
	ckReview(t, err)
	impact := r.Impact("producer")
	if !impact["reader"] || impact["independent"] || len(latestAttempts(r, "reader")[0].EvidenceRevisions) != 1 {
		t.Fatal(impact)
	}
	r, err = s.Contribute(ctx, testOwner, r.ID, Contribution{ID: "revision", Target: "producer", Kind: "requirement", Text: "Use metric units", Basis: r.ContextRevision})
	ckReview(t, err)
	if !latestAttempts(r, "reader")[0].Stale || latestAttempts(r, "independent")[0].Stale {
		t.Fatal("wrong scope")
	}
	x.states[reader.ID] = ExecutionStatus{Terminal: true, Outcome: "completed", Result: json.RawMessage(`{"summary":"late"}`)}
	r = step(t, e, r.ID)
	if a := latestAttempts(r, "reader")[0]; a.State != "completed" || !a.Stale || !strings.Contains(string(a.Result), "late") {
		t.Fatal(a)
	}
	for _, c := range r.Contributions {
		if c.AttemptID == reader.ID {
			t.Fatal("late result published")
		}
	}
}

func TestAutomationUnknownDominatesInvalidResultAndRestart(t *testing.T) {
	s, e, r := flowFixture(t, []Node{task("work")})
	ctx := t.Context()
	r = step(t, e, r.ID)
	a := r.Attempts[0]
	x := e.Executor.(*testExecutor)
	x.states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "unknown", Result: json.RawMessage("invalid")}
	r = step(t, e, r.ID)
	if r.Attempts[0].State != "unknown" || !r.Unresolved {
		t.Fatal(r.Status)
	}
	if again := step(t, e, r.ID); again.Revision != r.Revision {
		t.Fatal("unchanged observation rewrote the run")
	}
	path := filepath.Join(filepath.Dir(s.workspaceRoot), "flows.sqlite")
	ckReview(t, s.Close())
	current, err := Open(path)
	ckReview(t, err)
	defer current.Close()
	e.Store = current
	_, err = current.RequestCancel(ctx, testOwner, r.ID)
	ckReview(t, err)
	r = step(t, e, r.ID)
	if r.Status != "canceling" || len(x.starts) != 1 || !r.Unresolved {
		t.Fatal(r.Status)
	}
	x.states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "completed", Result: json.RawMessage("{}")}
	r = step(t, e, r.ID)
	if r.Status != "canceled" || len(x.starts) != 1 || r.Unresolved || r.Attempts[0].State != "completed" {
		t.Fatal(r.Status)
	}
}

func TestAutomationConcurrentRetryQueuesAcrossVersions(t *testing.T) {
	ctx := t.Context()
	s, e, r := flowFixture(t, []Node{reviewTrigger(), task("do", "tick")})
	r = step(t, e, r.ID)
	r = step(t, e, r.ID)
	q, err := s.CreateRun(ctx, testOwner, r.WorkflowID, "second", 1, "test", time.Now())
	ckReview(t, err)
	x := e.Executor.(*testExecutor)
	x.states[latestAttempts(r, "do")[0].ID] = ExecutionStatus{Terminal: true, Outcome: "failed"}
	r = step(t, e, r.ID)
	g, err := s.Grant(ctx, testOwner, r.WorkflowID)
	ckReview(t, err)
	w, err := s.Get(ctx, testOwner, r.WorkflowID)
	ckReview(t, err)
	_, err = s.Publish(ctx, testOwner, w.ID, w.Revision, g)
	ckReview(t, err)
	failures := make(chan error, 2)
	start := make(chan struct{})
	go func() {
		<-start
		_, err := s.Retry(ctx, testOwner, r.ID, RetryRequest{ID: "again", Revision: r.Revision})
		failures <- err
	}()
	go func() {
		<-start
		_, err := s.CreateRun(ctx, testOwner, r.WorkflowID, "third", 2, "test", time.Now())
		failures <- err
	}()
	close(start)
	ckReview(t, <-failures)
	ckReview(t, <-failures)
	path := filepath.Join(filepath.Dir(s.workspaceRoot), "flows.sqlite")
	ckReview(t, s.Close())
	current, err := Open(path)
	ckReview(t, err)
	defer current.Close()
	e.Store = current
	third, err := current.RunForRequest(ctx, testOwner, "third")
	ckReview(t, err)
	for _, id := range []string{r.ID, third.ID, q.ID, r.ID, third.ID} {
		step(t, e, id)
	}
	runs, err := current.Runs(ctx, testOwner, w.ID)
	ckReview(t, err)
	active := 0
	for _, v := range runs {
		if v.Status != "queued" {
			active++
			if v.ID != q.ID {
				t.Fatal("queue bypass", v.ID)
			}
		}
	}
	if active != 1 {
		t.Fatal(active)
	}
}

func TestAutomationTriggerInputConditionalAndLoop(t *testing.T) {
	for _, data := range []struct {
		field, want string
		match       bool
	}{{"id", "9007199254740992", false}, {"id", "9007199254740993.0", true}, {"nil", "null", true}, {"missing", "null", false}, {"nested", `{"v":[9007199254740993]}`, true}} {
		ctx := t.Context()
		yes, no := task("yes", "c"), task("no", "c")
		yes.Branches = map[string]string{"c": "true"}
		no.Branches = map[string]string{"c": "false"}
		cond := Node{ID: "c", Title: "Compare", Kind: "condition", DependsOn: []string{"tick"}, Condition: &Condition{NodeID: "tick", Field: "input." + data.field, Equals: json.RawMessage(data.want)}}
		s, e, r := flowFixture(t, []Node{reviewTrigger(), cond, yes, no})
		r = settleTasks(t, e, r)
		input := json.RawMessage(`{"id":9007199254740993,"nil":null,"nested":{"v":[9007199254740993]}}`)
		v, err := s.CreateRunWithInput(ctx, testOwner, r.WorkflowID, "invoke", 1, "test", time.Now(), "tick", input)
		ckReview(t, err)
		v = settleTasks(t, e, v)
		if (latestAttempts(v, "yes")[0].State == "completed") != data.match || (latestAttempts(v, "no")[0].State == "completed") == data.match {
			t.Fatal(data.field, data.want)
		}
		loop := Node{ID: "iterate", Kind: "loop", Title: "Iterate", Concurrency: 1, Loop: &Loop{MaxIterations: 1, Until: &Condition{NodeID: "one", Field: data.field, Equals: json.RawMessage(data.want)}}, Steps: []Node{task("one")}}
		s, e, v = flowFixture(t, []Node{loop})
		v = step(t, e, v.ID)
		v = step(t, e, v.ID)
		a := e.Executor.(*testExecutor).starts[0]
		_, err = s.SubmitResult(ctx, testOwner, v.ID, a.ID, input)
		ckReview(t, err)
		e.Executor.(*testExecutor).states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "completed"}
		v = step(t, e, v.ID)
		if (v.Status == "completed") != data.match || !data.match && latestAttempts(v, "iterate")[0].Error != "loop_limit" {
			t.Fatal(data, v.Status)
		}
	}
}

func TestAutomationTaskEffectsAndReadOnlyRecovery(t *testing.T) {
	for _, readOnly := range []bool{true, false} {
		s, e, r := flowFixture(t, []Node{task("read")})
		r = step(t, e, r.ID)
		a := r.Attempts[0]
		for _, call := range []string{"first", "second", "first"} {
			ckReview(t, s.BindInvocation(t.Context(), testOwner, r.ID, a.ID, "action", nil, FixedInvocation{TurnID: "turn", RunID: "run", CallID: call, ReadOnly: readOnly}))
		}
		e.Executor.(*testExecutor).states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "failed"}
		r = step(t, e, r.ID)
		a = r.Attempts[0]
		if !readOnly && (len(a.Effects) != 2 || a.Effects[1].CallID != "second") {
			t.Fatal(a)
		}
		d, err := s.Detail(t.Context(), testOwner, r)
		ckReview(t, err)
		if d.Actions.Retry != readOnly {
			t.Fatal(d.Actions)
		}
		_, err = retryRun(t.Context(), s, testOwner, r.ID)
		if (err == nil) != readOnly {
			t.Fatal(readOnly, err)
		}
	}
}

func TestAutomationNearExpansionLimit(t *testing.T) {
	if testing.Short() {
		t.Skip("large expansion")
	}
	p := Node{ID: "fleet", Kind: "parallel", Title: "Fleet", Concurrency: 3}
	for i := 0; i < 499; i++ {
		p.Items = append(p.Items, Item{ID: fmt.Sprintf("item%d", i), Data: json.RawMessage("1")})
	}
	for i := 0; i < 20; i++ {
		p.Steps = append(p.Steps, task(fmt.Sprintf("job%d", i)))
	}
	s, e, r := flowFixture(t, []Node{p})
	ctx := t.Context()
	start := time.Now()
	r = step(t, e, r.ID)
	if len(r.Execution) != 9981 {
		t.Fatal(len(r.Execution))
	}
	elapsed := time.Since(start)
	_, err := s.db.Exec("CREATE TEMP TRIGGER unchanged_steps BEFORE UPDATE ON run_records WHEN OLD.kind='step' BEGIN SELECT RAISE(ABORT,'rewrote expanded steps'); END")
	ckReview(t, err)
	r = step(t, e, r.ID)
	if len(r.Attempts) != 4 {
		t.Fatal(len(r.Attempts))
	}
	start = time.Now()
	r, err = s.Contribute(ctx, testOwner, r.ID, Contribution{ID: "update", Basis: r.ContextRevision, Kind: "finding", Text: "Review totals"})
	ckReview(t, err)
	latency := time.Since(start)
	var size, records int
	ckReview(t, s.db.QueryRow("SELECT count(*),sum(length(body)) FROM run_records WHERE run_id=?", r.ID).Scan(&records, &size))
	start = time.Now()
	_, err = s.RequestCancel(ctx, testOwner, r.ID)
	ckReview(t, err)
	t.Logf("instances=%d rows=%d stored=%d expansion=%s contribution=%s cancellation=%s", len(r.Execution), records, size, elapsed, latency, time.Since(start))
}

func TestAutomationNestedEvidenceReverseOrder(t *testing.T) {
	loop := Node{ID: "repeat", Kind: "loop", Title: "Repeat", Concurrency: 1, Loop: &Loop{MaxIterations: 1}, Steps: []Node{task("collect")}}
	group := Node{ID: "fleet", Kind: "parallel", Title: "Fleet", Concurrency: 2, Items: []Item{{ID: "first", Label: "Same", Data: json.RawMessage("1")}, {ID: "second", Label: "Same", Data: json.RawMessage("2")}}, Steps: []Node{loop}}
	s, e, r := flowFixture(t, []Node{group})
	for range 3 {
		r = step(t, e, r.ID)
	}
	x := e.Executor.(*testExecutor)
	if len(x.starts) != 2 {
		t.Fatal(x.starts)
	}
	for i := 1; i >= 0; i-- {
		a := x.starts[i]
		x.states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "completed", Result: json.RawMessage("{}")}
		r = step(t, e, r.ID)
	}
	r = settleTasks(t, e, r)
	page, err := s.ReadContext(t.Context(), testOwner, r.ID, 0, 100)
	ckReview(t, err)
	var order []string
	for _, c := range page.Contributions {
		if len(c.Origin) == 3 {
			v := c.Origin[2]
			if v.Iteration != 1 || v.Path != "fleet/repeat/collect" || c.Basis == 0 || c.AttemptID == "" {
				t.Fatal(c)
			}
			order = append(order, v.ItemID)
		}
	}
	filtered, err := r.Evidence("", ContextQuery{Kind: "result", Path: "fleet/repeat/collect", ItemID: "first", Iteration: 1, Limit: 10})
	ckReview(t, err)
	if len(filtered.Contributions) != 1 || filtered.Contributions[0].AttemptID != x.starts[0].ID {
		t.Fatal(filtered)
	}
	if strings.Join(order, ",") != "second,first" {
		t.Fatal(order)
	}
}

func TestAutomationRecoveryKeepsConfirmedEffectWhileRetryingIndependentRead(t *testing.T) {
	fixed := task("save")
	fixed.Tool = "file_write"
	fixed.Parameters = json.RawMessage("{}")
	s, e, r := flowFixture(t, []Node{fixed, task("analyze"), task("dependent", "save")})
	ctx := t.Context()
	r = step(t, e, r.ID)
	x := e.Executor.(*testExecutor)
	a := latestAttempts(r, "save")[0]
	ckReview(t, s.BindInvocation(ctx, testOwner, r.ID, a.ID, fixed.Tool, fixed.Parameters, FixedInvocation{TurnID: "turn", RunID: "run", CallID: "write"}))
	_, err := s.Contribute(ctx, testOwner, r.ID, Contribution{ID: "rule", Basis: r.ContextRevision, Kind: "requirement", Text: "Add context"})
	ckReview(t, err)
	x.states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "completed", Result: json.RawMessage("{}")}
	x.states[latestAttempts(r, "analyze")[0].ID] = ExecutionStatus{Terminal: true, Outcome: "failed"}
	r = step(t, e, r.ID)
	detail, err := s.Detail(ctx, testOwner, r)
	ckReview(t, err)
	if !detail.Actions.Retry || strings.Join(detail.Actions.Steps, ",") != "analyze" {
		t.Fatal(detail.Actions)
	}
	_, err = retryRun(ctx, s, testOwner, r.ID)
	ckReview(t, err)
	r = step(t, e, r.ID)
	if len(x.starts) != 3 || x.starts[2].NodeID != "analyze" || latestAttempts(r, "save")[0].ID != a.ID {
		t.Fatal(x.starts)
	}
}

func TestAutomationEvidenceBudgetReservesSettlement(t *testing.T) {
	// Share the in-memory bytes to exercise the exact limit without allocating
	// a second large fixture. Historical attempts also consume the allowance.
	data := json.RawMessage(strings.Repeat("1", 65536))
	r := Run{}
	for range maxEvidenceBytes / len(data) {
		r.Attempts = append(r.Attempts, Attempt{Result: data, Invalidated: true})
	}
	if r.acceptsContribution(1) {
		t.Fatal("history ignored")
	}
	r.Attempts = r.Attempts[:len(r.Attempts)-1]
	if !r.acceptsContribution(len(data)) || r.acceptsContribution(len(data)+1) {
		t.Fatal("wrong evidence budget")
	}
	s, _, run := flowFixture(t, []Node{task("inspect")})
	ctx := t.Context()
	_, err := s.UpdateRun(ctx, testOwner, run.ID, func(value *Run) error {
		for i := range 2000 {
			value.Contributions = append(value.Contributions, Contribution{ID: fmt.Sprint("note", i), Kind: "finding", Revision: int64(i + 2)})
		}
		value.ContextRevision = 2001
		return nil
	})
	ckReview(t, err)
	if _, err = s.Contribute(ctx, testOwner, run.ID, Contribution{ID: "overflow", Kind: "finding", Basis: 2001}); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	_, err = s.RequestCancel(ctx, testOwner, run.ID)
	ckReview(t, err)
}

func TestAutomationIndexFitsDeepOriginAtMinimumBudget(t *testing.T) {
	origin := []SourceStep{}
	for i := range 6 {
		origin = append(origin, SourceStep{NodeID: fmt.Sprintf("node%d", i), Path: strings.Repeat("long/", 50), Iteration: i + 1})
	}
	r := Run{ContextRevision: 2, Contributions: []Contribution{{ID: "fact", Kind: "result", NodeID: "node5", Origin: origin, Revision: 2, Text: "Retained evidence"}}}
	p, err := r.Evidence("", ContextQuery{Limit: 1, Budget: 1024})
	ckReview(t, err)
	if len(jsonText(p)) > 1024 || len(p.Contributions) != 1 || p.NextAfterRevision != 2 || p.HasMore {
		t.Fatal(p)
	}
	if !bytes.Equal(readEvidence(t, r, p.Contributions[0].ID), []byte(jsonText(r.Contributions[0]))) {
		t.Fatal("lost original origin")
	}
}
