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
	"github.com/floegence/redeven/internal/pluginflower"
)

func TestPluginConversationsHideCanonicalRecordsAndRejectOrdinaryAccess(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "plugin-flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(opts *Options) { opts.PluginFlower = store })
	defer svc.Close()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-1"}
	binding, err := store.Bind(t.Context(), owner, "object-1", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	ordinary, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "ordinary", Title: "Ordinary"})
	if err != nil {
		t.Fatal(err)
	}
	c, view, err := svc.OpenPluginConversation(t.Context(), meta, owner, binding.ID, "main", "Plugin assistant")
	if err != nil {
		t.Fatal(err)
	}
	if c.ThreadID != view.ThreadID {
		t.Fatal("metadata diverged from canonical identity")
	}
	restored, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, binding.ID, "main", "Ignored replay title")
	if err != nil || restored.ThreadID != c.ThreadID {
		t.Fatalf("open replay: %+v %v", restored, err)
	}
	list, err := svc.ListThreads(t.Context(), meta, 1, "")
	if err != nil || len(list.Threads) != 1 || list.Threads[0].ThreadID != ordinary.ThreadID {
		t.Fatalf("ordinary list leaked managed root: %+v %v", list, err)
	}
	if _, err := svc.GetFlowerThreadDetail(t.Context(), meta, c.ThreadID); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("direct ordinary read: %v", err)
	}
	if err := svc.requireEndpointThreadAuthority(t.Context(), meta.EndpointID, c.ThreadID); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("ordinary mutation: %v", err)
	}
	if err := svc.deleteThread(t.Context(), meta, c.ThreadID, true, false, ""); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("ordinary deletion: %v", err)
	}
	if _, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: c.RequestKey}); !errors.Is(err, threadstore.ErrCanonicalThreadSettingsConflict) {
		t.Fatalf("ordinary creation adopted managed identity: %v", err)
	}
	query, err := svc.threadQueryScope(t.Context(), meta)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range query.ThreadIDs {
		if id.String() == c.ThreadID {
			t.Fatal("ordinary model query leaked plugin root")
		}
	}
	scoped, _, err := svc.pluginConversationContext(t.Context(), meta, owner, binding.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.GetFlowerThreadDetail(scoped, meta, ordinary.ThreadID); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("plugin read ordinary thread: %v", err)
	}
	query, err = svc.threadQueryScope(scoped, meta)
	if err != nil || len(query.ThreadIDs) != 1 || query.ThreadIDs[0].String() != c.ThreadID {
		t.Fatalf("scoped model query: %+v %v", query, err)
	}
	other, err := store.Bind(t.Context(), owner, "object-2", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	foreignScope, _, err := svc.pluginConversationContext(t.Context(), meta, owner, other.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.GetFlowerThreadDetail(foreignScope, meta, c.ThreadID); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("cross-object read: %v", err)
	}
	foreign := *meta
	foreign.UserPublicID = "another-user"
	if _, _, err := svc.OpenPluginConversation(t.Context(), &foreign, owner, binding.ID, "main", ""); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("cross-user open: %v", err)
	}
}

