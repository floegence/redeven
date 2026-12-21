package appserver

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

// Unlike the Service-only opening fixture, this qualification traverses the
// product HTTP decoder, authorization, and response projection. The wrapper
// translates test URLs/envelopes only; request bodies reach serveHTTP unchanged.
// It accepts only isolated copies and never activates execution.
func TestServerFlowerHistoryScrollQualification(t *testing.T) {
	state := os.Getenv("REDEVEN_HISTORY_HTTP_STATE")
	if state == "" {
		t.Skip("isolated HTTP history qualification only")
	}
	id, dist := os.Getenv("REDEVEN_THREAD_OPEN_ID"), os.Getenv("REDEVEN_THREAD_OPEN_DIST")
	if id == "" || dist == "" {
		t.Fatal("explicit thread and UI distribution required")
	}
	marker, err := os.ReadFile(filepath.Join(state, "qualification-owner.json"))
	var owner struct{ Purpose string }
	if err != nil || json.Unmarshal(marker, &owner) != nil || owner.Purpose != "thread-open-qualification" {
		t.Fatal("isolated copy ownership required")
	}
	synthetic := os.Getenv("REDEVEN_THREAD_OPEN_SYNTHETIC") == "1"
	if synthetic {
		var manifest struct {
			ThreadID string `json:"thread_id"`
			Items    int    `json:"items"`
			Tools    int    `json:"tools"`
		}
		raw, err := os.ReadFile(filepath.Join(state, "ai", "manifest.json"))
		if err != nil || json.Unmarshal(raw, &manifest) != nil || manifest.ThreadID != id || manifest.Items < 10000 || manifest.Tools < 10000 {
			t.Fatal("published dense fixture required")
		}
		settings, err := threadstore.Open(filepath.Join(state, "ai", "threads.sqlite"))
		if err != nil {
			t.Fatal(err)
		}
		err = settings.CreateThreadSettings(t.Context(), threadstore.ThreadSettings{ThreadID: id, EndpointID: "switch-endpoint", NamespacePublicID: "switch-namespace", ModelID: "openai/gpt-5.2", PermissionType: "full_access", WorkingDir: state})
		if closeErr := settings.Close(); err == nil {
			err = closeErr
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	service, err := ai.NewService(ai.Options{StateDir: state, AgentHomeDir: state, Shell: "/bin/sh", Config: appserverTestAIConfig(), Logger: logger, DeferExecution: true})
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	settings, err := threadstore.Open(filepath.Join(state, "ai", "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	thread, err := settings.GetThreadSettingsByCanonicalThreadID(t.Context(), id)
	_ = settings.Close()
	if err != nil || thread == nil {
		t.Fatalf("missing target settings: %v", err)
	}
	meta := session.Meta{EndpointID: thread.EndpointID, NamespacePublicID: thread.NamespacePublicID, UserPublicID: "isolated-history-reader", CanRead: true, CanWrite: true, CanExecute: true}
	controlID := ""
	if synthetic {
		control, err := service.CreateThread(t.Context(), &meta, "Short switch control", "", "", state)
		if err != nil {
			t.Fatal(err)
		}
		controlID = control.ThreadID
	}
	server, origin := newAIReadinessTestServer(t, newStaticAIServiceProvider(service), meta)
	defer server.Close()
	done := make(chan struct{})
	stop := sync.OnceFunc(func() { close(done) })
	httpServer := httptest.NewServer(flowerReadingQualificationMux(t, server, origin, id, dist, stop))
	defer httpServer.Close()
	info, _ := json.Marshal(map[string]any{"url": httpServer.URL, "pid": os.Getpid(), "thread": id, "boundary": "product-http", "control": controlID, "synthetic": synthetic})
	if err := os.WriteFile(filepath.Join(state, "fixture.json"), info, 0600); err != nil {
		t.Fatal(err)
	}
	t.Log("HTTP history qualification ready; execution deferred")
	select {
	case <-done:
	case <-t.Context().Done():
		t.Fatal(t.Context().Err())
	}
}

func flowerReadingQualificationMux(t *testing.T, server *Server, origin, id, dist string, stop func()) *http.ServeMux {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("/live", func(w http.ResponseWriter, r *http.Request) {
		r = r.Clone(r.Context())
		r.URL = &url.URL{Path: "/_redeven_proxy/api/ai/flower/stream"}
		r.Header.Set("Origin", origin)
		server.serveHTTP(w, r)
	})
	mux.HandleFunc("/fixture", func(w http.ResponseWriter, r *http.Request) {
		op := r.URL.Query().Get("op")
		if op == "quit" && stop != nil {
			_, _ = io.WriteString(w, "true")
			stop()
			return
		}
		threadID := r.URL.Query().Get("id")
		if threadID == "" {
			threadID = id
		}
		path := "/_redeven_proxy/api/ai/threads/" + url.PathEscape(threadID)
		switch op {
		case "list":
			path = "/_redeven_proxy/api/ai/threads"
		case "detail":
		case "message_edit":
			path += "/message-edit"
		case "read":
			path += "/read"
		case "cancel":
			path += "/cancel"
		case "reading_stop_scope":
			path += "/reading-stop-scope"
		case "history":
			path += "/history"
		case "history_page":
			path += "/history-page"
		case "reading_page":
			path += "/reading-page"
		case "reading_locate":
			path += "/reading-locate"
		case "reading_details":
			path += "/reading-details"
		case "history_item":
			path += "/history-item"
		case "history_body":
			path += "/history-body"
		case "history_release":
			path += "/history-release"
		case "parent_events":
			path += "/subagent-events"
		case "activity_value":
			path += "/activity-value"
		case "activity_field":
			path += "/activity-field"
		case "activity_structure":
			path += "/activity-structure"
		default:
			http.NotFound(w, r)
			return
		}
		r = r.Clone(r.Context())
		r.URL = &url.URL{Path: path}
		if op == "list" {
			r.URL.RawQuery = "limit=200"
		}
		r.Header.Set("Origin", origin)
		response := httptest.NewRecorder()
		server.serveHTTP(response, r)
		w.Header().Set("Content-Type", "application/json")
		if response.Code != http.StatusOK {
			t.Logf("%s request bytes=%d status=%d canceled=%t", op, r.ContentLength, response.Code, r.Context().Err() != nil)
			w.WriteHeader(response.Code)
			_, _ = w.Write(response.Body.Bytes())
			return
		}
		var envelope struct {
			Data json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
			t.Error(err)
			http.Error(w, "invalid product envelope", 500)
			return
		}
		if len(envelope.Data) == 0 {
			envelope.Data = json.RawMessage("null")
		}
		_, _ = w.Write(envelope.Data)
	})
	mux.Handle("/", http.FileServer(http.Dir(dist)))
	return mux
}

// Installed only on platforms with a known process high-water mark unit.
var denseServerPeakBytes func() (int64, error)

// TestServerFlowerDenseEditQualification runs only with a disposable copy of
// the published synthetic history. Tools can read fixture files in that copy.
func TestServerFlowerDenseEditQualification(t *testing.T) {
	endpoint := os.Getenv("REDEVEN_DENSE_EDIT_PROVIDER")
	if endpoint == "" {
		t.Skip("requires the local dense edit qualification")
	}
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "http" || u.Hostname() != "127.0.0.1" || u.Port() == "" || u.Path != "/v1" || u.User != nil || u.RawQuery != "" {
		t.Fatal("expected loopback model")
	}
	state := os.Getenv("REDEVEN_HISTORY_HTTP_STATE")
	id, dist := os.Getenv("REDEVEN_THREAD_OPEN_ID"), os.Getenv("REDEVEN_THREAD_OPEN_DIST")
	if !filepath.IsAbs(state) || filepath.Dir(state) != filepath.Clean(os.TempDir()) || filepath.Base(state) != "state" || id != "thread-synthetic-long-history" || dist == "" || os.Getenv("REDEVEN_THREAD_OPEN_SYNTHETIC") != "1" {
		t.Fatal("isolated dense history required")
	}
	marker, err := os.ReadFile(filepath.Join(state, "qualification-owner.json"))
	var owner struct{ Purpose string }
	if err != nil || json.Unmarshal(marker, &owner) != nil || owner.Purpose != "thread-open-qualification" {
		t.Fatal("missing qualification ownership marker")
	}
	raw, err := os.ReadFile(filepath.Join(state, "ai", "manifest.json"))
	var manifest struct {
		ThreadID            string `json:"thread_id"`
		Items, Tools, Turns int
	}
	if err != nil || json.Unmarshal(raw, &manifest) != nil || manifest.ThreadID != id || manifest.Items != 109600 || manifest.Tools != 104600 || manifest.Turns != 900 {
		t.Fatal("published dense fixture required")
	}
	meta := session.Meta{ChannelID: "ch_ai_readiness", EndpointID: "switch-endpoint", NamespacePublicID: "switch-namespace", UserPublicID: "isolated-history-reader", CanRead: true, CanWrite: true, CanExecute: true}
	settings, err := threadstore.Open(filepath.Join(state, "ai", "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	err = settings.CreateThreadSettings(t.Context(), threadstore.ThreadSettings{ThreadID: id, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "fixture/model", PermissionType: "readonly", WorkingDir: filepath.Join(state, "files"), WorkingDirBound: true})
	if closeErr := settings.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		t.Fatal(err)
	}
	config := appserverTestAIConfig()
	config.Providers[0].BaseURL = endpoint
	config.Providers[0].Models[0].ContextWindow = 400000
	config.Providers[0].ID = "fixture"
	config.Providers[0].Models[0].ModelName = "model"
	config.CurrentModelID = "fixture/model"
	service, err := ai.NewService(ai.Options{StateDir: state, AgentHomeDir: state, Shell: "/bin/sh", Config: config, Logger: slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelWarn})), ResolveProviderAPIKey: func(string) (string, bool, error) { return "fixture", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	control, err := service.CreateThread(t.Context(), &meta, "Short switch control", "", "", state)
	if err != nil {
		t.Fatal(err)
	}
	server, origin := newAIReadinessTestServer(t, newStaticAIServiceProvider(service), meta)
	defer server.Close()
	done := make(chan struct{})
	mux := flowerReadingQualificationMux(t, server, origin, id, dist, sync.OnceFunc(func() { close(done) }))
	if denseServerPeakBytes != nil {
		mux.HandleFunc("GET /dense-peak", func(w http.ResponseWriter, _ *http.Request) {
			peak, err := denseServerPeakBytes()
			if err != nil {
				http.Error(w, err.Error(), 500)
				return
			}
			_ = json.NewEncoder(w).Encode(peak)
		})
	}
	httpServer := httptest.NewServer(mux)
	defer httpServer.Close()
	info, err := json.Marshal(map[string]any{"url": httpServer.URL, "pid": os.Getpid(), "thread": id, "control": control.ThreadID})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(state, "fixture.json"), info, 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case <-done:
	case <-t.Context().Done():
		t.Fatal(t.Context().Err())
	}
}
