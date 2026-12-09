package redevpluginintegration

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/redevpluginintegration/agentworkpolicy"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/floegence/redevplugin/v3/pkg/sessionctx"
)

func TestAgentWorkRequestIsolationAndExplicitAuthorization(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	store.SetPluginWorkPolicy(agentworkpolicy.Policy{})
	scope := sessionctx.Context{OwnerUserHash: "u", OwnerEnvHash: "e", OwnerSessionHash: "s", SessionChannelIDHash: "c", CanRead: true, CanWrite: true}
	cache := newSessionPermissionCache()
	cache.Put(resolvedSession{context: scope, permissions: sessionPermissions{read: true, write: true, execute: true}, ownerUser: "user", ownerEnvironment: "env"})
	adapter := &agentWorkAdapter{store: store, sessions: cache, directory: "/work"}
	binding := capability.ExecutionBinding{CapabilityID: "agent.work", RouteKind: capability.RouteCapability, Method: "agent.work.submit", PluginID: "inspection", PluginInstanceID: "installed-one", ActiveFingerprint: "fingerprint", OwnerUserHash: "u", OwnerEnvHash: "e", OwnerSessionHash: "s", SessionChannelIDHash: "c", Quota: capability.QuotaGrant{ExpiresAt: time.Now().UTC().Truncate(time.Second).Add(time.Hour)}, Target: capability.TargetDescriptor{Kind: "agent.work", Fields: map[string]any{"work_id": "report"}}}
	request := capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: binding}, Arguments: map[string]any{"work_id": "report", "request_id": "original", "instruction": "Analyze the provided report", "context_json": "{\"healthy\":false}"}}
	ctx := sessionctx.WithContext(t.Context(), scope)
	result, err := adapter.Invoke(ctx, request)
	if err != nil {
		t.Fatal(err)
	}
	data := result.Data.(map[string]any)
	if data["state"] != "waiting" {
		t.Fatal("plugin request executed without review", data)
	}
	owner := automation.Owner{User: "user", Environment: "env"}
	w, err := store.Get(ctx, owner, data["execution_ref"].(string))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Grant(ctx, owner, w.ID); err == nil {
		t.Fatal("plugin granted its own model")
	}
	raw, _ := json.Marshal(w)
	if strings.Contains(string(raw), "fingerprint") || strings.Contains(string(raw), "owner_session_hash") {
		t.Fatal("private binding exposed")
	}
	again, err := adapter.Invoke(ctx, request)
	if err != nil || again.Data.(map[string]any)["execution_ref"] != w.ID {
		t.Fatal("duplicate request changed identity", err)
	}
	changed := request
	changed.Arguments = map[string]any{"work_id": "report", "request_id": "original", "instruction": "Different"}
	if _, err := adapter.Invoke(ctx, changed); err == nil {
		t.Fatal("payload conflict accepted")
	}
	foreign := request
	foreign.Execution.PluginInstanceID = "installed-two"
	foreign.Execution.Target = capability.TargetDescriptor{Kind: "agent.work", Fields: map[string]any{"work_id": "report"}}
	foreign.Execution.Method = "agent.work.get"
	if _, err := adapter.Invoke(ctx, foreign); err == nil {
		t.Fatal("foreign plugin read")
	}
	edited := w.Definition
	edited.Model = "test/model"
	if _, err := store.Save(ctx, owner, w.ID, w.Revision, edited); err != nil {
		t.Fatal("host model selection blocked", err)
	}
	again, err = adapter.Invoke(ctx, request)
	if err != nil || again.Data.(map[string]any)["execution_ref"] != w.ID {
		t.Fatal("host edits broke request identity", err)
	}
	request.Execution.Method = "agent.work.cancel"
	result, err = adapter.Invoke(ctx, request)
	if err != nil || result.Data.(map[string]any)["state"] != "cancelled" {
		t.Fatal(result, err)
	}
}