func TestPluginConversationLiveBoundary(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "plugin-flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(opts *Options) { opts.PluginFlower = store })
	defer svc.Close()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-1"}
	b, err := store.Bind(t.Context(), owner, "object", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	_, managed, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Private")
	if err != nil {
		t.Fatal(err)
	}
	ordinary, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "ordinary", Title: "Ordinary"})
	if err != nil {
		t.Fatal(err)
	}
	scoped, _, err := svc.pluginConversationContext(t.Context(), meta, owner, b.ID)
	if err != nil {
		t.Fatal(err)
	}
	public, err := svc.SubscribeFlowerLiveStream(t.Context(), meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer public.Close()
	private, err := svc.SubscribeFlowerLiveStream(scoped, meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer private.Close()
	for sub, want := range map[*FlowerLiveStreamSubscription]string{public: ordinary.ThreadID, private: managed.ThreadID} {
		seen := false
		for {
			frame := nextFlowerLiveStreamFrame(t, sub)
			var envelope FlowerLiveStreamEnvelope
			if err := json.Unmarshal(frame.Data, &envelope); err != nil {
				t.Fatal(err)
			}
			for _, summary := range envelope.Summaries {
				if summary.ThreadID != want {
					t.Fatalf("baseline leaked %s; want %s", summary.ThreadID, want)
				}
				seen = true
			}
			if envelope.BaselineComplete != nil && *envelope.BaselineComplete {
				break
			}
		}
		if !seen {
			t.Fatalf("baseline omitted %s", want)
		}
	}
	// An observer ID is not authority to attach another business scope.
	if _, err := svc.GetFlowerThreadHistory(t.Context(), meta, ordinary.ThreadID, FlowerHistoryRequest{ObserverID: private.subscriber.observerID, ReadingRevision: 1}); err == nil {
		t.Fatal("ordinary request attached history to plugin observer")
	}
	if _, err := svc.GetFlowerThreadHistory(scoped, meta, managed.ThreadID, FlowerHistoryRequest{ObserverID: public.subscriber.observerID, ReadingRevision: 1}); err == nil {
		t.Fatal("plugin request attached history to ordinary observer")
	}
	svc.publishFlowerLiveSummary(meta.EndpointID, *managed)
	svc.broadcastFlowerRuntimeUpdate(meta.EndpointID, "", flruntime.ThreadUpdate{ThreadID: identity.ThreadID(managed.ThreadID), ViewVersion: 1})
	svc.broadcastFlowerComputerStatus(meta.EndpointID, FlowerComputerStatus{ThreadID: managed.ThreadID, TargetID: "target", State: "available"})
	audience, ok := svc.pluginEventAudience(managed.ThreadID)
	if !ok {
		t.Fatal("missing plugin event audience")
	}
	svc.broadcastFlowerChildChange(meta.EndpointID, managed.ThreadID, audience, FlowerChildChange{ThreadID: "child"})
	if err := svc.publishFlowerReadState(meta.EndpointID, managed.ThreadID, FlowerThreadReadView{}); err != nil {
		t.Fatal(err)
	}
	if err := svc.PublishFlowerComputerFrame(meta, FlowerComputerFrame{ThreadID: managed.ThreadID, MIMEType: "image/png"}); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	for {
		frame, err := public.Next(ctx)
		if errors.Is(err, context.DeadlineExceeded) {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		var envelope FlowerLiveStreamEnvelope
		if err := json.Unmarshal(frame.Data, &envelope); err != nil {
			t.Fatal(err)
		}
		if envelope.ThreadID == managed.ThreadID {
			t.Fatalf("plugin event leaked: %s", frame.Data)
		}
		for _, summary := range envelope.Summaries {
			if summary.ThreadID == managed.ThreadID {
				t.Fatal("plugin summary leaked")
			}
		}
	}
}

func TestPluginConversationForkArchiveAndCleanup(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "plugin-flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(opts *Options) { opts.PluginFlower = store })
	defer svc.Close()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-1"}
	b, err := store.Bind(t.Context(), owner, "object", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Private")
	if err != nil {
		t.Fatal(err)
	}
	scoped, _, err := svc.pluginConversationContext(t.Context(), meta, owner, b.ID)
	if err != nil {
		t.Fatal(err)
	}
	fork, forkView, err := svc.ForkPluginConversation(t.Context(), meta, owner, b.ID, c.ID, "branch", "fork-request", "")
	if err != nil {
		t.Fatal(err)
	}
	if fork.ThreadID != forkView.ThreadID || fork.ThreadID == c.ThreadID {
		t.Fatal("fork lost canonical identity")
	}
	if _, err := svc.GetFlowerThreadDetail(t.Context(), meta, fork.ThreadID); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("fork became public: %v", err)
	}
	for i := 0; i < 2; i++ {
		restored, _, err := svc.ForkPluginConversation(t.Context(), meta, owner, b.ID, c.ID, "branch", "fork-request", "")
		if err != nil || restored.ThreadID != fork.ThreadID {
			t.Fatalf("fork replay changed identity: %+v %v", restored, err)
		}
	}
	if _, _, err := svc.ForkPluginConversation(t.Context(), meta, owner, b.ID, c.ID, "branch", "different-request", ""); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("fork replaced reserved source: %v", err)
	}
	// Canonical child threads inherit the root's business owner.
	child, err := svc.threadRuntime.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "child", ParentThreadID: identity.ThreadID(c.ThreadID), TaskName: "worker", HostProfileRef: "test-worker"})
	if err != nil {
		t.Fatal(err)
	}
	settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, c.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	settings.ThreadID, settings.ParentThreadID = child.ThreadID.String(), c.ThreadID
	if err := svc.threadsDB.CreateThreadSettings(t.Context(), *settings); err != nil {
		t.Fatal(err)
	}
	if err := svc.requirePluginThreadScope(t.Context(), child.ThreadID.String()); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("child became public: %v", err)
	}
	if err := svc.requirePluginThreadScope(scoped, child.ThreadID.String()); err != nil {
		t.Fatal(err)
	}
	c, err = svc.ArchivePluginConversation(t.Context(), meta, owner, b.ID, c.ID, c.Revision, true)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.GetFlowerThreadDetail(scoped, meta, c.ThreadID); err != nil {
		t.Fatal(err)
	}
	if err := svc.RenameThread(scoped, meta, c.ThreadID, "unauthorized"); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("archived mutation: %v", err)
	}
	if err := svc.requirePluginThreadWritable(scoped, child.ThreadID.String()); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("archived child mutation: %v", err)
	}
	if err := svc.DeletePluginAgent(t.Context(), meta, owner, b.ID, b.Revision); err != nil {
		t.Fatal(err)
	}
	for _, thread := range []string{c.ThreadID, fork.ThreadID, child.ThreadID.String()} {
		if _, err := svc.threadRuntime.View(t.Context(), identity.ThreadID(thread)); !errors.Is(err, flruntime.ErrThreadDeleted) {
			t.Fatalf("canonical cleanup %s: %v", thread, err)
		}
		settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, thread)
		if err != nil || settings != nil {
			t.Fatalf("product cleanup %s: %+v %v", thread, settings, err)
		}
	}
	b, err = store.Get(t.Context(), owner, b.ID)
	if err != nil || b.Lifecycle != "deleted" {
		t.Fatalf("binding cleanup: %+v %v", b, err)
	}
}

