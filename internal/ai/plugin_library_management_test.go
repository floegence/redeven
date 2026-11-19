package ai

import (
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

func TestPluginLibraryManageAndDownloadRequireSeparateGrants(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "bindings.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := newSendTurnTestServiceWithActivation(t, false, func(o *Options) { o.PluginFlower = store })
	defer s.Close()
	host := &pluginFlowerTestHost{}
	s.SetPluginFlowerHost(host)
	meta := testSendTurnMeta()
	ctx := t.Context()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "reader"}
	b, err := store.Bind(ctx, owner, "reader", "reader", "fp", []byte(`{"id":"reader","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	const prefix = "agent.conversation.library."
	call := func(m string, effect capability.Effect, args map[string]any, confirm bool, extra ...string) (any, error) {
		args["binding_id"] = b.ID
		permissions := append([]string{prefix + "read"}, extra...)
		src := capability.ExecutionBinding{Effect: effect, PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", TargetMethod: prefix + m, Confirmation: capability.ConfirmationEvidence{Confirmed: confirm}, Permissions: capability.PermissionEvidence{Granted: permissions}}
		return s.InvokePluginFlower(ctx, meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args})
	}
	create := map[string]any{"request_id": "create-original", "title": "Original"}
	if _, err = call("create", capability.EffectWrite, create, false); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("create without grant: %v", err)
	}
	v, err := call("create", capability.EffectWrite, create, false, prefix+"create")
	if err != nil {
		t.Fatal(err)
	}
	id := v.(libraryThread).ID
	v, err = call("create", capability.EffectWrite, create, false, prefix+"create")
	if err != nil || v.(libraryThread).ID != id {
		t.Fatalf("create retry: %v %v", v, err)
	}
	rename := map[string]any{"thread_id": id, "title": "Revised"}
	if _, err = call("rename", capability.EffectWrite, rename, false); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("rename without grant: %v", err)
	}
	if _, err = call("rename", capability.EffectWrite, rename, false, prefix+"manage"); err != nil {
		t.Fatal(err)
	}
	thread, err := s.GetThread(ctx, meta, id)
	if err != nil || thread.Title != "Revised" {
		t.Fatalf("native title: %v %v", thread, err)
	}
	u, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	scope, err := s.CreateUploadStagingScope(ctx, u, id)
	if err != nil {
		t.Fatal(err)
	}
	content := strings.Repeat("a line of evidence\n", 3800)
	name := "notes.txt"
	upload, err := s.SaveUpload(ctx, SaveUploadRequest{Owner: u, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Reader: strings.NewReader(content), DisplayName: name, UploadRequestID: "upload-file", ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(content))), ExpectedSizeBytes: int64(len(content)), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.SendUserTurn(ctx, meta, SendUserTurnRequest{ClientRequestID: "original-send", ThreadID: id, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Input: RunInput{Text: "Notes", Attachments: []RunAttachmentIn{{AttachmentID: upload.AttachmentID}}}})
	if err != nil {
		t.Fatal(err)
	}
	page, err := call("messages", capability.EffectRead, map[string]any{"thread_id": id}, false)
	if err != nil {
		t.Fatal(err)
	}
	var ref string
	for _, item := range page.(libraryPage[libraryMessage]).Items {
		if len(item.Attachments) == 1 && item.Attachments[0].Name == name {
			ref = item.ID
		}
	}
	if ref == "" {
		t.Fatal("missing attachment metadata")
	}
	args := map[string]any{"thread_id": id, "ref": ref, "index": 0}
	if _, err = call("attachment", capability.EffectRead, args, false); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("file without grant: %v", err)
	}
	const download = "agent.conversation.attachment.read"
	var all strings.Builder
	pages := 0
	for {
		v, err := call("attachment", capability.EffectRead, args, false, download)
		if err != nil {
			t.Fatal(err)
		}
		p := v.(pluginAttachmentPage)
		bytes, err := base64.StdEncoding.DecodeString(p.Data)
		if err != nil {
			t.Fatal(err)
		}
		all.Write(bytes)
		pages++
		if p.Next == "" {
			break
		}
		args["cursor"] = p.Next
	}
	if all.String() != content || pages < 2 {
		t.Fatalf("incomplete file: %d bytes, %d pages", all.Len(), pages)
	}
	host.revoked.Store(true)
	if _, err = call("attachment", capability.EffectRead, args, false, download); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("revoked download: %v", err)
	}
	host.revoked.Store(false)
	target := map[string]any{"thread_id": id}
	if _, err = call("delete", capability.EffectDelete, target, false, prefix+"manage"); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("unconfirmed deletion: %v", err)
	}
	// Delete an idle ordinary thread. A pending turn has its own stop/confirmation lifecycle.
	v, err = call("create", capability.EffectWrite, map[string]any{"request_id": "second"}, false, prefix+"create")
	if err != nil {
		t.Fatal(err)
	}
	target["thread_id"] = v.(libraryThread).ID
	if _, err = call("delete", capability.EffectDelete, target, true, prefix+"manage"); err != nil {
		t.Fatal(err)
	}
	if _, err = call("get", capability.EffectRead, target, false); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("deleted conversation visible: %v", err)
	}
}
