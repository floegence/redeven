package ai

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
)

// Only the acceptance boundary runs. The Agent factory never gets a chance
// to associate this request with its new turn.
type resumeAdmissionOnly struct {
	flruntime.ThreadService
	cancel       context.CancelFunc
	omitIdentity bool
}

func (r resumeAdmissionOnly) Summary(context.Context, identity.ThreadID) (flruntime.ThreadSummary, error) {
	return flruntime.ThreadSummary{TurnID: "admitted", RunID: "new-run"}, nil
}

func (r resumeAdmissionOnly) Resume(_ context.Context, in flruntime.ResumeThreadInput) (flruntime.ThreadCommandAck, error) {
	r.cancel()
	if r.omitIdentity {
		return flruntime.ThreadCommandAck{ThreadID: in.ThreadID, RequestKey: in.RequestKey()}, nil
	}
	return flruntime.ThreadCommandAck{ThreadID: in.ThreadID, TurnID: "admitted", RunID: "new-run", RequestKey: in.RequestKey()}, nil
}

func TestResumeBindsAdmissionWithoutAgentDespiteClientCancellation(t *testing.T) {
	ctx := t.Context()
	meta := testSendTurnMeta()
	svc := newSendTurnTestService(t)
	thread, err := svc.CreateThread(ctx, meta, "resume", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	id := thread.ThreadID
	target := ResumeThreadRequest{TurnID: "stopped", RunID: "old-run"}
	k := (flruntime.ResumeThreadInput{ThreadID: identity.ThreadID(id), ExpectedTurnID: target.TurnID, ExpectedRunID: target.RunID}).RequestKey()
	a, err := executionAuthorityFromMeta(meta, id, "send", target.TurnID.String(), "full_access")
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.threadsDB.PutExecutionAuthority(ctx, a); err != nil {
		t.Fatal(err)
	}
	a.RequestKey, a.TurnID, a.ExecutionConfigJSON = string(k), "", "{\"Model\":\"chosen\"}"
	if err := svc.threadsDB.PutExecutionAuthority(ctx, a); err != nil {
		t.Fatal(err)
	}
	clientCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	s := &Service{threadsDB: svc.threadsDB, floretEffects: newFloretEffectAdapter(), threadRuntime: resumeAdmissionOnly{ThreadService: svc.threadRuntime, cancel: cancel}}
	if _, err := s.ResumeThread(clientCtx, meta, id, target); err != nil {
		t.Fatal(err)
	}
	got, err := s.threadsDB.GetExecutionAuthority(ctx, string(k))
	if err != nil || got == nil || got.TurnID != "admitted" || got.ExecutionConfigJSON != a.ExecutionConfigJSON {
		t.Fatal("unbound admission or changed model")
	}
	// A matching request key alone cannot acknowledge a repeated command,
	// even when the original turn is already bound.
	s.threadRuntime = resumeAdmissionOnly{ThreadService: svc.threadRuntime, cancel: cancel, omitIdentity: true}
	if _, err := s.ResumeThread(ctx, meta, id, target); !errors.Is(err, ErrRunChanged) {
		t.Fatalf("accepted an incomplete acknowledgment: %v", err)
	}
	if after, err := svc.threadsDB.GetExecutionAuthority(ctx, string(k)); err != nil || after == nil || *after != *got {
		t.Fatal("incomplete acknowledgment changed the original receipt")
	}
}

func TestRetryAvailabilityInLiveUpdatePreservesFalse(t *testing.T) {
	for _, allowed := range []bool{false, true} {
		env := FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, ThreadID: "thread", Update: &flruntime.ThreadUpdate{ThreadID: "thread", TurnID: "turn", RunID: "run", ViewVersion: 2, BaseVersion: 1}, canRetry: &allowed}
		raw, err := marshalFlowerLiveEnvelopeAt(env, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		var wire struct {
			Update struct {
				Facts struct {
					CanRetry *bool `json:"can_retry"`
				}
			}
		}
		if err := json.Unmarshal(raw, &wire); err != nil || wire.Update.Facts.CanRetry == nil || *wire.Update.Facts.CanRetry != allowed {
			t.Fatalf("live retry availability: %s", raw)
		}
	}
}

// A lookup identifies the exact command, never a nearby staged receipt.
type historicalResumeReader struct {
	flruntime.ThreadService
	target flruntime.ThreadExecutionTarget
	key    flruntime.RequestKey
}

func (r *historicalResumeReader) ReadTurnRequest(_ context.Context, scope threadquery.Scope, target flruntime.ThreadExecutionTarget) (flruntime.RequestKey, error) {
	if target != r.target || len(scope.ThreadIDs) != 1 || scope.ThreadIDs[0] != target.ThreadID || scope.Authority == "" {
		return "", threadquery.ErrRecordUnavailable
	}
	return r.key, nil
}

func TestRetryAuthorityRejectsUnprovenHistoricalResume(t *testing.T) {
	ctx := t.Context()
	meta := testSendTurnMeta()
	svc := newSendTurnTestService(t)
	thread, err := svc.CreateThread(ctx, meta, "Historical resume", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	target := flruntime.ThreadExecutionTarget{ThreadID: identity.ThreadID(thread.ThreadID), TurnID: "failed", RunID: "original"}
	reader := &historicalResumeReader{ThreadService: svc.threadRuntime, target: target}
	s := &Service{threadsDB: svc.threadsDB, threadRuntime: reader}
	failed := flruntime.TurnOutcomeFailed
	facts := flruntime.ThreadRuntimeFacts{Activity: flruntime.ThreadActivityIdle, LastOutcome: &failed, TurnKind: flruntime.TurnKindResume}
	check := func(want bool) {
		t.Helper()
		got := s.flowerCanRetry(ctx, meta, target, facts)
		if got == nil || *got != want {
			t.Fatalf("expected retry availability %t", want)
		}
	}
	a, err := executionAuthorityFromMeta(meta, thread.ThreadID, "request", "", "full_access")
	if err != nil {
		t.Fatal(err)
	}
	a.ExecutionConfigJSON = `{"Model":"synthetic"}`
	if err := s.threadsDB.PutExecutionAuthority(ctx, a); err != nil {
		t.Fatal(err)
	}
	reader.key = "absent"
	check(false)
	reader.key = "request"
	check(true)
	target.RunID = "stale"
	check(false)
	target = reader.target
	facts.Failure = &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEffectOutcomeUnknown}
	check(false)
	facts.Failure = nil
	facts.TurnKind = ""
	check(false)
	facts.TurnKind = flruntime.TurnKindResume
	if err := s.threadsDB.BindExecutionTurn(ctx, a, "other"); err != nil {
		t.Fatal(err)
	}
	check(false)
}
