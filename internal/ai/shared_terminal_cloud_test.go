package ai

import (
	"context"
	"sync/atomic"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
)

func sharedTerminalMeta() *session.Meta {
	meta := testSendTurnMeta()
	meta.ChannelID = "local-ui"
	meta.FloeApp = "com.floegence.redeven.agent"
	meta.LocalEntry = &session.LocalEntryLease{Current: func() bool { return true }}
	return meta
}

func TestInteractiveTurnPreservesOnlyTheAdmittedLogin(t *testing.T) {
	s := &Service{}
	m := sharedTerminalMeta()
	m.LocalAppSession, m.LocalLoginID = true, "first"
	m.EndpointID, m.NamespacePublicID = session.LocalEnvironmentEndpoint, session.LocalEnvironmentNamespace
	var revoked atomic.Bool
	m.LocalEntry = &session.LocalEntryLease{Current: func() bool { return !revoked.Load() }}
	task := newLocalTurn(t.Context(), *m, "thread")
	if err := s.bindInteractiveTurn(task, "thread", "turn"); err != nil {
		t.Fatal(err)
	}
	if s.liveInteractiveTurn("thread", "turn") != task || s.liveInteractiveTurn("thread", "next") != nil || s.ownsCloudTurn(t.Context(), m, "thread", "turn") {
		t.Fatal("wrong turn or authority scope")
	}
	reconnected := *m
	reconnected.LocalEntry = &session.LocalEntryLease{Current: func() bool { return true }}
	if !s.localTurnOwner(&reconnected, "thread") {
		t.Fatal("lost owner on reconnect")
	}
	r := &run{sessionMeta: m, threadID: "thread", turnID: "turn", host: runHostCapabilities{authorityThreadID: "thread"}}
	if err := task.bindRun(r); err != nil || r.product.workspaceLifetime != nil {
		t.Fatalf("local preparation: %v", err)
	}
	r.sessionMeta = &reconnected
	if task.bindRun(r) == nil {
		t.Fatal("replaced original login check")
	}
	reconnected.LocalLoginID = "other"
	if s.localTurnOwner(&reconnected, "thread") {
		t.Fatal("accepted another local login")
	}
	revoked.Store(true)
	reconnected.LocalLoginID = "first"
	if s.liveInteractiveTurn("thread", "turn") != nil || s.localTurnOwner(&reconnected, "thread") {
		t.Fatal("revived revoked login")
	}
	if s.releaseInteractiveTurn("thread", "next", nil) || !s.releaseInteractiveTurn("thread", "turn", task) {
		t.Fatal("incorrect retirement")
	}
}

