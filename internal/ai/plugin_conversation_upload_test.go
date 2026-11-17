package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/pluginflower"
)

func TestPluginFlowerUploadRetryIntegrityAndBindingIsolation(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin"}
	binding, err := store.Bind(t.Context(), owner, "one", "assistant", "fp", json.RawMessage(`{"id":"assistant","instructions":"","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	conversation, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, binding.ID, "main", "Attachments")
	if err != nil {
		t.Fatal(err)
	}
	ctx, _, err := svc.pluginConversationContext(t.Context(), meta, owner, binding.ID)
	if err != nil {
		t.Fatal(err)
	}
	uploadOwner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	scope, err := svc.CreateUploadStagingScope(ctx, uploadOwner, conversation.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	data := []byte("A bounded and private attachment\n")
	name := "notes.txt"
	digest := sha256.Sum256(data)
	nameDigest := sha256.Sum256([]byte(name))
	input := pluginUploadBegin{pluginUploadScope: pluginUploadScope{scope.StagingScopeID, scope.Capability}, RequestID: "same-request", Name: name, MediaType: "text/plain", Source: "uploaded_file", SHA256: hex.EncodeToString(digest[:]), NameSHA256: hex.EncodeToString(nameDigest[:]), Size: int64(len(data))}
	caller := pluginClientScope{svc, meta, owner, binding.ID}
	started, err := svc.beginPluginUpload(ctx, caller, input)
	if err != nil {
		t.Fatal(err)
	}
	foreign := caller
	foreign.bindingID = "another-binding"
	if _, err := svc.appendPluginUpload(foreign, pluginUploadChunk{ID: started.ID, Bytes: data}); err == nil {
		t.Fatal("cross-binding chunk accepted")
	}
	chunk := pluginUploadChunk{ID: started.ID, Bytes: data}
	for range 2 {
		ack, err := svc.appendPluginUpload(caller, chunk)
		if err != nil || ack.Offset != int64(len(data)) {
			t.Fatalf("idempotent chunk: %+v %v", ack, err)
		}
	}
	if _, err := svc.appendPluginUpload(caller, pluginUploadChunk{ID: started.ID, Offset: 0, Bytes: []byte("different")}); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("changed chunk replay: %v", err)
	}
	uploaded, err := svc.finishPluginUpload(ctx, caller, started.ID)
	if err != nil {
		t.Fatal(err)
	}
	retry, err := svc.finishPluginUpload(ctx, caller, started.ID)
	if err != nil || retry.AttachmentID != uploaded.AttachmentID {
		t.Fatalf("finish replay: %+v %v", retry, err)
	}
	if _, err := svc.OpenStagingUpload(t.Context(), uploadOwner, scope.StagingScopeID, scope.Capability, uploaded.AttachmentID); err == nil {
		t.Fatal("ordinary staging read exposed plugin attachment")
	}
	opened, err := svc.OpenStagingUpload(ctx, uploadOwner, scope.StagingScopeID, scope.Capability, uploaded.AttachmentID)
	if err != nil {
		t.Fatal(err)
	}
	bytes, err := pluginOpenedUploadChunk(opened, 0)
	if err != nil || string(bytes.Bytes) != string(data) {
		t.Fatalf("retained bytes: %v", err)
	}
	// Losing a transport buffer does not lose the canonical idempotency key.
	if err := svc.abortPluginUpload(caller, started.ID); err != nil {
		t.Fatal(err)
	}
	restarted, err := svc.beginPluginUpload(ctx, caller, input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.appendPluginUpload(caller, pluginUploadChunk{ID: restarted.ID, Bytes: data}); err != nil {
		t.Fatal(err)
	}
	recovered, err := svc.finishPluginUpload(ctx, caller, restarted.ID)
	if err != nil || recovered.AttachmentID != uploaded.AttachmentID {
		t.Fatalf("recover canonical upload: %+v %v", recovered, err)
	}
}

func TestPluginUploadIdleExpiryAndRevocationReleaseBuffersWithoutAnObserver(t *testing.T) {
	svc := &Service{pluginUploads: map[string]*pluginUploadTransport{}}
	canceled := make(chan struct{})
	expired := &pluginUploadTransport{bindingID: "binding", data: []byte("private"), expires: time.Now().Add(-time.Second), cancel: func() { close(canceled) }}
	svc.pluginUploads["expired"] = expired
	svc.expirePluginUpload("expired", expired)
	if len(svc.pluginUploads) != 0 || expired.data != nil {
		t.Fatal("expired buffer retained")
	}
	select {
	case <-canceled:
	default:
		t.Fatal("active upload not canceled")
	}
	revoked := &pluginUploadTransport{owner: pluginflower.Owner{Installation: "revoked"}, data: []byte("private"), validate: func(context.Context) error { return pluginflower.ErrUnavailable }}
	retained := &pluginUploadTransport{owner: pluginflower.Owner{Installation: "retained"}, data: []byte("keep"), validate: func(context.Context) error { return nil }}
	svc.pluginUploads["revoked"] = revoked
	svc.pluginUploads["retained"] = retained
	svc.revalidatePluginUploads(t.Context(), "revoked")
	if svc.pluginUploads["revoked"] != nil || revoked.data != nil || svc.pluginUploads["retained"] != retained {
		t.Fatal("revocation scope incorrect")
	}
	svc.closePluginUploads("")
}
