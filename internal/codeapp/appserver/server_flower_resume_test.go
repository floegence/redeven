package appserver

import (
	"net/http"
	"testing"

	"github.com/floegence/redeven/internal/session"
)

func TestFlowerResumeRequiresPermissionAndExactTarget(t *testing.T) {
	for _, test := range []struct {
		name, body, query string
		full              bool
		want              int
	}{
		{"read only", `{}`, "", false, http.StatusForbidden},
		{"missing run", `{"turn_id":"turn"}`, "", true, http.StatusBadRequest},
		{"extra input", `{"turn_id":"turn","run_id":"run","text":"continue"}`, "", true, http.StatusBadRequest},
		{"trailing value", `{"turn_id":"turn","run_id":"run"} {}`, "", true, http.StatusBadRequest},
		{"query", `{"turn_id":"turn","run_id":"run"}`, "?force=true", true, http.StatusBadRequest},
	} {
		t.Run(test.name, func(t *testing.T) {
			server, origin := newAIReadinessTestServer(t, &controlledAIServiceProvider{snapshot: AIReadinessSnapshot{State: AIReadinessReady}}, session.Meta{CanRead: true, CanWrite: test.full, CanExecute: test.full})
			response := serveAIReadinessTestRequest(server, origin, http.MethodPost, "/_redeven_proxy/api/ai/threads/source/resume"+test.query, []byte(test.body))
			if response.Code != test.want {
				t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
			}
		})
	}
}