func TestAgentWorkRetainedResultDeliveryPreservesHistory(t *testing.T) {
	for _, tc := range []struct {
		name, result string
		valid        bool
	}{
		{name: "unicode", result: `{"text":"` + strings.Repeat("界", 21841) + `"}`, valid: true},
		{name: "oversized", result: `{"text":"` + strings.Repeat("a", 64000) + `"}`},
		{name: "missing"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()
			store.SetPluginWorkPolicy(agentworkpolicy.Policy{})
			scope := sessionctx.Context{OwnerUserHash: "u", OwnerEnvHash: "e", OwnerSessionHash: "s", SessionChannelIDHash: "c", CanRead: true, CanWrite: true}
			cache := newSessionPermissionCache()
			cache.Put(resolvedSession{context: scope, permissions: sessionPermissions{read: true, write: true, execute: true}, ownerUser: "user", ownerEnvironment: "env"})
			adapter := &agentWorkAdapter{store: store, sessions: cache, directory: "/work"}
			binding := capability.ExecutionBinding{CapabilityID: "agent.work", RouteKind: capability.RouteCapability, Method: "agent.work.submit", PluginID: "inspection", PluginInstanceID: "installed-one", ActiveFingerprint: "fingerprint", OwnerUserHash: "u", OwnerEnvHash: "e", OwnerSessionHash: "s", SessionChannelIDHash: "c", Quota: capability.QuotaGrant{ExpiresAt: time.Now().UTC().Add(time.Hour)}, Target: capability.TargetDescriptor{Kind: "agent.work", Fields: map[string]any{"work_id": "report"}}}
			ctx := sessionctx.WithContext(t.Context(), scope)
			owner := automation.Owner{User: "user", Environment: "env"}
			rawBinding, err := json.Marshal(binding)
			if err != nil {
				t.Fatal(err)
			}
			w, err := store.CreatePluginRequest(ctx, owner, rawBinding, "report", "original", "Analyze observations", "", "/work")
			if err != nil {
				t.Fatal(err)
			}
			d := w.Definition
			d.Model = "fixture/model"
			w, err = store.Save(ctx, owner, w.ID, w.Revision, d)
			if err != nil {
				t.Fatal(err)
			}
			pub, err := store.Publish(ctx, owner, w.ID, w.Revision, automation.Grant{Enabled: true, Model: d.Model, WorkingDirectory: d.WorkingDirectory, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: "namespace", App: "app", Read: true, Write: true, Execute: true}})
			if err != nil {
				t.Fatal(err)
			}
			run, err := store.CreateRun(ctx, owner, w.ID, "run", pub.Version, "test", time.Now())
			if err != nil {
				t.Fatal(err)
			}
			// Model a completed result written by an earlier version. Reading it
			// must neither rewrite its outcome nor silently drop its payload.
			run, err = store.UpdateRun(ctx, owner, run.ID, func(r *automation.Run) error {
				r.Status = "completed"
				r.Attempts = []automation.Attempt{{ID: "attempt", NodeID: "analyze", State: "completed", Result: json.RawMessage(tc.result)}}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			before, _ := json.Marshal(run)
			store.SetPluginWorkPolicy(agentworkpolicy.Policy{Check: func(context.Context, capability.ExecutionBinding) error { return nil }})
			binding.Method = "agent.work.get"
			result, err := adapter.Invoke(ctx, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: binding}, Arguments: map[string]any{"work_id": "report", "request_id": "original"}})
			var business *capability.BusinessError
			if tc.valid {
				if err != nil || result.Data.(map[string]any)["result_json"] != tc.result {
					t.Fatal("valid retained result lost", err)
				}
			} else if !errors.As(err, &business) || business.Code != "WORK_UNAVAILABLE" {
				t.Fatalf("undeliverable retained result reported success: err=%v", err)
			}
			after, err := store.Run(ctx, owner, run.ID)
			if err != nil {
				t.Fatal(err)
			}
			raw, _ := json.Marshal(after)
			if string(raw) != string(before) {
				t.Fatal("result read rewrote history")
			}
		})
	}
}
