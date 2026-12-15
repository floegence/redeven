package ai

import (
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/threadstore"
	aitools "github.com/floegence/redeven/internal/ai/tools"
)

func TestFlowerCurrentEnvelopesUseThePublicProjection(t *testing.T) {
	current := flruntime.ThreadView{
		ThreadID: "thread-public-envelope", TurnID: "turn-public-envelope", RunID: "run-public-envelope", ViewVersion: 17,
		Failure: &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEngineContract, Message: "private-provider-failure"},
		Items: []flruntime.ThreadItem{{
			ID: "user-public-envelope", TurnID: "turn-public-envelope", RunID: "run-public-envelope", Kind: flruntime.ThreadItemUser,
			References: []flruntime.MessageReference{{Kind: flruntime.MessageReferenceFile, Label: "file.go", Text: "private-file-content", ResourceRef: "private-file-authority"}},
		}},
		Queue: []flruntime.QueuedInput{{
			ID: "queue-public-envelope", RequestKey: "request-public-envelope",
			SupplementalContext: []flruntime.TurnSupplementalContextItem{{Text: "private-queued-secret", Sensitive: true}},
		}},
		Interactions: []flruntime.ThreadInteraction{{
			ID: "input-public-envelope", TurnID: "turn-public-envelope", RunID: "run-public-envelope", Kind: flruntime.ThreadInteractionInput,
			Resolution: &flruntime.InteractionResolution{Redacted: true, Input: map[string]string{"password": "private-input-secret"}},
		}},
	}
	expected, err := flowerCurrentJSON(current)
	if err != nil {
		t.Fatal(err)
	}
	for name, value := range map[string]any{
		"thread detail":   FlowerThreadDetail{Thread: ThreadView{ThreadID: current.ThreadID.String()}, Current: current},
		"subagent detail": FlowerSubagentDetailResponse{Summary: FlowerSubagentSummary{ThreadID: current.ThreadID.String()}, Current: current},
		"send":            SendUserTurnResponse{Kind: "queued", QueueID: "queue-public-envelope", Current: current},
		"input":           SubmitRequestUserInputResponseResponse{Kind: "start", Current: current},
		"approval":        SubmitFlowerApprovalResponse{OK: true, Current: current},
		"rpc send":        aiSendUserTurnResp{Kind: "queued", Current: current},
		"rpc input":       aiSubmitRequestUserInputResponseResp{Kind: "start", Current: current},
		"live":            FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, Current: &current},
		"live subagent":   FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, SubagentCurrent: &current},
		"live both":       FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, Current: &current, SubagentCurrent: &current},
	} {
		t.Run(name, func(t *testing.T) {
			encoded, err := json.Marshal(value)
			if err != nil {
				t.Fatal(err)
			}
			var root map[string]json.RawMessage
			if err := json.Unmarshal(encoded, &root); err != nil {
				t.Fatal(err)
			}
			for _, field := range []string{"current", "subagent_current"} {
				if projected, exists := root[field]; exists && string(projected) != string(expected) {
					t.Fatalf("%s differs from the public projection: %s", field, projected)
				}
			}
			if len(root["current"]) == 0 && len(root["subagent_current"]) == 0 {
				t.Fatalf("current projection is missing: %s", encoded)
			}
			for _, secret := range []string{"private-provider-failure", "private-file-content", "private-file-authority", "private-queued-secret", "private-input-secret"} {
				if strings.Contains(string(encoded), secret) {
					t.Fatalf("private value %q crossed the envelope boundary", secret)
				}
			}
		})
	}
	if current.Queue[0].SupplementalContext[0].Text != "private-queued-secret" || current.Interactions[0].Resolution.Input["password"] != "private-input-secret" {
		t.Fatal("public projection mutated the original runtime view")
	}
}

type unavailableInputWindow struct {
	flruntime.ThreadService
	reads int
}

func (source *unavailableInputWindow) SubscribeWindowUpdates(context.Context, threadquery.Scope) (*flruntime.ThreadUpdateSubscription, error) {
	source.reads++
	return nil, flruntime.ErrThreadUpdateInvalidated
}

