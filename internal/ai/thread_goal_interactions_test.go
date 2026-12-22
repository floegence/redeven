package ai

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/florettest"
	"github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
	"github.com/floegence/floret/v7/threadquery"
	fltools "github.com/floegence/floret/v7/tools"
)

func goalInteractionCall(id, name, args string) florettest.Step {
	return florettest.Step{Events: []flprovider.Event{{Type: flprovider.EventToolCalls, ToolCalls: []flprovider.ToolCall{{ID: id, Name: name, Args: args}}}, {Type: flprovider.EventDone, Reason: "tool_calls"}}}
}
func goalInteractionDone() florettest.Step {
	return florettest.Step{Events: []flprovider.Event{{Type: flprovider.EventDelta, Text: "Verified result"}, {Type: flprovider.EventDone, Reason: "stop"}}}
}

func TestPublishedGoalMutationSourceSurvivesReopen(t *testing.T) {
	t.Run("sqlite", func(t *testing.T) { verifyGoalMutationSource(t, false) })
	t.Run("thread-sqlite", func(t *testing.T) { verifyGoalMutationSource(t, true) })
}

func verifyGoalMutationSource(t *testing.T, threadSQLite bool) {
	const callID = "set:goal:1"
	gateway := florettest.NewScriptedGateway(flprovider.Identity{Provider: "test", Model: "goal-source", StateCompatibilityKey: "goal-source:v1"}, flprovider.Capabilities{Reasoning: flprovider.ReasoningUnsupported},
		goalInteractionCall(callID, "goal_manage", `{"operation":"set","expected_version":0,"text":"Verify persistence"}`),
		goalInteractionCall("check", "goal_manage", `{"operation":"review","expected_version":1,"outcome":"completed","evidence":"Persistence verified"}`), goalInteractionDone())
	db := filepath.Join(t.TempDir(), "goal.sqlite")
	var id identity.ThreadID
	for _, phase := range []string{"live", "reopened", "fork"} {
		if !t.Run(phase, func(t *testing.T) {
			backend := storage.SQLite(db)
			if threadSQLite {
				backend = storage.ThreadSQLite(db)
			}
			host, err := flruntime.Open(t.Context(), flruntime.Options{Storage: backend})
			if err != nil {
				t.Fatal(err)
			}
			defer host.Shutdown(context.Background())
			svc, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) {
				return flruntime.NewAgent(flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "goal-source", Name: "Goal source"}, SystemPrompt: "Verify Goal persistence.", Context: flconfig.ContextPolicy{ContextWindowTokens: flconfig.DefaultContextWindowTokens}}, gateway, flruntime.WithAgentGoals(), flruntime.WithAgentBuiltinToolNames(flruntime.BuiltinToolNames{Goal: "goal_manage"}))
			}))
			if err != nil {
				t.Fatal(err)
			}
			var view flruntime.ThreadView
			if phase == "live" {
				created, err := svc.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "create"})
				if err != nil {
					t.Fatal(err)
				}
				id = created.ThreadID
				if _, err := svc.Send(t.Context(), flruntime.SendInput{ThreadID: id, RequestKey: "send", Input: flruntime.UserInput{Text: "Verify persistence"}}); err != nil {
					t.Fatal(err)
				}
				view = waitGoalInteraction(t, svc, id.String(), func(v flruntime.ThreadView) bool {
					return v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil
				})
			} else {
				if phase == "fork" {
					fork, err := svc.Fork(t.Context(), flruntime.ForkThreadInput{SourceThreadID: id, RequestKey: "fork"})
					if err != nil {
						t.Fatal(err)
					}
					id = fork.ThreadID
				}
				view, err = svc.View(t.Context(), id)
				if err != nil {
					t.Fatal(err)
				}
			}
			raw, err := MarshalFlowerCurrentView(view)
			if err != nil {
				t.Fatal(err)
			}
			var current flruntime.ThreadView
			if err := json.Unmarshal(raw, &current); err != nil {
				t.Fatal(err)
			}
			sets, calls := 0, 0
			var callItem, changeItem flruntime.ThreadItem
			pageItem := func(item flruntime.ThreadItem) flruntime.ThreadItem {
				t.Helper()
				page, err := svc.(flruntime.ThreadItemPageReader).ItemPage(t.Context(), threadquery.Scope{Authority: "reader", ThreadIDs: []identity.ThreadID{id}}, flruntime.ThreadItemPageInput{ThreadID: id, AnchorID: item.ID, Direction: flruntime.ThreadWindowAround, Limit: 1, PreviewBytes: 128})
				if err != nil || len(page.Items) != 1 || page.Items[0].ID != item.ID || page.Items[0].TurnID != item.TurnID || page.Items[0].RunID != item.RunID {
					t.Fatalf("wrong one-item page for %s: %+v, %v", item.ID, page, err)
				}
				return page.Items[0]
			}
			for _, item := range current.Items {
				if item.Activity != nil && item.Activity.ToolID == callID {
					calls++
					callItem = item
					paged := pageItem(item)
					summary := publicFlowerActivitySummary(paged.ActivitySummary)
					var goal struct {
						Operation string `json:"operation"`
						Applied   bool   `json:"applied"`
					}
					if paged.Activity == nil || paged.Activity.ToolID != callID || summary == nil || json.Unmarshal(summary.Values["/payload/goal"], &goal) != nil || goal.Operation != "set" || !goal.Applied {
						t.Fatalf("missing bounded applied call: %+v", paged)
					}
				}
				if item.Goal == nil || item.Goal.Operation != "set" {
					continue
				}
				sets++
				changeItem = item
				if item.Goal.SourceToolCallID != callID {
					t.Fatalf("current source=%q", item.Goal.SourceToolCallID)
				}
				msg, ok, err := typedThreadItemMessage(id.String(), pageItem(item))
				if err != nil || !ok {
					t.Fatalf("history: %v, visible=%v", err, ok)
				}
				var history struct {
					Goal flruntime.ThreadGoalChange `json:"goal"`
				}
				if err := json.Unmarshal(msg, &history); err != nil {
					t.Fatal(err)
				}
				if history.Goal.SourceToolCallID != callID {
					t.Fatalf("history source=%q", history.Goal.SourceToolCallID)
				}
			}
			if sets != 1 || calls != 1 || current.Goal.Version != 1 || len(gateway.Requests()) != 3 {
				t.Fatalf("sets=%d calls=%d goal=%+v requests=%d", sets, calls, current.Goal, len(gateway.Requests()))
			}
			if !threadSQLite {
				return
			}
			// The transcript can load the tool and its receipt on separate pages.
			reader := svc.(flruntime.ThreadReadingPageReader)
			scope := threadquery.Scope{Authority: "reader", ThreadIDs: []identity.ThreadID{id}}
			root, err := reader.ReadPage(t.Context(), scope, flruntime.ThreadReadingPageInput{ThreadID: id, Direction: flruntime.ThreadWindowBefore, Limit: 1})
			if err != nil {
				t.Fatal(err)
			}
			read := func(item flruntime.ThreadItem) flowerNode {
				t.Helper()
				page, err := reader.ReadPage(t.Context(), scope, flruntime.ThreadReadingPageInput{
					ThreadID: id, Generation: root.Generation, Direction: flruntime.ThreadWindowAfter, Limit: 1,
					Parent:  flruntime.ThreadReadingKey{Kind: flruntime.ThreadReadingProcess, ID: item.TurnID.String()},
					StartAt: &flruntime.ThreadReadingKey{Kind: flruntime.ThreadReadingItem, ID: item.ID},
				})
				if err != nil || len(page.Nodes) != 1 || page.Nodes[0].Key.ID != item.ID {
					t.Fatalf("reading item %s: %+v, %v", item.ID, page.Nodes, err)
				}
				return projectFlowerNodePage(page).Nodes[0]
			}
			if receipt := read(changeItem).Item; receipt == nil || receipt.SourceToolItemID != callItem.ID {
				t.Fatalf("missing Goal tool link: %+v", receipt)
			}
			if tool := read(callItem).Tool; tool == nil || tool.Name != "goal_manage" || tool.Status != "success" || tool.Goal == nil || tool.Goal.Operation != "set" || !tool.Goal.Applied {
				t.Fatalf("missing Goal tool result: %+v", tool)
			}
		}) {
			return
		}
	}
}

