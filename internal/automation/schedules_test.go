package automation

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
)

func TestProjectScheduleAtomicScopeAndRevocation(t *testing.T) {
	ctx := t.Context()
	store, engine, initial := fixture(t, []Node{agent("one")})
	owner := testOwner
	owner.Namespace = "namespace"
	owner.ProjectID = "61ea95aa-fb77-45ab-a329-037ffac13a73"
	other := owner
	other.ProjectID = "67f978f8-a49b-47c8-bdd1-7f5a23f288ed"
	grant, err := store.Grant(ctx, testOwner, initial.WorkflowID)
	ckReview(t, err)
	workflow, err := store.Create(ctx, owner, "create", initial.Definition)
	ckReview(t, err)
	publication, err := store.Publish(ctx, owner, workflow.ID, workflow.Revision, grant)
	ckReview(t, err)
	active := true
	adapter := &Schedules{Store: store, Authorize: engine.Executor.Authorize, ProjectActive: func(_ context.Context, actual Owner) bool {
		return actual == owner && active
	}}
	input := ScheduleInput{Version: publication.Version, Enabled: true, Cadence: schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: "queue", Missed: "latest", QueueLimit: 2}
	plan, err := adapter.Save(ctx, owner, workflow.ID, input)
	ckReview(t, err)
	ckReview(t, adapter.Tick(ctx, *plan.NextAt, false))
	ckReview(t, adapter.Tick(ctx, *plan.NextAt, false))
	claims, err := adapter.Claims(ctx, owner, workflow.ID)
	ckReview(t, err)
	if len(claims) != 1 || claims[0].Reference == "" {
		t.Fatalf("expected a single linked occurrence, got %+v", claims)
	}
	admitted, err := store.RunForRequest(ctx, owner, claims[0].ID)
	ckReview(t, err)
	if !runInScope(admitted, owner) || admitted.ID != claims[0].Reference || len(admitted.Definition.Nodes) == 0 {
		t.Fatal("scheduled run lost its scoped publication")
	}
	for _, denied := range []Owner{testOwner, other} {
		if _, err = store.Run(ctx, denied, admitted.ID); !errors.Is(err, ErrNotFound) {
			t.Fatalf("out-of-scope run read: %v", err)
		}
		if _, err = adapter.Claims(ctx, denied, workflow.ID); !errors.Is(err, ErrNotFound) {
			t.Fatalf("out-of-scope claim read: %v", err)
		}
	}
	separate, err := store.CreateRun(ctx, testOwner, initial.WorkflowID, claims[0].ID, 1, "test", *plan.NextAt)
	ckReview(t, err)
	if separate.ID == admitted.ID {
		t.Fatal("request ID crossed project boundary")
	}
	active = false
	ckReview(t, adapter.Tick(ctx, plan.NextAt.Add(time.Second), false))
	paused, err := adapter.Get(ctx, owner, workflow.ID)
	ckReview(t, err)
	claims, err = adapter.Claims(ctx, owner, workflow.ID)
	ckReview(t, err)
	if paused == nil || paused.Enabled || len(claims) != 1 || claims[0].Reference != admitted.ID {
		t.Fatal("revocation must stop new admissions and retain the existing receipt")
	}
}

