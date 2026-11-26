package ai

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/sessionrpc"
)

type stopAckProbe struct {
	flruntime.ThreadService
	flruntime.ThreadCommandService
	inputs []flruntime.CancelInput
}

func (*stopAckProbe) Cancel(context.Context, flruntime.CancelInput) (flruntime.ThreadView, error) {
	return flruntime.ThreadView{}, errors.New("stop requested a complete conversation view")
}

func (probe *stopAckProbe) CancelAck(_ context.Context, input flruntime.CancelInput) (flruntime.ThreadCommandAck, error) {
	probe.inputs = append(probe.inputs, input)
	return flruntime.ThreadCommandAck{}, nil
}

func TestInteractiveStopOnlyRequestsCanonicalAcknowledgment(t *testing.T) {
	store := newAuthorityContinuityStore(t)
	meta := testSendTurnMeta()
	if err := store.CreateThreadSettings(t.Context(), threadstore.ThreadSettings{ThreadID: "thread", EndpointID: meta.EndpointID, PermissionType: "approval_required"}); err != nil {
		t.Fatal(err)
	}
	probe := &stopAckProbe{}
	service := &Service{threadsDB: store, floretEffects: newFloretEffectAdapter(), threadRuntime: probe}
	response, err := service.StopThread(t.Context(), meta, "thread", StopThreadRequest{ExpectedTurnID: "turn", ExpectedRunID: "run", ClientRequestID: "click"})
	want := flruntime.CancelInput{ThreadID: "thread", ExpectedTurnID: "turn", ExpectedRunID: "run", RequestKey: "stop:click", Mode: flruntime.CancelModeGraceful, IncludeDescendants: true}
	if err != nil || !response.OK || len(probe.inputs) != 1 || probe.inputs[0] != want {
		t.Fatalf("stop=%+v inputs=%+v error=%v", response, probe.inputs, err)
	}
}

type subtreeStopProbe struct {
	stopAckProbe
	snapshot flruntime.StopSubtreeInput
	stops    []flruntime.StopSubtreeInput
	result   flruntime.StopSubtreeResult
	err      error
}

func (p *subtreeStopProbe) SubtreeExecutions(_ context.Context, _ identity.ThreadID) (flruntime.StopSubtreeInput, error) {
	return p.snapshot, nil
}

func (p *subtreeStopProbe) StopSubtree(_ context.Context, in flruntime.StopSubtreeInput) (flruntime.StopSubtreeResult, error) {
	p.stops = append(p.stops, in)
	return p.result, p.err
}

