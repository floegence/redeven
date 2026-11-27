package ai

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
)

func TestFlowerRetryAfterReleasedLateReceipt(t *testing.T) {
	const thread = "ab-thread"
	const original = "ANSWER_FROM_RUN_B_7319"
	const originalID = "output:800b3f614f3da9dd373e5d3091a9dd64"
	const model = "deepseek/deepseek-v4-flash"
	const answer = "Explicit product retry completed."
	seed := filepath.Join("testdata", "late-receipt-v7.129.1", "history.sqlite")
	sum, err := targetThreadFileSHA256(seed)
	if err != nil || fmt.Sprintf("%x", sum) != "8d40d9a70a164bc64626d7de7a487fab3640034620776f439d89445691c1985b" {
		t.Fatalf("released fixture changed: %x %v", sum, err)
	}
	state := t.TempDir()
	if err := os.Mkdir(filepath.Join(state, "ai"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := copyTargetThreadFile(seed, filepath.Join(state, "ai", "floret_threads.sqlite")); err != nil {
		t.Fatal(err)
	}
	opts := fixtureMaintenanceOptions(t, state)
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Input json.RawMessage `json:"input"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
			http.Error(w, "bad request", 400)
			return
		}
		calls.Add(1)
		for _, fact := range []string{`"third"`, original, "JOB_STARTED_7319"} {
			if n := strings.Count(string(req.Input), fact); n != 1 {
				t.Errorf("retry model input contains %q %d times", fact, n)
			}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeDeepSeekIntegrationTextResponse(w, w.(http.Flusher), "late-retry", answer)
	}))
	t.Cleanup(server.Close)
	opts.Config = &config.AIConfig{CurrentModelID: model, Providers: []config.AIProvider{{ID: "deepseek", Type: "deepseek", BaseURL: server.URL, Models: []config.AIProviderModel{{ModelName: "deepseek-v4-flash"}}}}}
	opts.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
	meta := fixtureProductMeta()
	var retryTurn, retryFinal string
	ctx := t.Context()
	for restart := range 2 {
		svc, err := NewServiceContext(ctx, opts)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = svc.Close() })
		if err := svc.Activate(ctx); err != nil {
			t.Fatal(err)
		}
		if restart == 0 {
			settings := threadstore.ThreadSettings{ThreadID: thread, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: model, PermissionType: "readonly", WorkingDir: opts.AgentHomeDir}
			if err := svc.prepareThreadWorkspace(&settings); err != nil {
				t.Fatal(err)
			}
			if err := svc.threadsDB.CreateThreadSettings(ctx, settings); err != nil {
				t.Fatal(err)
			}
			if _, err := svc.RetryThreadContinuation(ctx, meta, thread); !errors.Is(err, ErrThreadContinuationRetryUnavailable) || calls.Load() != 0 {
				t.Fatalf("retry without source authority: %v, calls=%d", err, calls.Load())
			}
			req := SendUserTurnRequest{Model: model, Options: RunOptions{PermissionType: "readonly"}}
			if err := svc.persistExecutionAuthority(ctx, meta, thread, "third", "turn-three", "readonly", req); err != nil {
				t.Fatal(err)
			}
			ack, err := svc.RetryThreadContinuation(ctx, meta, thread)
			if err != nil || !ack.OK {
				t.Fatalf("retry ack=%+v %v", ack, err)
			}
			waitForAskUserIntegrationThread(t, svc, meta, thread, func(v *ThreadView) bool {
				if v.RunStatus == "failed" {
					current, err := svc.threadRuntime.View(ctx, thread)
					if err != nil || len(current.Turns) == 4 {
						t.Fatalf("retry failed: %+v, view error=%v", current.Failure, err)
					}
				}
				return v.RunStatus == "success"
			})
		}
		detail, err := svc.GetFlowerThreadHistory(ctx, meta, thread, FlowerHistoryRequest{})
		if err != nil {
			t.Fatal(err)
		}
		turns := detail.Current.Turns
		if len(turns) != 4 || turns[1].RunID != "run-B" || len(turns[1].FinalItemIDs) != 1 || turns[1].FinalItemIDs[0] != originalID || turns[2].TurnID != "turn-three" || !turns[2].HasFailure || len(turns[3].FinalItemIDs) != 1 {
			t.Fatalf("unexpected historical boundaries: %+v", turns)
		}
		if restart == 0 {
			retryTurn, retryFinal = turns[3].TurnID.String(), turns[3].FinalItemIDs[0]
		}
		if turns[3].TurnID.String() != retryTurn || turns[3].FinalItemIDs[0] != retryFinal {
			t.Fatal("restart changed retry identity")
		}
		prior, err := svc.GetFlowerTurnError(ctx, meta, thread, flruntime.ThreadTurnFailureInput{TurnID: "turn-three", RunID: "run-C"})
		if err != nil || prior == nil || prior.Code != runErrorCodeProviderRequestFailed || turns[3].HasFailure {
			t.Fatalf("historical failure: %+v %v", prior, err)
		}
		var before, after int
		for _, item := range detail.Current.Items {
			if item.ID == originalID && item.Text == original && item.RunID == "run-B" {
				before++
			}
			if item.ID == retryFinal && item.Text == answer && item.TurnID == turns[3].TurnID {
				after++
			}
		}
		a, err := svc.threadsDB.GetExecutionAuthorityByTurn(ctx, thread, retryTurn)
		if err != nil || a == nil || a.UserPublicID != meta.UserPublicID || a.EndpointID != meta.EndpointID || a.NamespacePublicID != meta.NamespacePublicID || a.PermissionType != "readonly" {
			t.Fatalf("missing retry authority: %+v %v", a, err)
		}
		if before != 1 || after != 1 || calls.Load() != 1 {
			t.Fatalf("original=%d retry=%d provider=%d", before, after, calls.Load())
		}
		if err := svc.Close(); err != nil {
			t.Fatal(err)
		}
	}
}
