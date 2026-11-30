package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/threadstore"
)

type observedDependencyWait struct {
	flruntime.ThreadService
	entered chan struct{}
	calls   atomic.Int32
}

func (w *observedDependencyWait) ScopedSummary(ctx context.Context, scope flruntime.ThreadScope, id identity.ThreadID) (flruntime.ThreadSummary, error) {
	return w.ThreadService.(flruntime.ThreadScopedSummaryReader).ScopedSummary(ctx, scope, id)
}

func (w *observedDependencyWait) WaitThreads(ctx context.Context, in flruntime.WaitThreadsInput) (flruntime.ThreadWaitResult, error) {
	if w.calls.Add(1) == 1 {
		close(w.entered)
	}
	return w.ThreadService.(flruntime.ThreadWaiter).WaitThreads(ctx, in)
}

func TestFlowerDependencyAwaitProviderBoundary(t *testing.T) {
	for _, scenario := range []string{"report", "steer", "stop-confirmed", "stop-unknown"} {
		t.Run(scenario, func(t *testing.T) {
			stop := strings.HasPrefix(scenario, "stop-")
			gate := make(chan struct{})
			ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
			defer cancel()
			host, err := flruntime.Open(ctx, flruntime.Options{Storage: storage.Memory()})
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = host.Shutdown(context.Background()) })
			var childAgent, parentAgent *flruntime.Agent
			var parentID identity.ThreadID
			service, err := host.ThreadService(flruntime.AgentFactoryFunc(func(_ context.Context, req flruntime.AgentRequest) (*flruntime.Agent, error) {
				if req.ThreadID != parentID {
					return childAgent, nil
				}
				return parentAgent, nil
			}))
			if err != nil {
				t.Fatal(err)
			}
			parent, err := service.Create(ctx, flruntime.CreateThreadInput{RequestKey: "parent"})
			if err != nil {
				t.Fatal(err)
			}
			parentID = parent.ThreadID
			createChild := func(name string) identity.ThreadID {
				t.Helper()
				v, err := service.Create(ctx, flruntime.CreateThreadInput{ParentThreadID: parentID, RequestKey: flruntime.RequestKey(name), TaskName: name, HostProfileRef: "test"})
				if err != nil {
					t.Fatal(err)
				}
				return v.ThreadID
			}
			herdr, orca, child := createChild("Herdr"), createChild("Orca"), createChild("T3")
			researchCall := delegationContextCall("research", `{}`)
			researchCall.Events[0].ToolCalls[0].Name = "research"
			childStep := delegationContextDone()
			childStep.Events[0].Text = "T3 complete report"
			parentCall := delegationContextCall("await-t3", fmt.Sprintf(`{"action":"await","ids":[%q]}`, child))
			herdrDone, orcaDone := delegationContextDone(), delegationContextDone()
			herdrDone.Events[0].Text, orcaDone.Events[0].Text = "Herdr complete report", "Orca complete report"
			inspect := delegationContextCall("inspect-ready", fmt.Sprintf(`{"action":"inspect","ids":[%q,%q]}`, herdr, orca))
			gateway := delegationContextGateway(herdrDone, orcaDone, researchCall, inspect, parentCall, childStep, delegationContextDone())
			if scenario == "steer" {
				gateway = delegationContextGateway(herdrDone, orcaDone, researchCall, inspect, parentCall, delegationContextDone(), childStep)
			}
			observed := &observedDependencyWait{ThreadService: service, entered: make(chan struct{})}
			started := make(chan struct{})
			research := fltools.Define[map[string]any](fltools.Definition{Name: "research", InputSchema: fltools.StrictObject(nil, nil), Permission: fltools.PermissionSpec{Mode: fltools.PermissionAllow}}, nil, nil, func(ctx context.Context, inv fltools.Invocation[map[string]any]) (fltools.Result, error) {
				close(started)
				select {
				case <-gate:
					return fltools.Result{Text: "evidence"}, nil
				case <-ctx.Done():
					if scenario != "stop-unknown" {
						return fltools.CanceledResult(inv.CallID, inv.Name, "The in-memory read ended; no effects occurred."), nil
					}
					return fltools.Result{}, ctx.Err()
				}
			})
			cfg := flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "test", Name: "Test"}, SystemPrompt: "Research", Context: flconfig.ContextPolicy{ContextWindowTokens: flconfig.DefaultContextWindowTokens}}
			root := t.TempDir()
			meta := testSendTurnMeta()
			r := newRun(runOptions{WorkingDir: root, AgentHomeDir: root, SessionMeta: meta, EndpointID: meta.EndpointID, ThreadID: parent.ThreadID.String(), Shell: "/bin/sh", ToolAllowlist: []string{"subagent_manage"}, AllowSubagentDelegate: true})
			r.ensureSkillManager().userHome = root
			r.product.currentSettings = func(context.Context) (*threadstore.ThreadSettings, error) {
				return &threadstore.ThreadSettings{PermissionType: string(FlowerPermissionFullAccess)}, nil
			}
			r.subagentRuntime = newServiceFloretSubagentRuntime(&Service{threadRuntime: observed}, r)
			parentAgent, err = flruntime.NewAgent(cfg, gateway, flruntime.WithAgentDynamicToolSurface(r.liveFloretToolSurface(runToolSurfaceConfig{})), flruntime.WithAgentEffectAuthorization(floretEffectAuthorizationGateForRun(r)), flruntime.WithAgentEventSink(floretEventSink{run: r}))
			if err != nil {
				t.Fatal(err)
			}
			childAgent, err = flruntime.NewAgent(cfg, gateway, flruntime.WithAgentTools(research), flruntime.WithAgentEffectAuthorization(floretAllowTestEffect))
			if err != nil {
				t.Fatal(err)
			}
			delegationContextSend(t, service, herdr, "herdr-research", nil)
			delegationContextSend(t, service, orca, "orca-research", nil)
			if _, err = service.Send(ctx, flruntime.SendInput{ThreadID: child, RequestKey: "child-start", Input: flruntime.UserInput{Text: "research"}}); err != nil {
				t.Fatal(err)
			}
			select {
			case <-started:
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
			active, err := service.Send(ctx, flruntime.SendInput{ThreadID: parent.ThreadID, RequestKey: "parent-start", Input: flruntime.UserInput{Text: "collect T3"}})
			if err != nil {
				t.Fatal(err)
			}
			select {
			case <-observed.entered:
			case <-time.After(5 * time.Second):
				for _, req := range gateway.Requests() {
					for _, msg := range req.Messages {
						if msg.ToolResult != nil {
							t.Log(msg.ToolResult.Text)
						}
					}
				}
				v, _ := service.View(t.Context(), parent.ThreadID)
				t.Fatalf("await not entered: requests=%d failure=%+v", len(gateway.Requests()), v.Failure)
			}
			updates, err := service.Subscribe(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer updates.Close()
			if scenario == "report" {
				time.Sleep(12 * time.Second)
			}
			const beforeRelease = 5 // Two finished children, T3, parent inspect, parent await.
			if len(gateway.Requests()) != beforeRelease || observed.calls.Load() != 1 {
				t.Fatalf("quiet requests=%d calls=%d", len(gateway.Requests()), observed.calls.Load())
			}
			if stop {
				_, err = service.Cancel(ctx, flruntime.CancelInput{ThreadID: parent.ThreadID, ExpectedTurnID: active.TurnID, ExpectedRunID: active.RunID, Mode: flruntime.CancelModeGraceful, RequestKey: "stop", IncludeDescendants: true})
				if err != nil {
					t.Fatal(err)
				}
			} else if scenario == "steer" {
				const direction = "Finish without waiting for T3."
				ack, err := service.(flruntime.ThreadSteeringCommandService).SteerAck(ctx, flruntime.SteerInput{ThreadID: parentID, RequestKey: "redirect", Input: flruntime.UserInput{Text: direction}})
				if err != nil || ack.RunID != active.RunID || ack.TurnID != active.TurnID {
					t.Fatalf("steering: %+v %v", ack, err)
				}
				deadline, cancel := context.WithTimeout(ctx, 5*time.Second)
				defer cancel()
				for {
					v, err := service.View(deadline, parentID)
					if err != nil {
						t.Fatal(err)
					}
					if v.Activity == flruntime.ThreadActivityIdle {
						break
					}
					if _, err := updates.Next(deadline); err != nil {
						t.Fatalf("parent did not yield while child was running: %v", err)
					}
				}
				requests := gateway.Requests()
				if len(requests) != beforeRelease+1 {
					t.Fatalf("steer requests: %d", len(requests))
				}
				messages := requests[beforeRelease].Messages
				if len(messages) < 2 || messages[len(messages)-1].Text != direction || messages[len(messages)-2].ToolResult == nil {
					t.Fatalf("unpaired steering input: %+v", messages)
				}
				var result struct {
					Data struct {
						Reason   string
						Handoffs []json.RawMessage
					}
				}
				if err := json.Unmarshal([]byte(messages[len(messages)-2].ToolResult.Text), &result); err != nil || result.Data.Reason != "yielded" || len(result.Data.Handoffs) != 0 {
					t.Fatalf("steer result: %+v %v", result, err)
				}
				close(gate)
			} else {
				close(gate)
			}
			for _, id := range []identity.ThreadID{child, parent.ThreadID} {
				for {
					view, err := service.View(ctx, id)
					if err != nil {
						t.Fatal(err)
					}
					want := flruntime.TurnOutcomeCompleted
					if stop {
						want = flruntime.TurnOutcomeCancelled
					}
					if view.Activity == flruntime.ThreadActivityActive {
						if _, err = updates.Next(ctx); err != nil {
							t.Fatal(err)
						}
						continue
					}
					if id == child && scenario == "stop-unknown" {
						if view.Failure == nil || view.Failure.Code != flruntime.ThreadTurnFailureEffectOutcomeUnknown {
							t.Fatalf("unknown effect missing: %+v", view.Failure)
						}
						_, err := service.Retry(ctx, flruntime.RetryInput{ThreadID: child, SourceTurnID: view.TurnID, RequestKey: "unsafe-retry"})
						if !errors.Is(err, flruntime.ErrEffectOutcomeUnknown) {
							t.Fatalf("unknown effect retry: %v", err)
						}
					} else if view.LastOutcome == nil || *view.LastOutcome != want || view.Failure != nil {
						t.Fatalf("%s not %s: failure=%+v requests=%d", id, want, view.Failure, len(gateway.Requests()))
					}
					break
				}
			}
			requests := gateway.Requests()
			if stop {
				if len(requests) != beforeRelease {
					t.Fatal("Stop allowed late model request")
				}
				return
			}
			if len(requests) != beforeRelease+2 || observed.calls.Load() != 1 {
				t.Fatalf("requests=%d calls=%d", len(requests), observed.calls.Load())
			}
			reports := map[string]string{}
			parentRequest := len(requests) - 1
			if scenario == "steer" {
				parentRequest = beforeRelease
			}
			for _, msg := range requests[parentRequest].Messages {
				if msg.ToolResult == nil {
					continue
				}
				var result struct {
					Data struct {
						Handoffs []struct {
							ThreadID string `json:"thread_id"`
							Content  string
						}
					}
				}
				if err := json.Unmarshal([]byte(msg.ToolResult.Text), &result); err != nil {
					t.Fatal(err)
				}
				for _, report := range result.Data.Handoffs {
					reports[report.ThreadID] = report.Content
				}
			}
			if reports[herdr.String()] != "Herdr complete report" || reports[orca.String()] != "Orca complete report" ||
				scenario == "report" && (len(reports) != 3 || reports[child.String()] != "T3 complete report") ||
				scenario == "steer" && len(reports) != 2 {
				t.Fatalf("parent reports=%v", reports)
			}
			v, err := service.View(ctx, parentID)
			if err != nil {
				t.Fatal(err)
			}
			n := 0
			for _, item := range v.Items {
				if item.Kind == flruntime.ThreadItemAssistant && !item.Live && strings.TrimSpace(item.Text) != "" {
					n++
					if item.Text != "done" {
						t.Fatalf("unexpected parent reply: %s", item.Text)
					}
				}
			}
			if n != 1 {
				t.Fatalf("parent replies=%d", n)
			}
		})
	}
}
