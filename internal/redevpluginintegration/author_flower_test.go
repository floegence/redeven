package redevpluginintegration

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/authoring"
	"github.com/floegence/redevplugin/v3/pkg/execution"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/manifest"
	"github.com/floegence/redevplugin/v3/pkg/permissions"
)

func authorConversationFixture(t *testing.T, provider config.AIProvider, ui ...string) *installedConversationFixture {
	t.Helper()
	return newInstalledConversationFixtureWith(t, provider, "fixture", installedConversationOptions{uiSource: ui, manifest: func(m map[string]any) {
		if len(ui) == 0 {
			return
		}
		methods := m["methods"].([]any)
		for _, raw := range methods {
			method := raw.(map[string]any)
			if method["method"] != "document.apply" {
				continue
			}
			confirmed := make(map[string]any)
			for k, v := range method {
				confirmed[k] = v
			}
			confirmed["method"] = "document.confirmedApply"
			confirmed["confirmation"] = map[string]any{"mode": "required"}
			m["methods"] = append(methods, confirmed)
			break
		}
	}, configure: func(options *Options) { configureAuthorConversation(t, options) }})
}

func configureAuthorConversation(t *testing.T, options *Options) {
	t.Helper()
	store, err := plugincreation.Open(filepath.Join(options.StateDir, "drafts.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	options.PluginCreation = plugincreation.New(store)
}

// Use the released source compiler and immutable artifact store. No preview
// Host, grants, capability dispatcher or package admission is simulated.
func stageAuthorConversation(t *testing.T, f *installedConversationFixture, request string, transforms ...func(map[string]any)) (plugincreation.Draft, context.Context, authoring.Owner, authoring.Artifact) {
	t.Helper()
	a := f.integration.author
	d, err := a.drafts.Create(f.ctx, f.meta, request)
	if err != nil {
		t.Fatal(err)
	}
	ctx, owner, err := a.context(f.ctx, f.meta)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = a.store.Initialize(ctx, owner, d.WorkspaceID, "conversation-preview", "Conversation preview", "web"); err != nil {
		t.Fatal(err)
	}
	w, err := a.store.Get(ctx, owner, d.WorkspaceID)
	if err != nil {
		t.Fatal(err)
	}
	archive, err := zip.NewReader(bytes.NewReader(f.packageBytes), int64(len(f.packageBytes)))
	if err != nil {
		t.Fatal(err)
	}
	for _, file := range archive.File {
		if file.FileInfo().IsDir() {
			continue
		}
		reader, err := file.Open()
		if err != nil {
			t.Fatal(err)
		}
		raw, err := io.ReadAll(reader)
		_ = reader.Close()
		if err != nil {
			t.Fatal(err)
		}
		if file.Name == "manifest.json" {
			var source map[string]any
			if err = json.Unmarshal(raw, &source); err != nil {
				t.Fatal(err)
			}
			source["schema_version"] = "redevplugin.source.v1"
			source["plugin"] = map[string]any{"slug": "conversation-preview", "display_name": "Conversation preview", "version": "1.0.0"}
			source["publisher"] = map[string]any{"display_name": "Local Generated"}
			for _, transform := range transforms {
				transform(source)
			}
			sourceRaw, _ := json.Marshal(source)
			if err = os.WriteFile(filepath.Join(w.SourceDirectory, "manifest.json"), sourceRaw, 0600); err != nil {
				t.Fatal(err)
			}
			_, raw, err = manifest.DecodeAuthorCanonical(bytes.NewReader(sourceRaw))
			if err != nil {
				t.Fatal(err)
			}
		}
		dest := filepath.Join(w.SourceDirectory, "dist", file.Name)
		if err = os.MkdirAll(filepath.Dir(dest), 0700); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(dest, raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	artifact, err := a.store.Capture(ctx, owner, d.WorkspaceID)
	if err != nil {
		t.Fatal(err)
	}
	return d, ctx, owner, artifact
}

func TestAuthorFlowerPreviewAdmitsConversationCapability(t *testing.T) {
	f := authorConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}})
	d, ctx, owner, artifact := stageAuthorConversation(t, f, "preview-capability")
	env, err := f.integration.author.environment(ctx, owner, d.WorkspaceID, f.meta)
	if err != nil {
		t.Fatal(err)
	}
	if err = env.Apply(ctx, artifact.ID); err != nil {
		t.Fatalf("apply Flower preview: %v", err)
	}
	if env.Snapshot().ArtifactID != artifact.ID || env.Snapshot().PluginInstanceID == "" {
		t.Fatalf("preview did not activate: %+v", env.Snapshot())
	}
}

func TestAuthorFlowerRebuildRestoresUnchangedConversation(t *testing.T) {
	f := authorConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}})
	d, ctx, owner, artifact := stageAuthorConversation(t, f, "rebuild")
	author := f.integration.author
	env, err := author.environment(ctx, owner, d.WorkspaceID, f.meta)
	if err != nil {
		t.Fatal(err)
	}
	p := *f
	p.ctx = ctx
	open := func(artifact authoring.Artifact) (any, any) {
		t.Helper()
		if err := env.Apply(ctx, artifact.ID); err != nil {
			t.Fatal(err)
		}
		p.installed = env.Snapshot().PluginInstanceID
		openConversationSurface(t, &p, env.Host(), nil)
		b, err := p.call("agent.conversation.bind", map[string]any{"object_key": "board", "profile": map[string]any{"id": "opponent", "methods": []string{}, "instructions": "Play."}})
		if err != nil {
			t.Fatal(err)
		}
		c, err := p.call("agent.conversation.open", map[string]any{"binding_id": b["binding_id"], "key": "game"})
		if err != nil {
			t.Fatal(err)
		}
		return b["binding_id"], c["conversation_id"]
	}
	b, c := open(artifact)
	w, err := author.store.Get(ctx, owner, d.WorkspaceID)
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{w.SourceDirectory, filepath.Join(w.SourceDirectory, "dist")} {
		path := filepath.Join(dir, "manifest.json")
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var m map[string]any
		if err = json.Unmarshal(raw, &m); err != nil {
			t.Fatal(err)
		}
		m["plugin"].(map[string]any)["version"] = "1.0.1"
		raw, err = json.Marshal(m)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(path, raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	next, err := author.store.Capture(ctx, owner, d.WorkspaceID)
	if err != nil {
		t.Fatal(err)
	}
	if bb, cc := open(next); bb != b || cc != c {
		t.Fatal("rebuild substituted a new binding or conversation")
	}
}

func TestAuthorDeclaredRoleUpgradeKeepsConsentPreferencesAndHistory(t *testing.T) {
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		reply := "Saved move H8"
		if bytes.Contains(raw, []byte("next move")) {
			if !bytes.Contains(raw, []byte("Explain the board in two sentences")) || bytes.Contains(raw, []byte("Saved move H8")) {
				t.Error("temporary request lost the new instructions or included saved history")
			}
			calls.Add(1)
			reply = "D4"
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, `data: {"type":"response.completed","response":{"id":"reply","status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":%q}]}]}}`+"\n\n", reply)
	}))
	defer provider.Close()
	f := authorConversationFixture(t, config.AIProvider{ID: "test", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}})
	d, ctx, owner, first := stageAuthorConversation(t, f, "declared-upgrade")
	author := f.integration.author
	env, err := author.environment(ctx, owner, d.WorkspaceID, f.meta)
	if err != nil {
		t.Fatal(err)
	}
	if err = env.Apply(ctx, first.ID); err != nil {
		t.Fatal(err)
	}
	p := *f
	p.ctx = ctx
	p.installed = env.Snapshot().PluginInstanceID
	openConversationSurface(t, &p, env.Host(), nil)
	oldFrame := p
	b, err := p.call("agent.conversation.bind", map[string]any{"object_key": "table", "profile": map[string]any{"id": "opponent", "methods": []string{}, "instructions": "Play."}})
	if err != nil {
		t.Fatal(err)
	}
	id := b["binding_id"].(string)
	member := pluginflower.Owner{User: f.meta.UserPublicID, Environment: f.meta.EndpointID, Installation: p.installed}
	const model = "test/deepseek-flash"
	reasoning := config.AIReasoningSelection{Level: config.AIReasoningLevelLow}
	chosen, err := f.store.SaveConversationPreferences(ctx, member, id, 0, pluginflower.ConversationPreferences{ModelID: model, ReasoningByModel: map[string]config.AIReasoningSelection{model: reasoning}})
	if err != nil {
		t.Fatal(err)
	}
	c, err := p.call("agent.conversation.open", map[string]any{"binding_id": id, "key": "saved"})
	if err != nil {
		t.Fatal(err)
	}
	receipt := map[string]any{"binding_id": id, "conversation_id": c["conversation_id"], "request_id": "opening"}
	if _, err = p.call("agent.conversation.send", map[string]any{"binding_id": id, "conversation_id": c["conversation_id"], "request_id": "opening", "text": "Record the opening move"}); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(15 * time.Second)
	for {
		r, err := p.call("agent.conversation.receipt", receipt)
		if err != nil || time.Now().After(deadline) || r["state"] == "failed" {
			t.Fatalf("saved turn did not complete: %v %v", r, err)
		}
		if r["state"] == "completed" {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	page, err := p.call("agent.conversation.client.read", map[string]any{"binding_id": id, "conversation_id": c["conversation_id"], "protocol": ai.PluginFlowerClientProtocol, "operation": "conversation.reply", "input_json": `{"request_id":"opening"}`})
	if err != nil || page["output_json"] != `{"state":"completed","text":"Saved move H8"}` {
		t.Fatalf("saved reply: %v %v", page, err)
	}
	w, err := author.store.Get(ctx, owner, d.WorkspaceID)
	if err != nil {
		t.Fatal(err)
	}
	roles := []byte(`[{"id":"opponent","object_key":"table","instructions":"Explain the board in two sentences.","methods":[]}]`)
	for _, path := range []string{filepath.Join(w.SourceDirectory, "dist", "agents.json"), filepath.Join(w.SourceDirectory, "ui", "agents.json")} {
		if err = os.WriteFile(path, roles, 0600); err != nil {
			t.Fatal(err)
		}
	}
	next, err := author.store.Capture(ctx, owner, d.WorkspaceID)
	if err != nil {
		t.Fatal(err)
	}
	if err = env.Apply(ctx, next.ID); err != nil {
		t.Fatal(err)
	}
	records, err := env.Host().ListPlugins(ctx)
	if err != nil || len(records) != 1 || records[0].PluginInstanceID != p.installed {
		t.Fatalf("preview replaced: %v %v", records, err)
	}
	openGrantedConversationSurface(t, &p, env.Host(), records[0])
	if _, err = oldFrame.call("agent.conversation.bind", map[string]any{"object_key": "table", "profile": map[string]any{"id": "opponent", "instructions": "Play.", "methods": []string{}}}); err == nil {
		t.Fatal("retired frame could still bind")
	}
	opened, err := p.call("agent.conversation.role.open", map[string]any{"role_id": "opponent"})
	if err != nil || opened["binding_id"] != id {
		t.Fatalf("binding changed: %v %v", opened, err)
	}
	settings, err := f.store.ConversationPreferences(ctx, member, id)
	if err != nil || settings.ModelID != chosen.ModelID || settings.ReasoningByModel[model] != reasoning || settings.Revision != chosen.Revision {
		t.Fatalf("preferences changed: %+v %v", settings, err)
	}
	out, err := p.call("agent.conversation.client.execute", map[string]any{"binding_id": id, "protocol": ai.PluginFlowerClientProtocol, "operation": "temporary.reply", "input_json": `{"text":"next move"}`})
	if err != nil || out["output_json"] != `{"text":"D4"}` || calls.Load() != 1 {
		t.Fatalf("reply: %v %v calls=%d", out, err, calls.Load())
	}
	rows, _, err := f.store.ConversationPage(ctx, member, id, "", false, 10)
	if err != nil || len(rows) != 1 || rows[0].ID != c["conversation_id"] {
		t.Fatalf("saved conversations changed: %v %v", rows, err)
	}
	historyInput, _ := json.Marshal(map[string]any{"thread_id": rows[0].ThreadID, "input": map[string]any{"limit": 10}})
	history, err := p.call("agent.conversation.client.read", map[string]any{"binding_id": id, "protocol": ai.PluginFlowerClientProtocol, "operation": "history.window", "input_json": string(historyInput)})
	text, _ := history["output_json"].(string)
	if err != nil || !strings.Contains(text, "Record the opening move") || !strings.Contains(text, "Saved move H8") || strings.Contains(text, "next move") {
		t.Fatalf("saved history after update: %s %v", text, err)
	}
	if _, err = p.call("agent.conversation.role.open", map[string]any{"role_id": "missing"}); err == nil {
		t.Fatal("opened undeclared role")
	}
	report, err := env.Inspect(ctx)
	if err != nil || report.LatestRejection == nil || report.LatestRejection.BusinessCode != "AGENT_ROLE_NOT_DECLARED" || report.LatestRejection.Method != "agent.conversation.role.open" || calls.Load() != 1 {
		t.Fatalf("inspection: %+v %v", report, err)
	}
}

func TestAuthorFlowerIsolationRevocationRestartAndDeletion(t *testing.T) {
	f := authorConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}})
	type preview struct {
		fixture               *installedConversationFixture
		draft                 plugincreation.Draft
		artifact              authoring.Artifact
		binding, conversation string
	}
	bind := func(f *installedConversationFixture) (string, string) {
		t.Helper()
		binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "same-object", "profile": map[string]any{"id": "assistant", "instructions": "Help", "methods": []string{}}})
		if err != nil {
			t.Fatal(err)
		}
		conversation, err := f.call("agent.conversation.open", map[string]any{"binding_id": binding["binding_id"], "key": "same-key"})
		if err != nil {
			t.Fatal(err)
		}
		return binding["binding_id"].(string), conversation["conversation_id"].(string)
	}
	formalBinding, formalConversation := bind(f)
	previews := []preview{}
	for _, name := range []string{"first", "second"} {
		d, ctx, owner, artifact := stageAuthorConversation(t, f, name)
		env, err := f.integration.author.environment(ctx, owner, d.WorkspaceID, f.meta)
		if err != nil {
			t.Fatal(err)
		}
		if err = env.Apply(ctx, artifact.ID); err != nil {
			t.Fatal(err)
		}
		p := *f
		p.ctx = ctx
		p.installed = env.Snapshot().PluginInstanceID
		// Formal grants must not be inherited by the preview.
		_, err = env.Host().CallInstalledCapability(ctx, host.InstalledCapabilityRequest{PluginInstanceID: p.installed, Method: "agent.conversation.bind", Params: map[string]any{"object_key": "same-object", "profile": map[string]any{"id": "assistant", "instructions": "Help", "methods": []any{}}}})
		if !errors.Is(err, permissions.ErrPermissionDenied) {
			t.Fatalf("preview inherited permission: %v", err)
		}
		openConversationSurface(t, &p, env.Host(), nil)
		binding, conversation := bind(&p)
		if binding == formalBinding || conversation == formalConversation {
			t.Fatal("preview reused installed conversation")
		}
		previews = append(previews, preview{&p, d, artifact, binding, conversation})
	}
	if previews[0].binding == previews[1].binding {
		t.Fatal("preview workspaces shared a binding")
	}
	p := previews[0]
	if _, err := p.fixture.call("agent.conversation.get", map[string]any{"binding_id": previews[1].binding, "conversation_id": previews[1].conversation}); err == nil {
		t.Fatal("cross-workspace conversation access")
	}
	scope := p.fixture.ctx
	request := p.fixture.gateway
	request.Method = "agent.conversation.observe"
	request.Params = map[string]any{"binding_id": p.binding, "conversation_id": p.conversation}
	observed, err := p.fixture.platform.CallPluginMethod(scope, request)
	if err != nil {
		t.Fatal(err)
	}
	records, err := p.fixture.platform.ListPlugins(scope)
	if err != nil || len(records) != 1 {
		t.Fatalf("preview inventory: %v %v", records, err)
	}
	r := records[0]
	if _, err = p.fixture.platform.RevokePermission(scope, host.RevokePermissionRequest{PluginInstanceID: r.PluginInstanceID, PermissionID: "agent.conversation.read", ExpectedPolicyRevision: r.PolicyRevision, ExpectedManagementRevision: r.ManagementRevision, ExpectedRevokeEpoch: r.RevokeEpoch}); err != nil {
		t.Fatal(err)
	}
	deadline, cancel := context.WithTimeout(scope, 5*time.Second)
	defer cancel()
	for {
		state, err := p.fixture.platform.GetExecution(deadline, observed.ExecutionID)
		if err != nil {
			t.Fatal(err)
		}
		if state.Status != execution.StatusRunning && state.Status != execution.StatusCancelRequested {
			break
		}
		select {
		case <-deadline.Done():
			t.Fatalf("revoked observer remains active: %+v", state)
		case <-time.After(10 * time.Millisecond):
		}
	}
	if _, err := p.fixture.call("agent.conversation.get", map[string]any{"binding_id": p.binding, "conversation_id": p.conversation}); err == nil {
		t.Fatal("revoked preview still authorized")
	}
	if _, err := f.call("agent.conversation.get", map[string]any{"binding_id": formalBinding, "conversation_id": formalConversation}); err != nil {
		t.Fatalf("preview revocation affected formal plugin: %v", err)
	}
	// A new Integration reconstructs routing from the released preview snapshot.
	options := f.integration.author.options
	if err = f.integration.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := New(t.Context(), options)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reopened.Close() })
	f.service.SetPluginFlowerHost(reopened.FlowerHost())
	f.integration = reopened
	p = previews[1]
	p.fixture.integration = reopened
	ctx, owner, err := reopened.author.context(f.ctx, f.meta)
	if err != nil {
		t.Fatal(err)
	}
	env, err := reopened.author.environment(ctx, owner, p.draft.WorkspaceID, f.meta)
	if err != nil {
		t.Fatal(err)
	}
	if env.Snapshot().ArtifactID != p.artifact.ID || env.Snapshot().PluginInstanceID != p.fixture.installed {
		t.Fatal("restart changed preview identity")
	}
	p.fixture.ctx = ctx
	openConversationSurface(t, p.fixture, env.Host(), nil)
	binding, conversation := bind(p.fixture)
	if binding != p.binding || conversation != p.conversation {
		t.Fatal("restart lost preview conversation")
	}
	f.meta.CanAdmin = false
	ctx, _, err = reopened.author.context(f.ctx, f.meta)
	if err != nil {
		t.Fatal(err)
	}
	formalRecords, err := reopened.host.ListPlugins(ctx)
	if err != nil || len(formalRecords) != 1 {
		t.Fatalf("formal inventory: %+v %v", formalRecords, err)
	}
	if _, err = reopened.host.UninstallPlugin(ctx, host.UninstallRequest{PluginInstanceID: f.installed, ExpectedManagementRevision: formalRecords[0].ManagementRevision, DeleteData: true}); !errors.Is(err, host.ErrActionDenied) {
		t.Fatalf("nonadmin deleted formal plugin: %v", err)
	}
	for range 2 {
		if err = reopened.author.RemoveWorkspace(ctx, f.meta, p.draft.WorkspaceID); err != nil {
			t.Fatal(err)
		}
	}
	ownerKey := pluginflower.Owner{User: f.meta.UserPublicID, Environment: f.meta.EndpointID, Installation: p.fixture.installed}
	for {
		b, err := f.store.Get(ctx, ownerKey, p.binding)
		if err != nil {
			t.Fatal(err)
		}
		if b.Lifecycle == "deleted" {
			break
		}
		select {
		case <-deadline.Done():
			t.Fatalf("deleted preview retained active binding: %+v", b)
		case <-time.After(10 * time.Millisecond):
		}
	}
	if _, err := p.fixture.call("agent.conversation.get", map[string]any{"binding_id": p.binding, "conversation_id": p.conversation}); err == nil {
		t.Fatal("deleted preview still usable")
	}
	formalOwner := pluginflower.Owner{User: f.meta.UserPublicID, Environment: f.meta.EndpointID, Installation: f.installed}
	if b, err := f.store.Get(ctx, formalOwner, formalBinding); err != nil || b.Lifecycle != "active" {
		t.Fatalf("preview deletion touched formal binding: %+v %v", b, err)
	}
}

