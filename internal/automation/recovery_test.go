package automation

import (
	"errors"
	"strings"
	"sync"
	"testing"
	"time"
)

func failedRecoveryFixture(t *testing.T) (*Store, *Engine, Run) {
	t.Helper()
	s, e, r := fixture(t, []Node{agent("good"), agent("failed"), agent("after", "failed")})
	r = step(t, e, r.ID)
	complete(t, e, r, "good")
	e.Executor.(*testExecutor).states[latestAttempts(r, "failed")[0].ID] = ExecutionStatus{Terminal: true, Outcome: "failed"}
	r = step(t, e, r.ID)
	return s, e, r
}
func TestRecoveryAtomicGuidanceAndExactRequestReconciliation(t *testing.T) {
	s, e, r := failedRecoveryFixture(t)
	good := latestAttempts(r, "good")[0]
	intent := RetryRequest{ID: "resume-one", Revision: r.Revision, Instruction: "Use the retained sources; finish the verification."}
	recovered, err := s.Retry(t.Context(), testOwner, r.ID, intent)
	if err != nil {
		t.Fatal(err)
	}
	if jsonText(latestAttempts(recovered, "good")[0]) != jsonText(good) || len(recovered.Retries) != 1 || recovered.Contributions[len(recovered.Contributions)-1].Text != intent.Instruction {
		t.Fatal("successful work or guidance lost", recovered)
	}
	if recovered.Contributions[len(recovered.Contributions)-1].Revision != recovered.ContextRevision {
		t.Fatal("guidance and recovery were not atomic")
	}
	r = step(t, e, r.ID)
	attempt := latestAttempts(r, "failed")[0]
	if attempt.Number != 2 || attempt.ContextRevision != recovered.ContextRevision {
		t.Fatal("attempt did not capture recovery context", attempt)
	}
	context := r.RecoveryContext(attempt)
	if !strings.Contains(context, intent.Instruction) || !strings.Contains(context, "Prior attempt 1") || !strings.Contains(context, "Do not repeat an uncertain effect") {
		t.Fatal(context)
	}
	e.Executor.(*testExecutor).states[attempt.ID] = ExecutionStatus{Terminal: true, Outcome: "failed"}
	r = step(t, e, r.ID)
	// A delayed duplicate must not restart work after the second failure.
	repeated, err := s.Retry(t.Context(), testOwner, r.ID, intent)
	if err != nil || jsonText(repeated) != jsonText(r) {
		t.Fatal("lost response replayed effects", err)
	}
	intent.Instruction = "different"
	if _, err = s.Retry(t.Context(), testOwner, r.ID, intent); !errors.Is(err, ErrConflict) {
		t.Fatal("changed request accepted", err)
	}
}
func TestRecoveryRejectsStaleAndUnsafeRunsAtomically(t *testing.T) {
	for _, test := range []string{"stale", "unknown", "canceled", "limit", "expired", "oversize"} {
		t.Run(test, func(t *testing.T) {
			s, _, r := failedRecoveryFixture(t)
			r, err := s.UpdateRun(t.Context(), testOwner, r.ID, func(r *Run) error {
				switch test {
				case "unknown":
					r.Attempts[1].State = "unknown"
				case "canceled":
					r.CancelRequested = true
				case "limit":
					r.Attempts[1].Number = 10
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			if test == "expired" {
				g, _ := s.GrantVersion(t.Context(), testOwner, r.WorkflowID, r.DefinitionVersion)
				g.ExpiresAt = time.Now().Add(-time.Hour)
				if _, err = s.db.Exec("UPDATE grants SET body=? WHERE workflow_id=?", jsonText(g), r.WorkflowID); err != nil {
					t.Fatal(err)
				}
			}
			req := RetryRequest{ID: "resume", Revision: r.Revision, Instruction: "new guidance"}
			if test == "stale" {
				req.Revision--
			}
			if test == "oversize" {
				req.Instruction = strings.Repeat("x", 16001)
			}
			if _, err = s.Retry(t.Context(), testOwner, r.ID, req); err == nil {
				t.Fatal("unsafe recovery accepted")
			}
			after, _ := s.Run(t.Context(), testOwner, r.ID)
			if jsonText(after) != jsonText(r) {
				t.Fatal("rejected recovery changed state")
			}
		})
	}
}
func TestRecoveryConcurrentRequestsStartOnlyOneAttempt(t *testing.T) {
	s, _, r := failedRecoveryFixture(t)
	var wg sync.WaitGroup
	for _, id := range []string{"one", "two"} {
		wg.Go(func() {
			_, err := s.Retry(t.Context(), testOwner, r.ID, RetryRequest{ID: id, Revision: r.Revision})
			if err != nil && !errors.Is(err, ErrConflict) {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	after, _ := s.Run(t.Context(), testOwner, r.ID)
	if len(after.Retries) != 1 || latestAttempts(after, "failed")[0].Number != 2 {
		t.Fatal("concurrent requests repeated work", after)
	}
}

func TestRecoveryReceiptSurvivesStoreRestart(t *testing.T) {
	s, _, r := failedRecoveryFixture(t)
	request := RetryRequest{ID: "durable-recovery", Revision: r.Revision, Instruction: "Continue from the retained evidence."}
	recovered, err := s.Retry(t.Context(), testOwner, r.ID, request)
	if err != nil {
		t.Fatal(err)
	}
	var sequence int
	var name, databasePath string
	if err = s.db.QueryRow("PRAGMA database_list").Scan(&sequence, &name, &databasePath); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(databasePath)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	repeated, err := reopened.Retry(t.Context(), testOwner, r.ID, request)
	if err != nil || jsonText(repeated) != jsonText(recovered) {
		t.Fatal("restart lost the recovery receipt", err)
	}
	if !strings.Contains(repeated.RecoveryContext(latestAttempts(repeated, "failed")[0]), request.Instruction) {
		t.Fatal("restart lost model guidance")
	}
}
