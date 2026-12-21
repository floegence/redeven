package ai

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

type authorityContinuityRuntime struct {
	flruntime.ThreadService
	create              func(context.Context, flruntime.CreateThreadInput) (flruntime.ThreadView, error)
	setTitle            func(context.Context, flruntime.SetTitleInput) (flruntime.ThreadView, error)
	list                func(context.Context, flruntime.ThreadScope) ([]flruntime.ThreadSummary, error)
	scopedSummary       func(context.Context, flruntime.ThreadScope, identity.ThreadID) (flruntime.ThreadSummary, error)
	view                func(context.Context, identity.ThreadID) (flruntime.ThreadView, error)
	steer               func(context.Context, flruntime.SteerInput) (flruntime.ThreadView, error)
	lookupSend          func(context.Context, flruntime.LookupSendInput) (flruntime.UserInput, bool, error)
	send                func(context.Context, flruntime.SendInput) (flruntime.ThreadView, error)
	importPendingInputs func(context.Context, flruntime.ImportPendingInputsInput) (flruntime.ImportResult, error)
}

func (runtime *authorityContinuityRuntime) SubscribeFacts(ctx context.Context) (*flruntime.ThreadUpdateSubscription, error) {
	return runtime.ThreadService.(flruntime.ThreadFactsSource).SubscribeFacts(ctx)
}

func (runtime *authorityContinuityRuntime) Create(ctx context.Context, input flruntime.CreateThreadInput) (flruntime.ThreadView, error) {
	return runtime.create(ctx, input)
}

func (runtime *authorityContinuityRuntime) SetTitle(ctx context.Context, input flruntime.SetTitleInput) (flruntime.ThreadView, error) {
	return runtime.setTitle(ctx, input)
}

func (runtime *authorityContinuityRuntime) List(ctx context.Context, scope flruntime.ThreadScope) ([]flruntime.ThreadSummary, error) {
	return runtime.list(ctx, scope)
}

func (runtime *authorityContinuityRuntime) ScopedSummary(ctx context.Context, scope flruntime.ThreadScope, id identity.ThreadID) (flruntime.ThreadSummary, error) {
	return runtime.scopedSummary(ctx, scope, id)
}

func (runtime *authorityContinuityRuntime) Summary(ctx context.Context, threadID identity.ThreadID) (flruntime.ThreadSummary, error) {
	if runtime.list != nil {
		summaries, err := runtime.list(ctx, flruntime.ThreadScope{})
		if err == nil {
			for _, summary := range summaries {
				if summary.ID == threadID {
					return summary, nil
				}
			}
		}
	}
	if reader, ok := runtime.ThreadService.(flruntime.ThreadSummaryReader); ok {
		return reader.Summary(ctx, threadID)
	}
	return flruntime.ThreadSummary{}, errors.New("test runtime summary is unavailable")
}

func (runtime *authorityContinuityRuntime) View(ctx context.Context, threadID identity.ThreadID) (flruntime.ThreadView, error) {
	return runtime.view(ctx, threadID)
}

func (runtime *authorityContinuityRuntime) Send(ctx context.Context, input flruntime.SendInput) (flruntime.ThreadView, error) {
	return runtime.send(ctx, input)
}

func (runtime *authorityContinuityRuntime) LookupSend(ctx context.Context, input flruntime.LookupSendInput) (flruntime.UserInput, bool, error) {
	if runtime.lookupSend != nil {
		return runtime.lookupSend(ctx, input)
	}
	if runtime.ThreadService != nil {
		return runtime.ThreadService.(flruntime.ThreadSendReader).LookupSend(ctx, input)
	}
	return flruntime.UserInput{}, false, nil
}

func (runtime *authorityContinuityRuntime) Steer(ctx context.Context, input flruntime.SteerInput) (flruntime.ThreadView, error) {
	if runtime.steer != nil {
		return runtime.steer(ctx, input)
	}
	return runtime.ThreadService.(flruntime.ThreadSteeringController).Steer(ctx, input)
}
func (runtime *authorityContinuityRuntime) SteerQueued(ctx context.Context, input flruntime.SteerQueuedInput) (flruntime.ThreadView, error) {
	return runtime.ThreadService.(flruntime.ThreadSteeringController).SteerQueued(ctx, input)
}

type retryAckRuntime struct {
	*authorityContinuityRuntime
	flruntime.ThreadCommandService
	retryAck func(context.Context, flruntime.RetryInput) (flruntime.ThreadCommandAck, error)
}

func (runtime *retryAckRuntime) RetryAck(ctx context.Context, input flruntime.RetryInput) (flruntime.ThreadCommandAck, error) {
	return runtime.retryAck(ctx, input)
}

func (runtime *authorityContinuityRuntime) ImportPendingInputs(ctx context.Context, input flruntime.ImportPendingInputsInput) (flruntime.ImportResult, error) {
	return runtime.importPendingInputs(ctx, input)
}