func TestAcceptedInputReceiptWithoutPresentation(t *testing.T) {
	service := newSendTurnTestServiceWithActivation(t, true)
	meta := testSendTurnMeta()
	thread, err := service.CreateThread(t.Context(), meta, "Receipt", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	source := &unavailableInputWindow{ThreadService: service.threadRuntime}
	service.threadRuntime = source
	receipt := service.presentInputReceipt(t.Context(), meta, SubmitRequestUserInputResponseResponse{
		Kind: "accepted", ConsumedWaitingPromptID: "answer", Current: flruntime.ThreadView{ThreadID: identity.ThreadID(thread.ThreadID), ViewVersion: 12},
	})
	encoded, err := json.Marshal(receipt)
	if err != nil || source.reads != 1 || string(encoded) != `{"kind":"accepted","consumed_waiting_prompt_id":"answer"}` {
		t.Fatalf("accepted input depended on a presentation: %s %v, reads=%d", encoded, err, source.reads)
	}
}

func TestFlowerCurrentPreservesCanonicalParentEventTurnOwnership(t *testing.T) {
	current := flruntime.ThreadView{ThreadID: "fork", ParentEvents: &flruntime.ParentEventPage{
		ThreadID: "fork", FirstEventID: "event", LastEventID: "event",
		Events: []flruntime.ParentEvent{{ID: "event", ParentThreadID: "original", ParentTurnID: "original-turn", SourceThreadID: "child", SourceTurnID: "child-turn", SourceRunID: "child-run", SourceEntryID: "source-entry", Kind: flruntime.ParentEventCompleted}},
	}}
	encoded, err := flowerCurrentJSON(current)
	if err != nil {
		t.Fatal(err)
	}
	var wire struct {
		ParentEvents flruntime.ParentEventPage `json:"parent_events"`
	}
	if err := json.Unmarshal(encoded, &wire); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(wire.ParentEvents, *current.ParentEvents) {
		t.Fatalf("canonical ownership changed: %s", encoded)
	}
}

func TestFlowerCurrentEnvelopesPreserveExactIntegerFields(t *testing.T) {
	const revision = 9_007_199_254_740_993
	current := flruntime.ThreadView{ThreadID: "thread-exact-revision", ViewVersion: revision}
	for name, value := range map[string]any{
		"detail": FlowerThreadDetail{Thread: ThreadView{ThreadID: current.ThreadID.String(), SettingsRevision: revision}, Current: current},
		"live": FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, Current: &current,
			ComputerFrame: &FlowerComputerFrame{ViewerRevision: revision}},
	} {
		t.Run(name, func(t *testing.T) {
			encoded, err := json.Marshal(value)
			if err != nil {
				t.Fatal(err)
			}
			var root struct {
				Current struct {
					ViewVersion uint64 `json:"view_version"`
				} `json:"current"`
				Thread struct {
					SettingsRevision int64 `json:"settings_revision"`
				} `json:"thread"`
				ComputerFrame struct {
					ViewerRevision uint64 `json:"viewer_revision"`
				} `json:"computer_frame"`
			}
			if err := json.Unmarshal(encoded, &root); err != nil {
				t.Fatal(err)
			}
			if root.Current.ViewVersion != revision || name == "detail" && root.Thread.SettingsRevision != revision || name == "live" && root.ComputerFrame.ViewerRevision != revision {
				t.Fatalf("integer revision changed during projection: %s", encoded)
			}
		})
	}
}

func TestFlowerLiveEnvelopeOmitsAbsentCurrentViews(t *testing.T) {
	encoded, err := json.Marshal(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamReady, ObserverID: "observer-public-envelope"})
	if err != nil {
		t.Fatal(err)
	}
	var root map[string]json.RawMessage
	if err := json.Unmarshal(encoded, &root); err != nil {
		t.Fatal(err)
	}
	if _, exists := root["current"]; exists {
		t.Fatalf("absent current was serialized: %s", encoded)
	}
	if _, exists := root["subagent_current"]; exists {
		t.Fatalf("absent subagent current was serialized: %s", encoded)
	}
	if string(root["observer_id"]) != `"observer-public-envelope"` {
		t.Fatalf("envelope metadata changed: %s", encoded)
	}
}

func mustProjectRuntimeThread(t *testing.T, settings threadstore.ThreadSettings, current flruntime.ThreadView, summary flruntime.ThreadSummary) ThreadView {
	t.Helper()
	if settings.PermissionType == "" {
		settings.PermissionType = "approval_required"
	}
	if settings.WorkingDir == "" {
		settings.WorkingDir = "/workspace"
	}
	view, err := (&Service{stateDir: t.TempDir()}).threadViewFromRuntimeCurrent(context.Background(), &settings, current, &summary)
	if err != nil {
		t.Fatal(err)
	}
	return view
}

func TestStopThreadResponseIsAcknowledgementOnly(t *testing.T) {
	typeOfResponse := reflect.TypeOf(StopThreadResponse{})
	want := map[string]string{"OK": "ok", "Status": "status,omitempty", "Result": "result,omitempty"}
	if typeOfResponse.NumField() != len(want) {
		t.Fatalf("unexpected Stop receipt fields: %v", typeOfResponse)
	}
	for name, tag := range want {
		field, ok := typeOfResponse.FieldByName(name)
		if !ok || field.Tag.Get("json") != tag {
			t.Fatalf("unexpected Stop receipt field: %s", name)
		}
	}
	encoded, err := json.Marshal(StopThreadResponse{OK: true})
	if err != nil {
		t.Fatal(err)
	}
	if string(encoded) != `{"ok":true}` {
		t.Fatalf("stop response=%s, want acknowledgement only", encoded)
	}
}

func TestFlowerCurrentJSONProjectsUnknownEffectFailureWithoutExposingRawError(t *testing.T) {
	rawError := "Tool side effects could not be confirmed. The turn was stopped to avoid duplicate execution."
	outcome := flruntime.TurnOutcomeFailed
	encoded, err := flowerCurrentJSON(flruntime.ThreadView{
		ThreadID:    identity.ThreadID("thread-authority-failure"),
		LastOutcome: &outcome,
		Failure:     &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEffectOutcomeUnknown, Message: rawError},
	})
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(encoded, &got); err != nil {
		t.Fatal(err)
	}
	if got["run_error_code"] != runErrorCodeFloretEffectOutcomeUnknown {
		t.Fatalf("run_error_code=%#v", got["run_error_code"])
	}
	message, _ := got["error"].(string)
	if message == "" || strings.Contains(strings.ToLower(message), "tool side effects") {
		t.Fatalf("projected error=%q exposed raw authority failure", message)
	}
}

