package ai

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func TestPortableModelsActualGatewayAndAdmission(t *testing.T) {
	var requests atomic.Int64
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Model string `json:"model"`
		}
		if json.NewDecoder(r.Body).Decode(&body) != nil || body.Model != "mag/fast" || r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer bound-locally" {
			t.Errorf("unexpected wire request: %s %s", r.URL.Path, body.Model)
		}
		requests.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"id\":\"result\",\"object\":\"chat.completion.chunk\",\"model\":\"mag/fast\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"done\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
	}))
	defer gateway.Close()
	state := t.TempDir()
	service, err := NewService(Options{StateDir: state, AgentHomeDir: state, Shell: "/bin/sh", ResolveProviderAPIKey: func(id string) (string, bool, error) { return "bound-locally", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	change := config.ModelChange{Mode: "replace", File: json.RawMessage(fmt.Sprintf(`{"version":1,"current_model_id":"gateway/fast","providers":[{"id":"gateway","type":"openai_compatible","base_url":%q,"models":[{"model_name":"fast","wire_model_name":"mag/fast","context_window":65536,"max_output_tokens":4096}]}]}`, gateway.URL+"/v1"))}
	preview, err := service.ChangeModelFile(change, nil)
	if err != nil {
		t.Fatal(err)
	}
	change.Revision = preview.Revision
	if _, err := service.ChangeModelFile(change, func(*config.AIConfig) error { return errors.New("disk unavailable") }); err == nil {
		t.Fatal("failed write published")
	}
	if _, err := service.ChangeModelFile(change, func(*config.AIConfig) error { return nil }); err != nil {
		t.Fatal(err)
	}
	meta := &session.Meta{EndpointID: "env", ChannelID: "channel", NamespacePublicID: "namespace", UserPublicID: "owner", CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true, PlatformAIGrant: "unused", PlatformAIGatewayURL: gateway.URL}
	models, err := service.ListModelsForSession(t.Context(), meta)
	if err != nil || len(models.Models) != 1 || models.CurrentModel != "gateway/fast" || models.Runtime.PlatformAvailable {
		t.Fatalf("directory: %+v %v", models, err)
	}
	for _, outside := range []string{"desktop:model_forbidden", "platform/forbidden", "gateway/unselected"} {
		if _, err := service.CreateThread(t.Context(), meta, "", outside, "", ""); err == nil {
			t.Fatalf("admitted %s", outside)
		}
	}
	thread, err := service.CreateThread(t.Context(), meta, "", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	sendAndWaitForModelSwitch(t, service, meta, thread.ThreadID, "imported default", "gateway/fast")
	if requests.Load() == 0 {
		t.Fatal("no wire dispatch")
	}
}
