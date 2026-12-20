package ai

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/tessiven"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
)

func TestFlowerRecoveryRejectsAuthorityFromAnotherResource(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	first, err := svc.CreateThread(t.Context(), meta, "First", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	second, err := svc.CreateThread(t.Context(), meta, "Second", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, candidate := range []struct{ name, thread, endpoint, namespace string }{
		{"thread", second.ThreadID, meta.EndpointID, meta.NamespacePublicID},
		{"endpoint", first.ThreadID, "another-environment", meta.NamespacePublicID},
		{"namespace", first.ThreadID, meta.EndpointID, "another-namespace"},
	} {
		t.Run(candidate.name, func(t *testing.T) {
			key := "recovery-" + candidate.name
			if err := svc.threadsDB.PutExecutionAuthority(t.Context(), threadstore.ExecutionAuthority{ThreadID: candidate.thread, RequestKey: key, EndpointID: candidate.endpoint, NamespacePublicID: candidate.namespace, UserPublicID: meta.UserPublicID, PermissionType: "approval_required"}); err != nil {
				t.Fatal(err)
			}
			_, err := svc.restoreFloretEffectRequest(t.Context(), flruntime.AgentRequest{ThreadID: identity.ThreadID(first.ThreadID), RequestKey: key, TurnKind: "qualification"})
			if !errors.Is(err, threadstore.ErrExecutionAuthorityConflict) {
				t.Fatalf("unrelated authority: %v", err)
			}
		})
	}
}

func TestSharedFlowerWorkspaceCreationAndTurnPrincipals(t *testing.T) {
	var replies atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		number := replies.Add(1)
		writeDeepSeekIntegrationTextResponse(writer, writer.(http.Flusher), fmt.Sprintf("reply-%d", number), fmt.Sprintf("workspace-confirmation-%d", number))
	}))
	defer provider.Close()
	library, err := tessiven.Open(filepath.Join(t.TempDir(), "canvases.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = library.Close() })
	svc := newSendTurnTestServiceWithActivation(t, false, func(opts *Options) {
		opts.WorkspaceRuntimeID = func() (string, error) { return "runtime-a", nil }
		opts.Tessiven = library
		opts.Config = &config.AIConfig{CurrentModelID: "deepseek/deepseek-flash", Providers: []config.AIProvider{{ID: "deepseek", Name: "DeepSeek", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}}}
		opts.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
	})
	association := cloudfixture.Association("runtime-a", "cloud-a")
	cfg := &config.Config{LocalEnvironmentPublicID: "runtime-a", CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: "cloud-a", BindingGeneration: 1}
	local, cloud := *testSendTurnMeta(), *testSendTurnMeta()
	local.EndpointID, local.NamespacePublicID, local.LocalAppSession = session.LocalEnvironmentEndpoint, session.LocalEnvironmentNamespace, true
	cloud.EndpointID, cloud.NamespacePublicID, cloud.CloudBinding = cfg.EnvironmentID, association.NamespacePublicID, association.Binding.BindingFence
	cloud.UserPublicID, cloud.ChannelID = "cloud-member", "cloud-channel"
	channelLifetime, closeChannel := context.WithCancel(t.Context())
	defer closeChannel()
	cloud.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: cfg.CloudAssociation.PublicKeyB64u, Lifetime: channelLifetime}
	svc.canReadLocalFlowerHistory = cfg.CanReadLocalFlowerHistory
	svc.canWriteSharedFlowerWorkspace = cfg.CanWriteSharedFlowerWorkspace
	svc.resolveExtensionSession = func(channel string) (*session.Meta, bool) { return &cloud, channel == cloud.ChannelID }
	owner, err := NewUploadOwner(cloud.EndpointID, cloud.UserPublicID, cloud.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	staged, err := svc.CreateUploadStagingScope(t.Context(), owner, "cloud-create")
	if err != nil {
		t.Fatal(err)
	}
	const name, text = "workspace.txt", "from Cloud"
	upload, err := svc.SaveUpload(t.Context(), SaveUploadRequest{Owner: owner, StagingScopeID: staged.StagingScopeID, StagingCapability: staged.Capability, UploadRequestID: "cloud-file", Reader: strings.NewReader(text), DisplayName: name, ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(text))), ExpectedSizeBytes: int64(len(text)), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
	if err != nil {
		t.Fatal(err)
	}
	created, err := svc.SendUserTurn(t.Context(), &cloud, SendUserTurnRequest{Create: &CreateThreadRequest{ClientRequestID: "cloud-create", Title: "Shared workspace"}, Input: RunInput{Text: "From Cloud", Attachments: []RunAttachmentIn{{AttachmentID: upload.AttachmentID}}}, StagingScopeID: staged.StagingScopeID, StagingCapability: staged.Capability})
	if err != nil {
		t.Fatal(err)
	}
	for _, meta := range []*session.Meta{&local, &cloud} {
		list, err := svc.ListThreads(t.Context(), meta, 2, "")
		if err != nil || len(list.Threads) != 1 || list.Threads[0].ThreadID != created.ThreadID {
			t.Fatalf("%s list: %+v %v", meta.ChannelID, list, err)
		}
		commands, err := svc.RunningCommands(t.Context(), meta, created.ThreadID)
		if err != nil || commands == nil || len(commands) != 0 {
			t.Fatalf("%s command inventory: %+v %v", meta.ChannelID, commands, err)
		}
		opened, err := svc.OpenHistoryAttachment(t.Context(), meta, created.ThreadID, created.TurnID, upload.AttachmentID)
		if err != nil {
			t.Fatal(err)
		}
		if data, err := os.ReadFile(opened.FilePath); err != nil || string(data) != text {
			t.Fatalf("attachment data differs: %v", err)
		}
	}
	waitForReply := func(reader *session.Meta, count int32) {
		t.Helper()
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			view, err := svc.GetThreadSummary(t.Context(), reader, created.ThreadID)
			if err != nil || view == nil {
				t.Fatalf("shared summary on %s: %+v %v", reader.ChannelID, view, err)
			}
			if view.RunStatus == "success" && view.LastMessagePreview == fmt.Sprintf("workspace-confirmation-%d", count) {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("missing completed reply %d on %s", count, reader.ChannelID)
	}
	if _, err := svc.RunningCommands(t.Context(), &cloud, "missing"); err == nil {
		t.Fatal("an absent thread appeared as an authorized empty inventory")
	}
	denied := cloud
	denied.CanExecute = false
	if _, err := svc.RunningCommands(t.Context(), &denied, created.ThreadID); !errors.Is(err, errRWXPermissionDenied) {
		t.Fatalf("shared history granted process access: %v", err)
	}
	waitForReply(&local, 1)
	if _, err := svc.SendUserTurn(t.Context(), &local, SendUserTurnRequest{ThreadID: created.ThreadID, ClientRequestID: "local-reply", Input: RunInput{Text: "From direct"}}); err != nil {
		t.Fatal(err)
	}
	for key, meta := range map[string]*session.Meta{"cloud-create": &cloud, "local-reply": &local} {
		authority, err := svc.threadsDB.GetExecutionAuthority(t.Context(), key)
		if err != nil || authority == nil || authority.EndpointID != meta.EndpointID || authority.UserPublicID != meta.UserPublicID || authority.ChannelID != meta.ChannelID {
			t.Fatalf("execution attribution for %s: %+v %v", key, authority, err)
		}
	}
	waitForReply(&cloud, 2)
	for _, meta := range []*session.Meta{&local, &cloud} {
		history, err := svc.GetFlowerThreadHistory(t.Context(), meta, created.ThreadID, FlowerHistoryRequest{})
		if err != nil {
			t.Fatal(err)
		}
		var transcripts []string
		for _, item := range history.Current.Items {
			if item.Kind == flruntime.ThreadItemAssistant && strings.HasPrefix(item.Text, "workspace-confirmation-") {
				transcripts = append(transcripts, item.Text)
			}
		}
		if len(transcripts) != 2 || transcripts[0] == transcripts[1] {
			t.Fatalf("expected two distinct model replies on %s; got %v (failure: %+v)", meta.ChannelID, transcripts, history.Current.Failure)
		}
	}
	request := flruntime.AgentRequest{ThreadID: identity.ThreadID(created.ThreadID), RequestKey: "cloud-create", TurnKind: "qualification"}
	if _, err := svc.restoreFloretEffectRequest(t.Context(), request); err != nil {
		t.Fatal(err)
	}
	prepared, err := svc.prepareThreadEffect(t.Context(), &cloud, "cloud-create", RunStartRequest{ThreadID: created.ThreadID, Options: RunOptions{PermissionType: "approval_required"}})
	if err != nil {
		t.Fatal(err)
	}
	forked, err := svc.ForkThreadWithOptions(t.Context(), &cloud, created.ThreadID, ForkThreadRequest{ClientRequestID: "cloud-fork"})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.RenameThread(t.Context(), &cloud, forked.ThreadID, "Shared fork"); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{created.ThreadID, forked.ThreadID} {
		if _, err := svc.SetThreadPinned(t.Context(), &cloud, id, true); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := svc.MovePinnedThread(t.Context(), &cloud, forked.ThreadID, created.ThreadID, "before"); err != nil {
		t.Fatal(err)
	}
	for _, meta := range []*session.Meta{&cloud, &local} {
		list, err := svc.ListThreads(t.Context(), meta, 5, "")
		if err != nil || len(list.Threads) != 2 || list.Threads[0].ThreadID != forked.ThreadID || list.Threads[0].Title != "Shared fork" || list.Threads[0].PinRank <= list.Threads[1].PinRank {
			t.Fatalf("pin order or title differs for %s: %+v %v", meta.ChannelID, list, err)
		}
	}
	cloud.CanWrite = false
	if _, err := svc.restoreFloretEffectRequest(t.Context(), request); err == nil {
		t.Fatal("recovery executed against a downgraded audience")
	}
	if _, err := svc.buildThreadEffectAgent(t.Context(), prepared); !errors.Is(err, errRWXPermissionDenied) {
		t.Fatalf("prepared model execution after downgrade: %v", err)
	}
	if _, release, err := prepared.builder.admitFloretProviderRequest(t.Context(), flprovider.Request{}); !errors.Is(err, errRWXPermissionDenied) {
		if release != nil {
			release()
		}
		t.Fatalf("model request admission after downgrade: %v", err)
	}
	if _, _, err := prepared.builder.authorizeToolExecutionFromSnapshot(t.Context(), "call", "file_read"); !errors.Is(err, errRWXPermissionDenied) {
		t.Fatalf("tool dispatch after downgrade: %v", err)
	}
	if _, err := svc.SendUserTurn(t.Context(), &cloud, SendUserTurnRequest{ThreadID: created.ThreadID, ClientRequestID: "revoked-reply", Input: RunInput{Text: "Denied"}}); err == nil {
		t.Fatal("history-only audience continued a workspace turn")
	}
	if err := svc.RenameThread(t.Context(), &cloud, forked.ThreadID, "Denied"); err == nil {
		t.Fatal("history-only audience changed the fork title")
	}
	if err := svc.DeleteThread(t.Context(), &cloud, forked.ThreadID, true); err == nil {
		t.Fatal("history-only audience deleted the fork")
	}
	if err := svc.DeleteThread(t.Context(), &local, created.ThreadID, true); err != nil {
		t.Fatal(err)
	}
	if authority, err := svc.threadsDB.GetExecutionAuthority(t.Context(), "cloud-create"); err != nil || authority != nil {
		t.Fatalf("deleted thread retained Cloud execution authority: %v", err)
	}
	if _, err := svc.threadsDB.GetThreadOwnedUpload(t.Context(), cloud.EndpointID, created.ThreadID, upload.AttachmentID); err == nil {
		t.Fatal("deleted thread retained its Cloud upload")
	}
	history, err := svc.GetFlowerThreadHistory(t.Context(), &cloud, forked.ThreadID, FlowerHistoryRequest{})
	if err != nil {
		t.Fatal(err)
	}
	var turn string
	for _, item := range history.Current.Items {
		if len(item.Attachments) != 0 {
			turn = item.TurnID.String()
			break
		}
	}
	opened, err := svc.OpenHistoryAttachment(t.Context(), &local, forked.ThreadID, turn, upload.AttachmentID)
	if err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(opened.FilePath); err != nil || string(data) != text {
		t.Fatalf("fork did not retain original attachment: %v", err)
	}
	cloud.CanWrite = true
	if _, _, err := prepared.builder.admitFloretProviderRequest(t.Context(), flprovider.Request{}); err == nil {
		t.Fatal("deleted chat admitted another request")
	}
	forkEffect, err := svc.prepareThreadEffect(t.Context(), &cloud, "fork-request", RunStartRequest{ThreadID: forked.ThreadID, Options: RunOptions{PermissionType: "approval_required"}})
	if err != nil {
		t.Fatal(err)
	}
	active, release, err := forkEffect.builder.admitFloretProviderRequest(t.Context(), flprovider.Request{})
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	closeChannel()
	select {
	case <-active.Done():
		if !errors.Is(context.Cause(active), errRWXPermissionDenied) {
			t.Fatalf("active request cancellation: %v", context.Cause(active))
		}
	case <-time.After(time.Second):
		t.Fatal("revoked channel retained its active model request")
	}
	if _, _, err := forkEffect.builder.admitFloretProviderRequest(t.Context(), flprovider.Request{}); !errors.Is(err, errRWXPermissionDenied) {
		t.Fatalf("closed channel admitted another request: %v", err)
	}
	release()
	cloud.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: cfg.CloudAssociation.PublicKeyB64u, Lifetime: t.Context()}
	if _, _, err := forkEffect.builder.admitFloretProviderRequest(t.Context(), flprovider.Request{}); !errors.Is(err, errRWXPermissionDenied) {
		t.Fatalf("replacement session revived an old admission: %v", err)
	}
	if err := svc.DeleteThread(t.Context(), &cloud, forked.ThreadID, true); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.threadsDB.GetThreadOwnedUpload(t.Context(), cloud.EndpointID, forked.ThreadID, upload.AttachmentID); err == nil {
		t.Fatal("last fork deletion retained a reference")
	}
}

func TestSharedWorkspaceSideConversationFollowsCreatorAndLiveParent(t *testing.T) {
	ctx := t.Context()
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		writeDeepSeekIntegrationTextResponse(w, w.(http.Flusher), "side-reply", "private confirmation")
	}))
	defer provider.Close()
	a := cloudfixture.Association("runtime-a", "cloud-a")
	cfg := &config.Config{LocalEnvironmentPublicID: a.RuntimePublicID, CloudAssociation: a, CloudID: a.CloudID, CloudOrigin: a.CloudOrigin, AccessPointOrigin: a.RegionOrigin, EnvironmentID: a.Binding.EnvPublicID, BindingGeneration: a.Binding.Generation}
	svc := newSendTurnTestServiceWithActivation(t, false, func(opts *Options) {
		opts.WorkspaceRuntimeID = func() (string, error) { return cfg.LocalEnvironmentPublicID, nil }
		opts.CanReadLocalFlowerHistory, opts.CanWriteSharedFlowerWorkspace = cfg.CanReadLocalFlowerHistory, cfg.CanWriteSharedFlowerWorkspace
		opts.Config = &config.AIConfig{SideThreadCreationEnabled: new(true), CurrentModelID: "deepseek/deepseek-flash", Providers: []config.AIProvider{{ID: "deepseek", Name: "DeepSeek", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}}}
		opts.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
	})
	local, member := *testSendTurnMeta(), *testSendTurnMeta()
	local.EndpointID, local.NamespacePublicID, local.LocalAppSession, local.LocalHostAccess = session.LocalEnvironmentEndpoint, session.LocalEnvironmentNamespace, true, "verified"
	member.EndpointID, member.NamespacePublicID, member.CloudBinding = cfg.EnvironmentID, a.NamespacePublicID, a.Binding.BindingFence
	member.ChannelID, member.UserPublicID = "cloud-first", "member"
	// Sharing a transport user ID does not make the local entry the cloud creator.
	local.UserPublicID = member.UserPublicID
	lifetime, revoke := context.WithCancel(ctx)
	defer revoke()
	member.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: a.PublicKeyB64u, Lifetime: lifetime}
	second := member
	second.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: a.PublicKeyB64u, Lifetime: ctx}
	second.ChannelID, second.UserPublicID = "cloud-second", "other"
	reader := member
	reader.ChannelID, reader.CanWrite, reader.CanExecute = "cloud-first-reader", false, false
	reader.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: a.PublicKeyB64u, Lifetime: ctx}
	if reader.PersonalOwner() != member.PersonalOwner() || local.PersonalOwner() == member.PersonalOwner() {
		t.Fatal("fixture must distinguish creator identity from channel and raw user")
	}
	svc.resolveExtensionSession = func(channel string) (*session.Meta, bool) {
		switch channel {
		case member.ChannelID:
			return &member, true
		case second.ChannelID:
			return &second, true
		case reader.ChannelID:
			return &reader, true
		}
		return nil, false
	}
	parent, err := svc.CreateThread(ctx, &local, "Shared parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	start := func(who *session.Meta, nonce string) string {
		t.Helper()
		req := StartSideTurnRequest{Nonce: nonce, StorageGeneration: svc.storageGeneration, Question: "Private question", ContextOnly: true}
		const name = "private.txt"
		text := "private file: " + nonce
		owner, err := NewUploadOwner(who.EndpointID, who.UserPublicID, who.ChannelID)
		if err != nil {
			t.Fatal(err)
		}
		staging, err := svc.CreateUploadStagingScope(ctx, owner, "side-draft:"+parent.ThreadID+":"+nonce)
		if err != nil {
			t.Fatal(err)
		}
		upload, err := svc.SaveUpload(ctx, SaveUploadRequest{Owner: owner, StagingScopeID: staging.StagingScopeID, StagingCapability: staging.Capability, UploadRequestID: nonce + "-file", Reader: strings.NewReader(text), DisplayName: name, ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(text))), ExpectedSizeBytes: int64(len(text)), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
		if err != nil {
			t.Fatal(err)
		}
		req.StagingScopeID, req.StagingCapability, req.AttachmentIDs = staging.StagingScopeID, staging.Capability, []string{upload.AttachmentID}
		req.ClientRequestID = req.boundRequestID(parent.ThreadID)
		ack, err := svc.StartSideTurn(ctx, who, parent.ThreadID, req)
		if err != nil {
			t.Fatalf("start %s: %v", nonce, err)
		}
		waitForFloretThreadIdle(t, svc.threadRuntime, identity.ThreadID(ack.ThreadID))
		bound, err := svc.OpenSideThread(ctx, who, parent.ThreadID, ack.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		view, err := svc.GetFlowerThreadHistory(bound, who, ack.ThreadID, FlowerHistoryRequest{})
		if err != nil {
			t.Fatal(err)
		}
		answered := false
		for _, row := range view.Current.Items {
			if row.Kind == flruntime.ThreadItemAssistant && row.Text == "private confirmation" {
				answered = true
			}
		}
		if !answered {
			t.Fatalf("no fixture answer: %+v", view.Current.Failure)
		}
		opened, err := svc.OpenHistoryAttachment(bound, who, ack.ThreadID, ack.TurnID, upload.AttachmentID)
		if err != nil {
			t.Fatalf("side attachment: %v", err)
		}
		if data, err := os.ReadFile(opened.FilePath); err != nil || string(data) != text {
			t.Fatalf("side attachment bytes: %v", err)
		}
		if _, err := svc.OpenHistoryAttachment(ctx, who, ack.ThreadID, ack.TurnID, upload.AttachmentID); err == nil {
			t.Fatal("bare side attachment")
		}
		if _, err := svc.restoreFloretEffectRequest(ctx, flruntime.AgentRequest{ThreadID: identity.ThreadID(ack.ThreadID), RequestKey: sideRequestKey("send", req.ClientRequestID), TurnKind: "qualification"}); err != nil {
			t.Fatal(err)
		}
		return ack.ThreadID
	}
	firstID, secondID := start(&member, "first"), start(&second, "second")
	for _, entry := range []struct {
		who          *session.Meta
		own, foreign string
	}{{&member, firstID, secondID}, {&second, secondID, firstID}, {&local, "", firstID}} {
		page, err := svc.ListSideThreads(ctx, entry.who, parent.ThreadID, 1, "")
		wantCount := 0
		if entry.own != "" {
			wantCount = 1
		}
		if err != nil || len(page.Threads) != wantCount || wantCount == 1 && page.Threads[0].ThreadID != entry.own || page.NextCursor != "" {
			t.Fatalf("private catalog: %+v %v", page, err)
		}
		if _, err := svc.OpenSideThread(ctx, entry.who, parent.ThreadID, entry.foreign); err == nil {
			t.Fatal("opened foreign side")
		}
		if _, err := svc.ListSideThreads(ctx, entry.who, parent.ThreadID, 1, entry.foreign); err == nil {
			t.Fatal("accepted foreign cursor")
		}
		if _, err := svc.GetFlowerThreadHistory(ctx, entry.who, entry.foreign, FlowerHistoryRequest{}); err == nil {
			t.Fatal("bare side history")
		}
		if r, err := svc.ReviewSideFamilyDeletion(ctx, entry.who, parent.ThreadID); err == nil || r != (SideDeletionReview{}) {
			t.Fatalf("mixed-owner review: %+v %v", r, err)
		}
	}
	bound, err := svc.OpenSideThread(ctx, &member, parent.ThreadID, firstID)
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := svc.workspaceForAdmission(bound, &member, SendUserTurnRequest{ThreadID: firstID, Options: RunOptions{PermissionType: "workspace"}})
	if err != nil || workspace.host.copyParentFile == nil {
		t.Fatalf("missing side file access: %v", err)
	}
	parentSpace, err := existingTaskFiles(svc.stateDir, parent.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(parentSpace.Scratch, "notes.txt"), []byte("shared"), 0600); err != nil {
		t.Fatal(err)
	}
	fetch := workspace.host.copyParentFile
	if _, err := fetch(ctx, &member, firstID, "notes.txt"); err != nil {
		t.Fatal(err)
	}
	for _, who := range []*session.Meta{&local, &reader, &second} {
		if _, err := fetch(ctx, who, firstID, "notes.txt"); err == nil {
			t.Fatal("foreign principal used side file access")
		}
	}
	if _, err := fetch(ctx, &member, secondID, "notes.txt"); err == nil {
		t.Fatal("copied into a different side conversation")
	}
	stream, err := svc.SubscribeFlowerLiveStream(bound, &member, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	for {
		envelope := flowerBackpressureEnvelope(t, stream)
		if envelope.BaselineComplete != nil && *envelope.BaselineComplete {
			if len(envelope.Summaries) != 1 || envelope.Summaries[0].ThreadID != firstID {
				t.Fatalf("side baseline: %+v", envelope.Summaries)
			}
			break
		}
	}
	revoke()
	if _, err := fetch(ctx, &member, firstID, "notes.txt"); err == nil {
		t.Fatal("side file access outlived its parent authorization")
	}
	select {
	case <-stream.subscriber.observerContext.Done():
	case <-time.After(time.Second):
		t.Fatal("an idle side reader outlived its cloud lease")
	}
	if _, err := svc.OpenSideThread(ctx, &second, parent.ThreadID, secondID); err != nil {
		t.Fatalf("another member's independent lease was retired: %v", err)
	}
	if _, err := svc.GetFlowerThreadHistory(bound, &reader, firstID, FlowerHistoryRequest{}); err == nil {
		t.Fatal("a different channel reused the retired binding")
	}
	readBound, err := svc.OpenSideThread(ctx, &reader, parent.ThreadID, firstID)
	if err != nil {
		t.Fatalf("creator could not reopen with a fresh read-only channel: %v", err)
	}
	view, err := svc.GetFlowerThreadHistory(readBound, &reader, firstID, FlowerHistoryRequest{})
	if err != nil || view.Current.ThreadID.String() != firstID || view.Thread.ReadOnlyReason != "workspace_history_only" {
		t.Fatalf("expected a read-only projection of the creator's child: %v %v", view, err)
	}
	if _, err := svc.GetFlowerControlPage(readBound, &reader, firstID, flruntime.ThreadReadingControlCursor{}); !errors.Is(err, errRWXPermissionDenied) {
		t.Fatalf("read-only controls must fail on authority, not cursor validity: %v", err)
	}
	if err := svc.DeleteSideConversation(ctx, &reader, parent.ThreadID, firstID, true); !errors.Is(err, errRWXPermissionDenied) {
		t.Fatalf("read-only creator could not be allowed to force-delete: %v", err)
	}
	page, err := svc.ListSideThreads(ctx, &reader, parent.ThreadID, 2, "")
	if err != nil || len(page.Threads) != 1 || page.Threads[0].ThreadID != firstID {
		t.Fatalf("expected the creator's child to remain: %v %v", page, err)
	}
	if _, err := svc.GetFlowerThreadHistory(bound, &member, firstID, FlowerHistoryRequest{}); err == nil {
		t.Fatal("revoked history")
	}
	deadline, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	if frame, err := stream.Next(deadline); err == nil || errors.Is(err, context.DeadlineExceeded) || frame != nil {
		t.Fatalf("revoked stream: %v %v", frame, err)
	}
}

func TestOrdinaryWorkspaceCatalogAcrossEntrySessions(t *testing.T) {
	association := cloudfixture.Association("runtime-a", "cloud-a")
	cfg := &config.Config{LocalEnvironmentPublicID: association.RuntimePublicID, CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: association.Binding.EnvPublicID, BindingGeneration: association.Binding.Generation}
	svc := newSendTurnTestServiceWithActivation(t, false, func(opts *Options) {
		opts.WorkspaceRuntimeID = func() (string, error) { return cfg.LocalEnvironmentPublicID, nil }
		opts.CanReadLocalFlowerHistory = cfg.CanReadLocalFlowerHistory
		opts.CanWriteSharedFlowerWorkspace = cfg.CanWriteSharedFlowerWorkspace
	})
	direct := *testSendTurnMeta()
	direct.EndpointID, direct.NamespacePublicID, direct.LocalAppSession = session.LocalEnvironmentEndpoint, session.LocalEnvironmentNamespace, true
	direct.ChannelID, direct.LocalHostAccess = "direct", "verified"
	gateway := direct
	gateway.ChannelID, gateway.LocalHostAccess, gateway.LocalLoginID = "gateway", "", "gateway-login"
	cloud := *testSendTurnMeta()
	cloud.ChannelID, cloud.UserPublicID = "cloud", "cloud-member"
	cloud.EndpointID, cloud.NamespacePublicID, cloud.CloudBinding = cfg.EnvironmentID, association.NamespacePublicID, association.Binding.BindingFence
	cloud.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: association.PublicKeyB64u, Lifetime: t.Context()}
	members := []*session.Meta{&direct, &gateway, &cloud}
	project := t.TempDir()
	ids := make([]string, 0, len(members))
	want := map[string]string{}
	check := func() {
		t.Helper()
		for _, member := range members {
			list, err := svc.ListThreads(t.Context(), member, 10, "")
			if err != nil || len(list.Threads) != len(want) {
				t.Fatalf("%s catalog: %+v, %v", member.ChannelID, list, err)
			}
			seen := map[string]bool{}
			for _, row := range list.Threads {
				if row.ProjectDir != project || row.WorkingDir != project {
					t.Fatalf("%s lost directory grouping: project %q, working %q, want %q", member.ChannelID, row.ProjectDir, row.WorkingDir, project)
				}
				history, err := svc.GetFlowerThreadHistory(t.Context(), member, row.ThreadID, FlowerHistoryRequest{})
				if err != nil || history.Thread.ProjectDir != project || history.Thread.WorkingDir != project {
					t.Fatalf("%s lost the opened thread directory: %v", member.ChannelID, err)
				}
				if title, ok := want[row.ThreadID]; !ok || title != row.Title || seen[row.ThreadID] {
					t.Fatalf("%s: unexpected conversation %s %q", member.ChannelID, row.ThreadID, row.Title)
				}
				seen[row.ThreadID] = true
			}
		}
	}
	check()
	for _, member := range members {
		row, err := svc.CreateThread(t.Context(), member, member.ChannelID, "", "", project)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, row.ThreadID)
		want[row.ThreadID] = member.ChannelID
		check()
	}
	viewer := cloud
	viewer.CanWrite, viewer.CanExecute = false, false
	readOnly, err := svc.GetThreadSummary(t.Context(), &viewer, ids[0])
	if err != nil || readOnly == nil || readOnly.WorkingDir != "" || readOnly.ProjectDir != "" || readOnly.ReadOnlyReason != "workspace_history_only" {
		t.Fatalf("unexpected history-only directory metadata: %+v %v", readOnly, err)
	}
	for _, subscriber := range []*session.Meta{&cloud, &viewer} {
		stream, err := svc.SubscribeFlowerLiveStream(t.Context(), subscriber, FlowerLiveStreamRequest{})
		if err != nil {
			t.Fatal(err)
		}
		func() {
			defer stream.Close()
			wantPath := project
			if !subscriber.CanWrite {
				wantPath = ""
			}
			await := func(title string) {
				t.Helper()
				for {
					for _, row := range flowerBackpressureEnvelope(t, stream).Summaries {
						if row.ThreadID == ids[0] && row.Title == title {
							if row.ProjectDir != wantPath || row.WorkingDir != wantPath {
								t.Fatalf("live directories for %q: %q, %q", title, row.ProjectDir, row.WorkingDir)
							}
							return
						}
					}
				}
			}
			await(want[ids[0]])
			title := want[ids[0]] + " updated"
			if err := svc.RenameThread(t.Context(), &direct, ids[0], title); err != nil {
				t.Fatal(err)
			}
			await(title)
			want[ids[0]] = title
		}()
	}
	for index, member := range members {
		id := ids[(index+1)%len(ids)]
		title := "Renamed from " + member.ChannelID
		if err := svc.RenameThread(t.Context(), member, id, title); err != nil {
			t.Fatal(err)
		}
		want[id] = title
		check()
	}
	for index, member := range members {
		id := ids[(index+2)%len(ids)]
		if err := svc.DeleteThread(t.Context(), member, id, true); err != nil {
			t.Fatal(err)
		}
		delete(want, id)
		check()
	}
}