func waitGoalInteraction(t *testing.T, service flruntime.ThreadService, id string, predicate func(flruntime.ThreadView) bool) flruntime.ThreadView {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		view, err := service.View(t.Context(), identity.ThreadID(id))
		if err != nil {
			t.Fatal(err)
		}
		if predicate(view) {
			return view
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("canonical Goal interaction did not converge")
	return flruntime.ThreadView{}
}

func TestPublishedGoalUpdatesDuringQuestionAndApprovalUseNextModelRequest(t *testing.T) {
	for _, interaction := range []string{"question", "approval"} {
		t.Run(interaction, func(t *testing.T) {
			first := goalInteractionCall("question", "user_ask", `{"reason_code":"missing_external_input","required_from_user":["target"],"evidence_refs":[],"questions":[{"id":"q","header":"Target","question":"Which target?","response_mode":"write","is_secret":false}]}`)
			var dispatched atomic.Int32
			options := []flruntime.AgentOption{flruntime.WithAgentGoals(), flruntime.WithAgentBuiltinToolNames(flruntime.BuiltinToolNames{AskUser: "user_ask", Goal: "goal_manage"})}
			if interaction == "approval" {
				first = goalInteractionCall("write", "verified_write", `{}`)
				tool := fltools.Define[map[string]any](fltools.Definition{Name: "verified_write", Description: "Write the verified result", InputSchema: map[string]any{"type": "object", "additionalProperties": false}, Effects: []fltools.Effect{fltools.EffectShell}, Permission: fltools.PermissionSpec{Mode: fltools.PermissionAsk}}, nil, nil, func(context.Context, fltools.Invocation[map[string]any]) (fltools.Result, error) {
					dispatched.Add(1)
					return fltools.Result{Text: "Result written"}, nil
				})
				options = append(options, flruntime.WithAgentTools(tool), flruntime.WithAgentEffectAuthorization(floretAllowTestEffect))
			}
			gateway := florettest.NewScriptedGateway(flprovider.Identity{Provider: "test", Model: "goal-interaction", StateCompatibilityKey: "goal-interaction:v1"}, flprovider.Capabilities{Reasoning: flprovider.ReasoningUnsupported}, first, goalInteractionCall("review", "goal_manage", `{"operation":"review","expected_version":2,"outcome":"completed","evidence":"The updated result and resolved interaction are verified."}`), goalInteractionDone())
			agent, err := flruntime.NewAgent(flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "goal-interaction", Name: "Goal interaction"}, SystemPrompt: "Verify Goal interaction recovery.", Context: flconfig.ContextPolicy{ContextWindowTokens: flconfig.DefaultContextWindowTokens}}, gateway, options...)
			if err != nil {
				t.Fatal(err)
			}
			host, err := flruntime.Open(t.Context(), flruntime.Options{Storage: storage.Memory()})
			if err != nil {
				t.Fatal(err)
			}
			defer host.Shutdown(context.Background())
			service, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) { return agent, nil }))
			if err != nil {
				t.Fatal(err)
			}
			created, err := service.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "create"})
			if err != nil {
				t.Fatal(err)
			}
			controller := service.(flruntime.ThreadGoalController)
			if _, err := controller.SetGoal(t.Context(), flruntime.SetGoalInput{ThreadID: created.ThreadID, RequestKey: "set", Text: "Original result"}); err != nil {
				t.Fatal(err)
			}
			if _, err := service.Send(t.Context(), flruntime.SendInput{ThreadID: created.ThreadID, RequestKey: "send", Input: flruntime.UserInput{Text: "Finish"}}); err != nil {
				t.Fatal(err)
			}
			waiting := waitGoalInteraction(t, service, created.ThreadID.String(), func(v flruntime.ThreadView) bool { return len(v.Interactions) == 1 && !v.Interactions[0].Resolved })
			if waiting.Goal.Status != "active" || len(gateway.Requests()) != 1 {
				t.Fatalf("waiting=%+v", waiting)
			}
			if _, err := service.(flruntime.ThreadGoalSubmitter).SubmitGoal(t.Context(), flruntime.SetGoalInput{ThreadID: created.ThreadID, RequestKey: "update", ExpectedVersion: 1, Text: "Updated verified result"}); err != nil {
				t.Fatal(err)
			}
			unchanged, err := service.View(t.Context(), created.ThreadID)
			if err != nil || len(gateway.Requests()) != 1 || len(unchanged.Queue) != 0 || unchanged.Interactions[0].Resolved || unchanged.Interactions[0].ID != waiting.Interactions[0].ID {
				t.Fatalf("Goal submission bypassed waiting: %+v err=%v", unchanged, err)
			}
			answer := flruntime.InteractionAnswer{Input: map[string]string{"q": "production"}}
			if interaction == "approval" {
				approved := true
				answer = flruntime.InteractionAnswer{Approved: &approved}
			}
			if _, err := service.Respond(t.Context(), flruntime.RespondInput{ThreadID: created.ThreadID, InteractionID: waiting.Interactions[0].ID, RequestKey: "respond", Answers: []flruntime.InteractionAnswer{answer}}); err != nil {
				t.Fatal(err)
			}
			completed := waitGoalInteraction(t, service, created.ThreadID.String(), func(v flruntime.ThreadView) bool {
				return v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil
			})
			if completed.Failure != nil || completed.Goal.Status != "completed" || completed.Goal.Version != 2 {
				t.Fatalf("goal=%+v failure=%+v", completed.Goal, completed.Failure)
			}
			requests := gateway.Requests()
			if len(requests) != 3 {
				t.Fatalf("requests=%d", len(requests))
			}
			for i, request := range requests {
				wire, _ := json.Marshal(request.Messages)
				if strings.Contains(string(wire), "Updated verified result") != (i > 0) {
					t.Fatalf("Goal snapshot wrong at request %d", i)
				}
			}
			if interaction == "approval" && dispatched.Load() != 1 {
				t.Fatalf("effect dispatched %d times", dispatched.Load())
			}
		})
	}
}

