package ai

import (
	"context"
	"errors"
	"testing"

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