func TestFlowerCurrentJSONConsumesTypedFailureWithoutExposingFloretPayload(t *testing.T) {
	rawError := "provider attempt superseded with pending canonical tool batch"
	outcome := flruntime.TurnOutcomeFailed
	encoded, err := flowerCurrentJSON(flruntime.ThreadView{
		ThreadID:    identity.ThreadID("thread-typed-engine-failure"),
		LastOutcome: &outcome,
		Failure: &flruntime.ThreadTurnFailure{
			Code:    flruntime.ThreadTurnFailureEngineContract,
			Message: rawError,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(encoded, &got); err != nil {
		t.Fatal(err)
	}
	if got["run_error_code"] != runErrorCodeFloretEngineFailed {
		t.Fatalf("run_error_code=%#v", got["run_error_code"])
	}
	if _, exists := got["failure"]; exists {
		t.Fatalf("typed Floret failure crossed the Flower UI boundary: %#v", got["failure"])
	}
	message, _ := got["error"].(string)
	if message == "" || strings.Contains(strings.ToLower(message), "pending canonical tool batch") {
		t.Fatalf("projected error=%q exposed raw engine failure", message)
	}
}

func TestFlowerSubagentCurrentUsesTheCanonicalCurrentProjection(t *testing.T) {
	rawError := "private child provider state"
	outcome := flruntime.TurnOutcomeFailed
	current := flruntime.ThreadView{
		ThreadID: identity.ThreadID("child-projection"), ViewVersion: 7, LastOutcome: &outcome,
		Failure: &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEngineContract, Message: rawError},
	}
	for name, value := range map[string]any{
		"detail": FlowerSubagentDetailResponse{
			Summary: FlowerSubagentSummary{ParentThreadID: "parent-projection", ThreadID: "child-projection", TaskName: "Inspect projection"},
			Current: current,
		},
		"live": FlowerLiveStreamEnvelope{
			SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch,
			ThreadID: "parent-projection", SubagentCurrent: &current,
		},
	} {
		encoded, err := json.Marshal(value)
		if err != nil {
			t.Fatalf("%s marshal: %v", name, err)
		}
		if strings.Contains(string(encoded), rawError) || strings.Contains(string(encoded), `"failure"`) {
			t.Fatalf("%s exposed private current payload: %s", name, encoded)
		}
		if !strings.Contains(string(encoded), `"run_error_code":"floret_engine_failed"`) {
			t.Fatalf("%s omitted projected failure code: %s", name, encoded)
		}
	}
}

func TestTypedFailureProjectionIsConsistentAcrossCurrentAndSummaryPaths(t *testing.T) {
	outcome := flruntime.TurnOutcomeFailed
	failure := &flruntime.ThreadTurnFailure{
		Code:    flruntime.ThreadTurnFailureEffectOutcomeUnknown,
		Message: "private effect dispatch state",
	}
	current := flruntime.ThreadView{
		ThreadID: identity.ThreadID("thread-typed-summary"), LastOutcome: &outcome, Failure: failure,
	}
	status, currentCode, currentMessage := threadViewRunState(current)
	if status != string(RunStateFailed) || currentCode != runErrorCodeFloretEffectOutcomeUnknown {
		t.Fatalf("current state=(%q, %q, %q)", status, currentCode, currentMessage)
	}
	view := ThreadView{ThreadID: "thread-typed-summary"}
	applyFlowerThreadRuntimeProjection(&view, flowerThreadRuntimeProjectionFromCurrent(current))
	if view.RunStatus != status || view.RunErrorCode != currentCode || view.RunError != currentMessage {
		t.Fatalf("summary projection=%#v, want status=%q code=%q message=%q", view, status, currentCode, currentMessage)
	}
	direct := mustProjectRuntimeThread(t, threadstore.ThreadSettings{ThreadID: "thread-typed-summary"}, current, flruntime.ThreadSummary{})
	if direct.RunStatus != status || direct.RunErrorCode != currentCode || direct.RunError != currentMessage {
		t.Fatalf("direct projection=%#v, want status=%q code=%q message=%q", direct, status, currentCode, currentMessage)
	}
	if strings.Contains(strings.ToLower(currentMessage), "dispatch state") {
		t.Fatalf("current message=%q exposed internal effect state", currentMessage)
	}
}

func TestFlowerCurrentPublishesParsedPatchNameBeforeArgumentsComplete(t *testing.T) {
	parse := flowerArgumentPreviewFactory("file_apply_patch")()
	preview, err := parse(`{"input":"*** Begin Patch\n*** Update File: /workspace/private/report.md\n@@\n`+strings.Repeat(`+line\n`, 22), false)
	if err != nil {
		t.Fatal(err)
	}
	current := flruntime.ThreadView{ThreadID: "thread-preview", TurnID: "turn-preview", RunID: "run-preview", Activity: flruntime.ThreadActivityActive,
		RunProgress:      &flruntime.ThreadRunProgress{Phase: flruntime.ThreadRunPhaseStreaming, Request: &flruntime.ProviderRequestProgress{LogicalRequestID: "request", AttemptID: "attempt", AttemptEpoch: 1, StartedAt: time.Now()}},
		ToolCallPreviews: []flruntime.ThreadToolCallPreview{{ThreadID: "thread-preview", TurnID: "turn-preview", RunID: "run-preview", LogicalRequestID: "request", AttemptID: "attempt", AttemptEpoch: 1, CallID: "patch", Name: "file_apply_patch", Preview: preview}},
	}
	encoded, err := flowerCurrentJSON(current)
	if err != nil {
		t.Fatal(err)
	}
	var public flruntime.ThreadView
	if err := json.Unmarshal(encoded, &public); err != nil {
		t.Fatal(err)
	}
	if len(public.ToolCallPreviews) != 1 || public.ToolCallPreviews[0].ArgumentsComplete || len(public.Items) != 0 || strings.Contains(string(encoded), "/workspace/private") {
		t.Fatalf("partial patch preview lost or admitted: %s", encoded)
	}
	observed := public.ToolCallPreviews[0].Preview
	if observed.DisplayName != "report.md" || observed.Additions == nil || *observed.Additions != 22 || observed.Deletions == nil || *observed.Deletions != 0 {
		t.Fatalf("unexpected public patch preview: %+v", observed)
	}
}

func TestFlowerCurrentAndSummaryPreserveExactRunIdentityAndProgress(t *testing.T) {
	started := time.Now().Add(-5 * time.Second)
	first := started.Add(time.Second)
	zero := 0
	current := flruntime.ThreadView{
		ThreadID: identity.ThreadID("thread-progress"),
		TurnID:   identity.TurnID("turn-progress"),
		RunID:    identity.RunID("run-progress"),
		Activity: flruntime.ThreadActivityActive,
		RunProgress: &flruntime.ThreadRunProgress{Phase: flruntime.ThreadRunPhaseStreaming, Request: &flruntime.ProviderRequestProgress{
			LogicalRequestID: "request", AttemptID: "attempt", AttemptEpoch: 1, StartedAt: started, FirstOutputAt: &first, LastProgressAt: &first, EstimatedOutputTokens: 128,
		}},
		ToolCallPreviews: []flruntime.ThreadToolCallPreview{{ThreadID: "thread-progress", TurnID: "turn-progress", RunID: "run-progress", LogicalRequestID: "request", AttemptID: "attempt", AttemptEpoch: 1,
			CallID: "call", Name: "file_write", Preview: &fltools.ArgumentPreview{DisplayName: "safe.txt", Additions: &zero}}},
	}

	encoded, err := flowerCurrentJSON(current)
	if err != nil {
		t.Fatal(err)
	}
	var payload map[string]any
	if err := json.Unmarshal(encoded, &payload); err != nil {
		t.Fatal(err)
	}
	if payload["turn_id"] != "turn-progress" || payload["run_id"] != "run-progress" {
		t.Fatalf("current identity=%#v", payload)
	}
	progress, _ := payload["run_progress"].(map[string]any)
	if progress["phase"] != "streaming" {
		t.Fatalf("current run progress=%#v", progress)
	}
	request := progress["request"].(map[string]any)
	if request["last_progress_at"] != first.Format(time.RFC3339Nano) || request["estimated_output_tokens"] != float64(128) || payload["sampled_at_ms"].(float64) < float64(first.UnixMilli()) {
		t.Fatalf("request progress or sample lost: %#v", payload)
	}
	preview := payload["tool_call_previews"].([]any)[0].(map[string]any)["preview"].(map[string]any)
	if preview["additions"] != float64(0) || preview["deletions"] != nil {
		t.Fatalf("unknown and zero counts conflated: %#v", preview)
	}
	bad := current
	bad.ToolCallPreviews = append([]flruntime.ThreadToolCallPreview(nil), current.ToolCallPreviews...)
	bad.ToolCallPreviews[0].AttemptID = "old-attempt"
	if _, err := flowerCurrentJSON(bad); err == nil {
		t.Fatal("accepted a stale preview attempt")
	}

	view := ThreadView{ThreadID: "thread-progress"}
	applyFlowerThreadRuntimeProjection(&view, flowerThreadRuntimeProjectionFromCurrent(current))
	if view.ActiveRunID != "run-progress" {
		t.Fatalf("active run id=%q, want exact RunID", view.ActiveRunID)
	}
	if view.RunProgress == nil || view.RunProgress.RunID != "run-progress" || view.RunProgress.TurnID != "turn-progress" || view.RunProgress.Phase != flruntime.ThreadRunPhaseStreaming {
		t.Fatalf("summary run progress=%#v", view.RunProgress)
	}
	if view.RunProgress.Request == nil || view.RunProgress.Request.EstimatedOutputTokens != 128 || view.RunProgress.SampledAtMS < first.UnixMilli() {
		t.Fatalf("summary lost request progress: %#v", view.RunProgress)
	}

	projected := mustProjectRuntimeThread(t, threadstore.ThreadSettings{ThreadID: "thread-progress"}, current, flruntime.ThreadSummary{})
	if projected.ActiveRunID != "run-progress" || projected.RunProgress == nil || projected.RunProgress.TurnID != "turn-progress" {
		t.Fatalf("runtime current projection=%#v", projected)
	}
}

func TestFlowerRuntimeSummaryProjectionSeparatesSettingsAndActivityRevisions(t *testing.T) {
	const threadID = "thread-settings-activity-revisions"
	const settingsRevision = int64(9_999_999_999)
	activityUpdatedAt := time.UnixMilli(2_000)
	lastItemAt := time.UnixMilli(2_100)
	current := flruntime.ThreadView{
		ThreadID: identity.ThreadID(threadID),
		Items: []flruntime.ThreadItem{{
			ID: "assistant-current", TurnID: "turn-current", RunID: "run-current", Ordinal: 1,
			Kind: flruntime.ThreadItemAssistant, Text: "runtime text", CreatedAt: time.UnixMilli(2_050),
		}},
	}
	summary := flruntime.ThreadSummary{
		ID: identity.ThreadID(threadID), Title: "Canonical title", TitleStatus: flruntime.ThreadTitleStatusReady,
		CreatedAt: time.UnixMilli(1_000), UpdatedAt: activityUpdatedAt,
		LastItemAt: lastItemAt, LastItemPreview: "canonical preview",
	}
	projected := mustProjectRuntimeThread(t, threadstore.ThreadSettings{
		ThreadID: threadID, ModelID: "openai/gpt-5.2", PermissionType: "approval_required", WorkingDir: "/workspace",
		SettingsCreatedAtUnixMs: 900, SettingsUpdatedAtUnixMs: settingsRevision,
	}, current, summary)

	if projected.SettingsRevision != settingsRevision {
		t.Fatalf("settings revision=%d, want %d", projected.SettingsRevision, settingsRevision)
	}
	if projected.CreatedAtUnixMs != 1_000 || projected.UpdatedAtUnixMs != activityUpdatedAt.UnixMilli() {
		t.Fatalf("activity timestamps=(%d,%d), want (1000,%d)", projected.CreatedAtUnixMs, projected.UpdatedAtUnixMs, activityUpdatedAt.UnixMilli())
	}
	if projected.RunUpdatedAtUnixMs != activityUpdatedAt.UnixMilli() {
		t.Fatalf("run updated timestamp=%d, want %d", projected.RunUpdatedAtUnixMs, activityUpdatedAt.UnixMilli())
	}
	if projected.LastMessageAtUnixMs != lastItemAt.UnixMilli() || projected.LastMessagePreview != "canonical preview" {
		t.Fatalf("last message=(%d,%q), want (%d,%q)", projected.LastMessageAtUnixMs, projected.LastMessagePreview, lastItemAt.UnixMilli(), "canonical preview")
	}
	if projected.FlowerActivity.ActivityRevision != lastItemAt.UnixMilli() {
		t.Fatalf("activity revision=%d, want %d", projected.FlowerActivity.ActivityRevision, lastItemAt.UnixMilli())
	}
	if projected.UpdatedAtUnixMs == projected.SettingsRevision {
		t.Fatalf("settings revision leaked into activity timestamp: %#v", projected)
	}
}

func TestFlowerSummaryAndCurrentProjectionsStayIdenticalAcrossLifecycleStates(t *testing.T) {
	const threadID = "thread-projection-parity"
	createdAt := time.UnixMilli(1_000)
	updatedAt := time.UnixMilli(2_000)
	lastItemAt := time.UnixMilli(2_100)
	settings := threadstore.ThreadSettings{
		ThreadID: threadID, ModelID: "openai/gpt-5.2", PermissionType: "approval_required", WorkingDir: "/workspace",
		SettingsCreatedAtUnixMs: 900, SettingsUpdatedAtUnixMs: 7_000,
	}

	completed := flruntime.TurnOutcomeCompleted
	failed := flruntime.TurnOutcomeFailed
	cancelled := flruntime.TurnOutcomeCancelled
	interrupted := flruntime.TurnOutcomeInterrupted
	cases := []struct {
		name       string
		activity   flruntime.ThreadActivity
		attention  flruntime.AttentionSummary
		outcome    *flruntime.TurnOutcome
		failure    *flruntime.ThreadTurnFailure
		queueCount int
		runID      identity.RunID
		turnID     identity.TurnID
		progress   *flruntime.ThreadRunProgress
	}{
		{name: "idle"},
		{name: "running", activity: flruntime.ThreadActivityActive, runID: "run-running", turnID: "turn-running", progress: &flruntime.ThreadRunProgress{Phase: flruntime.ThreadRunPhaseStreaming}},
		{name: "waiting approval", activity: flruntime.ThreadActivityActive, attention: flruntime.AttentionSummary{ApprovalCount: 2}, runID: "run-approval", turnID: "turn-approval", progress: &flruntime.ThreadRunProgress{Phase: flruntime.ThreadRunPhaseToolExecution}},
		{name: "waiting user", activity: flruntime.ThreadActivityActive, attention: flruntime.AttentionSummary{InputCount: 1}, runID: "run-input", turnID: "turn-input", progress: &flruntime.ThreadRunProgress{Phase: flruntime.ThreadRunPhaseFinalizing}},
		{name: "completed", outcome: &completed},
		{name: "failed", outcome: &failed, failure: &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEngineContract, Message: "private failure"}},
		{name: "canceled", outcome: &cancelled},
		{name: "interrupted", outcome: &interrupted, failure: &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEngineContract, Message: "private interruption"}},
		{name: "queued turn", activity: flruntime.ThreadActivityActive, queueCount: 2, runID: "run-queued", turnID: "turn-queued", progress: &flruntime.ThreadRunProgress{Phase: flruntime.ThreadRunPhasePreparing}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			// Both reads share a clock; the sample timestamp is observation, not lifecycle state.
			synctest.Test(t, func(t *testing.T) {
				summary := flruntime.ThreadSummary{
					ID: identity.ThreadID(threadID), Title: "Parity", TitleStatus: flruntime.ThreadTitleStatusReady,
					CreatedAt: createdAt, UpdatedAt: updatedAt, LastItemAt: lastItemAt, LastItemPreview: "latest item",
					Activity: tc.activity, Attention: tc.attention, LastOutcome: tc.outcome, Failure: tc.failure,
					QueueCount: tc.queueCount, RunID: tc.runID, TurnID: tc.turnID, RunProgress: tc.progress,
				}
				current := flruntime.ThreadView{
					ThreadID: threadID, Activity: tc.activity, Attention: tc.attention, LastOutcome: tc.outcome, Failure: tc.failure,
					RunID: tc.runID, TurnID: tc.turnID, RunProgress: tc.progress,
				}
				for index := 0; index < tc.queueCount; index++ {
					current.Queue = append(current.Queue, flruntime.QueuedInput{ID: string(rune('a' + index))})
				}

				service := &Service{stateDir: t.TempDir()}
				fromSummary, err := service.threadViewFromSummary(t.Context(), &settings, summary)
				if err != nil {
					t.Fatal(err)
				}
				fromCurrent, err := service.threadViewFromRuntimeCurrent(t.Context(), &settings, current, &summary)
				if err != nil {
					t.Fatal(err)
				}
				if !reflect.DeepEqual(fromSummary, fromCurrent) {
					t.Fatalf("summary projection=%#v, current projection=%#v", fromSummary, fromCurrent)
				}
			})
		})
	}
}

