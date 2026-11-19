package redevpluginintegration

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
)

func TestInstalledWindowOriginalMoveReply(t *testing.T) {
	var calls atomic.Int32
	var reject atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		calls.Add(1)
		if reject.Load() {
			http.Error(w, `{"error":{"message":"private provider fixture"}}`, http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, `data: {"type":"response.completed","response":{"id":"opponent","status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"MOVE 8,9"}]}]}}`+"\n\n")
	}))
	defer server.Close()
	f := newInstalledConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", BaseURL: server.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture")
	call := func(method string, args map[string]any) map[string]any {
		t.Helper()
		out, err := f.call("agent.conversation."+method, args)
		if err != nil {
			t.Fatal(method, err)
		}
		return out
	}
	binding := call("bind", map[string]any{"object_key": "table", "profile": map[string]any{"id": "opponent", "instructions": "Choose a legal move.", "methods": []string{}}})["binding_id"]
	conversation := call("open", map[string]any{"binding_id": binding, "key": "game", "lifetime": "temporary"})["conversation_id"]
	send := func(request string) {
		call("send", map[string]any{"binding_id": binding, "conversation_id": conversation, "request_id": request, "text": "Black at 8,8. Make one white move."})
	}
	read := func(request, state string) string {
		t.Helper()
		deadline := time.Now().Add(10 * time.Second)
		for time.Now().Before(deadline) {
			input, err := json.Marshal(map[string]string{"request_id": request})
			if err != nil {
				t.Fatal(err)
			}
			out := call("client.read", map[string]any{"binding_id": binding, "conversation_id": conversation, "protocol": ai.PluginFlowerClientProtocol, "operation": "conversation.reply", "input_json": string(input)})
			var reply struct {
				State, Text string
				FailureCode string `json:"failure_code"`
			}
			if err := json.Unmarshal([]byte(out["output_json"].(string)), &reply); err != nil {
				t.Fatal(err)
			}
			if reply.State == "completed" || reply.State == "failed" {
				if state != reply.State {
					t.Fatalf("request %s: %+v", request, reply)
				}
				if state == "completed" {
					return reply.Text
				}
				return reply.FailureCode
			}
			time.Sleep(15 * time.Millisecond)
		}
		t.Fatal("no terminal move")
		return ""
	}
	reject.Store(true)
	send("original")
	code := read("original", "failed")
	if code == "" {
		t.Fatal("missing failure classification")
	}
	reject.Store(false)
	send("replacement")
	if read("replacement", "completed") != "MOVE 8,9" {
		t.Fatal("wrong final answer")
	}
	count := calls.Load()
	if read("original", "failed") != code || calls.Load() != count {
		t.Fatal("original failure was replaced or replayed")
	}
	result := func(request string) map[string]any {
		return call("result", map[string]any{"binding_id": binding, "conversation_id": conversation, "request_id": request})
	}
	if failed := result("original"); failed["state"] != "failed" || failed["failure_code"] != code || len(failed) != 2 {
		t.Fatalf("typed result must expose only the original failure class: %+v", failed)
	}
	if completed := result("replacement"); completed["state"] != "completed" || completed["text"] != "MOVE 8,9" || len(completed) != 2 {
		t.Fatalf("typed result must expose the replacement's own reply: %+v", completed)
	}
	if calls.Load() != count {
		t.Fatal("reading the typed results replayed the provider")
	}
}
