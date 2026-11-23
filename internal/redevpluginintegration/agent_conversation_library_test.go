package redevpluginintegration

import (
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
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/permissions"
)

func TestInstalledUnifiedFlowerConsumers(t *testing.T) {
	if os.Getenv("REDEVEN_PLUGIN_UNIFIED_FLOWER_BROWSER") != "1" {
		t.Skip("requires the UI dependencies and Chromium")
	}
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			return
		}
		text := "Original notes received"
		if strings.Contains(string(raw), "Summarize the private request") {
			text = "Business result"
		} else if strings.Contains(string(raw), "Continue the shared notes") {
			text = "Shared reply"
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, `data: {"type":"response.completed","response":{"id":"reply","status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":%q}]}]}}`+"\n\n", text)
	}))
	defer provider.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()
	dir := t.TempDir()
	ui := buildFlowerConsumer(t, ctx, dir, "--build-unified")
	model := config.AIProvider{ID: "fixture", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}
	t.Run("business_without_library_access", func(t *testing.T) {
		work := t.TempDir()
		ui := buildFlowerConsumer(t, ctx, work, "--build-business")
		f := newInstalledConversationFixtureWith(t, model, "test", installedConversationOptions{uiSource: []string{ui}, agents: "testdata/unified-flower-role", authorMethods: []string{"role.open", "open", "send", "result", "events.read", "close"}})
		if _, err := f.service.CreateThread(ctx, f.meta, "Private native notes", "", "", ""); err != nil {
			t.Fatal(err)
		}
		runInstalledFlowerConsumer(t, ctx, f, work, "--run-business", "")
	})
	t.Run("share_only_one_native_conversation", func(t *testing.T) {
		work := t.TempDir()
		ui := buildFlowerConsumer(t, ctx, work, "--build-selected")
		f := newInstalledConversationFixtureWith(t, model, "test", installedConversationOptions{uiSource: []string{ui}, agents: "testdata/unified-flower-role", authorMethods: []string{"role.open", "pick", "history", "body", "window"}})
		native, err := f.service.CreateThread(ctx, f.meta, "Shared notebook", "", "", "")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.service.CreateThread(ctx, f.meta, "Unshared notebook", "", "", ""); err != nil {
			t.Fatal(err)
		}
		if _, err := f.service.SendUserTurn(ctx, f.meta, ai.SendUserTurnRequest{ThreadID: native.ThreadID, StorageGeneration: f.service.StorageGeneration(), ClientRequestID: "selected-native-input", Input: ai.RunInput{Text: "Selected text"}}); err != nil {
			t.Fatal(err)
		}
		runInstalledFlowerConsumer(t, ctx, f, work, "--run-selected", "")
	})
	f := newInstalledConversationFixtureWith(t, model, "test", installedConversationOptions{uiSource: []string{ui}, agents: "testdata/unified-flower-role", grants: []string{"agent.conversation.library.read", "agent.conversation.library.send"}})
	native, err := f.service.CreateThread(ctx, f.meta, "Native notes", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.service.SendUserTurn(ctx, f.meta, ai.SendUserTurnRequest{ThreadID: native.ThreadID, StorageGeneration: f.service.StorageGeneration(), ClientRequestID: "original-native-input", Input: ai.RunInput{Text: "Notes from the native client"}})
	if err != nil {
		t.Fatal(err)
	}
	report := filepath.Join(dir, "consumer.json")
	runInstalledFlowerConsumer(t, ctx, f, dir, "--run-unified", report)
	data, err := os.ReadFile(report)
	if err != nil {
		t.Fatal(err)
	}
	var observed struct {
		SharedItem string `json:"sharedItem"`
		NativeItem string `json:"nativeItem"`
	}
	if err := json.Unmarshal(data, &observed); err != nil {
		t.Fatal(err)
	}
	history, err := f.service.GetFlowerHistoryPage(ctx, f.meta, native.ThreadID, flruntime.ThreadItemPageInput{})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{observed.NativeItem: "Notes from the native client", observed.SharedItem: "Shared reply"}
	if observed.NativeItem == "" || observed.SharedItem == "" || len(want) != 2 {
		t.Fatalf("missing distinct item identities: %+v", observed)
	}
	for _, item := range history.Items {
		if text, ok := want[item.ID]; ok && item.Text == text {
			delete(want, item.ID)
		}
	}
	if len(want) != 0 {
		t.Fatalf("native history disagrees with the plugin on: %v", want)
	}
}