func TestFlowerRuntimeSummaryProjectionRejectsMismatchedThreadIdentity(t *testing.T) {
	settings := threadstore.ThreadSettings{ThreadID: "thread-settings", PermissionType: "approval_required", WorkingDir: "/workspace"}
	current := flruntime.ThreadView{ThreadID: identity.ThreadID("thread-current")}
	if _, err := (&Service{}).threadViewFromRuntimeCurrent(context.Background(), &settings, current, nil); err == nil {
		t.Fatal("mismatched settings and current thread identities were accepted")
	}
	settings.ThreadID = "thread-current"
	summary := flruntime.ThreadSummary{ID: identity.ThreadID("thread-summary")}
	if _, err := (&Service{}).threadViewFromRuntimeCurrent(context.Background(), &settings, current, &summary); err == nil {
		t.Fatal("mismatched summary and current thread identities were accepted")
	}
}

func TestFlowerCurrentJSONPreservesHistoricalItemAndInteractionRunIdentity(t *testing.T) {
	current := flruntime.ThreadView{
		ThreadID: identity.ThreadID("thread-multiturn"),
		Items: []flruntime.ThreadItem{
			{ID: "user-1", TurnID: "turn-1", RunID: "run-1", Ordinal: 1, Kind: flruntime.ThreadItemUser, Text: "first"},
			{ID: "assistant-2", TurnID: "turn-2", RunID: "run-2", Ordinal: 2, Kind: flruntime.ThreadItemAssistant, Text: "second"},
			{ID: "tool-3", TurnID: "turn-3", RunID: "run-3", Ordinal: 3, Kind: flruntime.ThreadItemTool},
		},
		Interactions: []flruntime.ThreadInteraction{{
			ID: "approval-2", TurnID: "turn-2", RunID: "run-2", Kind: flruntime.ThreadInteractionApproval,
		}},
	}
	encoded, err := flowerCurrentJSON(current)
	if err != nil {
		t.Fatal(err)
	}
	var payload struct {
		Items []struct {
			TurnID string `json:"turn_id"`
			RunID  string `json:"run_id"`
		} `json:"items"`
		Interactions []struct {
			TurnID string `json:"turn_id"`
			RunID  string `json:"run_id"`
		} `json:"interactions"`
	}
	if err := json.Unmarshal(encoded, &payload); err != nil {
		t.Fatal(err)
	}
	if got := []string{payload.Items[0].RunID, payload.Items[1].RunID, payload.Items[2].RunID}; !reflect.DeepEqual(got, []string{"run-1", "run-2", "run-3"}) {
		t.Fatalf("item RunIDs=%v", got)
	}
	if payload.Interactions[0].TurnID != "turn-2" || payload.Interactions[0].RunID != "run-2" {
		t.Fatalf("interaction identity=%#v", payload.Interactions[0])
	}
}