func newAuthorityContinuityStore(t *testing.T) *threadstore.Store {
	t.Helper()
	store, err := threadstore.Open(filepath.Join(t.TempDir(), "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	return store
}

func TestRetryThreadContinuationBindsAuthorityToEveryRetryTurn(t *testing.T) {
	ctx := t.Context()
	const threadID = "thread_retry_authority"
	meta := &session.Meta{
		EndpointID: "endpoint_retry", NamespacePublicID: "namespace_retry", ChannelID: "channel_retry",
		UserPublicID: "user_retry", UserEmail: "retry@example.com", CanRead: true, CanWrite: true, CanExecute: true,
	}
	store := newAuthorityContinuityStore(t)
	if err := store.CreateThreadSettings(ctx, threadstore.ThreadSettings{
		ThreadID: threadID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID,
		ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionReadonly),
	}); err != nil {
		t.Fatal(err)
	}
	if err := store.PutExecutionAuthority(ctx, threadstore.ExecutionAuthority{
		ExecutionConfigJSON: `{"Model":"fixture/model","Options":{"no_user_interaction":true}}`,
		RequestKey:          "source-request", ThreadID: threadID, TurnID: "turn-source",
		EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ChannelID: "disconnected-source-channel",
		PermissionType: "approval_required", UserPublicID: meta.UserPublicID, UserEmail: meta.UserEmail,
	}); err != nil {
		t.Fatal(err)
	}

	failed := flruntime.TurnOutcomeFailed
	current := flruntime.ThreadView{
		ThreadID: identity.ThreadID(threadID), TurnID: identity.TurnID("turn-source"),
		Activity: flruntime.ThreadActivityIdle, LastOutcome: &failed,
	}
	retryTurns := []identity.TurnID{"turn-retry-1", "turn-retry-2"}
	retryCount := 0
	var cancelAcceptedRetry context.CancelFunc
	runtime := &retryAckRuntime{authorityContinuityRuntime: &authorityContinuityRuntime{}}
	runtime.list = func(context.Context, flruntime.ThreadScope) ([]flruntime.ThreadSummary, error) {
		return []flruntime.ThreadSummary{{ID: current.ThreadID, TurnID: current.TurnID, Activity: current.Activity, LastOutcome: current.LastOutcome}}, nil
	}
	runtime.retryAck = func(ctx context.Context, input flruntime.RetryInput) (flruntime.ThreadCommandAck, error) {
		persisted, err := store.GetExecutionAuthority(ctx, string(input.RequestKey))
		if err != nil {
			t.Fatal(err)
		}
		if persisted == nil || persisted.TurnID != "" || persisted.UserPublicID != meta.UserPublicID || persisted.ChannelID != meta.ChannelID || persisted.PermissionType != "approval_required" {
			t.Fatalf("authority before retry=%#v, source_turn=%q", persisted, input.SourceTurnID)
		}
		// A staged retry must already identify its owner and configuration,
		// while a lookup by source turn must still resolve the original request.
		prior, err := store.GetExecutionAuthorityByTurn(ctx, threadID, input.SourceTurnID.String())
		if err != nil || prior == nil || prior.RequestKey == persisted.RequestKey || prior.ExecutionConfigJSON != persisted.ExecutionConfigJSON {
			t.Fatalf("pending retry displaced its source: %v", err)
		}
		turnID := retryTurns[retryCount]
		retryCount++
		current = flruntime.ThreadView{
			ThreadID: identity.ThreadID(threadID), TurnID: turnID,
			Activity: flruntime.ThreadActivityIdle, LastOutcome: &failed,
		}
		if cancelAcceptedRetry != nil {
			cancelAcceptedRetry()
		}
		return flruntime.ThreadCommandAck{ThreadID: current.ThreadID, TurnID: current.TurnID, RunID: identity.RunID("run-" + turnID.String()), RequestKey: input.RequestKey}, nil
	}
	svc := &Service{stateDir: t.TempDir(), threadsDB: store, threadRuntime: runtime, floretEffects: newFloretEffectAdapter()}

	for index, wantTurnID := range retryTurns {
		meta.ChannelID += "-reconnected"
		retryCtx := ctx
		if index == len(retryTurns)-1 {
			var cancelRetry context.CancelFunc
			retryCtx, cancelRetry = context.WithCancel(ctx)
			defer cancelRetry()
			cancelAcceptedRetry = cancelRetry
		}
		if _, err := svc.RetryThreadContinuation(retryCtx, meta, threadID); err != nil {
			t.Fatalf("retry %d: %v", index+1, err)
		}
		authority, err := store.GetExecutionAuthorityByTurn(ctx, threadID, wantTurnID.String())
		if err != nil {
			t.Fatal(err)
		}
		if authority == nil || authority.ExecutionConfigJSON != `{"Model":"fixture/model","Options":{"no_user_interaction":true}}` || authority.UserPublicID != meta.UserPublicID || authority.EndpointID != meta.EndpointID || authority.ChannelID != meta.ChannelID || authority.PermissionType != "approval_required" {
			t.Fatalf("retry %d turn authority=%#v", index+1, authority)
		}
	}
	original, err := store.GetExecutionAuthority(ctx, "source-request")
	if err != nil || original == nil || original.ChannelID != "disconnected-source-channel" || original.TurnID != "turn-source" {
		t.Fatalf("source authority changed: %+v %v", original, err)
	}
	foreign := *meta
	foreign.UserPublicID = "another-user"
	if _, err := svc.RetryThreadContinuation(ctx, &foreign, threadID); !errors.Is(err, ErrThreadContinuationRetryUnavailable) {
		t.Fatalf("retry changed owner: %v", err)
	}
}

func TestSubagentInputsPersistAuthorityBeforeSendAndRestoreAutonomousOptions(t *testing.T) {
	ctx := t.Context()
	const parentThreadID = "thread_parent_authority"
	const childThreadID = "thread_child_authority"
	const delegatedMessage = "\n  Review the child execution.\n\nKeep the task text verbatim.  \n"
	meta := &session.Meta{
		EndpointID: "endpoint_subagent", NamespacePublicID: "namespace_subagent", ChannelID: "channel_subagent",
		UserPublicID: "user_subagent", UserEmail: "subagent@example.com", CanRead: true, CanWrite: true, CanExecute: true,
	}
	store := newAuthorityContinuityStore(t)
	if err := store.CreateThreadSettings(ctx, threadstore.ThreadSettings{
		ThreadID: parentThreadID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID,
		ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionApprovalRequired),
	}); err != nil {
		t.Fatal(err)
	}

	now := time.Now().UTC()
	childSummary := flruntime.ThreadSummary{
		ID: identity.ThreadID(childThreadID), ParentThreadID: identity.ThreadID(parentThreadID), ParentTurnID: "turn-parent",
		TaskName: "review authority", TaskDescription: "check authority continuity",
		ForkMode: subagentContextModeMissionOnly, CreatedAt: now, UpdatedAt: now,
	}
	parentSummary := flruntime.ThreadSummary{ID: identity.ThreadID(parentThreadID), CreatedAt: now, UpdatedAt: now}
	childView := flruntime.ThreadView{ThreadID: identity.ThreadID(childThreadID), Activity: flruntime.ThreadActivityActive}
	sendKeys := make([]string, 0, 2)
	sendCount := 0
	var delegatedExecutions []flruntime.ThreadExecutionTarget
	listCount := 0
	scopedReads := 0
	viewCount := 0
	setTitleCount := 0
	var cancelAcceptedSend context.CancelFunc
	runtime := &authorityContinuityRuntime{}
	var createdHostProfileRef string
	runtime.create = func(_ context.Context, input flruntime.CreateThreadInput) (flruntime.ThreadView, error) {
		createdHostProfileRef = input.HostProfileRef
		return childView, nil
	}
	runtime.setTitle = func(context.Context, flruntime.SetTitleInput) (flruntime.ThreadView, error) {
		setTitleCount++
		return childView, nil
	}
	runtime.list = func(_ context.Context, scope flruntime.ThreadScope) ([]flruntime.ThreadSummary, error) {
		listCount++
		if scope.ParentID != nil {
			return []flruntime.ThreadSummary{childSummary}, nil
		}
		return []flruntime.ThreadSummary{parentSummary}, nil
	}
	runtime.scopedSummary = func(_ context.Context, scope flruntime.ThreadScope, id identity.ThreadID) (flruntime.ThreadSummary, error) {
		scopedReads++
		if scope.ParentID == nil || *scope.ParentID != parentSummary.ID || id != childSummary.ID {
			return flruntime.ThreadSummary{}, flruntime.ErrThreadNotFound
		}
		return childSummary, nil
	}
	runtime.view = func(_ context.Context, threadID identity.ThreadID) (flruntime.ThreadView, error) {
		viewCount++
		if threadID == identity.ThreadID(childThreadID) {
			return childView, nil
		}
		return flruntime.ThreadView{ThreadID: threadID, Activity: flruntime.ThreadActivityActive}, nil
	}
	runtime.send = func(ctx context.Context, input flruntime.SendInput) (flruntime.ThreadView, error) {
		if input.ParentExecution == nil {
			t.Fatal("parent-authored child send omitted its execution identity")
		}
		delegatedExecutions = append(delegatedExecutions, *input.ParentExecution)
		authority, err := store.GetExecutionAuthority(ctx, string(input.RequestKey))
		if err != nil {
			t.Fatal(err)
		}
		if authority == nil || authority.TurnID != "" || authority.UserPublicID != meta.UserPublicID {
			t.Fatalf("authority before child send=%#v", authority)
		}
		if sendCount == 0 && input.Input.Text != delegatedMessage {
			t.Fatalf("delegation changed parent instructions: %q", input.Input.Text)
		}
		if sendCount == 1 {
			if input.Input.Text != " \nReview the updated execution.\n" {
				t.Fatalf("send_input changed parent instructions: %q", input.Input.Text)
			}
			authority, err := store.GetExecutionAuthority(ctx, string(input.RequestKey))
			if err != nil {
				t.Fatal(err)
			}
			if authority == nil || authority.PermissionType != permissionTypeString(FlowerPermissionFullAccess) {
				t.Fatalf("send_input authority before steering=%#v", authority)
			}
		}
		sendCount++
		sendKeys = append(sendKeys, string(input.RequestKey))
		childView.TurnID = identity.TurnID("turn-child-" + string(rune('0'+sendCount)))
		childView.Items = append(childView.Items, flruntime.ThreadItem{ID: "user:" + string(input.RequestKey), TurnID: childView.TurnID, Kind: flruntime.ThreadItemUser, Text: input.Input.Text})
		if cancelAcceptedSend != nil {
			cancelAcceptedSend()
		}
		return childView, nil
	}
	runtime.steer = func(ctx context.Context, input flruntime.SteerInput) (flruntime.ThreadView, error) {
		if input.ParentExecution == nil {
			t.Fatal("parent-authored child steering omitted its execution identity")
		}
		return runtime.send(ctx, flruntime.SendInput{ParentExecution: input.ParentExecution, ThreadID: input.ThreadID, Input: input.Input, RequestKey: input.RequestKey})
	}
	effects := newFloretEffectAdapter()
	svc := &Service{stateDir: t.TempDir(), threadsDB: store, threadRuntime: runtime, floretEffects: effects}
	effects.bind(svc)
	parent := &run{
		sessionMeta: meta, threadID: parentThreadID, turnID: "turn-parent", endpointID: meta.EndpointID,
		currentModelID: "openai/gpt-5-mini", permissionType: FlowerPermissionApprovalRequired,
	}
	if err := parent.observeFloretCanonicalIdentity("run-parent", parentThreadID, "turn-parent"); err != nil {
		t.Fatal(err)
	}
	wantParentExecution := flruntime.ThreadExecutionTarget{ThreadID: identity.ThreadID(parentThreadID), TurnID: "turn-parent", RunID: "run-parent"}
	subagents := newServiceFloretSubagentRuntime(svc, parent)

	if _, err := subagents.spawn(ctx, "tool-spawn", map[string]any{
		"task_name": "review authority", "task_description": "check authority continuity", "message": delegatedMessage,
		"context_mode": subagentContextModeMissionOnly,
	}); err != nil {
		t.Fatal(err)
	}
	if createdHostProfileRef != "flower" {
		t.Fatalf("new child host profile=%q, want the shared flower host profile", createdHostProfileRef)
	}
	if len(delegatedExecutions) != 1 || delegatedExecutions[0] != wantParentExecution {
		t.Fatalf("spawn parent execution=%#v, want %#v", delegatedExecutions, wantParentExecution)
	}
	if listCount != 0 || viewCount != 0 || setTitleCount != 0 {
		t.Fatalf("spawn post-admission reads: list=%d view=%d set_title=%d, want zero", listCount, viewCount, setTitleCount)
	}
	spawnAuthority, err := store.GetExecutionAuthorityByTurn(ctx, childThreadID, "turn-child-1")
	if err != nil {
		t.Fatal(err)
	}
	if spawnAuthority == nil || spawnAuthority.RequestKey != sendKeys[0] {
		t.Fatalf("spawn authority=%#v, send_key=%q", spawnAuthority, sendKeys[0])
	}
	childSettings, err := store.GetThreadSettings(ctx, meta.EndpointID, childThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if childSettings == nil || childSettings.PermissionType != permissionTypeString(FlowerPermissionApprovalRequired) {
		t.Fatalf("child settings=%#v, want inherited approval_required permission", childSettings)
	}
	restored, err := svc.restoreFloretEffectRequest(ctx, flruntime.AgentRequest{
		ThreadID: identity.ThreadID(childThreadID), TurnID: "turn-child-1", RequestKey: sendKeys[0],
		Input: flruntime.UserInput{Text: delegatedMessage}, CanonicalTurnInput: flruntime.UserInput{Text: delegatedMessage},
	})
	if err != nil {
		t.Fatal(err)
	}
	if restored.meta.UserPublicID != meta.UserPublicID || restored.meta.EndpointID != meta.EndpointID || restored.meta.ChannelID != meta.ChannelID {
		t.Fatalf("restored child authority=%#v", restored.meta)
	}
	if !restored.req.Options.NoUserInteraction {
		t.Fatal("restored child execution allowed direct user interaction")
	}
	if restored.req.Options.PermissionType != permissionTypeString(FlowerPermissionApprovalRequired) {
		t.Fatalf("restored child permission=%q, want approval_required", restored.req.Options.PermissionType)
	}

	if err := store.UpdateThreadModelID(ctx, meta.EndpointID, childThreadID, "anthropic/claude-sonnet"); err != nil {
		t.Fatal(err)
	}
	if err := store.UpdateThreadPermissionType(ctx, meta.EndpointID, childThreadID, permissionTypeString(FlowerPermissionFullAccess)); err != nil {
		t.Fatal(err)
	}
	childSummary.HostProfileRef = "reviewer" // Historical metadata must not override current child settings.
	sendCtx, cancelSend := context.WithCancel(ctx)
	defer cancelSend()
	cancelAcceptedSend = cancelSend
	if _, err := subagents.sendInput(sendCtx, "tool-send", map[string]any{
		"target": childThreadID, "message": " \nReview the updated execution.\n",
	}); err != nil {
		t.Fatal(err)
	}
	if len(delegatedExecutions) != 2 || delegatedExecutions[1] != wantParentExecution {
		t.Fatalf("send_input parent execution=%#v, want %#v", delegatedExecutions, wantParentExecution)
	}
	if listCount != 0 || scopedReads != 1 || viewCount != 1 {
		t.Fatalf("send_input reads: list=%d scoped=%d view=%d, want one pre-effect scoped read and view", listCount, scopedReads, viewCount)
	}
	sendAuthority, err := store.GetExecutionAuthority(ctx, sendKeys[1])
	if err != nil {
		t.Fatal(err)
	}
	if sendAuthority == nil || sendAuthority.RequestKey != sendKeys[1] || sendAuthority.UserPublicID != meta.UserPublicID || sendAuthority.PermissionType != permissionTypeString(FlowerPermissionFullAccess) {
		t.Fatalf("send_input authority=%#v, send_key=%q", sendAuthority, sendKeys[1])
	}
	restoredSteering, err := svc.restoreFloretEffectRequest(ctx, flruntime.AgentRequest{
		ThreadID: identity.ThreadID(childThreadID), TurnID: "turn-child-2", RequestKey: sendKeys[1],
		Input:              flruntime.UserInput{Text: " \nReview the updated execution.\n"},
		CanonicalTurnInput: flruntime.UserInput{Text: " \nReview the updated execution.\n"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if restoredSteering.req.Model != "anthropic/claude-sonnet" || restoredSteering.req.Options.PermissionType != permissionTypeString(FlowerPermissionFullAccess) {
		t.Fatalf("restored steering settings=%#v", restoredSteering.req)
	}
}

func TestSubagentInputOperationFreezesCompletePersonalAuthority(t *testing.T) {
	ctx := t.Context()
	meta := &session.Meta{
		LocalAppSession: true, LocalLoginID: "login_subagent_operation",
		EndpointID: session.LocalEnvironmentEndpoint, NamespacePublicID: session.LocalEnvironmentNamespace,
		UserPublicID: "user_subagent_operation", ChannelID: "channel_subagent_operation",
		CanRead: true, CanWrite: true, CanExecute: true,
	}
	store := newAuthorityContinuityStore(t)
	const childID = "thread_child_operation_authority"
	for _, settings := range []threadstore.ThreadSettings{
		{ThreadID: "thread_parent_operation_authority", EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionReadonly)},
		{ThreadID: childID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionReadonly), ParentThreadID: "thread_parent_operation_authority"},
	} {
		if err := store.CreateThreadSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}
	}
	service := &Service{stateDir: t.TempDir(), threadsDB: store}
	if err := service.migrateThreadWorkspaces(ctx); err != nil {
		t.Fatal(err)
	}
	const requestKey = "subagent-operation-authority"
	if err := service.prepareSubagentOperationAuthority(ctx, meta, childID, requestKey); err != nil {
		t.Fatal(err)
	}
	authority, err := store.GetExecutionAuthority(ctx, requestKey)
	if err != nil || authority == nil {
		t.Fatalf("authority=%#v err=%v", authority, err)
	}
	var frozen frozenExecutionConfig
	if err := json.Unmarshal([]byte(authority.ExecutionConfigJSON), &frozen); err != nil {
		t.Fatalf("decode execution config: %v", err)
	}
	if frozen.PersonalOwner == nil || *frozen.PersonalOwner != meta.PersonalOwner() || frozen.Model != "openai/gpt-5-mini" || !frozen.Options.NoUserInteraction || frozen.Options.PermissionType != permissionTypeString(FlowerPermissionReadonly) {
		t.Fatalf("execution config=%+v", frozen)
	}
}

func TestNewSubagentSettingsInheritEveryParentPermissionMode(t *testing.T) {
	ctx := t.Context()
	meta := &session.Meta{
		EndpointID: "endpoint_subagent_modes", NamespacePublicID: "namespace_subagent_modes",
		UserPublicID: "user_subagent_modes", CanRead: true, CanWrite: true, CanExecute: true,
	}
	for _, permission := range []FlowerPermissionType{
		FlowerPermissionReadonly,
		FlowerPermissionApprovalRequired,
		FlowerPermissionFullAccess,
	} {
		t.Run(permissionTypeString(permission), func(t *testing.T) {
			store := newAuthorityContinuityStore(t)
			if err := store.CreateThreadSettings(ctx, threadstore.ThreadSettings{
				ThreadID: "parent-" + permissionTypeString(permission), EndpointID: meta.EndpointID,
				NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini",
				PermissionType: permissionTypeString(permission),
			}); err != nil {
				t.Fatal(err)
			}
			service := &Service{stateDir: t.TempDir(), threadsDB: store}
			parent := &run{
				endpointID: meta.EndpointID, threadID: "parent-" + permissionTypeString(permission),
				permissionType: permission,
			}
			childID := "child-" + permissionTypeString(permission)
			if err := service.ensureChildThreadSettings(ctx, parent, childID, parent.threadID); err != nil {
				t.Fatal(err)
			}
			child, err := store.GetThreadSettings(ctx, meta.EndpointID, childID)
			if err != nil || child == nil || child.PermissionType != permissionTypeString(permission) {
				t.Fatalf("child settings=%#v err=%v, want %q", child, err, permission)
			}
		})
	}
}

func TestSubagentSpawnReplayUsesExistingChildPermissionBeforeInputAdmission(t *testing.T) {
	ctx := t.Context()
	const parentThreadID = "thread_parent_pending_spawn"
	const childThreadID = "thread_child_pending_spawn"
	meta := &session.Meta{
		EndpointID: "endpoint_pending_spawn", NamespacePublicID: "namespace_pending_spawn",
		UserPublicID: "user_pending_spawn", CanRead: true, CanWrite: true, CanExecute: true,
	}
	store := newAuthorityContinuityStore(t)
	for _, settings := range []threadstore.ThreadSettings{
		{ThreadID: parentThreadID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionFullAccess)},
		{ThreadID: childThreadID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionReadonly), ParentThreadID: parentThreadID},
	} {
		if err := store.CreateThreadSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}
	}

	childView := flruntime.ThreadView{ThreadID: identity.ThreadID(childThreadID), Activity: flruntime.ThreadActivityIdle}
	threadRuntime := &authorityContinuityRuntime{}
	threadRuntime.create = func(_ context.Context, input flruntime.CreateThreadInput) (flruntime.ThreadView, error) {
		if input.HostProfileRef != "flower" {
			t.Fatalf("spawn host profile=%q", input.HostProfileRef)
		}
		return childView, nil
	}
	threadRuntime.lookupSend = func(context.Context, flruntime.LookupSendInput) (flruntime.UserInput, bool, error) {
		return flruntime.UserInput{}, false, nil
	}
	threadRuntime.send = func(ctx context.Context, input flruntime.SendInput) (flruntime.ThreadView, error) {
		authority, err := store.GetExecutionAuthority(ctx, string(input.RequestKey))
		if err != nil {
			t.Fatal(err)
		}
		if authority == nil || authority.PermissionType != permissionTypeString(FlowerPermissionReadonly) {
			t.Fatalf("pending spawn authority=%#v, want existing child readonly permission", authority)
		}
		childView.TurnID = identity.TurnID("turn-pending-child")
		return childView, nil
	}
	service := &Service{stateDir: t.TempDir(), threadsDB: store, threadRuntime: threadRuntime, floretEffects: newFloretEffectAdapter()}
	if err := service.migrateThreadWorkspaces(ctx); err != nil {
		t.Fatal(err)
	}
	parent := &run{
		sessionMeta: meta, endpointID: meta.EndpointID, threadID: parentThreadID, turnID: "turn-pending-parent",
		currentModelID: "openai/gpt-5-mini", permissionType: FlowerPermissionFullAccess,
	}
	_, err := newServiceFloretSubagentRuntime(service, parent).spawn(ctx, "tool-pending-spawn", map[string]any{
		"task_name": "continue pending task", "task_description": "Continue the admitted child task.",
		"message": "Continue the admitted child task.", "context_mode": subagentContextModeMissionOnly,
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestHistoricalSubagentSpawnReplayKeepsOriginalInputAndPermission(t *testing.T) {
	ctx := t.Context()
	const parentThreadID = "thread_parent_legacy_spawn"
	const childThreadID = "thread_child_legacy_spawn"
	const toolCallID = "legacy-spawn-call"
	const oldChildInput = "# Delegated Mission\nReview the original request.\n\n# Role\nReviewer: independently inspect evidence."
	meta := &session.Meta{
		EndpointID: "endpoint_legacy_spawn", NamespacePublicID: "namespace_legacy_spawn",
		UserPublicID: "user_legacy_spawn", CanRead: true, CanWrite: true, CanExecute: true,
	}
	store := newAuthorityContinuityStore(t)
	for _, settings := range []threadstore.ThreadSettings{
		{ThreadID: parentThreadID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionFullAccess)},
		{ThreadID: childThreadID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionReadonly), ParentThreadID: parentThreadID},
	} {
		if err := store.CreateThreadSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}
	}
	publicationID, err := subagentPublicationID(parentThreadID, "turn-parent-legacy", toolCallID)
	if err != nil {
		t.Fatal(err)
	}
	sendKey := publicationID + ":input"
	view := flruntime.ThreadView{
		ThreadID: identity.ThreadID(childThreadID), TurnID: "turn-legacy-child",
		Activity: flruntime.ThreadActivityActive,
		Items: []flruntime.ThreadItem{{
			ID: "user:" + sendKey, TurnID: "turn-legacy-child", Kind: flruntime.ThreadItemUser, Text: oldChildInput,
		}},
	}
	threadRuntime := &authorityContinuityRuntime{}
	threadRuntime.lookupSend = func(_ context.Context, input flruntime.LookupSendInput) (flruntime.UserInput, bool, error) {
		if input.ThreadID != view.ThreadID || input.RequestKey != flruntime.RequestKey(sendKey) {
			t.Fatalf("historical input lookup=%+v", input)
		}
		return flruntime.UserInput{Text: oldChildInput}, true, nil
	}
	var originalHostProfileRef string
	threadRuntime.create = func(_ context.Context, input flruntime.CreateThreadInput) (flruntime.ThreadView, error) {
		originalHostProfileRef = input.HostProfileRef
		return view, nil
	}
	threadRuntime.send = func(context.Context, flruntime.SendInput) (flruntime.ThreadView, error) {
		t.Fatal("historical spawn replay resubmitted its already-admitted child input")
		return flruntime.ThreadView{}, nil
	}
	service := &Service{stateDir: t.TempDir(), threadsDB: store, threadRuntime: threadRuntime, floretEffects: newFloretEffectAdapter()}
	if err := service.migrateThreadWorkspaces(ctx); err != nil {
		t.Fatal(err)
	}
	parent := &run{
		sessionMeta: meta, endpointID: meta.EndpointID, threadID: parentThreadID, turnID: "turn-parent-legacy",
		currentModelID: "anthropic/claude-sonnet", permissionType: FlowerPermissionFullAccess,
	}
	result, err := newServiceFloretSubagentRuntime(service, parent).spawn(ctx, toolCallID, map[string]any{
		"task_name": "Release review", "task_description": "Review the original request.",
		"message": "Review the original request.", "agent_type": "reviewer",
		"context_mode": subagentContextModeMissionOnly,
	})
	if err != nil {
		t.Fatal(err)
	}
	if originalHostProfileRef != "reviewer" {
		t.Fatalf("historical create profile=%q, want the original fingerprint input", originalHostProfileRef)
	}
	if result["accepted"] != true {
		t.Fatalf("historical spawn result=%#v", result)
	}
	if _, exists := result["agent_type"]; exists {
		t.Fatalf("historical role leaked into the new result projection: %#v", result)
	}
	child, err := store.GetThreadSettings(ctx, meta.EndpointID, childThreadID)
	if err != nil || child == nil || child.PermissionType != permissionTypeString(FlowerPermissionReadonly) {
		t.Fatalf("historical child permission changed: %#v err=%v", child, err)
	}
}