func TestMemberCloudHistoryKeepsBothPartitionsAndRevokesCursors(t *testing.T) {
	svc := newSendTurnTestServiceWithActivation(t, false, func(opts *Options) {
		opts.WorkspaceRuntimeID = func() (string, error) { return "runtime-a", nil }
	})
	association := cloudfixture.Association("runtime-a", "cloud-a")
	cfg := &config.Config{LocalEnvironmentPublicID: "runtime-a", CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: "cloud-a", BindingGeneration: 1}
	svc.canReadLocalFlowerHistory = cfg.CanReadLocalFlowerHistory
	local := *testSendTurnMeta()
	local.LocalAppSession = true
	local.EndpointID, local.NamespacePublicID = session.LocalEnvironmentEndpoint, session.LocalEnvironmentNamespace
	cloud := *testSendTurnMeta()
	cloud.EndpointID, cloud.NamespacePublicID = cfg.EnvironmentID, association.NamespacePublicID
	cloud.ChannelID, cloud.UserPublicID = "cloud-channel", "cloud-viewer"
	cloud.CloudBinding = association.Binding.BindingFence
	cloud.CloudSession = &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: cfg.CloudAssociation.PublicKeyB64u, Lifetime: t.Context()}
	var historicalID string
	for _, fixture := range []struct {
		meta *session.Meta
		name string
	}{{&local, "local history"}, {&cloud, "Cloud history"}} {
		created, err := svc.CreateThread(t.Context(), fixture.meta, fixture.name, "", "", "")
		if err != nil {
			t.Fatal(err)
		}
		if fixture.meta == &cloud {
			historicalID = created.ThreadID
		}
	}
	cloud.CanWrite, cloud.CanExecute = false, false
	shared, err := svc.ListThreads(t.Context(), &cloud, 20, "")
	if err != nil || len(shared.Threads) != 2 {
		t.Fatalf("member history: %+v, %v", shared, err)
	}
	localList, err := svc.ListThreads(t.Context(), &local, 20, "")
	if err != nil || len(localList.Threads) != 1 {
		t.Fatalf("local history: %+v, %v", localList, err)
	}
	id := localList.Threads[0].ThreadID
	seenRevision := localList.Threads[0].FlowerActivity.ActivityRevision
	if _, err := svc.MarkFlowerRead(t.Context(), &cloud, id, FlowerMarkReadRequest{Snapshot: &FlowerReadRequestSnapshot{ActivityRevision: &seenRevision}}); err != nil {
		t.Fatal(err)
	}
	records, err := svc.FlowerReadRecords(t.Context(), &local, localList.Threads)
	if err != nil || seenRevision <= 0 || records[id].LastSeenActivityRevision != seenRevision {
		t.Fatalf("local reader after Cloud acknowledgement: got %v want %d: %v", records[id], seenRevision, err)
	}
	readOnly, err := svc.GetThreadSummary(t.Context(), &cloud, id)
	if err != nil || readOnly == nil || readOnly.ReadOnlyReason != "workspace_history_only" || readOnly.WorkingDir != "" || readOnly.ProjectDir != "" {
		t.Fatalf("shared history presentation: %+v %v", readOnly, err)
	}
	if detail, err := svc.GetFlowerThreadDetail(t.Context(), &cloud, id); err != nil || detail != nil {
		t.Fatalf("history-only audience received the internal execution view: %v", err)
	}
	if _, err := svc.GetTaskFiles(t.Context(), &cloud, id, ""); err == nil {
		t.Fatal("history audience enumerated the thread's working files")
	}
	stream, err := svc.SubscribeFlowerLiveStream(t.Context(), &cloud, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	seen := map[string]bool{}
	baselineReceipt := false
	for len(seen) < len(shared.Threads) || !baselineReceipt {
		frame := flowerBackpressureEnvelope(t, stream)
		if frame.Kind == FlowerLiveStreamViewerReadState && frame.ThreadID == id {
			if frame.ReadStatus == nil || frame.ReadStatus.ReadState.LastSeenActivityRevision != seenRevision {
				t.Fatalf("Cloud receipt on reconnect: %+v", frame.ReadStatus)
			}
			baselineReceipt = true
		}
		for _, row := range frame.Summaries {
			seen[row.ThreadID] = true
		}
	}
	if !seen[id] || !seen[historicalID] {
		t.Fatalf("wrong live baseline: %v", seen)
	}
	if err := svc.RenameThread(t.Context(), &local, id, "updated locally"); err != nil {
		t.Fatal(err)
	}
	for {
		frame := flowerBackpressureEnvelope(t, stream)
		if len(frame.Summaries) == 1 && frame.Summaries[0].ThreadID == id && frame.Summaries[0].Title == "updated locally" {
			if frame.Summaries[0].ReadOnlyReason != "workspace_history_only" || frame.Summaries[0].WorkingDir != "" {
				t.Fatal("live summary discarded the viewer's access scope")
			}
			break
		}
	}
	owner, err := NewUploadOwner(local.EndpointID, local.UserPublicID, local.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	staging, err := svc.CreateUploadStagingScope(t.Context(), owner, id)
	if err != nil {
		t.Fatal(err)
	}
	const body, name = "shared after admission\n", "notes.txt"
	upload, err := svc.SaveUpload(t.Context(), SaveUploadRequest{Owner: owner, StagingScopeID: staging.StagingScopeID, StagingCapability: staging.Capability, Reader: strings.NewReader(body), DisplayName: name, UploadRequestID: "attachment-evidence", ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(body))), ExpectedSizeBytes: int64(len(body)), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.OpenHistoryAttachment(t.Context(), &cloud, id, "not-admitted", upload.AttachmentID); err == nil {
		t.Fatal("history grant opened a staged upload")
	}
	receipt, err := svc.SendUserTurn(t.Context(), &local, SendUserTurnRequest{ThreadID: id, ClientRequestID: "local-shared-update", StagingScopeID: staging.StagingScopeID, StagingCapability: staging.Capability, Input: RunInput{Text: "test activity", Attachments: []RunAttachmentIn{{AttachmentID: upload.AttachmentID}}}})
	if err != nil {
		t.Fatal(err)
	}
	for {
		frame := flowerBackpressureEnvelope(t, stream)
		if frame.ThreadID == id && frame.FactsOnly && frame.Update != nil && frame.Update.TurnID.String() == receipt.TurnID {
			break
		}
	}
	updated, err := svc.GetThreadSummary(t.Context(), &local, id)
	if err != nil || updated == nil || updated.FlowerActivity.ActivityRevision <= seenRevision {
		t.Fatalf("missing new activity for shared receipt: %+v %v", updated, err)
	}
	confirmed, err := svc.MarkFlowerRead(t.Context(), &local, id, FlowerMarkReadRequest{Snapshot: &FlowerReadRequestSnapshot{ActivityRevision: &updated.FlowerActivity.ActivityRevision}})
	if err != nil {
		t.Fatal(err)
	}
	for {
		frame := flowerBackpressureEnvelope(t, stream)
		if frame.Kind == FlowerLiveStreamViewerReadState && frame.ThreadID == id {
			if frame.ReadStatus == nil || frame.ReadStatus.ReadState != confirmed.ReadStatus.ReadState {
				t.Fatalf("live receipt on Cloud: %+v", frame.ReadStatus)
			}
			break
		}
	}
	if history, err := svc.GetFlowerThreadHistory(t.Context(), &cloud, id, FlowerHistoryRequest{}); err != nil || history.Thread.ThreadID != id || history.Thread.ReadOnlyReason != "workspace_history_only" {
		t.Fatalf("open local history: %v", err)
	}
	if _, err := svc.GetFlowerHistoryBody(t.Context(), &cloud, id, FlowerHistoryBodyRequest{ItemID: "thought", SourceID: "thought", Field: flruntime.ThreadBodyReasoning}); !errors.Is(err, flruntime.ErrThreadNotFound) {
		t.Fatalf("read-only workspace history must not authorize thinking details: %v", err)
	}
	controls, err := svc.GetFlowerThreadHistory(t.Context(), &cloud, id, FlowerHistoryRequest{ReadingTail: true})
	if err != nil || controls.Thread.ReadOnlyReason != "workspace_history_only" || controls.Thread.StopScope != nil || controls.Thread.WaitingPrompt != nil || len(controls.Current.RestoredInputs) != 0 || len(controls.Current.Queue) != 0 || controls.Window.QueuedCount != nil || controls.Window.ChildCount != nil || controls.Window.ControlContinuations != nil {
		t.Fatalf("shared reading controls exposed execution state: %v", err)
	}
	if _, err := svc.GetFlowerControlPage(t.Context(), &cloud, id, flruntime.ThreadReadingControlCursor{}); !errors.Is(err, flruntime.ErrThreadNotFound) {
		t.Fatalf("shared controls did not enforce ownership: %v", err)
	}
	if _, err := svc.GetFlowerChildPage(t.Context(), &cloud, id, FlowerChildPageInput{IncludeHighlights: true}); !errors.Is(err, flruntime.ErrThreadNotFound) {
		t.Fatalf("shared child page did not enforce ownership: %v", err)
	}
	pageInput := FlowerNodePageInput{Direction: flruntime.ThreadWindowBefore, Limit: 40}
	page, err := svc.GetFlowerNodePage(t.Context(), &cloud, id, pageInput)
	if err != nil || page.ThreadID.String() != id || len(page.Nodes) == 0 {
		t.Fatalf("shared reading page unavailable: %v", err)
	}
	opened, err := svc.OpenHistoryAttachment(t.Context(), &cloud, id, receipt.TurnID, upload.AttachmentID)
	if err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(opened.FilePath); err != nil || string(data) != body {
		t.Fatalf("downloaded attachment differs: %v", err)
	}
	if _, err := svc.OpenHistoryAttachment(t.Context(), &cloud, id, "another-turn", upload.AttachmentID); err == nil {
		t.Fatal("attachment opened for another turn")
	}
	if _, err := svc.SendUserTurn(t.Context(), &cloud, SendUserTurnRequest{ThreadID: id, ClientRequestID: "read-only", Input: RunInput{Text: "continue"}}); err == nil {
		t.Fatal("reader sent a turn")
	}
	first, err := svc.ListThreads(t.Context(), &cloud, 1, "")
	if err != nil || first.NextCursor == "" {
		t.Fatalf("page 1: %+v, %v", first, err)
	}
	other := cloud
	other.ChannelID += "-new"
	if _, err := svc.ListThreads(t.Context(), &other, 1, first.NextCursor); err == nil {
		t.Fatal("cursor survived reconnect")
	}
	cfg.CloudAssociation.Enabled = false
	if _, err := svc.FlowerReadRecords(t.Context(), &cloud, localList.Threads); !errors.Is(err, ErrFlowerReadThreadNotFound) {
		t.Fatalf("stale projection after revocation: %v", err)
	}
	if _, err := svc.GetFlowerNodePage(t.Context(), &cloud, id, pageInput); err == nil {
		t.Fatal("reading page survived revocation")
	}
	if _, err := svc.OpenHistoryAttachment(t.Context(), &cloud, id, receipt.TurnID, upload.AttachmentID); err == nil {
		t.Fatal("attachment survived revocation")
	}
	if _, err := stream.Next(t.Context()); err == nil {
		t.Fatal("stream survived revocation")
	}
	if _, err := svc.ListThreads(t.Context(), &cloud, 1, first.NextCursor); err == nil {
		t.Fatal("cursor survived revocation")
	}
	if row, err := svc.GetThreadSummary(t.Context(), &cloud, id); err != nil || row != nil {
		t.Fatalf("revoked summary: %+v, %v", row, err)
	}
}
