package ai

import (
	"context"
	"errors"
	"testing"
	"time"

	flprovider "github.com/floegence/floret/v7/provider"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
)

func TestCloudTerminalDetachedAdmission(t *testing.T) {
	link, disconnect := context.WithCancel(t.Context())
	defer disconnect()
	scope, revoke := context.WithCancel(t.Context())
	defer revoke()
	lease := &session.CloudSessionLease{Lifetime: link, Issuer: "https://cloud.example"}
	meta := testSendTurnMeta()
	meta.CloudSession = lease
	meta.CloudBinding = cloudfixture.Association("runtime-a", meta.EndpointID).Binding.BindingFence
	meta.NamespacePublicID = meta.CloudBinding.NamespacePublicID
	meta.FloeApp = "com.floegence.redeven.agent"
	sharing := &terminalSharing{tasks: make(map[string]terminalTask)}
	r := &run{sessionMeta: meta, threadID: "root", endpointID: meta.EndpointID, permissionType: FlowerPermissionFullAccess,
		host:    runHostCapabilities{sharing: sharing, catalogEndpointID: session.LocalEnvironmentEndpoint, authorityThreadID: "root"},
		product: runProductCapabilities{workspaceLifetime: link, requireWorkspaceSession: func(context.Context) error { return link.Err() }, requireAuthorityWritable: func(context.Context) error { return nil }}}
	if err := r.observeFloretCanonicalIdentity("run", "root", "turn"); err != nil {
		t.Fatal(err)
	}
	admit := func(tool string) context.Context {
		t.Helper()
		ctx, release, err := r.admitOperation(t.Context(), tool)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(release)
		return ctx
	}
	model := admit("")
	file := admit("file_read")
	access := &session.CloudTerminalAccess{Lifetime: scope, Current: func() bool { return scope.Err() == nil }, Release: revoke}
	task := terminalTask{cloud: lease, continued: access, thread: "root", turn: "turn", owner: meta.PersonalOwner(), mode: FlowerPermissionFullAccess, input: true}
	if task.owner.User == "" {
		t.Fatal("missing owner")
	}
	set := func(value terminalTask) { sharing.mu.Lock(); sharing.tasks["root"] = value; sharing.mu.Unlock() }
	set(task)
	disconnect()
	cancelled := func(ctx context.Context) {
		t.Helper()
		select {
		case <-ctx.Done():
		case <-time.After(time.Second):
			t.Fatal("operation not cancelled")
		}
	}
	cancelled(file)
	if _, release, err := r.admitFloretProviderRequest(t.Context(), flprovider.Request{HostedTools: []flprovider.HostedToolDefinition{{Name: "web_search"}}}); !errors.Is(err, errRWXPermissionDenied) {
		if release != nil {
			release()
		}
		t.Fatal("stale hosted tools dispatched after disconnect")
	}
	denied := func(tool string) {
		t.Helper()
		if _, release, err := r.admitOperation(t.Context(), tool); !errors.Is(err, errRWXPermissionDenied) {
			if release != nil {
				release()
			}
			t.Fatalf("unexpected authority for %s: %v", tool, err)
		}
	}
	for _, tool := range []string{"floeterm_create_session", "terminal_exec", "terminal_read", "terminal_write", "terminal_terminate", "terminal_observe", "terminal_input", "file_read", "goal_manage", "user_ask", "web_search"} {
		denied(tool)
	}
	observe, input := admit("floeterm_observe_screen"), admit("floeterm_send_input")
	if model.Err() != nil || input.Err() != nil || observe.Err() != nil || admit("").Err() != nil {
		t.Fatal("authorized terminal interrupted")
	}
	other := task
	other.turn = "another"
	set(other)
	denied("floeterm_send_input")
	other = task
	other.owner.User = "another"
	set(other)
	denied("floeterm_observe_screen")
	other = task
	other.mode = FlowerPermissionReadonly
	set(other)
	denied("floeterm_send_input")
	other = task
	other.cloud = &session.CloudSessionLease{Lifetime: link}
	set(other)
	denied("")
	set(task)
	revoke()
	cancelled(model)
	cancelled(input)
	cancelled(observe)
	denied("floeterm_observe_screen")
}

