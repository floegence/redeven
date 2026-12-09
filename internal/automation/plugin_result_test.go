package automation

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/redevpluginintegration/agentworkpolicy"
)

func pluginResultFixture(t *testing.T) (*Store, *Engine, Run) {
	t.Helper()
	s, e, _ := fixture(t, []Node{agent("fixture")})
	s.SetPluginWorkPolicy(agentworkpolicy.Policy{})
	binding := json.RawMessage(fmt.Sprintf(`{"capability_id":"agent.work","route_kind":"capability","method":"agent.work.submit","plugin_id":"inspection","plugin_instance_id":"installed-one","active_fingerprint":"fingerprint","owner_user_hash":"user","owner_env_hash":"env","owner_session_hash":"session","session_channel_id_hash":"channel","quota":{"expires_at":%q},"target":{"kind":"agent.work","fields":{"work_id":"report"}}}`, time.Now().UTC().Add(time.Hour).Format(time.RFC3339Nano)))
	w, err := s.CreatePluginRequest(t.Context(), testOwner, binding, "report", "request", "Analyze provided observations", "", "/work")
	if err != nil {
		t.Fatal(err)
	}
	d := w.Definition
	d.Model = "test/model"
	w, err = s.Save(t.Context(), testOwner, w.ID, w.Revision, d)
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.Publish(t.Context(), testOwner, w.ID, w.Revision, Grant{Model: d.Model, WorkingDirectory: d.WorkingDirectory, Authority: GrantAuthority{Namespace: "namespace", App: "app", Read: true, Write: true, Execute: true}, Enabled: true, ExpiresAt: time.Now().UTC().Add(time.Hour)})
	if err != nil {
		t.Fatal(err)
	}
	r, err := s.CreateRun(t.Context(), testOwner, w.ID, "plugin-run", p.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	return s, e, step(t, e, r.ID)
}

func TestPluginResultSubmissionLimitsAndCorrection(t *testing.T) {
	for _, size := range []int{63999, 64000, 64001, 65535, 65536, 65537} {
		t.Run(fmt.Sprint(size), func(t *testing.T) {
			s, _, r := pluginResultFixture(t)
			result := json.RawMessage(`{"text":"` + strings.Repeat("x", size-11) + `"}`)
			a := r.Attempts[0]
			_, err := s.SubmitResult(t.Context(), testOwner, r.ID, a.ID, result)
			if size <= 64000 {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if !errors.Is(err, ErrInvalid) {
				t.Fatalf("undeliverable result accepted: bytes=%d err=%v", size, err)
			}
			unchanged, err := s.Run(t.Context(), testOwner, r.ID)
			if err != nil || unchanged.Revision != r.Revision || len(unchanged.Attempts[0].Result) != 0 {
				t.Fatal("rejection persisted candidate", err)
			}
			if _, err = s.SubmitResult(t.Context(), testOwner, r.ID, a.ID, json.RawMessage(`{"ok":true}`)); err != nil {
				t.Fatal("correction rejected", err)
			}
		})
	}
}

func TestPluginResultPublicationRejectsUndeliverableCandidate(t *testing.T) {
	for _, retained := range []bool{false, true} {
		t.Run(fmt.Sprint(retained), func(t *testing.T) {
			s, e, r := pluginResultFixture(t)
			a := r.Attempts[0]
			result := json.RawMessage(`{"text":"` + strings.Repeat("x", 64000) + `"}`)
			status := ExecutionStatus{Terminal: true, Outcome: "completed"}
			if retained {
				// Model a candidate retained by an older version before restart.
				_, err := s.UpdateRun(t.Context(), testOwner, r.ID, func(r *Run) error { r.Attempts[0].Result = result; return nil })
				if err != nil {
					t.Fatal(err)
				}
			} else {
				status.Result = result
			}
			e.Executor.(*testExecutor).states[a.ID] = status
			r = step(t, e, r.ID)
			if r.Status != "failed" || r.Attempts[0].Error != "invalid_result" || len(r.Contributions) != 0 {
				t.Fatalf("undeliverable result published: status=%s error=%s contributions=%d", r.Status, r.Attempts[0].Error, len(r.Contributions))
			}
		})
	}
}

func TestPluginResultChecksPersistedJSONEncoding(t *testing.T) {
	s, _, r := pluginResultFixture(t)
	// RawMessage persistence escapes HTML-sensitive characters. The accepted
	// result must fit the response contract after that existing serialization.
	result := json.RawMessage(`{"text":"` + strings.Repeat("&", 11000) + `"}`)
	if _, err := s.SubmitResult(t.Context(), testOwner, r.ID, r.Attempts[0].ID, result); !errors.Is(err, ErrInvalid) {
		t.Fatal("result grows beyond delivery limit during persistence", err)
	}
}

func TestPluginResultPreservesUnknownExecutionOutcome(t *testing.T) {
	s, e, r := pluginResultFixture(t)
	a := r.Attempts[0]
	x := e.Executor.(*testExecutor)
	x.states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "unknown", Result: json.RawMessage(`{"text":"` + strings.Repeat("x", 64000) + `"}`)}
	for range 2 {
		r = step(t, e, r.ID)
	}
	if r.Attempts[0].State != "unknown" || r.Attempts[0].Error != "execution_outcome_unknown" || len(r.Contributions) != 0 || len(x.starts) != 1 {
		t.Fatal("delivery validation overrode the canonical unknown outcome")
	}
	if _, err := retryRun(t.Context(), s, testOwner, r.ID); !errors.Is(err, ErrConflict) {
		t.Fatal("undeliverable result allowed an uncertain execution to replay", err)
	}
}

func TestOrdinaryWorkflowRetainsResultByteLimit(t *testing.T) {
	n := agent("one")
	n.OutputSchema = json.RawMessage(`{"type":"object"}`)
	s, e, r := fixture(t, []Node{n})
	r = step(t, e, r.ID)
	a := r.Attempts[0]
	for _, size := range []int{65537, 65536} {
		result := json.RawMessage(`{"text":"` + strings.Repeat("x", size-11) + `"}`)
		_, err := s.SubmitResult(t.Context(), testOwner, r.ID, a.ID, result)
		if size > 65536 && !errors.Is(err, ErrInvalid) {
			t.Fatal("oversized result accepted", err)
		}
		if size == 65536 && err != nil {
			t.Fatal("ordinary result limit reduced", err)
		}
	}
	e.Executor.(*testExecutor).states[a.ID] = ExecutionStatus{Terminal: true, Outcome: "completed"}
	r = step(t, e, r.ID)
	if r.Status != "completed" || len(r.Contributions) != 1 {
		t.Fatal("ordinary result not published")
	}
}
