package appserver

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/session"
)

func TestServer_AIThreadDetailProjectsCanonicalReferencesWithoutHostSecrets(t *testing.T) {
	t.Parallel()

	const sentinelPath = "/private/workspace/secret/main.ts"
	const sentinelLocator = "redeven-context:v1:sentinel-host-locator"
	logs := &bytes.Buffer{}
	logger := slog.New(slog.NewJSONHandler(logs, nil))
	stateDir := t.TempDir()
	meta := session.Meta{
		EndpointID:        "env_reference_projection",
		NamespacePublicID: "ns_reference_projection",
		UserPublicID:      "user_reference_projection",
		UserEmail:         "reference-projection@example.com",
		CanRead:           true,
		CanWrite:          true,
		CanExecute:        true,
	}
	aiOptions := ai.Options{
		Logger:       logger,
		StateDir:     stateDir,
		AgentHomeDir: t.TempDir(),
		Shell:        "/bin/sh",
		Config:       appserverTestAIConfig(),
	}
	aiSvc, err := ai.NewService(aiOptions)
	if err != nil {
		t.Fatalf("ai.NewService: %v", err)
	}
	t.Cleanup(func() { _ = aiSvc.Close() })
	thread, err := aiSvc.CreateThread(context.Background(), &meta, "Reference projection", "", "", "")
	if err != nil {
		t.Fatalf("CreateThread: %v", err)
	}
	if err := aiSvc.Close(); err != nil {
		t.Fatalf("close AI service before canonical fixture: %v", err)
	}
	seedFloretReferenceThreadTurn(t, stateDir, thread.ThreadID, sentinelPath, sentinelLocator)
	aiSvc, err = ai.NewService(aiOptions)
	if err != nil {
		t.Fatalf("reopen AI service after canonical fixture: %v", err)
	}

	channelID := "ch_reference_projection"
	srv, err := New(Options{
		Backend:            &stubBackend{},
		DistFS:             fstest.MapFS{"env/index.html": {Data: []byte("<html>env</html>")}, "inject.js": {Data: []byte("console.log('inject');")}},
		ListenAddr:         "127.0.0.1:0",
		Logger:             logger,
		AIServiceProvider:  newStaticAIServiceProvider(aiSvc),
		ConfigPath:         writeTestConfig(t),
		ResolveSessionMeta: resolveMetaForTest(channelID, meta),
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	rr := performServerRequest(srv, http.MethodGet, "/_redeven_proxy/api/ai/threads/"+url.PathEscape(thread.ThreadID), envOriginWithChannel(channelID), "")
	if rr.Code != http.StatusOK {
		t.Fatalf("thread detail status=%d body=%s", rr.Code, rr.Body.String())
	}
	body := rr.Body.String()
	for _, forbidden := range []string{sentinelPath, sentinelLocator, "resource_ref", "context_action"} {
		if strings.Contains(body, forbidden) {
			t.Fatalf("AppServer response leaked %q: %s", forbidden, body)
		}
	}
	if strings.Contains(logs.String(), sentinelPath) || strings.Contains(logs.String(), sentinelLocator) {
		t.Fatalf("reference projection leaked host-only data to logs: %s", logs.String())
	}

	var response struct {
		OK   bool `json:"ok"`
		Data struct {
			Window struct {
				ReadingPage struct {
					Nodes []struct {
						Item *struct {
							Kind string `json:"kind"`
							Text string `json:"text"`
						} `json:"item"`
					} `json:"nodes"`
				} `json:"reading_page"`
			} `json:"window"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &response); err != nil {
		t.Fatalf("unmarshal thread detail: %v", err)
	}
	nodes := response.Data.Window.ReadingPage.Nodes
	if !response.OK || len(nodes) < 2 {
		t.Fatalf("thread detail response=%#v, want canonical user and assistant items", response)
	}
	if nodes[0].Item == nil || nodes[0].Item.Kind != "user" || nodes[len(nodes)-1].Item == nil || nodes[len(nodes)-1].Item.Kind != "assistant" || nodes[len(nodes)-1].Item.Text != "canonical response" {
		t.Fatalf("reading nodes=%#v", nodes)
	}
}

func seedFloretReferenceThreadTurn(t *testing.T, stateDir string, threadID string, path string, resourceRef string) {
	t.Helper()

	runAppserverTestFloretTurn(t, filepath.Join(stateDir, "ai", "floret_threads.sqlite"), identity.ThreadID(threadID), appserverTestGateway{events: []flprovider.Event{{Type: flprovider.EventDelta, Text: "canonical response"}, {Type: flprovider.EventDone, Reason: "stop"}}}, appserverTestFloretTurnRequest{
		TurnID: "turn_reference_projection", RunID: "run_reference_projection",
		Input: flruntime.TurnInput{References: []flruntime.MessageReference{
			{ReferenceID: "context:0", Kind: flruntime.MessageReferenceFile, Label: "main.ts", Text: path, ResourceRef: resourceRef},
			{ReferenceID: "context:1", Kind: flruntime.MessageReferenceText, Label: "Quote", Text: "visible excerpt", Truncated: true},
		}},
		SupplementalContext: []flruntime.TurnSupplementalContextItem{
			{Kind: "file_path", Title: "Linked file path", Metadata: map[string]string{"path": path}, Sensitive: true},
			{Kind: "text", Title: "Quote", Text: "visible excerpt", Truncated: true},
		},
	})
}