func TestFlowerCurrentJSONRejectsIncompleteRunIdentity(t *testing.T) {
	_, err := flowerCurrentJSON(flruntime.ThreadView{
		ThreadID: identity.ThreadID("thread-invalid"),
		Items:    []flruntime.ThreadItem{{ID: "user-invalid", TurnID: "turn-invalid", Kind: flruntime.ThreadItemUser}},
	})
	if err == nil || !strings.Contains(err.Error(), "exact id, turn_id, and run_id") {
		t.Fatalf("error=%v", err)
	}
}

func TestThreadListSummaryConsumesUnknownEffectFailureCode(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	created, err := svc.CreateThread(t.Context(), meta, "typed failure", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, created.ThreadID)
	if err != nil || settings == nil {
		t.Fatalf("settings=%#v err=%v", settings, err)
	}
	outcome := flruntime.TurnOutcomeFailed
	failure := &flruntime.ThreadTurnFailure{
		Code:    flruntime.ThreadTurnFailureEffectOutcomeUnknown,
		Message: "private effect attempt state",
	}
	view, err := svc.threadViewFromSummary(t.Context(), settings, flruntime.ThreadSummary{
		ID: identity.ThreadID(created.ThreadID), LastOutcome: &outcome, Failure: failure,
	})
	if err != nil {
		t.Fatal(err)
	}
	if view.RunStatus != string(RunStateFailed) || view.RunErrorCode != runErrorCodeFloretEffectOutcomeUnknown {
		t.Fatalf("summary view=%#v", view)
	}
	if strings.Contains(strings.ToLower(view.RunError), "effect attempt") {
		t.Fatalf("summary error=%q exposed internal projection failure", view.RunError)
	}
}