func TestPublishedGoalIgnoresHistoricalTodoState(t *testing.T) {
	historic := true
	gateway := florettest.NewScriptedGateway(flprovider.Identity{Provider: "test", Model: "historical-todo", StateCompatibilityKey: "historical-todo:v1"}, flprovider.Capabilities{Reasoning: flprovider.ReasoningUnsupported},
		goalInteractionCall("old-todo", "todo_write", `{}`), goalInteractionDone(),
		goalInteractionCall("review", "goal_manage", `{"operation":"review","expected_version":1,"outcome":"completed","evidence":"The requested result is verified; the old task list is historical."}`), goalInteractionDone())
	todo := fltools.Define[map[string]any](fltools.Definition{Name: "todo_write", Description: "Historical task list", InputSchema: map[string]any{"type": "object", "additionalProperties": false}, ReadOnly: true}, nil, nil, func(context.Context, fltools.Invocation[map[string]any]) (fltools.Result, error) {
		return fltools.Result{Text: `{"todos":[{"content":"Old unfinished work","status":"pending"}]}`}, nil
	})
	host, err := flruntime.Open(t.Context(), flruntime.Options{Storage: storage.Memory()})
	if err != nil {
		t.Fatal(err)
	}
	defer host.Shutdown(context.Background())
	service, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) {
		options := []flruntime.AgentOption{flruntime.WithAgentGoals(), flruntime.WithAgentBuiltinToolNames(flruntime.BuiltinToolNames{AskUser: "user_ask", Goal: "goal_manage"})}
		if historic {
			options = []flruntime.AgentOption{flruntime.WithAgentTools(todo), flruntime.WithAgentEffectAuthorization(floretAllowTestEffect)}
		}
		return flruntime.NewAgent(flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "historical-todo", Name: "Historical Todo"}, SystemPrompt: "Verify the requested result.", Context: flconfig.ContextPolicy{ContextWindowTokens: flconfig.DefaultContextWindowTokens}}, gateway, options...)
	}))
	if err != nil {
		t.Fatal(err)
	}
	created, err := service.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "create"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Send(t.Context(), flruntime.SendInput{ThreadID: created.ThreadID, RequestKey: "old-send", Input: flruntime.UserInput{Text: "Historical task"}}); err != nil {
		t.Fatal(err)
	}
	first := waitGoalInteraction(t, service, created.ThreadID.String(), func(v flruntime.ThreadView) bool {
		return v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil
	})
	if first.Failure != nil {
		t.Fatal(first.Failure)
	}
	historic = false
	if _, err := service.(flruntime.ThreadGoalController).SetGoal(t.Context(), flruntime.SetGoalInput{ThreadID: created.ThreadID, RequestKey: "set", Text: "Deliver the verified result"}); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Send(t.Context(), flruntime.SendInput{ThreadID: created.ThreadID, RequestKey: "new-send", Input: flruntime.UserInput{Text: "Verify the new result"}}); err != nil {
		t.Fatal(err)
	}
	completed := waitGoalInteraction(t, service, created.ThreadID.String(), func(v flruntime.ThreadView) bool {
		return v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil && v.TurnID != first.TurnID
	})
	if completed.Failure != nil || completed.Goal.Status != "completed" {
		t.Fatalf("goal=%+v failure=%+v", completed.Goal, completed.Failure)
	}
	requests := gateway.Requests()
	if len(requests) != 4 {
		t.Fatalf("requests=%d", len(requests))
	}
	for _, request := range requests[2:] {
		for _, tool := range request.Tools {
			if tool.Name == "todo_write" {
				t.Fatal("historical Todo re-enabled its tool")
			}
		}
		raw, _ := json.Marshal(request.Messages)
		if !strings.Contains(string(raw), "Old unfinished work") {
			t.Fatal("historical Todo record was removed")
		}
	}
}