func TestScheduleDispatchPinnedVersionPauseRestartAndRevocation(t *testing.T) {
	store, engine, run := fixture(t, []Node{agent("one")})

	adapter := &Schedules{Store: store, Authorize: engine.Executor.Authorize}
	input := ScheduleInput{Version: 1, Enabled: true, Cadence: schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: "queue", Missed: "latest", QueueLimit: 2}
	plan, err := adapter.Save(t.Context(), testOwner, run.WorkflowID, input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = adapter.Save(t.Context(), testOwner, run.WorkflowID, input); !errors.Is(err, ErrConflict) {
		t.Fatal("stale plan accepted", err)
	}
	first := tickOne(t, adapter, run.WorkflowID, *plan.NextAt, 1)
	// A lost response cannot leave an unlinked occurrence or admit it twice.
	if duplicate := tickOne(t, adapter, run.WorkflowID, *plan.NextAt, 1); duplicate.Reference != first.Reference {
		t.Fatal(duplicate)
	}
	rows, _ := store.Runs(t.Context(), testOwner, run.WorkflowID)
	if len(rows) != 2 {
		t.Fatal("duplicate scheduled execution", len(rows))
	}
	if err = adapter.Pause(t.Context(), testOwner, run.WorkflowID); err != nil {
		t.Fatal(err)
	}
	scheduled, _ := store.Run(t.Context(), testOwner, first.Reference)
	if scheduled.CancelRequested {
		t.Fatal("pause canceled an admitted run")
	}
	if err = adapter.Tick(t.Context(), plan.NextAt.Add(time.Hour), false); err != nil {
		t.Fatal(err)
	}
	if got, err := adapter.Claims(t.Context(), testOwner, run.WorkflowID); err != nil || len(got) != 1 {
		t.Fatal(got, err)
	}
	// A future published version never changes the original pinned run.
	workflow, _ := store.Get(t.Context(), testOwner, run.WorkflowID)
	grant, _ := store.Grant(t.Context(), testOwner, workflow.ID)
	if _, err = store.Publish(t.Context(), testOwner, workflow.ID, workflow.Revision, grant); err != nil {
		t.Fatal(err)
	}
	if scheduled.DefinitionVersion != 1 {
		t.Fatal("publication rewrote admitted version")
	}
	current, _ := adapter.Get(t.Context(), testOwner, workflow.ID)
	input.Revision = current.Revision
	input.Version = 2
	plan, err = adapter.Save(t.Context(), testOwner, workflow.ID, input)
	if err != nil {
		t.Fatal(err)
	}
	engine.Executor.(*testExecutor).revoked = true
	if err = adapter.Tick(t.Context(), *plan.NextAt, false); err != nil {
		t.Fatal(err)
	}
	if got, err := adapter.Claims(t.Context(), testOwner, run.WorkflowID); err != nil || len(got) != 1 {
		t.Fatal(got, err)
	}
	if _, err = adapter.Get(context.Background(), Owner{User: "foreign", Environment: "env"}, workflow.ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("foreign plan read", err)
	}
}

func TestScheduleRejectsManualRunWithSameRequest(t *testing.T) {
	trigger := Node{ID: "tick", Title: "Timer", Kind: "trigger", Trigger: &Trigger{Mode: "schedule", Cadence: &schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: "skip", Capacity: 1, QueueLimit: 1}}
	store, engine, initial := flowFixture(t, []Node{trigger, task("work", "tick")})
	adapter := &Schedules{Store: store, Authorize: engine.Executor.Authorize}
	plan, err := adapter.Save(t.Context(), testOwner, initial.WorkflowID, ScheduleInput{TriggerID: "tick", Version: 1, Enabled: true, Cadence: *trigger.Trigger.Cadence, Missed: "latest"})
	if err != nil {
		t.Fatal(err)
	}
	frozen, err := store.Plans().Get(t.Context(), scheduleOwner(testOwner), plan.ID)
	ckReview(t, err)
	claims, _, err := frozen.Due(*plan.NextAt, false)
	ckReview(t, err)
	c := claims[0]
	if _, err := store.CreateRunWithInput(t.Context(), testOwner, initial.WorkflowID, c.ID, 1, "live", c.ScheduledAt, "tick", nil); err != nil {
		t.Fatal(err)
	}
	if err = adapter.Tick(t.Context(), *plan.NextAt, false); !errors.Is(err, ErrConflict) {
		t.Fatal("manual request attached", err)
	}
}

func tickOne(t *testing.T, adapter *Schedules, workflow string, at time.Time, count int) schedule.Claim {
	t.Helper()
	ckReview(t, adapter.Tick(t.Context(), at, false))
	claims, err := adapter.Claims(t.Context(), testOwner, workflow)
	ckReview(t, err)
	if len(claims) != count || claims[0].Reference == "" {
		t.Fatal("occurrence missing", claims)
	}
	return claims[0]
}

func TestFlowSchedulePausesAfterCompletionFailureAndLimit(t *testing.T) {
	for _, cause := range []string{"failure", "limit", "pause"} {
		t.Run(cause, func(t *testing.T) {
			trigger := Node{ID: "start", Title: "Continuous", Kind: "trigger", Trigger: &Trigger{Mode: "completion", Cadence: &schedule.Cadence{Kind: "completion", IntervalMS: 1000}, Overlap: "skip", Capacity: 1, QueueLimit: 1}}
			if cause == "limit" {
				trigger.Trigger.MaxRuns = 2
			}
			store, engine, initial := flowFixture(t, []Node{trigger, task("work", "start")})
			initial = settleTasks(t, engine, initial)

			adapter := &Schedules{Store: store, Authorize: engine.Executor.Authorize}
			// Resume a configured completion timer via the generic trigger toggle.
			_, err := adapter.Save(t.Context(), testOwner, initial.WorkflowID, ScheduleInput{TriggerID: "start", Version: 1, Cadence: *trigger.Trigger.Cadence, Missed: "skip"})
			if err != nil {
				t.Fatal(err)
			}
			if _, err = adapter.SetTrigger(t.Context(), testOwner, initial.WorkflowID, "start", 1, true); err != nil {
				t.Fatal(err)
			}
			view, err := adapter.Get(t.Context(), testOwner, initial.WorkflowID, "start")
			if err != nil || view == nil || view.NextAt == nil || view.Missed != "skip" {
				t.Fatal("completion timer did not retain its missed policy", view, err)
			}
			receipt := tickOne(t, adapter, initial.WorkflowID, *view.NextAt, 1)
			if cause == "pause" {
				if _, err = adapter.SetTrigger(t.Context(), testOwner, initial.WorkflowID, "start", 1, false); err != nil {
					t.Fatal(err)
				}
				retained, err := store.Run(t.Context(), testOwner, receipt.Reference)
				if err != nil || retained.CancelRequested {
					t.Fatal(retained, err)
				}
			} else {
				_, err = store.UpdateRun(t.Context(), testOwner, receipt.Reference, func(r *Run) error {
					r.Status = "completed"
					if cause == "failure" {
						r.Status = "failed"
					}
					return nil
				})
				if err != nil {
					t.Fatal(err)
				}
				got := tickOne(t, adapter, initial.WorkflowID, view.NextAt.Add(time.Second), 1)
				if got.Outcome == "" {
					t.Fatal(got)
				}
			}
			after, err := adapter.Get(t.Context(), testOwner, initial.WorkflowID, "start")
			if err != nil || after.Enabled {
				t.Fatal(after, err)
			}
			workflow, err := store.Get(t.Context(), testOwner, initial.WorkflowID)
			if err != nil || workflow.TriggerStates["start"].Enabled {
				t.Fatal(workflow.TriggerStates, err)
			}
			tickOne(t, adapter, initial.WorkflowID, view.NextAt.Add(time.Hour), 1)
		})
	}
}

func TestFlowScheduleHonorsConcurrentCapacityAndQueue(t *testing.T) {
	for _, overlap := range []string{"allow", "queue"} {
		t.Run(overlap, func(t *testing.T) {
			trigger := Node{ID: "start", Title: "Scheduled", Kind: "trigger", Trigger: &Trigger{Mode: "schedule", Cadence: &schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: overlap, Capacity: 2, QueueLimit: 2}}
			store, engine, initial := flowFixture(t, []Node{trigger, task("work", "start")})
			initial = settleTasks(t, engine, initial)

			adapter := &Schedules{Store: store, Authorize: engine.Executor.Authorize}
			view, err := adapter.Save(t.Context(), testOwner, initial.WorkflowID, ScheduleInput{TriggerID: "start", Version: 1, Enabled: true, Cadence: *trigger.Trigger.Cadence, Missed: "latest"})
			if err != nil {
				t.Fatal(err)
			}
			var firstRun string
			for i := range 2 {
				receipt := tickOne(t, adapter, initial.WorkflowID, view.NextAt.Add(time.Duration(i)*time.Second), i+1)
				run, err := store.Run(t.Context(), testOwner, receipt.Reference)
				if err != nil || run.Status != "ready" {
					t.Fatal(run.Status, err)
				}
				if i == 0 {
					firstRun = receipt.Reference
				}
			}
			if _, err := store.UpdateRun(t.Context(), testOwner, firstRun, func(r *Run) error { r.Status = "blocked"; return nil }); err != nil {
				t.Fatal(err)
			}
			at := view.NextAt.Add(2 * time.Second)
			ckReview(t, adapter.Tick(t.Context(), at, false))
			history, err := adapter.Claims(t.Context(), testOwner, initial.WorkflowID)
			if err != nil || len(history) < 2 {
				t.Fatal(history, err)
			}
			if overlap == "queue" && (len(history) != 3 || history[0].State != "queued") {
				t.Fatal("queued occurrence lost", history)
			}
			if _, err := store.UpdateRun(t.Context(), testOwner, firstRun, func(r *Run) error { r.Status = "completed"; return nil }); err != nil {
				t.Fatal(err)
			}
			if overlap == "queue" {
				next, err := store.admitQueued(t.Context(), testOwner, history[0].Reference)
				ckReview(t, err)
				if next.Status != "ready" || next.TriggerID != history[0].ID || next.ScheduledAt.UnixMilli() != at.UnixMilli() {
					t.Fatal("lost FIFO occurrence", next.ID)
				}
			} else {
				if history[0].Reference != "" {
					t.Fatal("over capacity", history[0])
				}
				tickOne(t, adapter, initial.WorkflowID, at.Add(time.Second), 4)
			}
		})
	}
}

// Exercise the public 1,000-occurrence window without waiting for wall time.
func TestScheduleHistoryAcrossRestart(t *testing.T) {
	if os.Getenv("REDEVEN_AUTOMATION_SCHEDULE_SOAK") != "1" {
		t.Skip("explicit schedule storage qualification")
	}
	ctx := t.Context()
	trigger := Node{ID: "tick", Title: "Timer", Kind: "trigger", Trigger: &Trigger{Mode: "schedule", Cadence: &schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: "skip", Capacity: 1, QueueLimit: 1}}
	store, engine, initial := flowFixture(t, []Node{trigger, task("work", "tick")})
	if settleTasks(t, engine, initial).Status != "completed" {
		t.Fatal("initial run")
	}
	adapter := &Schedules{Store: store, Authorize: engine.Executor.Authorize}
	plan, err := adapter.Save(ctx, testOwner, initial.WorkflowID, ScheduleInput{Version: 1, TriggerID: "tick", Enabled: true, Cadence: *trigger.Trigger.Cadence, Missed: "latest"})
	ckReview(t, err)
	var path string
	ckReview(t, store.db.QueryRowContext(ctx, "SELECT file FROM pragma_database_list WHERE name='main'").Scan(&path))
	refs := make([]string, 0, 1008)
	start := time.Now()
	for i := range cap(refs) {
		at := plan.NextAt.Add(time.Duration(i) * time.Second)
		ckReview(t, adapter.Tick(ctx, at, false))
		var id string
		ckReview(t, store.db.QueryRowContext(ctx, "SELECT reference FROM timer_receipts WHERE due=?", at.UnixMilli()).Scan(&id))
		refs = append(refs, id)
		if i == 503 {
			ckReview(t, store.Close())
			store, err = Open(path)
			ckReview(t, err)
			defer store.Close()
			engine.Store, adapter.Store = store, store
			ckReview(t, adapter.Tick(ctx, at, true))
		}
		r, err := store.Run(ctx, testOwner, id)
		ckReview(t, err)
		if !r.ScheduledAt.Equal(at) || settleTasks(t, engine, r).Status != "completed" {
			t.Fatalf("occurrence %d: %+v", i, r)
		}
		if (i+1)%252 == 0 {
			var count, linked, size int64
			ckReview(t, store.db.QueryRowContext(ctx, "SELECT count(*), count(DISTINCT r.id) FROM timer_receipts c JOIN runs r ON r.id=c.reference AND r.request_id=c.id").Scan(&count, &linked))
			if count != int64(i+1) || count != linked {
				t.Fatalf("%d occurrences have %d receipts and %d runs", i+1, count, linked)
			}
			ckReview(t, store.db.QueryRowContext(ctx, "SELECT page_count*page_size FROM pragma_page_count(),pragma_page_size()").Scan(&size))
			t.Logf("occurrences=%d sqlite_bytes=%d elapsed=%s", count, size, time.Since(start))
		}
	}
	claims, err := adapter.Claims(ctx, testOwner, initial.WorkflowID)
	ckReview(t, err)
	if len(claims) != 1000 {
		t.Fatal(len(claims))
	}
	for i, c := range claims {
		if c.Reference != refs[len(refs)-1-i] {
			t.Fatal("wrong history order", i)
		}
	}
	oldest, err := store.Run(ctx, testOwner, refs[0])
	ckReview(t, err)
	if oldest.Status != "completed" {
		t.Fatal("history window lost older execution")
	}
}
