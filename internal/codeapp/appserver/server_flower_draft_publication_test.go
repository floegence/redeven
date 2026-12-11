package appserver

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/session"
)

func TestServerFlowerDraftPublicationInBrowser(t *testing.T) {
	dist := os.Getenv("REDEVEN_DRAFT_PUBLICATION_DIST")
	if dist == "" {
		t.Skip("requires built Flower qualification UI and Playwright Chromium")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 60*time.Second)
	defer cancel()
	parts := []string{strings.Repeat("A visible 草稿. ", 160) + "First boundary.", "\n\n" + strings.Repeat("More 正文. ", 300) + "Second boundary."}
	advance := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		emit := func(event any) {
			data, err := json.Marshal(event)
			if err != nil {
				t.Error(err)
				return
			}
			fmt.Fprintf(w, "data: %s\n\n", data)
			w.(http.Flusher).Flush()
		}
		emit(map[string]any{"type": "response.created", "response": map[string]any{"id": "resp_draft", "model": "gpt-5-mini"}})
		for _, part := range parts {
			emit(map[string]any{"type": "response.output_text.delta", "delta": part})
			select {
			case <-r.Context().Done():
				return
			case <-ctx.Done():
				return
			case <-advance:
			}
		}
		message := map[string]any{"type": "message", "id": "msg_draft", "role": "assistant", "status": "completed", "content": []any{map[string]any{"type": "output_text", "text": strings.Join(parts, ""), "annotations": []any{}}}}
		emit(map[string]any{"type": "response.output_item.done", "output_index": 0, "item": message})
		emit(map[string]any{"type": "response.completed", "response": map[string]any{"id": "resp_draft", "status": "completed", "model": "gpt-5-mini", "output": []any{message}}})
	}))
	defer upstream.Close()
	config := appserverTestAIConfig()
	config.Providers[0].BaseURL = upstream.URL
	state := t.TempDir()
	service, err := ai.NewService(ai.Options{StateDir: state, AgentHomeDir: state, Shell: "/bin/sh", Config: config, Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), ResolveProviderAPIKey: func(string) (string, bool, error) { return "fixture", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	meta := session.Meta{ChannelID: "ch_ai_readiness", EndpointID: "env_local", NamespacePublicID: "namespace", UserPublicID: "reader", CanRead: true, CanWrite: true, CanExecute: true}
	thread, err := service.CreateThread(ctx, &meta, "Draft publication", "", "", state)
	if err != nil {
		t.Fatal(err)
	}
	server, origin := newAIReadinessTestServer(t, newStaticAIServiceProvider(service), meta)
	defer server.Close()
	mux := flowerReadingQualificationMux(t, server, origin, thread.ThreadID, dist, nil)
	mux.HandleFunc("POST /_redeven_proxy/api/ai/threads/"+thread.ThreadID+"/turns", func(w http.ResponseWriter, r *http.Request) {
		r.Header.Set("Origin", origin)
		server.serveHTTP(w, r)
	})
	mux.HandleFunc("POST /advance", func(w http.ResponseWriter, r *http.Request) {
		select {
		case advance <- struct{}{}:
			w.WriteHeader(http.StatusNoContent)
		case <-ctx.Done():
			http.Error(w, "provider deadline", http.StatusRequestTimeout)
		case <-r.Context().Done():
		}
	})
	fixture := httptest.NewServer(mux)
	defer fixture.Close()
	defer cancel()
	input, err := json.Marshal(map[string]any{"url": fixture.URL, "thread": thread.ThreadID, "parts": parts})
	if err != nil {
		t.Fatal(err)
	}
	command := exec.CommandContext(ctx, "node", filepath.Join("..", "..", "..", "scripts", "qualify_flower_draft_publication.mjs"))
	command.Stdin = bytes.NewReader(input)
	output, err := command.CombinedOutput()
	t.Log(string(output))
	if err != nil {
		t.Fatal(err)
	}
}