func TestSubtreeStopRequiresAuthorityForEveryTarget(t *testing.T) {
	store, meta := newAuthorityContinuityStore(t), testSendTurnMeta()
	for id, ns := range map[string]string{"root": meta.NamespacePublicID, "leaf": meta.NamespacePublicID, "foreign": "another-namespace"} {
		if err := store.CreateThreadSettings(t.Context(), threadstore.ThreadSettings{ThreadID: id, EndpointID: meta.EndpointID, NamespacePublicID: ns, PermissionType: "approval_required"}); err != nil {
			t.Fatal(err)
		}
	}
	leaf := flruntime.ThreadExecutionTarget{ThreadID: "leaf", TurnID: "turn", RunID: "run"}
	p := &subtreeStopProbe{snapshot: flruntime.StopSubtreeInput{ThreadID: "root", RequestKey: "frozen", Targets: []flruntime.ThreadExecutionTarget{leaf}}}
	s := &Service{threadsDB: store, floretEffects: newFloretEffectAdapter(), threadRuntime: p}
	req := StopThreadRequest{Subtree: &p.snapshot, ClientRequestID: "click"}
	for _, id := range []identity.ThreadID{"foreign", "missing"} {
		p.snapshot.Targets = append([]flruntime.ThreadExecutionTarget{leaf}, flruntime.ThreadExecutionTarget{ThreadID: id, TurnID: "turn", RunID: "run"})
		if scope, err := s.flowerStopScope(t.Context(), meta, "root"); err != nil || scope.Snapshot != nil {
			t.Fatalf("disclosed inaccessible target %s: %+v err=%v", id, scope, err)
		}
		if _, err := s.StopThread(t.Context(), meta, "root", req); err == nil {
			t.Fatalf("admitted snapshot containing %s", id)
		}
	}
	p.snapshot.Targets = []flruntime.ThreadExecutionTarget{leaf}
	readOnly := *meta
	readOnly.CanExecute = false
	if scope, err := s.flowerStopScope(t.Context(), &readOnly, "root"); err != nil || scope.Snapshot != nil {
		t.Fatalf("disclosed read-only snapshot: %+v err=%v", scope, err)
	}
	if _, err := s.StopThread(t.Context(), &readOnly, "root", req); err == nil {
		t.Fatal("read-only stop")
	}
	if len(p.stops) != 0 || len(p.inputs) != 0 {
		t.Fatal("denied snapshot reached a mutation")
	}
	p.result.Admitted, p.err = []flruntime.ThreadExecutionTarget{leaf}, errors.New("later admission failed")
	out, err := s.StopThread(t.Context(), meta, "root", req)
	if err != nil || out.OK || out.Status != "partial" || !reflect.DeepEqual(out.Result, &p.result) {
		t.Fatalf("partial=%+v err=%v", out, err)
	}
	p.err = nil
	out, err = s.StopThread(t.Context(), meta, "root", req)
	if err != nil || !out.OK || out.Status != "stopping" || !reflect.DeepEqual(p.stops, []flruntime.StopSubtreeInput{p.snapshot, p.snapshot}) || len(p.inputs) != 0 {
		t.Fatalf("retry=%+v stops=%+v err=%v", out, p.stops, err)
	}
}