func TestPluginConversationCleanupResumesUnpublishedReservations(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "plugin-flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(opts *Options) { opts.PluginFlower = store })
	defer svc.Close()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-1"}
	b, err := store.Bind(t.Context(), owner, "object", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, err := store.Open(t.Context(), owner, b.ID, "main")
	if err != nil {
		t.Fatal(err)
	}
	// Simulate termination after canonical creation and before owner admission.
	root, err := svc.threadRuntime.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: flruntime.RequestKey(c.RequestKey)})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.BeginDeleteBinding(t.Context(), owner, b.ID, b.Revision); err != nil {
		t.Fatal(err)
	}
	if err := svc.ResumePluginConversationCleanup(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.threadRuntime.View(t.Context(), root.ThreadID); !errors.Is(err, flruntime.ErrThreadDeleted) {
		t.Fatalf("unpublished canonical root retained: %v", err)
	}
	if err := svc.ResumePluginConversationCleanup(t.Context()); err != nil {
		t.Fatalf("cleanup replay: %v", err)
	}
	pending, err := store.PendingDeletion(t.Context())
	if err != nil || len(pending) != 0 {
		t.Fatalf("cleanup did not finish: %+v %v", pending, err)
	}
}

func TestPluginConversationRestartFinishesPartiallyDeletedSubtree(t *testing.T) {
	state := t.TempDir()
	path := filepath.Join(t.TempDir(), "plugin-flower.sqlite")
	store, err := pluginflower.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	svc := newSendTurnTestServiceWithActivation(t, true, func(opts *Options) { opts.StateDir = state; opts.PluginFlower = store })
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin"}
	b, err := store.Bind(t.Context(), owner, "object", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Private")
	if err != nil {
		t.Fatal(err)
	}
	child, err := svc.threadRuntime.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "child", ParentThreadID: identity.ThreadID(c.ThreadID), TaskName: "worker", HostProfileRef: "test-worker"})
	if err != nil {
		t.Fatal(err)
	}
	settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, c.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	settings.ThreadID, settings.ParentThreadID = child.ThreadID.String(), c.ThreadID
	if err := svc.threadsDB.CreateThreadSettings(t.Context(), *settings); err != nil {
		t.Fatal(err)
	}
	if _, err := store.BeginDeleteBinding(t.Context(), owner, b.ID, b.Revision); err != nil {
		t.Fatal(err)
	}
	if err := store.RecordDeletionThreads(t.Context(), owner, b.ID, c.ID, []string{c.ThreadID, child.ThreadID.String()}); err != nil {
		t.Fatal(err)
	}
	if err := svc.threadRuntime.Delete(t.Context(), flruntime.DeleteThreadInput{ThreadID: identity.ThreadID(c.ThreadID), RequestKey: flruntime.RequestKey("delete:" + c.ThreadID)}); err != nil {
		t.Fatal(err)
	}
	if err := svc.deleteThreadFilesAndProductData(t.Context(), meta.EndpointID, c.ThreadID); err != nil {
		t.Fatal(err)
	}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = pluginflower.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	reopened := newSendTurnTestServiceWithActivation(t, false, func(opts *Options) { opts.StateDir = state; opts.PluginFlower = store })
	defer reopened.Close()
	b, err = store.Get(t.Context(), owner, b.ID)
	if err != nil || b.Lifecycle != "deleted" {
		t.Fatalf("restart retained deletion intent: %+v %v", b, err)
	}
	settings, err = reopened.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, child.ThreadID.String())
	if err != nil || settings != nil {
		t.Fatalf("restart retained child product data: %+v %v", settings, err)
	}
	if _, childOwner, err := store.ThreadOwner(t.Context(), child.ThreadID.String()); err != nil || childOwner.ID != c.ID {
		t.Fatalf("cleanup forgot child privacy: %+v %v", childOwner, err)
	}
}