func TestInstalledPluginFlowerLibraryHonorsActualGrantsAndTrustedPick(t *testing.T) {
	for _, broad := range []bool{false, true} {
		name := "selected"
		if broad {
			name = "library"
		}
		t.Run(name, func(t *testing.T) {
			var grants []string
			if broad {
				grants = []string{"agent.conversation.library.read"}
			}
			f := newInstalledConversationFixtureWith(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture", installedConversationOptions{grants: grants})
			binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "scope", "profile": map[string]any{"id": "assistant", "instructions": "Help", "methods": []string{}}})
			if err != nil {
				t.Fatal(err)
			}
			id := binding["binding_id"].(string)
			native, err := f.service.CreateThread(t.Context(), f.meta, "Native shared conversation", "", "", "")
			if err != nil {
				t.Fatal(err)
			}
			if _, err = f.service.CreateThread(t.Context(), f.meta, "Never selected", "", "", ""); err != nil {
				t.Fatal(err)
			}
			list := func() []map[string]string {
				t.Helper()
				v, err := f.call("agent.conversation.threads", map[string]any{"binding_id": id})
				if err != nil {
					t.Fatal(err)
				}
				var rows []map[string]string
				raw, _ := json.Marshal(v["items"])
				if err := json.Unmarshal(raw, &rows); err != nil {
					t.Fatal(err)
				}
				return rows
			}
			if broad {
				if rows := list(); len(rows) != 2 {
					t.Fatalf("granted list: %+v", rows)
				}
				_, pageErr := f.call("agent.conversation.threads", map[string]any{"binding_id": id, "cursor": "obsolete"})
				if detail, ok := host.AsValidatedCapabilityBusinessError(pageErr); !ok || detail.Code != "CONVERSATION_CONFLICT" {
					t.Fatalf("stale page: %v", pageErr)
				}
				if _, err = f.call("agent.conversation.locate", map[string]any{"binding_id": id, "id": native.ThreadID}); err != nil {
					t.Fatal(err)
				}
				records, err := f.platform.ListPlugins(f.ctx)
				if err != nil || len(records) != 1 {
					t.Fatalf("installed record: %v %v", records, err)
				}
				r := records[0]
				_, err = f.platform.RevokePermission(f.ctx, host.RevokePermissionRequest{PluginInstanceID: f.installed, PermissionID: "agent.conversation.library.read", ExpectedPolicyRevision: r.PolicyRevision, ExpectedManagementRevision: r.ManagementRevision, ExpectedRevokeEpoch: r.RevokeEpoch})
				if err != nil {
					t.Fatal(err)
				}
				if _, err = f.call("agent.conversation.library.messages", map[string]any{"binding_id": id, "thread_id": native.ThreadID}); err == nil {
					t.Fatal("old window retained access after library revocation")
				}
				records, err = f.platform.ListPlugins(f.ctx)
				if err != nil || len(records) != 1 {
					t.Fatalf("record after revocation: %v %v", records, err)
				}
				_, err = f.platform.OpenSurface(f.ctx, host.OpenSurfaceRequest{PluginInstanceID: f.installed, SurfaceID: "document.view", SurfaceInstanceID: "after-revocation", ExpectedManagementRevision: records[0].ManagementRevision})
				if !errors.Is(err, permissions.ErrPermissionDenied) {
					t.Fatalf("opening a window with a revoked required permission: %v", err)
				}
				return
			}
			if rows := list(); len(rows) != 0 {
				t.Fatalf("ungranted titles: %+v", rows)
			}
			if _, err = f.call("agent.conversation.locate", map[string]any{"binding_id": id, "id": native.ThreadID}); err == nil {
				t.Fatal("ordinary ID granted access")
			}
			req := f.gateway
			req.Method = "agent.conversation.pick"
			req.Params = map[string]any{"binding_id": id, "request_id": "selection", "access": "read"}
			review, err := f.platform.PrepareMethodConfirmation(f.ctx, host.PrepareMethodConfirmationRequest{PluginInstanceID: req.PluginInstanceID, SurfaceInstanceID: req.SurfaceInstanceID, BridgeChannelID: req.BridgeChannelID, GatewayToken: req.GatewayToken, Method: req.Method, Params: req.Params})
			if err != nil {
				t.Fatal(err)
			}
			selection := ai.PluginSelectionReview{PluginFlowerConfigurationScope: ai.PluginFlowerConfigurationScope{Installation: f.installed, BindingID: id}, Hash: review.RequestHash, Request: "selection", Thread: native.ThreadID, Access: "read"}
			if err = f.service.ReviewPluginSelection(t.Context(), f.meta, selection, false); err != nil {
				t.Fatal(err)
			}
			req.ConfirmationID = review.ConfirmationID
			result, err := f.platform.CallPluginMethod(f.ctx, req)
			if err != nil {
				t.Fatal(err)
			}
			raw, _ := json.Marshal(result.Data)
			var picked ai.PluginFlowerConversation
			if err = json.Unmarshal(raw, &picked); err != nil {
				t.Fatal(err)
			}
			if rows := list(); len(rows) != 1 || rows[0]["id"] != picked.ID || rows[0]["title"] != native.Title {
				t.Fatalf("selected = %+v, rows = %+v", picked, rows)
			}
			selection.Grant = picked.ID
			if err = f.service.ReviewPluginSelection(t.Context(), f.meta, selection, true); err != nil {
				t.Fatal(err)
			}
			if rows := list(); len(rows) != 0 {
				t.Fatalf("revoked list = %+v", rows)
			}
			if _, err = f.call("agent.conversation.history", map[string]any{"binding_id": id, "conversation_id": picked.ID}); err == nil {
				t.Fatal("old grant remained readable")
			}
		})
	}
}
