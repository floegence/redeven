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
	runDraftBrowser(t, t.TempDir(), time.Minute, "qualify_flower_draft_publication.mjs", parts, advance, func(ctx context.Context, writer http.ResponseWriter, request *http.Request) {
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

func TestServerFlowerFoldedToolsInBrowser(t *testing.T) {
	runFlowerToolReply(t)
}

func TestServerFlowerAutoFoldInBrowser(t *testing.T) {
	runFlowerToolReply(t)
}

func runFlowerToolReply(t *testing.T) {
	t.Helper()
	state := t.TempDir()
	files := []string{"first.txt", "second.txt"}
	for _, name := range files {
		if err := os.WriteFile(filepath.Join(state, name), []byte("sample-"+name), 0600); err != nil {
			t.Fatal(err)
		}
	}
	advance := make(chan struct{})
	var calls atomic.Int32
	runDraftBrowser(t, state, time.Minute, "qualify_flower_draft_publication.mjs", files, advance, func(ctx context.Context, writer http.ResponseWriter, request *http.Request) {
		var payload struct{ Input json.RawMessage }
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			t.Error(err)
			return
		}
		index := int(calls.Add(1)) - 1
		if index > len(files) || index > 0 && !bytes.Contains(payload.Input, []byte("sample-"+files[index-1])) {
			t.Errorf("unexpected provider request or missing file result at step %d", index)
			return
		}
		advanceOutput := func() bool {
			select {
			case <-request.Context().Done():
				return false
			case <-ctx.Done():
				return false
			case <-advance:
				return true
			}
		}
		if index > 0 && !advanceOutput() {
			return
		}
		if index == len(files) {
			streamDraftResponse(t, writer, "resolved", []string{"Finished", " both", " reads."}, advanceOutput)
			return
		}
		emit := draftEventWriter(t, writer)
		if index == 1 {
			emit(map[string]any{"type": "response.output_text.delta", "delta": " "})
			emit(map[string]any{"type": "response.output_item.done", "output_index": 0, "item": map[string]any{
				"type": "message", "id": "blank", "role": "assistant", "status": "completed", "content": []any{map[string]any{"type": "output_text", "text": " "}},
			}})
		}
		id := fmt.Sprintf("inspect_%d", index)
		args, err := json.Marshal(map[string]string{"path": files[index]})
		if err != nil {
			t.Error(err)
			return
		}
		item := map[string]any{"type": "function_call", "id": id, "call_id": id, "name": "file_read", "arguments": string(args)}
		emit(map[string]any{"type": "response.output_item.added", "output_index": index, "item": item})
		emit(map[string]any{"type": "response.output_item.done", "output_index": index, "item": item})
		emit(map[string]any{"type": "response.completed", "response": map[string]any{"id": id, "status": "completed", "model": "gpt-5-mini"}})
	})
	if calls.Load() != 3 {
		t.Fatalf("expected exactly two tools and a final response, got %d requests", calls.Load())
	}
}

func TestServerFlowerWaitingThreadInBrowser(t *testing.T) {
	var calls atomic.Int32
	runDraftBrowser(t, t.TempDir(), time.Minute, "qualify_flower_draft_publication.mjs", []string{}, nil, func(_ context.Context, writer http.ResponseWriter, _ *http.Request) {
		if calls.Add(1) != 1 {
			t.Error("navigation must not submit another turn or resolve the question")
			return
		}
		emit := draftEventWriter(t, writer)
		args := `{"evidence_refs":[],"questions":[{"id":"channel","header":"Channel","question":"Which channel should I use?","response_mode":"select_or_write","is_secret":false,"choices":[{"choice_id":"blue","label":"Blue"},{"choice_id":"green","label":"Green"}]}]}`
		item := map[string]any{"type": "function_call", "id": "ask", "call_id": "ask_channel", "name": "user_ask", "arguments": args}
		emit(map[string]any{"type": "response.output_item.added", "output_index": 0, "item": item})
		emit(map[string]any{"type": "response.output_item.done", "output_index": 0, "item": item})
		emit(map[string]any{"type": "response.completed", "response": map[string]any{"id": "channel", "status": "completed", "model": "gpt-5-mini"}})
	})
	if calls.Load() != 1 {
		t.Fatalf("expected one question, got %d requests", calls.Load())
	}
}

func TestServerFlowerPausedDraftInBrowser(t *testing.T) {
	parts := []string{"Paused draft before timeout.", "Recovered after idle timeout.", "Stop this separate reply."}
	var attempts, stops atomic.Int32
	runDraftBrowser(t, t.TempDir(), 3*time.Minute, "qualify_flower_paused_draft.mjs", parts, nil, func(ctx context.Context, writer http.ResponseWriter, request *http.Request) {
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

func draftEventWriter(t *testing.T, writer http.ResponseWriter) func(any) {
	t.Helper()
	writer.Header().Set("Content-Type", "text/event-stream")
	return func(event any) {
		data, err := json.Marshal(event)
		if err != nil {
			t.Error(err)
			return
		}
		fmt.Fprintf(writer, "data: %s\n\n", data)
		writer.(http.Flusher).Flush()
	}
}

func streamDraftResponse(t *testing.T, writer http.ResponseWriter, id string, parts []string, advance func() bool) {
	t.Helper()
	emit := draftEventWriter(t, writer)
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

func runDraftBrowser(t *testing.T, state string, timeout time.Duration, script string, parts []string, advance chan<- struct{}, respond func(context.Context, http.ResponseWriter, *http.Request)) {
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
	input, err := json.Marshal(map[string]any{"test": t.Name(), "url": fixture.URL, "thread": thread.ThreadID, "peer": peerID, "parts": parts})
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
