package appserver

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
)

type colorManagerStub struct {
	workbenchTerminalSessionManager
	applied int
}

func (manager *colorManagerStub) UpdateTerminalColors(meta *session.Meta, id, connection string, generation, epoch uint64, foreground, background string) error {
	if !meta.CanExecute || !meta.CanWrite {
		return &sessionrpc.Error{Code: 403}
	}
	if id != "session" || connection != "view" || generation != 7 || epoch != 3 {
		return &sessionrpc.Error{Code: 409}
	}
	if foreground != "#ffffff" || background != "#000000" {
		return &sessionrpc.Error{Code: 400}
	}
	manager.applied++
	return nil
}

func TestTerminalColorsRejectInvalidAndStaleRequests(t *testing.T) {
	meta := session.Meta{CanRead: true, CanWrite: true, CanExecute: true}
	manager := &colorManagerStub{}
	srv, err := New(Options{Backend: &stubBackend{}, DistFS: fstest.MapFS{"env/index.html": {Data: []byte("<html></html>")}}, ConfigPath: writeTestConfig(t), ResolveSessionMeta: func(string) (*session.Meta, bool) { return &meta, true }})
	if err != nil {
		t.Fatal(err)
	}
	srv.term = manager
	const valid = `{"session_id":"session","connection_id":"view","transport_generation":7,"controller_epoch":3,"foreground":"#ffffff","background":"#000000"}`
	request := func(method, body string, want int) {
		t.Helper()
		req := httptest.NewRequest(method, "/_redeven_proxy/api/terminal/colors", strings.NewReader(body))
		req.Header.Set("Origin", envOriginWithChannel("colors"))
		response := httptest.NewRecorder()
		srv.serveHTTP(response, req)
		if response.Code != want {
			t.Fatalf("status %d, want %d: %s", response.Code, want, response.Body.String())
		}
	}
	request(http.MethodGet, valid, 405)
	for _, invalid := range []string{"{}", valid + "{}", strings.Repeat(" ", 2048) + valid, strings.Replace(valid, "session_id", "unknown", 1)} {
		request(http.MethodPost, invalid, 400)
	}
	request(http.MethodPost, strings.Replace(valid, ":3,", ":2,", 1), 409)
	meta.CanRead = false
	request(http.MethodPost, valid, 403)
	meta.CanRead, meta.CanExecute = true, false
	request(http.MethodPost, valid, 403)
	meta.CanExecute = true
	request(http.MethodPost, valid, 200)
	if manager.applied != 1 {
		t.Fatalf("applied %d updates, want 1", manager.applied)
	}
}