func TestCloudTurnDoesNotNeedATerminal(t *testing.T) {
	link, disconnect := context.WithCancel(t.Context())
	defer disconnect()
	scope, revoke := context.WithCancel(t.Context())
	defer revoke()
	meta := testSendTurnMeta()
	meta.CloudSession = &session.CloudSessionLease{Lifetime: link}
	r := &run{threadID: "thread", turnID: "turn", sessionMeta: meta, endpointID: meta.EndpointID, host: runHostCapabilities{catalogEndpointID: session.LocalEnvironmentEndpoint, authorityThreadID: "thread"}, product: runProductCapabilities{workspaceLifetime: scope, requireWorkspaceSession: func(context.Context) error { return scope.Err() }, requireAuthorityWritable: func(context.Context) error { return nil }}}
	admit := func() context.Context {
		t.Helper()
		ctx, done, err := r.beginExecutionAdmission(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(done)
		return ctx
	}
	model := admit()
	disconnect()
	all := []context.Context{model, admit()}
	for _, ctx := range all {
		if ctx.Err() != nil {
			t.Fatal(ctx.Err())
		}
	}
	revoke()
	for _, ctx := range all {
		select {
		case <-ctx.Done():
		case <-time.After(time.Second):
			t.Fatal("revocation missed")
		}
	}
	if _, _, err := r.beginExecutionAdmission(t.Context()); err == nil {
		t.Fatal("expired admission")
	}
}

func TestCloudTerminalLastGrantOnlyRetiresShell(t *testing.T) {
	lifetime, release := context.WithCancel(t.Context())
	defer release()
	task := terminalTask{thread: "root", turn: "turn", cloud: &session.CloudSessionLease{Lifetime: lifetime}}
	b := &terminalSharing{changed: make(chan struct{}), tasks: map[string]terminalTask{"root": task}, grants: map[string]*terminalGrant{}}
	for _, id := range []string{"first", "last"} {
		ctx, cancel := context.WithCancel(t.Context())
		b.grants[id] = &terminalGrant{task: task, ctx: ctx, cancel: cancel}
	}
	for _, id := range []string{"first", "last"} {
		old := b.grants[id]
		b.removeLocked(id)
		if old.ctx.Err() == nil || b.grants[id] != nil || b.tasks[task.thread] != task || !task.current() {
			t.Fatalf("removing %s must revoke only that shell", id)
		}
	}
	release()
	if task.current() {
		t.Fatal("revoked scope still usable")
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

func TestCloudTurnInteractionIsolation(t *testing.T) {
	ctx := t.Context()
	association := cloudfixture.Association("runtime-a", "cloud-a")
	cfg := &config.Config{LocalEnvironmentPublicID: "runtime-a", CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: "cloud-a", BindingGeneration: 1}
	m := testSendTurnMeta()
	m.EndpointID, m.NamespacePublicID, m.CloudBinding = cfg.EnvironmentID, association.NamespacePublicID, association.Binding.BindingFence
	m.FloeApp, m.CodeSpaceID, m.SessionKind = "com.floegence.redeven.agent", "env-ui", "envapp_rpc"
	m.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: association.PublicKeyB64u, Lifetime: ctx}
	scope, cancel := context.WithCancel(ctx)
	defer cancel()
	original := *m
	original.ChannelID = "original"
	task := &interactiveTurn{meta: original, thread: "thread", turn: "turn", grant: &session.TurnExecutionGrant{Current: func() bool { return scope.Err() == nil }}}
	s := &Service{interactiveTurns: map[string]*interactiveTurn{"thread": task}, workspaceRuntimeID: "runtime-a", canWriteSharedFlowerWorkspace: cfg.CanWriteSharedFlowerWorkspace, resolveExtensionSession: func(id string) (*session.Meta, bool) { return m, id == m.ChannelID }}
	source := flruntime.ThreadUpdate{ThreadID: "thread", TurnID: "turn"}
	source.Interactions = &flruntime.ThreadComponent[[]flruntime.ThreadInteraction]{Value: []flruntime.ThreadInteraction{
		{ID: "prompt", Kind: flruntime.ThreadInteractionInput, TurnID: "turn"},
		{ID: "approval", Kind: flruntime.ThreadInteractionApproval, TurnID: "turn"},
		{ID: "old", Kind: flruntime.ThreadInteractionInput, TurnID: "previous"},
		{ID: "done", Kind: flruntime.ThreadInteractionInput, TurnID: "turn", Resolved: true},
	}}
	for _, kind := range []string{"owner", "member", "channel", "previous", "binding", "grant", "read", "revoked"} {
		viewer, update := *m, source
		switch kind {
		case "member":
			viewer.UserPublicID = "other"
		case "channel":
			viewer.ChannelID = "retired"
		case "previous":
			update.TurnID = "previous"
		case "binding":
			viewer.CloudBinding.Generation++
		case "read":
			viewer.CanWrite = false
		case "grant":
			copy := *m.CloudSession
			viewer.CloudSession = &copy
		case "revoked":
			cancel()
		}
		s.limitSharedHistoryUpdate(ctx, &viewer, &update)
		want := 0
		if kind == "owner" {
			want = 2
		}
		if update.Interactions == nil || update.Interactions.Value == nil || len(update.Interactions.Value) != want || len(source.Interactions.Value) != 4 {
			t.Fatalf("%s: wrong pending interaction projection %+v", kind, update.Interactions)
		}
	}
}