// Browser acceptance keeps model output deterministic while using the real
// product authoring UI, published bridge/SDK, native dispatcher and Flower view.
func TestInstalledFlowerModelBrowser(t *testing.T) {
	if os.Getenv("REDEVEN_AUTHOR_FLOWER_BROWSER") != "1" {
		t.Skip("explicit browser qualification")
	}
	reports := t.TempDir()
	ui := buildPluginFlowerBrowser(t, t.Context(), reports)
	fixture := authorConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}, {ModelName: "deepseek-v4-pro"}}}, ui)
	draft, ctx, _, _ := stageAuthorConversation(t, fixture, "installed-model")
	qualifyGeneratedAuthorBrowser(t, ctx, fixture.integration, fixture.service, fixture.meta, draft.WorkspaceID, fixture.installed, true, reports, "scripts/check_plugin_installed_model.mjs")
}

func TestAuthorFlowerBrowser(t *testing.T) {
	if os.Getenv("REDEVEN_AUTHOR_FLOWER_BROWSER") != "1" {
		t.Skip("explicit browser qualification")
	}
	reports := os.Getenv("REDEVEN_AUTHOR_FLOWER_REPORT_DIR")
	if reports == "" {
		reports = t.TempDir()
	}
	if err := os.MkdirAll(reports, 0700); err != nil {
		t.Fatal(err)
	}
	var calls, nativeResults atomic.Int32
	var selectedModelUsed atomic.Bool
	var installedCall atomic.Value
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Model string           `json:"model"`
			Input []map[string]any `json:"input"`
			Tools []map[string]any `json:"tools"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		requestNumber := calls.Add(1)
		if body.Model == "deepseek-v4-pro" {
			selectedModelUsed.Store(true)
		}
		hasResult := false
		wantsApproval := false
		installedTurn := false
		installedResult := false
		for _, m := range body.Input {
			if m["type"] == "message" && m["role"] == "user" {
				raw, _ := json.Marshal(m)
				wantsApproval = bytes.Contains(raw, []byte("confirmed preview change"))
				installedTurn = installedTurn || bytes.Contains(raw, []byte("Read the installed document"))
				hasResult = false
			}
			if m["type"] == "function_call_output" {
				hasResult = true
				raw, _ := json.Marshal(m)
				if bytes.Contains(raw, []byte("browser-document-observed")) {
					nativeResults.Add(1)
					if id, ok := installedCall.Load().(string); ok && m["call_id"] == id {
						installedResult = true
					}
				}
			}
		}
		wanted := "document.read:"
		args := "{}"
		if wantsApproval {
			wanted = "document.confirmedApply:"
			args = `{"value":"preview-approval-verified"}`
		}
		var method string
		for _, tool := range body.Tools {
			description, _ := tool["description"].(string)
			if strings.HasPrefix(description, wanted) {
				method, _ = tool["name"].(string)
			}
		}
		reply := "preview-reply-verified browser-document-observed"
		if installedResult && body.Model == "deepseek-v4-pro" {
			reply = "installed-reply-verified browser-document-observed"
		}
		output := []any{map[string]any{"type": "message", "role": "assistant", "content": []any{map[string]any{"type": "output_text", "text": reply}}}}
		if !hasResult && method != "" {
			if installedTurn && body.Model == "deepseek-v4-pro" {
				installedCall.Store(fmt.Sprintf("preview-call-%d", requestNumber))
			}
			output = []any{map[string]any{"type": "function_call", "id": fmt.Sprintf("preview-tool-%d", requestNumber), "call_id": fmt.Sprintf("preview-call-%d", requestNumber), "name": method, "arguments": args}}
		}
		t.Logf("fixture call=%d model=%s installed=%t tool_output=%t installed_result=%t", requestNumber, body.Model, installedTurn, hasResult, installedResult)
		w.Header().Set("Content-Type", "text/event-stream")
		raw, _ := json.Marshal(map[string]any{"type": "response.completed", "response": map[string]any{"id": fmt.Sprintf("preview-reply-%d", requestNumber), "status": "completed", "output": output}})
		fmt.Fprintf(w, "data: %s\n\n", raw)
	}))
	defer provider.Close()
	ui := buildPluginFlowerBrowser(t, t.Context(), reports)
	f := authorConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}, {ModelName: "deepseek-v4-pro"}}}, ui)
	d, ctx, owner, artifact := stageAuthorConversation(t, f, "browser-preview")
	env, err := f.integration.author.environment(ctx, owner, d.WorkspaceID, f.meta)
	if err != nil {
		t.Fatal(err)
	}
	if err = env.Apply(ctx, artifact.ID); err != nil {
		t.Fatal(err)
	}
	p := *f
	p.ctx = ctx
	p.installed = env.Snapshot().PluginInstanceID
	// First-use acceptance starts without preview grants. The browser must review
	// capability facts and grant each permission through the trusted product UI.
	// Opening the surface itself requires grants. Leave it unopened until the
	// browser grants them through the exact preview's trusted settings.
	defer func() {
		if !t.Failed() {
			return
		}
		bindings, _ := f.store.InstallationBindings(context.Background(), f.meta.EndpointID, p.installed)
		for _, b := range bindings {
			conversations, _ := f.store.Conversations(context.Background(), b.Owner, b.ID)
			for _, c := range conversations {
				raw, _ := json.Marshal(map[string]any{"thread_id": c.ThreadID, "input": map[string]any{}})
				out, err := env.Host().CallInstalledCapability(ctx, host.InstalledCapabilityRequest{PluginInstanceID: p.installed,
					Method: "agent.conversation.client.read", Params: map[string]any{"binding_id": b.ID, "protocol": ai.PluginFlowerClientProtocol, "operation": "thread.get", "input_json": string(raw)}})
				if err != nil {
					t.Logf("preview diagnosis: %v", err)
					continue
				}
				var detail struct {
					Current struct {
						ErrorCode   string `json:"run_error_code"`
						ErrorDetail string `json:"run_error_detail"`
					} `json:"current"`
				}
				data, _ := out.Data.(map[string]any)
				outputJSON, _ := data["output_json"].(string)
				if json.Unmarshal([]byte(outputJSON), &detail) == nil {
					t.Logf("preview terminal failure: %s %s", detail.Current.ErrorCode, detail.Current.ErrorDetail)
				}
			}
		}
	}()
	qualifyGeneratedAuthorBrowser(t, ctx, f.integration, f.service, f.meta, d.WorkspaceID, p.installed, false, reports, "scripts/check_plugin_author_flower_browser.mjs")
	if calls.Load() < 4 || nativeResults.Load() == 0 {
		t.Fatalf("browser never completed native method and model roundtrip: %d", calls.Load())
	}
	if !selectedModelUsed.Load() {
		t.Fatal("trusted model selection never reached the provider")
	}
}