func TestSubagentPendingInputReplayKeepsPersistedExecutionAuthority(t *testing.T) {
	for _, action := range []string{subagentActionSpawn, subagentActionSendInput} {
		t.Run(action, func(t *testing.T) {
			ctx := t.Context()
			const parentID = "thread_parent_pending_authority"
			const childID = "thread_child_pending_authority"
			const message = "\nInvestigate with terminal access. Preserve these instructions.\n"
			meta := &session.Meta{
				LocalAppSession: true, LocalLoginID: "login_pending_authority",
				EndpointID: session.LocalEnvironmentEndpoint, NamespacePublicID: session.LocalEnvironmentNamespace,
				UserPublicID: "user_original", ChannelID: "channel_original", CanRead: true, CanWrite: true, CanExecute: true,
			}
			store := newAuthorityContinuityStore(t)
			for _, settings := range []threadstore.ThreadSettings{
				{ThreadID: parentID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionReadonly)},
				{ThreadID: childID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: permissionTypeString(FlowerPermissionReadonly), ParentThreadID: parentID},
			} {
				if err := store.CreateThreadSettings(ctx, settings); err != nil {
					t.Fatal(err)
				}
			}
			view := flruntime.ThreadView{ThreadID: identity.ThreadID(childID), Activity: flruntime.ThreadActivityIdle}
			injected := errors.New("input not admitted")
			attempts := 0
			var requestKey string
			var service *Service
			threadRuntime := &authorityContinuityRuntime{}
			threadRuntime.scopedSummary = func(_ context.Context, scope flruntime.ThreadScope, id identity.ThreadID) (flruntime.ThreadSummary, error) {
				if scope.ParentID == nil || scope.ParentID.String() != parentID || id.String() != childID {
					return flruntime.ThreadSummary{}, flruntime.ErrThreadNotFound
				}
				return flruntime.ThreadSummary{ID: id, ParentThreadID: *scope.ParentID}, nil
			}
			threadRuntime.create = func(context.Context, flruntime.CreateThreadInput) (flruntime.ThreadView, error) { return view, nil }
			threadRuntime.list = func(context.Context, flruntime.ThreadScope) ([]flruntime.ThreadSummary, error) {
				return []flruntime.ThreadSummary{{ID: identity.ThreadID(childID), ParentThreadID: identity.ThreadID(parentID)}}, nil
			}
			threadRuntime.view = func(context.Context, identity.ThreadID) (flruntime.ThreadView, error) { return view, nil }
			threadRuntime.send = func(ctx context.Context, input flruntime.SendInput) (flruntime.ThreadView, error) {
				attempts++
				requestKey = string(input.RequestKey)
				if input.Input.Text != message {
					t.Fatalf("pending input text=%q", input.Input.Text)
				}
				authority, err := store.GetExecutionAuthority(ctx, requestKey)
				if err != nil {
					t.Fatal(err)
				}
				if authority == nil || authority.PermissionType != permissionTypeString(FlowerPermissionReadonly) || authority.UserPublicID != "user_original" || authority.ChannelID != "channel_original" {
					t.Fatalf("pending input authority=%#v", authority)
				}
				var frozen frozenExecutionConfig
				if err := json.Unmarshal([]byte(authority.ExecutionConfigJSON), &frozen); err != nil {
					t.Fatalf("decode pending execution config: %v", err)
				}
				if frozen.PersonalOwner == nil || *frozen.PersonalOwner != meta.PersonalOwner() || frozen.Model != "openai/gpt-5-mini" || !frozen.Options.NoUserInteraction || frozen.Options.PermissionType != permissionTypeString(FlowerPermissionReadonly) {
					t.Fatalf("pending execution config=%+v", frozen)
				}
				callbackMeta := sessionMetaFromExecutionAuthority(authority)
				callbackRequest := SendUserTurnRequest{
					ClientRequestID: requestKey, ThreadID: childID, Model: frozen.Model,
					Input: RunInput{Text: input.Input.Text}, Options: frozen.Options, SubmissionMode: frozen.SubmissionMode,
				}
				if err := service.persistExecutionAuthority(ctx, &callbackMeta, childID, requestKey, "", callbackRequest.Options.PermissionType, callbackRequest); err != nil {
					t.Fatalf("Agent callback authority persistence: %v", err)
				}
				if attempts == 1 {
					return flruntime.ThreadView{}, injected
				}
				view.TurnID = "turn-pending-authority"
				view.Items = []flruntime.ThreadItem{{ID: "user:" + requestKey, TurnID: view.TurnID, Kind: flruntime.ThreadItemUser, Text: message}}
				return view, nil
			}
			threadRuntime.steer = func(ctx context.Context, input flruntime.SteerInput) (flruntime.ThreadView, error) {
				return threadRuntime.send(ctx, flruntime.SendInput{ThreadID: input.ThreadID, Input: input.Input, RequestKey: input.RequestKey})
			}
			service = &Service{stateDir: t.TempDir(), threadsDB: store, threadRuntime: threadRuntime, floretEffects: newFloretEffectAdapter()}
			if err := service.migrateThreadWorkspaces(ctx); err != nil {
				t.Fatal(err)
			}
			parent := &run{sessionMeta: meta, endpointID: meta.EndpointID, threadID: parentID, turnID: "turn-parent", currentModelID: "openai/gpt-5-mini", permissionType: FlowerPermissionReadonly}
			runtime := newServiceFloretSubagentRuntime(service, parent)
			args := map[string]any{"action": action, "target": childID, "task_name": "pending input", "task_description": "Investigate with terminal access.", "message": message}
			if _, err := runtime.manage(ctx, "tool-pending-input", args); !errors.Is(err, injected) {
				t.Fatalf("first input attempt=%v, want injected admission failure", err)
			}
			if err := store.UpdateThreadPermissionType(ctx, meta.EndpointID, childID, permissionTypeString(FlowerPermissionFullAccess)); err != nil {
				t.Fatal(err)
			}
			meta.UserPublicID, meta.ChannelID = "user_new", "channel_new"
			parent.permissionType = FlowerPermissionFullAccess
			service = &Service{stateDir: service.stateDir, threadsDB: store, threadRuntime: threadRuntime, floretEffects: newFloretEffectAdapter()}
			runtime = newServiceFloretSubagentRuntime(service, parent)
			if _, err := runtime.manage(ctx, "tool-pending-input", args); err != nil {
				t.Fatalf("pending input replay=%v", err)
			}
			if attempts != 2 {
				t.Fatalf("input attempts=%d, want failed admission then one successful replay", attempts)
			}
			authority, err := store.GetExecutionAuthority(ctx, requestKey)
			if err != nil || authority == nil || authority.TurnID != view.TurnID.String() {
				t.Fatalf("admitted authority=%#v err=%v", authority, err)
			}
			settings, err := store.GetThreadSettingsByCanonicalThreadID(ctx, childID)
			if err != nil || settings == nil || settings.PermissionType != permissionTypeString(FlowerPermissionFullAccess) {
				t.Fatalf("current child permission changed on replay: %#v err=%v", settings, err)
			}
		})
	}
}

func (runtime *authorityContinuityRuntime) Context(ctx context.Context, threadID identity.ThreadID) (flruntime.ThreadContextSnapshot, error) {
	return runtime.ThreadService.(flruntime.ThreadContextReader).Context(ctx, threadID)
}
