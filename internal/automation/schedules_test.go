package automation

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
)

func TestScheduleDispatchPinnedVersionPauseRestartAndRevocation(t *testing.T) {
	store, engine, run := fixture(t, []Node{agent("one")})
	path := filepath.Join(t.TempDir(), "schedules.sqlite")
	plans, err := schedule.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = plans.Close() }()
	adapter := &Schedules{Store: store, Plans: plans, Authorize: engine.Executor.Authorize}
	input := ScheduleInput{Version: 1, Enabled: true, Cadence: schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: "queue", Missed: "latest", QueueLimit: 2}
	plan, err := adapter.Save(t.Context(), testOwner, run.WorkflowID, input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = adapter.Save(t.Context(), testOwner, run.WorkflowID, input); !errors.Is(err, ErrConflict) {
		t.Fatal("stale plan accepted", err)
	}
	claims, err := plans.Tick(t.Context(), plan.NextAt.Add(time.Millisecond), false, 10)
	if err != nil || len(claims) != 1 {
		t.Fatal(claims, err)
	}
	claim := claims[0]
	// The timer ledger can survive a separate workflow database restore. A
	// retained run reference is positive evidence of admission in that case.
	accepted := claim
	accepted.State, accepted.Reference = "accepted", "retained-run"
	if receipt, err := adapter.Inspect(t.Context(), accepted); !errors.Is(err, ErrConflict) {
		t.Fatalf("missing retained admission resolved: %+v, %v", receipt, err)
	}
	// Admission succeeds, then the process loses its response before Accept.
	first, err := adapter.Submit(t.Context(), claim)
	if err != nil || first.Reference == "" {
		t.Fatal(first, err)
	}
	if err = plans.Close(); err != nil {
		t.Fatal(err)
	}
	plans, err = schedule.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	adapter.Plans = plans
	retained, err := plans.Claims(t.Context(), scheduleOwner(testOwner), run.WorkflowID)
	if err != nil || len(retained) != 1 || retained[0].State != "unknown" {
		t.Fatal(retained, err)
	}
	second, err := adapter.Inspect(t.Context(), retained[0])
	if err != nil || second.Reference != first.Reference {
		t.Fatal("lost original admission", second, err)
	}
	if err = plans.Accept(t.Context(), claim.Owner, claim.ID, second.Reference); err != nil {
		t.Fatal(err)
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
	if next, err := plans.Tick(t.Context(), plan.NextAt.Add(time.Hour), false, 10); err != nil || len(next) != 0 {
		t.Fatal("paused plan dispatched", next, err)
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
	// The old claim still blocks overlap until the canonical target settles.
	if err = plans.Resolve(t.Context(), claim.Owner, claim.ID, "completed", time.Now()); err != nil {
		t.Fatal(err)
	}
	next, err := plans.Tick(t.Context(), plan.NextAt.Add(time.Millisecond), false, 10)
	if err != nil || len(next) != 1 {
		t.Fatal(next, err)
	}
	engine.Executor.(*testExecutor).revoked = true
	denied, err := adapter.Submit(t.Context(), next[0])
	if err != nil || denied.Outcome != "not_committed" {
		t.Fatal("revoked dispatch admitted", denied, err)
	}
	if _, err = store.RunForRequest(t.Context(), testOwner, next[0].ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("denied run persisted", err)
	}
	if _, err = adapter.Get(context.Background(), Owner{"foreign", "env"}, workflow.ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("foreign plan read", err)
	}
}

func TestScheduleRejectsManualRunWithSameRequest(t *testing.T) {
	trigger := Node{ID: "tick", Title: "Timer", Kind: "trigger", Trigger: &Trigger{Mode: "schedule", Cadence: &schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: "skip", Capacity: 1, QueueLimit: 1}}
	store, engine, initial := flowFixture(t, []Node{trigger, task("work", "tick")})
	plans, err := schedule.Open(filepath.Join(t.TempDir(), "schedules.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer plans.Close()
	adapter := &Schedules{Store: store, Plans: plans, Authorize: engine.Executor.Authorize}
	plan, err := adapter.Save(t.Context(), testOwner, initial.WorkflowID, ScheduleInput{TriggerID: "tick", Version: 1, Enabled: true, Cadence: *trigger.Trigger.Cadence, Missed: "latest"})
	if err != nil {
		t.Fatal(err)
	}
	claims, err := plans.Tick(t.Context(), *plan.NextAt, false, 1)
	if err != nil || len(claims) != 1 {
		t.Fatal(claims, err)
	}
	c := claims[0]
	if _, err := store.CreateRunWithInput(t.Context(), testOwner, initial.WorkflowID, c.ID, 1, "live", c.ScheduledAt, "tick", nil); err != nil {
		t.Fatal(err)
	}
	for name, observe := range map[string]func(context.Context, schedule.Claim) (schedule.Receipt, error){"submit": adapter.Submit, "inspect": adapter.Inspect} {
		r, err := observe(t.Context(), c)
		if !errors.Is(err, ErrConflict) || r != (schedule.Receipt{}) {
			t.Errorf("%s attached the manual request: %+v, %v", name, r, err)
		}
	}
}

func TestScheduleReconcilesLegacyRunOnlyWithRetainedReference(t *testing.T) {
	store, engine, initial := fixture(t, []Node{agent("one")})
	plans, err := schedule.Open(filepath.Join(t.TempDir(), "schedules.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer plans.Close()
	adapter := &Schedules{Store: store, Plans: plans, Authorize: engine.Executor.Authorize}
	plan, err := adapter.Save(t.Context(), testOwner, initial.WorkflowID, ScheduleInput{Version: 1, Enabled: true, Cadence: schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: "queue", Missed: "latest", QueueLimit: 1})
	if err != nil {
		t.Fatal(err)
	}
	claims, err := plans.Tick(t.Context(), *plan.NextAt, false, 1)
	if err != nil || len(claims) != 1 {
		t.Fatal(claims, err)
	}
	c := claims[0]
	// These older runs have no source field. All other admission fields can
	// match a manual request, even its deterministic run ID.
	legacy, err := store.CreateRun(t.Context(), testOwner, initial.WorkflowID, c.ID, 1, "live", c.ScheduledAt)
	if err != nil {
		t.Fatal(err)
	}
	for _, observe := range []func(context.Context, schedule.Claim) (schedule.Receipt, error){adapter.Submit, adapter.Inspect} {
		if got, err := observe(t.Context(), c); !errors.Is(err, ErrConflict) || got != (schedule.Receipt{}) {
			t.Errorf("attached ambiguous legacy request: %+v, %v", got, err)
		}
	}
	c.Reference, c.State = legacy.ID, "accepted"
	if got, err := adapter.Inspect(t.Context(), c); err != nil || got.Reference != legacy.ID {
		t.Fatalf("lost referenced legacy admission: %+v, %v", got, err)
	}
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
			plans, err := schedule.Open(filepath.Join(t.TempDir(), "schedule.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			defer plans.Close()
			adapter := &Schedules{Store: store, Plans: plans, Authorize: engine.Executor.Authorize}
			// Resume a configured completion timer via the generic trigger toggle.
			_, err = adapter.Save(t.Context(), testOwner, initial.WorkflowID, ScheduleInput{TriggerID: "start", Version: 1, Cadence: *trigger.Trigger.Cadence, Missed: "skip"})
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
			claims, err := plans.Tick(t.Context(), view.NextAt.Add(time.Millisecond), false, 10)
			if err != nil || len(claims) != 1 {
				t.Fatal(claims, err)
			}
			history, err := adapter.Claims(t.Context(), testOwner, initial.WorkflowID)
			if err != nil || len(history) != 1 || history[0].ID != claims[0].ID {
				t.Fatal("trigger history missing", history, err)
			}
			receipt, err := adapter.Submit(t.Context(), claims[0])
			if err != nil || receipt.Reference == "" {
				t.Fatal(receipt, err)
			}
			if err = plans.Accept(t.Context(), claims[0].Owner, claims[0].ID, receipt.Reference); err != nil {
				t.Fatal(err)
			}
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
				receipt, err = adapter.Inspect(t.Context(), claims[0])
				if err != nil {
					t.Fatal(err)
				}
				if err = plans.Resolve(t.Context(), claims[0].Owner, claims[0].ID, receipt.Outcome, time.Now()); err != nil {
					t.Fatal(err)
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
			if next, err := plans.Tick(t.Context(), time.Now().Add(time.Hour), false, 10); err != nil || len(next) != 0 {
				t.Fatal(next, err)
			}
		})
	}
}

func TestFlowScheduleHonorsConcurrentCapacityAndQueue(t *testing.T) {
	for _, overlap := range []string{"allow", "queue"} {
		t.Run(overlap, func(t *testing.T) {
			trigger := Node{ID: "start", Title: "Scheduled", Kind: "trigger", Trigger: &Trigger{Mode: "schedule", Cadence: &schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: overlap, Capacity: 2, QueueLimit: 2}}
			store, engine, initial := flowFixture(t, []Node{trigger, task("work", "start")})
			initial = settleTasks(t, engine, initial)
			plans, err := schedule.Open(filepath.Join(t.TempDir(), "schedules.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			defer plans.Close()
			adapter := &Schedules{Store: store, Plans: plans, Authorize: engine.Executor.Authorize}
			view, err := adapter.Save(t.Context(), testOwner, initial.WorkflowID, ScheduleInput{TriggerID: "start", Version: 1, Enabled: true, Cadence: *trigger.Trigger.Cadence, Missed: "latest"})
			if err != nil {
				t.Fatal(err)
			}
			var first schedule.Claim
			var firstRun string
			for i := range 2 {
				claims, err := plans.Tick(t.Context(), view.NextAt.Add(time.Duration(i)*time.Second), false, 10)
				if err != nil || len(claims) != 1 {
					t.Fatal("concurrent occurrence blocked", i, claims, err)
				}
				receipt, err := adapter.Submit(t.Context(), claims[0])
				if err != nil || receipt.Reference == "" {
					t.Fatal(receipt, err)
				}
				if err := plans.Accept(t.Context(), claims[0].Owner, claims[0].ID, receipt.Reference); err != nil {
					t.Fatal(err)
				}
				run, err := store.Run(t.Context(), testOwner, receipt.Reference)
				if err != nil || run.Status != "ready" {
					t.Fatal(run.Status, err)
				}
				if i == 0 {
					first, firstRun = claims[0], receipt.Reference
				}
			}
			if _, err := store.UpdateRun(t.Context(), testOwner, firstRun, func(r *Run) error { r.Status = "blocked"; return nil }); err != nil {
				t.Fatal(err)
			}
			at := view.NextAt.Add(2 * time.Second)
			claims, err := plans.Tick(t.Context(), at, false, 10)
			if err != nil || len(claims) != 0 {
				t.Fatal("unresolved work released capacity", claims, err)
			}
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
			receipt, err := adapter.Inspect(t.Context(), first)
			if err != nil || receipt.Outcome != "completed" {
				t.Fatal(receipt, err)
			}
			if err := plans.Resolve(t.Context(), first.Owner, first.ID, receipt.Outcome, at); err != nil {
				t.Fatal(err)
			}
			next, err := plans.Tick(t.Context(), at.Add(time.Second), false, 10)
			if err != nil || len(next) != 1 {
				t.Fatal("settled slot did not admit next work", next, err)
			}
			if overlap == "queue" && (next[0].ID != history[0].ID || next[0].ScheduledAt.UnixMilli() != at.UnixMilli()) {
				t.Fatal("FIFO occurrence not retained", next[0])
			}
		})
	}
}
