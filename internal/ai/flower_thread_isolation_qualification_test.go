//go:build flower_history_qualification

package ai

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/config"
)

func TestFlowerFailedContinuationIsThreadLocal(t *testing.T) {
	state, fixture := loadFlowerUpgradeFixture(t, "10ce4c152-lifecycle")
	opts := fixtureMaintenanceOptions(t, state)
	repairFixtureExecutionDirectory(t, state, opts.AgentHomeDir)
	const trigger = "reject-only-this-synthetic-turn"
	const reply = "Thread-local qualification completed."
	var calls, rejected atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var request struct {
			Model string
			Input json.RawMessage
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Error(err)
			return
		}
		if strings.Contains(string(request.Input), trigger) {
			rejected.Add(1)
			http.Error(w, `{"error":{"message":"invalid history"}}`, http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeDeepSeekIntegrationTextResponseForModel(w, w.(http.Flusher), "isolation", request.Model, reply)
	}))
	defer server.Close()
	opts.Config = &config.AIConfig{CurrentModelID: "deepseek/deepseek-v4-flash", Providers: []config.AIProvider{{ID: "deepseek", Type: "deepseek", BaseURL: server.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-v4-flash"}, {ModelName: "deepseek-v4-pro"}}}}}
	opts.ResolveProviderAPIKey = func(string) (string, bool, error) { return "synthetic-key", true, nil }
	ctx, meta := t.Context(), fixtureProductMeta()
	svc, err := NewServiceContext(ctx, opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	if err := svc.Activate(ctx); err != nil {
		t.Fatal(err)
	}
	create := func(title string) string {
		t.Helper()
		v, err := svc.CreateThread(ctx, meta, title, "", "", opts.AgentHomeDir)
		if err != nil {
			t.Fatal(err)
		}
		return v.ThreadID
	}
	a, b := fixture.ThreadIDs[0], create("Healthy B")
	before, err := svc.GetFlowerThreadDetail(ctx, meta, a)
	if err != nil || len(before.Current.Items) == 0 {
		t.Fatalf("A before send: %v", err)
	}
	if calls.Load() != 0 {
		t.Fatal("opening historical detail or creating B called the provider")
	}
	if _, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ClientRequestID: "isolation-failure", ThreadID: a, Input: RunInput{Text: trigger}}); err != nil {
		t.Fatal(err)
	}
	waitForAskUserIntegrationThread(t, svc, meta, a, func(v *ThreadView) bool { return v.RunStatus == "failed" })
	if rejected.Load() == 0 {
		t.Fatal("A did not reach the injected failure")
	}
	for _, id := range []string{b, create("New C")} {
		sendAndWaitForModelSwitch(t, svc, meta, id, "Continue "+id, "")
		v, err := svc.GetFlowerThreadDetail(ctx, meta, id)
		if err != nil {
			t.Fatal(err)
		}
		items := v.Current.Items
		if len(items) == 0 || items[len(items)-1].Text != reply {
			t.Fatalf("missing final reply on %s", id)
		}
	}
	after, err := svc.GetFlowerThreadDetail(ctx, meta, a)
	if err != nil {
		t.Fatal(err)
	}
	if len(after.Current.Items) < len(before.Current.Items) || !reflect.DeepEqual(before.Current.Items, after.Current.Items[:len(before.Current.Items)]) {
		t.Fatal("failed continuation lost readable history")
	}
}