func TestMixedStopScopeRejectsNewAutomationBinding(t *testing.T) {
	ctx, meta := t.Context(), testSendTurnMeta()
	meta.FloeApp = "com.floegence.redeven.agent"
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner, err := automation.OwnerFromSession(meta)
	if err != nil {
		t.Fatal(err)
	}
	d := automation.Definition{Title: "Inspection", Goal: "Inspect one item", Model: "test/model", WorkingDirectory: t.TempDir(), MaxConcurrent: 1, TimeoutSeconds: 60, Nodes: []automation.Node{{ID: "inspect", Title: "Inspect", Kind: "agent", Instruction: "Submit one result"}}}
	w, err := store.Create(ctx, owner, "create", d)
	if err != nil {
		t.Fatal(err)
	}
	p, err := store.Publish(ctx, owner, w.ID, w.Revision, automation.Grant{Enabled: true, Model: d.Model, WorkingDirectory: d.WorkingDirectory, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: meta.NamespacePublicID, App: meta.FloeApp, Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	run, err := store.CreateRun(ctx, owner, w.ID, "create-run", p.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.UpdateRun(ctx, owner, run.ID, func(r *automation.Run) error {
		r.Attempts = []automation.Attempt{{ID: "attempt", NodeID: "inspect", State: "submitted", ContextRevision: r.ContextRevision}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	settings := newAuthorityContinuityStore(t)
	probe := &subtreeStopProbe{snapshot: flruntime.StopSubtreeInput{ThreadID: "root", RequestKey: "frozen"}}
	for _, id := range []identity.ThreadID{"root", "ordinary", "workflow-leaf"} {
		if err := settings.CreateThreadSettings(ctx, threadstore.ThreadSettings{ThreadID: string(id), EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, PermissionType: "approval_required"}); err != nil {
			t.Fatal(err)
		}
		if id != "root" {
			probe.snapshot.Targets = append(probe.snapshot.Targets, flruntime.ThreadExecutionTarget{ThreadID: id, TurnID: "t", RunID: "r"})
		}
	}
	s := &Service{threadsDB: settings, automation: store, floretEffects: newFloretEffectAdapter(), threadRuntime: probe}
	before, err := s.flowerStopScope(ctx, meta, "root")
	if err != nil || before.Snapshot == nil || len(before.Snapshot.Targets) != 2 {
		t.Fatalf("before binding: %+v %v", before, err)
	}
	if err := store.BindThread(ctx, owner, w.ID, run.ID, "attempt", "workflow-leaf"); err != nil {
		t.Fatal(err)
	}
	after, err := s.flowerStopScope(ctx, meta, "root")
	if err != nil || after.Snapshot != nil {
		t.Fatalf("mixed inventory leaked: %+v %v", after, err)
	}
	if _, err := s.StopThread(ctx, meta, "root", StopThreadRequest{Subtree: before.Snapshot, ClientRequestID: "click"}); !errors.Is(err, automation.ErrUnauthorized) {
		t.Fatalf("old click: %v", err)
	}
	if len(probe.stops) != 0 || len(probe.inputs) != 0 {
		t.Fatal("denied tree reached a mutation")
	}
}

func TestRoutedStopKeepsPartialPrefixAndRechecksAuthority(t *testing.T) {
	meta, store := testSendTurnMeta(), newAuthorityContinuityStore(t)
	for _, id := range []string{"root", "first", "second"} {
		if err := store.CreateThreadSettings(t.Context(), threadstore.ThreadSettings{ThreadID: id, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, PermissionType: "approval_required"}); err != nil {
			t.Fatal(err)
		}
	}
	first := flruntime.ThreadExecutionTarget{ThreadID: "first", TurnID: "t1", RunID: "r1"}
	second := flruntime.ThreadExecutionTarget{ThreadID: "second", TurnID: "t2", RunID: "r2"}
	snapshot := flruntime.StopSubtreeInput{ThreadID: "root", Targets: []flruntime.ThreadExecutionTarget{first, second}, RequestKey: "frozen"}
	p := &subtreeStopProbe{snapshot: snapshot, result: flruntime.StopSubtreeResult{Admitted: []flruntime.ThreadExecutionTarget{first}}, err: errors.New("second stop unavailable")}
	s := &Service{threadsDB: store, floretEffects: newFloretEffectAdapter(), threadRuntime: p}
	router := sessionrpc.NewRouter()
	peer := newTestRPCPeer(router)
	s.RegisterRPC(router, meta, peer)
	raw, err := json.Marshal(aiStopThreadReq{ThreadID: "root", StopThreadRequest: StopThreadRequest{Subtree: &snapshot, ClientRequestID: "same-click"}})
	if err != nil {
		t.Fatal(err)
	}
	call := func(ok bool, status string) {
		t.Helper()
		var out StopThreadResponse
		if err := peer.Call(t.Context(), TypeID_AI_STOP_THREAD, json.RawMessage(raw), &out); err != nil || out.OK != ok || out.Status != status || !reflect.DeepEqual(out.Result, &p.result) {
			t.Fatalf("RPC: %+v %v", out, err)
		}
	}
	call(false, "partial")
	meta.CanExecute = false
	if _, e, err := callTestRPC(t.Context(), peer, TypeID_AI_STOP_THREAD, raw); err != nil || e == nil || e.Code != 403 {
		t.Fatalf("permission after first click: %+v %v", e, err)
	}
	meta.CanExecute = true
	p.result = flruntime.StopSubtreeResult{AlreadyEnded: []flruntime.ThreadExecutionTarget{first}, Suppressed: []flruntime.ThreadExecutionTarget{second}}
	p.err = nil
	call(true, "suppressed")
	if !reflect.DeepEqual(p.stops, []flruntime.StopSubtreeInput{snapshot, snapshot}) || len(p.inputs) != 0 {
		t.Fatalf("changed mutation scope: %+v", p.stops)
	}
}
