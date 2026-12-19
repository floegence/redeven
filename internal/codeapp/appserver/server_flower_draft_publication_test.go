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
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/session"
)

func TestServerFlowerDraftPublicationInBrowser(t *testing.T) {
	parts := []string{
		strings.Repeat("A visible 草稿. ", 160) + "First boundary.", "\n\n" + strings.Repeat("More 正文. ", 300) + "Second boundary.",
		strings.Repeat("编辑后", 56) + " first.", "!", "\n\n" + strings.Repeat("确认回复完整。", 14) + "\n\nEdited conclusion.",
	}
	advance := make(chan struct{})
	var calls atomic.Int32
	runDraftBrowser(t, time.Minute, "qualify_flower_draft_publication.mjs", parts, advance, func(ctx context.Context, writer http.ResponseWriter, request *http.Request) {
		var payload struct{ Input json.RawMessage }
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			t.Error(err)
			return
		}
		index := calls.Add(1)
		response := parts[:2]
		switch {
		case index == 1 && bytes.Contains(payload.Input, []byte("Generate the draft.")):
		case index == 2 && bytes.Contains(payload.Input, []byte("Revise the answer.")):
			response = parts[2:]
		default:
			t.Errorf("unexpected provider call %d", index)
			return
		}
		streamDraftResponse(t, writer, fmt.Sprintf("resp_draft_%d", index), response, func() bool {
			select {
			case <-request.Context().Done():
				return false
			case <-ctx.Done():
				return false
			case <-advance:
				return true
			}
		})
	})
	if calls.Load() != 2 {
		t.Fatalf("expected one generation per send and edit, got %d", calls.Load())
	}
}

func TestServerFlowerPausedDraftInBrowser(t *testing.T) {
	parts := []string{"Paused draft before timeout.", "Recovered after idle timeout.", "Stop this separate reply."}
	var attempts, stops atomic.Int32
	runDraftBrowser(t, 3*time.Minute, "qualify_flower_paused_draft.mjs", parts, nil, func(ctx context.Context, writer http.ResponseWriter, request *http.Request) {
		var payload struct {
			Input json.RawMessage
		}
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			t.Error(err)
			return
		}
		var index int
		switch {
		case bytes.Contains(payload.Input, []byte("Hold the first response")):
			index = int(attempts.Add(1)) - 1
			if index > 1 {
				t.Error("unexpected additional provider attempt")
				return
			}
		case bytes.Contains(payload.Input, []byte("Hold until stopped")):
			stops.Add(1)
			index = 2
		default:
			t.Error("unexpected provider input")
			return
		}
		time.Sleep(100 * time.Millisecond)
		streamDraftResponse(t, writer, fmt.Sprintf("resp_pause_%d", index), parts[index:index+1], func() bool {
			if index == 1 {
				return true
			}
			select {
			case <-ctx.Done():
			case <-request.Context().Done():
			}
			return false
		})
	})
	if attempts.Load() != 2 || stops.Load() != 1 {
		t.Fatalf("provider calls: paused=%d stopped=%d", attempts.Load(), stops.Load())
	}
}

func streamDraftResponse(t *testing.T, writer http.ResponseWriter, id string, parts []string, advance func() bool) {
	t.Helper()
	writer.Header().Set("Content-Type", "text/event-stream")
	emit := func(event any) {
		data, err := json.Marshal(event)
		if err != nil {
			t.Error(err)
			return
		}
		fmt.Fprintf(writer, "data: %s\n\n", data)
		writer.(http.Flusher).Flush()
	}
	emit(map[string]any{"type": "response.created", "response": map[string]any{"id": id, "model": "gpt-5-mini"}})
	for _, part := range parts {
		emit(map[string]any{"type": "response.output_text.delta", "delta": part})
		if !advance() {
			return
		}
	}
	message := map[string]any{"type": "message", "id": "msg_draft", "role": "assistant", "status": "completed", "content": []any{map[string]any{"type": "output_text", "text": strings.Join(parts, ""), "annotations": []any{}}}}
	emit(map[string]any{"type": "response.output_item.done", "output_index": 0, "item": message})
	emit(map[string]any{"type": "response.completed", "response": map[string]any{"id": id, "status": "completed", "model": "gpt-5-mini", "output": []any{message}}})
}

func runDraftBrowser(t *testing.T, timeout time.Duration, script string, parts []string, advance chan<- struct{}, respond func(context.Context, http.ResponseWriter, *http.Request)) {
	t.Helper()
	dist := os.Getenv("REDEVEN_DRAFT_PUBLICATION_DIST")
	if dist == "" {
		t.Skip("requires built Redi qualification UI and Playwright")
	}
	ctx, cancel := context.WithTimeout(t.Context(), timeout)
	defer cancel()
	upstream := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		respond(ctx, writer, request)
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
	var peerID string
	if advance == nil {
		peer, err := service.CreateThread(ctx, &meta, "Independent conversation", "", "", state)
		if err != nil {
			t.Fatal(err)
		}
		peerID = peer.ThreadID
	}
	mux.HandleFunc("POST /_redeven_proxy/api/ai/threads/{id}/turns", func(w http.ResponseWriter, r *http.Request) {
		if id := r.PathValue("id"); id != thread.ThreadID && id != peerID {
			http.NotFound(w, r)
			return
		}
		r.Header.Set("Origin", origin)
		server.serveHTTP(w, r)
	})
	if advance != nil {
		mux.HandleFunc("POST /advance", func(w http.ResponseWriter, r *http.Request) {
			select {
			case advance <- struct{}{}:
				w.WriteHeader(http.StatusNoContent)
			case <-ctx.Done():
				http.Error(w, "provider deadline", http.StatusRequestTimeout)
			case <-r.Context().Done():
			}
		})
	}
	fixture := httptest.NewServer(mux)
	defer fixture.Close()
	defer cancel()
	input, err := json.Marshal(map[string]any{"url": fixture.URL, "thread": thread.ThreadID, "peer": peerID, "parts": parts})
	if err != nil {
		t.Fatal(err)
	}
	command := exec.CommandContext(ctx, "node", filepath.Join("..", "..", "..", "scripts", script))
	command.Stdin = bytes.NewReader(input)
	output, err := command.CombinedOutput()
	t.Log(string(output))
	if err != nil {
		t.Fatal(err)
	}
}
