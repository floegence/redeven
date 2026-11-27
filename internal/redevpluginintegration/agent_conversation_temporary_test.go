package redevpluginintegration

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
)

func TestInstalledPluginTemporaryChatLeavesNoThread(t *testing.T) {
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		n := calls.Add(1)
		if !bytes.Contains(raw, []byte("bound persona")) || !bytes.Contains(raw, []byte("private move")) || (n == 2 && !bytes.Contains(raw, []byte("private reply"))) {
			t.Error("missing requested temporary context")
		}
		if n == 3 && bytes.Contains(raw, []byte("private reply")) {
			t.Error("history leaked into a fresh chat")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, `data: {"type":"response.completed","response":{"id":"reply","status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"private reply"}]}]}}`+"\n\n")
	}))
	defer provider.Close()
	var root string
	f := newInstalledConversationFixtureWith(t, config.AIProvider{ID: "test", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture", installedConversationOptions{configure: func(o *Options) { root = o.StateDir }})
	binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "board", "profile": map[string]any{"id": "board", "instructions": "bound persona", "methods": []string{}}})
	if err != nil {
		t.Fatal(err)
	}
	id := binding["binding_id"].(string)
	args := map[string]any{"binding_id": id, "operation": "temporary.reply", "protocol": ai.PluginFlowerClientProtocol, "input_json": `{"text":"private move"}`}
	if _, err = f.call("agent.conversation.client.read", args); err == nil {
		t.Fatal("read permission admitted model work")
	}
	for _, input := range []string{`{"text":"private move"}`, `{"history":[{"user":"private move","assistant":"private reply"}],"text":"next move"}`, `{"text":"private move, fresh game"}`} {
		args["input_json"] = input
		result, err := f.call("agent.conversation.client.execute", args)
		if err != nil {
			t.Fatal(err)
		}
		var reply struct {
			Text string `json:"text"`
		}
		if json.Unmarshal([]byte(result["output_json"].(string)), &reply) != nil || reply.Text != "private reply" {
			t.Fatal("public reply missing")
		}
	}
	if calls.Load() != 3 {
		t.Fatalf("provider calls: %d", calls.Load())
	}
	owner := pluginflower.Owner{User: f.meta.UserPublicID, Environment: f.meta.EndpointID, Installation: f.installed}
	if rows, _, err := f.store.ConversationPage(f.ctx, owner, id, "", false, 50); err != nil || len(rows) != 0 {
		t.Fatalf("durable conversations: %v %v", rows, err)
	}
	if rows, err := f.service.ListThreads(f.ctx, f.meta, 50, ""); err != nil || len(rows.Threads) != 0 {
		t.Fatalf("visible threads: %v %v", rows, err)
	}
	if entries, err := os.ReadDir(filepath.Join(root, "ai", "task-files")); (!os.IsNotExist(err) && err != nil) || len(entries) != 0 {
		t.Fatalf("unexpected task workspace: %v %v", entries, err)
	}
	if _, err = f.call("agent.conversation.open", map[string]any{"binding_id": id, "key": "saved"}); err != nil {
		t.Fatal(err)
	}
	rows, _, err := f.store.ConversationPage(f.ctx, owner, id, "", false, 50)
	if err != nil || len(rows) != 1 {
		t.Fatalf("persistent conversation missing: %v %v", rows, err)
	}
	if err := f.service.Close(); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "ai", "ai", "floret_threads.sqlite")
	if _, err := os.Stat(path); err != nil {
		t.Fatal(err)
	}
	reopened, err := flruntime.Open(t.Context(), flruntime.Options{Storage: storage.ThreadSQLite(path), DeferExecution: true})
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Shutdown(context.Background())
	threads, err := reopened.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) {
		t.Fatal("restart inspection requested model work")
		return nil, nil
	}))
	if err != nil {
		t.Fatal(err)
	}
	if roots, err := threads.List(t.Context(), flruntime.ThreadScope{}); err != nil || len(roots) != 1 || roots[0].ID.String() != rows[0].ThreadID {
		t.Fatalf("unexpected persisted threads after reopening: %v %v", roots, err)
	}
}