func TestFlowerCancellationFactIsSharedBySummaryCurrentAndPublication(t *testing.T) {
	fact := &flruntime.ThreadCancellation{ThreadID: "thread-stop", TurnID: "turn-stop", RunID: "run-stop", Source: "user_stop", Mode: flruntime.CancelModeGraceful, RequestedAt: time.Now().UTC()}
	current := flruntime.ThreadView{ThreadID: fact.ThreadID, TurnID: fact.TurnID, RunID: fact.RunID, Activity: flruntime.ThreadActivityActive}
	current.Cancellation = fact
	var summaryView, currentView ThreadView
	applyFlowerThreadRuntimeProjection(&summaryView, flowerThreadRuntimeProjectionFromSummary(flruntime.ThreadSummary{ID: fact.ThreadID, TurnID: fact.TurnID, RunID: fact.RunID, Activity: flruntime.ThreadActivityActive, Cancellation: fact}))
	applyFlowerThreadRuntimeProjection(&currentView, flowerThreadRuntimeProjectionFromCurrent(current))
	if !reflect.DeepEqual(summaryView, currentView) || summaryView.Cancellation == fact {
		t.Fatal("summary and current lost or aliased cancellation")
	}
	encoded, err := flowerCurrentJSON(current)
	if err != nil {
		t.Fatal(err)
	}
	var projected struct {
		Cancellation *flruntime.ThreadCancellation `json:"cancellation"`
	}
	if err := json.Unmarshal(encoded, &projected); err != nil || !reflect.DeepEqual(projected.Cancellation, fact) {
		t.Fatalf("current JSON lost provenance: %s, %v", encoded, err)
	}
}