func TestCloudTerminalLastDetachedGrant(t *testing.T) {
	link, disconnect := context.WithCancel(t.Context())
	lifetime, release := context.WithCancel(t.Context())
	defer release()
	task := terminalTask{thread: "root", turn: "turn", cloud: &session.CloudSessionLease{Lifetime: link}, continued: &session.CloudTerminalAccess{Lifetime: lifetime, Release: release, Current: func() bool { return lifetime.Err() == nil }}}
	settling := make(chan terminalTask, 1)
	b := &terminalSharing{changed: make(chan struct{}), tasks: map[string]terminalTask{"root": task}, grants: map[string]*terminalGrant{}, finishDetached: func(t terminalTask) { settling <- t }}
	for _, id := range []string{"first", "last"} {
		ctx, cancel := context.WithCancel(t.Context())
		b.grants[id] = &terminalGrant{task: task, ctx: ctx, cancel: cancel}
	}
	disconnect()
	b.removeLocked("first")
	if b.tasks[task.thread] != task || lifetime.Err() != nil {
		t.Fatal("first removal revoked a live sibling")
	}
	last := b.grants["last"]
	b.removeLocked("last")
	if last.ctx.Err() == nil || len(b.tasks) != 0 || len(b.grants) != 0 {
		t.Fatal("terminal authority outlived last share")
	}
	select {
	case got := <-settling:
		if got != task || lifetime.Err() != nil {
			t.Fatal("provider transport closed before turn cancellation")
		}
		got.continued.Release()
	case <-time.After(time.Second):
		t.Fatal("missing cancellation of detached turn")
	}
}

func TestCloudTerminalPreviewIdentity(t *testing.T) {
	ctx := t.Context()
	s := newSendTurnTestServiceWithActivation(t, false, func(o *Options) { o.WorkspaceRuntimeID = func() (string, error) { return "runtime-a", nil } })
	association := cloudfixture.Association("runtime-a", "cloud-a")
	cfg := &config.Config{LocalEnvironmentPublicID: "runtime-a", CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: "cloud-a", BindingGeneration: 1}
	m := testSendTurnMeta()
	m.FloeApp = "com.floegence.redeven.agent"
	m.CodeSpaceID = "env-ui"
	m.SessionKind = "envapp_rpc"
	m.EndpointID, m.NamespacePublicID, m.CloudBinding = cfg.EnvironmentID, association.NamespacePublicID, association.Binding.BindingFence
	m.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: association.PublicKeyB64u, Lifetime: ctx}
	s.canReadLocalFlowerHistory = cfg.CanReadLocalFlowerHistory
	s.canWriteSharedFlowerWorkspace = cfg.CanWriteSharedFlowerWorkspace
	s.resolveExtensionSession = func(channel string) (*session.Meta, bool) { return m, channel == m.ChannelID }
	th, err := s.CreateThread(ctx, m, "Cloud history", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.persistExecutionAuthority(ctx, m, th.ThreadID, "request", "turn", "full_access"); err != nil {
		t.Fatal(err)
	}
	m.ChannelID = "reopened"
	m.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: association.PublicKeyB64u, Lifetime: ctx}
	req := FlowerToolPreviewRequest{ThreadID: th.ThreadID, TurnID: "turn", RunID: "run", ToolCallID: "call"}
	if !s.ownWorkspaceTerminalPreview(ctx, m, req) {
		t.Fatal("owner cannot read their record")
	}
	for _, kind := range []string{"member", "turn", "binding", "read-only", "output", "offset"} {
		old, original := *m, req
		switch kind {
		case "member":
			m.UserPublicID = "other"
		case "turn":
			req.TurnID = "another"
		case "binding":
			m.CloudBinding.Generation++
		case "read-only":
			m.CanWrite = false
		case "output":
			req.RetainedOutput = true
		case "offset":
			req.Offset = 1
		}
		if s.ownWorkspaceTerminalPreview(ctx, m, req) {
			t.Errorf("allowed %s", kind)
		}
		*m, req = old, original
	}
}
