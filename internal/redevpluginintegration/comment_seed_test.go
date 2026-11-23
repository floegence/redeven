package redevpluginintegration

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/session"
)

func TestSeedVisualCommentWorkspace(t *testing.T) {
	root := os.Getenv("REDEVEN_VISUAL_COMMENT_FIXTURE")
	if root == "" {
		t.Skip("isolated product qualification")
	}
	if !filepath.IsAbs(root) {
		t.Fatal("absolute fixture directory required")
	}
	if err := os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	state := filepath.Join(root, "state", "local-environment")
	store, err := plugincreation.Open(filepath.Join(state, "apps", "plugin-creation", "drafts.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := plugincreation.New(store)
	meta := &session.Meta{ChannelID: "comment-test", EndpointID: "env_local", UserPublicID: "user_local", FloeApp: "com.floegence.redeven.agent", CodeSpaceID: "env-ui", CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true}
	opts := Options{StateDir: state, AgentHomeDir: root, PermissionPolicy: testPermissionPolicy(t, "execute_read_write"), RuntimePath: os.Getenv("REDEVEN_TEST_PLUGIN_RUNTIME"), PluginCreation: service, ResolveSessionMeta: func(id string) (*session.Meta, bool) { return meta, id == meta.ChannelID }}
	integration, err := New(t.Context(), opts)
	if err != nil {
		t.Fatal(err)
	}
	defer integration.Close()
	a := integration.author
	draft, err := service.Create(t.Context(), meta, "comment-replay")
	if err != nil {
		t.Fatal(err)
	}
	_, err = a.AuthorOperation(t.Context(), meta, draft.WorkspaceID, "initialize", map[string]any{"slug": "review-board", "display_name": "Review board", "template": "web"})
	if err != nil {
		t.Fatal(err)
	}
	ctx, owner, err := a.context(t.Context(), meta)
	if err != nil {
		t.Fatal(err)
	}
	ws, err := a.store.Get(ctx, owner, draft.WorkspaceID)
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{ws.SourceDirectory, filepath.Join(ws.SourceDirectory, "dist")} {
		if err := os.WriteFile(filepath.Join(dir, "ui", "index.html"), []byte(`<!doctype html><meta charset="utf-8"><title>Review board</title><style>body{margin:0;padding:3% 5%;font:15px system-ui;background:#181818;color:#ddd}main{width:62%;aspect-ratio:1;background-color:#38332a;background-image:linear-gradient(#998e7555 1px,transparent 1px),linear-gradient(90deg,#998e7555 1px,transparent 1px);background-size:7.14% 7.14%}</style><h3>Board review</h3><main aria-label="Board"></main><input aria-label="Board note"><label><input type="checkbox">Reviewed</label>`), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = a.store.Capture(ctx, owner, draft.WorkspaceID); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(root, "draft-id"), []byte(draft.ID), 0600); err != nil {
		t.Fatal(err)
	}
}