func TestFailureDiagnosticMatchesCurrentAndSummary(t *testing.T) {
	for _, failure := range []*flruntime.ThreadTurnFailure{
		{Code: flruntime.ThreadTurnFailureContextBudgetInvalid, Message: "context_window_tokens=3891 reserved_output_tokens=4096 request_safe_limit=-205"},
		{Code: flruntime.ThreadTurnFailureProvider, Message: (&providerFailure{diagnostic: diagnosticFromBody(providerFailureDiagnostic{Provider: "openrouter", Status: 429}, []byte(openRouterSharedPoolFailure))}).Error()},
		{Code: flruntime.ThreadTurnFailureProvider, Message: (&providerFailure{diagnostic: providerFailureDiagnostic{Provider: "openai", Status: 500, Message: "The model is overloaded.", Shape: "standard_error"}}).Error()},
	} {
		t.Run(string(failure.Code), func(t *testing.T) {
			outcome := flruntime.TurnOutcomeFailed
			current := flruntime.ThreadView{ThreadID: identity.ThreadID("failure-diagnostic"), LastOutcome: &outcome, Failure: failure}
			raw, err := flowerCurrentJSON(current)
			if err != nil {
				t.Fatal(err)
			}
			var decoded map[string]any
			if err := json.Unmarshal(raw, &decoded); err != nil {
				t.Fatal(err)
			}
			view := ThreadView{}
			applyFlowerThreadRuntimeProjection(&view, flowerThreadRuntimeProjection{LastOutcome: &outcome, Failure: failure})
			if decoded["run_error_code"] != view.RunErrorCode || decoded["error"] != view.RunError || decoded["run_error_detail"] != view.RunErrorDetail || view.RunErrorDetail != canonicalFailureDetail(failure) {
				t.Fatalf("current=%s summary=%#v", raw, view)
			}
			applyFlowerThreadRuntimeProjection(&view, flowerThreadRuntimeProjection{Activity: flruntime.ThreadActivityActive})
			if view.RunErrorDetail != "" || view.RunError != "" {
				t.Fatal("retry retained obsolete failure")
			}
		})
	}
}

func TestFlowerCurrentPreservesCanonicalHistoricalTurnPresentation(t *testing.T) {
	completed, interrupted := flruntime.TurnOutcomeCompleted, flruntime.TurnOutcomeInterrupted
	start := time.Date(2026, 10, 11, 12, 0, 0, 0, time.UTC)
	end := start.Add(138 * time.Second)
	current := flruntime.ThreadView{ThreadID: "thread", Turns: []flruntime.ThreadTurn{
		{TurnID: "old", RunID: "old-run", StartedAt: start, EndedAt: &end, Outcome: &interrupted, HasFailure: true, ElapsedMS: 138000, WorkDurationMS: 138000, IntermediateItemIDs: []string{"old-progress"}, FinalItemIDs: []string{}},
		{TurnID: "new", RunID: "new-run", StartedAt: start, EndedAt: &end, Outcome: &completed, ElapsedMS: 138000, WaitingMS: 20000, WorkDurationMS: 118000, FinalItemIDs: []string{"final-a", "final-b"}, FinalBoundaryComplete: true},
	}}
	encoded, err := flowerCurrentJSON(current)
	if err != nil {
		t.Fatal(err)
	}
	var decoded flruntime.ThreadView
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(decoded.Turns, current.Turns) {
		t.Fatalf("turn facts lost: %+v", decoded.Turns)
	}
}

