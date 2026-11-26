package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"testing"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/florettest"
	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
	"github.com/floegence/redeven/internal/ai/threadstore"
)

func TestFlowerAwaitRetryAndForkAfterReopen(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	path := filepath.Join(root, "authority.sqlite")
	meta := testSendTurnMeta()
	cfg := flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "research", Name: "Research"}, SystemPrompt: "Review the reports.", Context: flconfig.ContextPolicy{ContextWindowTokens: 128000}}
	var parentGateway *florettest.ScriptedGateway
	var ids []identity.ThreadID
	firstReport, secondReport := delegationContextDone(), delegationContextDone()
	firstReport.Events[0].Text, secondReport.Events[0].Text = "First exact report.", "Second exact report."
	childGateway := delegationContextGateway(firstReport, secondReport)
	open := func() (*flruntime.Host, flruntime.ThreadService, *observedDependencyWait) {
		t.Helper()
		host, err := flruntime.Open(ctx, flruntime.Options{Storage: storage.SQLite(path)})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = host.Shutdown(context.Background()) })
		waiter := &observedDependencyWait{entered: make(chan struct{})}
		svc, err := host.ThreadService(flruntime.AgentFactoryFunc(func(_ context.Context, req flruntime.AgentRequest) (*flruntime.Agent, error) {
			if slices.Contains(ids, req.ThreadID) {
				return flruntime.NewAgent(cfg, childGateway)
			}
			r := newRun(runOptions{WorkingDir: root, AgentHomeDir: root, SessionMeta: meta, EndpointID: meta.EndpointID, ThreadID: req.ThreadID.String(), Shell: "/bin/sh", ToolAllowlist: []string{"subagent_manage"}, AllowSubagentDelegate: true})
			r.ensureSkillManager().userHome = root
			r.product.currentSettings = func(context.Context) (*threadstore.ThreadSettings, error) {
				return &threadstore.ThreadSettings{PermissionType: string(FlowerPermissionFullAccess)}, nil
			}
			r.subagentRuntime = newServiceFloretSubagentRuntime(&Service{threadRuntime: waiter}, r)
			return flruntime.NewAgent(cfg, parentGateway, flruntime.WithAgentDynamicToolSurface(r.liveFloretToolSurface(runToolSurfaceConfig{})), flruntime.WithAgentEffectAuthorization(floretEffectAuthorizationGateForRun(r)), flruntime.WithAgentEventSink(floretEventSink{run: r}), flruntime.WithAgentProviderRetryPolicy(flruntime.ProviderRetryPolicy{Disabled: true}))
		}))
		if err != nil {
			t.Fatal(err)
		}
		waiter.ThreadService = svc
		return host, svc, waiter
	}
	host, svc, before := open()
	parent, err := svc.Create(ctx, flruntime.CreateThreadInput{RequestKey: "parent"})
	if err != nil {
		t.Fatal(err)
	}
	for i := range 2 {
		name := fmt.Sprintf("research-%d", i)
		v, err := svc.Create(ctx, flruntime.CreateThreadInput{ParentThreadID: parent.ThreadID, HostProfileRef: "research", TaskName: name, RequestKey: flruntime.RequestKey(name)})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, v.ThreadID)
	}
	for i, id := range ids {
		delegationContextSend(t, svc, id, fmt.Sprintf("collect-%d", i), nil)
	}
	args := fmt.Sprintf(`{"action":"await","until":"any","ids":[%q,%q]}`, ids[0], ids[1])
	parentGateway = delegationContextGateway(delegationContextCall("reports", args), florettest.Step{ReturnError: errors.New("fixture provider unavailable after handoff")}, delegationContextDone(), delegationContextCall("fork-observation", args), delegationContextDone())
	if _, err := svc.Send(ctx, flruntime.SendInput{ThreadID: parent.ThreadID, RequestKey: "collect", Input: flruntime.UserInput{Text: "Collect the reports."}}); err != nil {
		t.Fatal(err)
	}
	failed := waitDesktopContinuation(t, svc, parent.ThreadID)
	if failed.Failure == nil || len(parentGateway.Requests()) != 2 || before.calls.Load() != 1 {
		t.Fatalf("failed collection: %+v", failed.Failure)
	}
	if err := host.Shutdown(ctx); err != nil {
		t.Fatal(err)
	}
	_, svc, after := open()
	restored, err := svc.View(ctx, parent.ThreadID)
	if err != nil || restored.TurnID != failed.TurnID || restored.Failure == nil {
		t.Fatalf("restored failure: %+v %v", restored.Failure, err)
	}
	if len(parentGateway.Requests()) != 2 || after.calls.Load() != 0 {
		t.Fatal("reopen dispatched work")
	}
	if _, err := svc.Retry(ctx, flruntime.RetryInput{ThreadID: parent.ThreadID, SourceTurnID: failed.TurnID, RequestKey: "retry"}); err != nil {
		t.Fatal(err)
	}
	recovered := waitDesktopContinuation(t, svc, parent.ThreadID)
	if recovered.Failure != nil || *recovered.LastOutcome != flruntime.TurnOutcomeCompleted || len(parentGateway.Requests()) != 3 || after.calls.Load() != 0 {
		t.Fatal("explicit retry did not reuse the confirmed tool result")
	}
	fork, err := svc.Fork(ctx, flruntime.ForkThreadInput{SourceThreadID: parent.ThreadID, RequestKey: "fork"})
	if err != nil {
		t.Fatal(err)
	}
	if len(parentGateway.Requests()) != 3 {
		t.Fatal("fork dispatched work")
	}
	delegationContextSend(t, svc, fork.ThreadID, "inspect-referenced-children", nil)
	requests := parentGateway.Requests()
	if len(requests) != 5 || after.calls.Load() != 1 || len(childGateway.Requests()) != 2 {
		t.Fatal("unexpected provider or await dispatch count")
	}
	for _, index := range []int{1, 2, 4} {
		var results int
		for _, msg := range requests[index].Messages {
			if msg.ToolResult == nil {
				continue
			}
			var result struct {
				Data struct {
					Reason   string
					Handoffs []struct {
						ThreadID identity.ThreadID `json:"thread_id"`
						Content  string
					}
					Missing []identity.ThreadID `json:"missing_ids"`
				}
			}
			if err := json.Unmarshal([]byte(msg.ToolResult.Text), &result); err != nil {
				t.Fatal(err)
			}
			d := result.Data
			if results == 0 {
				if d.Reason != "completed" || len(d.Handoffs) != 2 || d.Handoffs[0].ThreadID != ids[0] || d.Handoffs[0].Content != firstReport.Events[0].Text || d.Handoffs[1].ThreadID != ids[1] || d.Handoffs[1].Content != secondReport.Events[0].Text {
					t.Fatalf("request %d: reports %+v", index, d)
				}
			} else if d.Reason != "missing" || len(d.Handoffs) != 0 || len(d.Missing) != 2 || d.Missing[0] != ids[0] || d.Missing[1] != ids[1] {
				t.Fatalf("fork acquired source children: %+v", d)
			}
			results++
		}
		want := 1
		if index == 4 {
			want = 2
		}
		if results != want {
			t.Fatalf("request %d: %d tool results, want %d", index, results, want)
		}
	}
}
