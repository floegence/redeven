package ai

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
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