func TestFlowerHistoricalTurnErrorsUseAuthorizedPresentation(t *testing.T) {
	failure := &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureProvider, Message: (&providerFailure{diagnostic: providerFailureDiagnostic{Provider: "openai", Status: 503, Message: "The model is overloaded.", Shape: "standard_error"}}).Error()}
	input := flruntime.ThreadTurnFailureInput{ThreadID: "thread", TurnID: "old", RunID: "old-run"}
	got := projectFlowerTurnError(failure, input)
	code, message := projectFloretTurnFailure(failure, "floret_turn_failed")
	want := &flowerPublicTurnError{Code: code, Message: message, Detail: scopedFailureDetail(failure, "thread", "old", "old-run")}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("historical error differs from authorized presentation: %+v", got)
	}
	if projectFlowerTurnError(nil, input) != nil {
		t.Fatal("missing failure invented diagnostics")
	}
	raw, err := json.Marshal(got)
	if err != nil || strings.Contains(string(raw), providerFailurePrefix) {
		t.Fatalf("raw internal envelope exposed: %v", err)
	}
}

func TestFlowerUnconfirmedTerminalExitEvidence(t *testing.T) {
	input := flruntime.ThreadTurnFailureInput{ThreadID: "thread", TurnID: "turn", RunID: "run"}
	for _, variant := range []string{"success", "command_failed", "cleanup_error", "wrong_thread", "wrong_turn", "wrong_run", "wrong_process", "wrong_call", "other_tool", "inherited", "bound", "no_end", "other_failure"} {
		t.Run(variant, func(t *testing.T) {
			work := flruntime.HostWork{WorkID: "process", TurnID: input.TurnID, RunID: input.RunID, ToolName: "terminal_exec", ToolCallID: "call", State: "completed", Notice: "private-notice"}
			snapshot := terminalProcessSnapshot{ThreadID: "thread", TurnID: "turn", RunID: "run", ToolName: work.ToolName, ToolID: work.ToolCallID, ProcessID: work.WorkID, EndedAtUnixMs: 10, Status: terminalProcessStatusSuccess, Output: "private-output", Command: "private-command"}
			failure := &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEffectOutcomeUnknown}
			switch variant {
			case "command_failed", "cleanup_error":
				snapshot.Status, snapshot.ExitCode = terminalProcessStatusError, 7
				snapshot.Error = &aitools.ToolError{Code: aitools.ErrorCodeCommandFailed}
				if variant == "cleanup_error" {
					snapshot.Error.Code = "CLEANUP_FAILED"
				}
			case "wrong_thread":
				snapshot.ThreadID = "other"
			case "wrong_turn":
				work.TurnID = "other"
			case "wrong_run":
				work.RunID = "other"
			case "wrong_process":
				snapshot.ProcessID = "other"
			case "wrong_call":
				snapshot.ToolID = "other"
			case "other_tool":
				work.ToolName = "other"
			case "inherited":
				work.Inherited = true
			case "bound":
				work.State = "bound"
			case "no_end":
				snapshot.EndedAtUnixMs = 0
			case "other_failure":
				failure.Code = flruntime.ThreadTurnFailureStorage
			}
			var err error
			work.Result, err = json.Marshal(snapshot)
			if err != nil {
				t.Fatal(err)
			}
			failure.UnconfirmedEffects = &flruntime.UnconfirmedEffectEvidence{CompletedWork: []flruntime.HostWork{work}}
			result := projectFlowerTurnError(failure, input)
			var expected []flowerTerminalExit
			if variant == "success" || variant == "command_failed" {
				expected = []flowerTerminalExit{{ProcessID: "process", ExitCode: snapshot.ExitCode}}
			}
			raw, err := json.Marshal(result)
			if !reflect.DeepEqual(result.TerminalExits, expected) || err != nil || strings.Contains(string(raw), "private-") {
				t.Fatalf("unexpected error presentation: %s, %v", raw, err)
			}
		})
	}
}

func TestFlowerChildWindowRetainsComputerAuthorityOutsideMembership(t *testing.T) {
	evidence, interaction := computerEvidenceFixture()
	current := evidence
	current.Items = nil
	current.Interactions = []flruntime.ThreadInteraction{interaction}
	for _, value := range []any{
		FlowerSubagentDetailResponse{Current: current, ComputerEvidence: &FlowerComputerEvidence{ThreadView: evidence}, Window: &FlowerHistoryWindow{}},
		FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, SubagentCurrent: &current, updateEvidence: &FlowerComputerEvidence{ThreadView: evidence}},
	} {
		raw, err := json.Marshal(value)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(raw), "computer_assistance") {
			t.Fatalf("lost authorized pending control: %s", raw)
		}
		if strings.Contains(string(raw), "browser_navigate") {
			t.Fatalf("out-of-window tool body leaked: %s", raw)
		}
	}
}
