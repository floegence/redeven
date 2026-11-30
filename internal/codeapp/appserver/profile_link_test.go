package appserver

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/config"
)

func TestPreferenceLinkRevocationPreservesBothNavigationProfiles(t *testing.T) {
	configPath := writeTestConfig(t)
	permissions := config.PermissionSet{Read: true, Write: true, Execute: true}
	server := &Server{configPath: configPath, stateDir: t.TempDir(), localPermissionCap: &permissions}
	live := true
	call := func(actor, method, path, body, revision string, expected int) *httptest.ResponseRecorder {
		t.Helper()
		req := WithLiveLocalUIEnvRoute(httptest.NewRequest(method, path, strings.NewReader(body)), actor, func() bool { return live })
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(preferenceRevisionHeader, revision)
		if actor == "desktop" {
			req = WithVerifiedLocalHost(WithPrivateWindowTransport(req), "host")
		}
		if actor == "private" {
			req = WithPrivateWindowTransport(req)
		}
		out := httptest.NewRecorder()
		if path == preferenceLinkPath {
			server.handlePreferenceLink(out, req)
		} else {
			server.handlePersonalUI(out, req)
		}
		if out.Code != expected {
			t.Fatalf("%s %s %s returned %d instead of %d", actor, method, path, out.Code, expected)
		}
		return out
	}
	issue := func() string {
		t.Helper()
		out := call("member", "POST", preferenceLinkPath, `{"action":"request"}`, "", 200)
		var result struct {
			Data preferenceProfileState `json:"data"`
		}
		if json.Unmarshal(out.Body.Bytes(), &result) != nil || len(result.Data.Code) < 20 {
			t.Fatal("missing one-time code")
		}
		return result.Data.Code
	}
	navigation := func(id string) string {
		return `{"revision":0,"section":"activity","value":{"hidden":[],"pins":[],"order":["` + id + `"]}}`
	}
	call("desktop", "PUT", personalUIPath, navigation("host-view"), "", 200)
	call("member", "PUT", personalUIPath, navigation("member-view"), "", 200)
	code := issue()
	confirm := func(code string) string { return `{"action":"approve","code":"` + code + `"}` }
	call("member", "POST", preferenceLinkPath, confirm(code), "", 403)
	call("private", "POST", preferenceLinkPath, confirm(code), "", 403)
	live = false
	call("desktop", "POST", preferenceLinkPath, confirm(code), "", 403)
	live = true
	newCode := issue()
	call("desktop", "POST", preferenceLinkPath, confirm(code), "", 403)
	call("desktop", "POST", preferenceLinkPath, `{"action":"review","code":"`+newCode+`"}`, "", 200)
	call("desktop", "POST", preferenceLinkPath, confirm(newCode), "", 200)
	call("desktop", "POST", preferenceLinkPath, confirm(newCode), "", 403)
	server = &Server{configPath: configPath, stateDir: server.stateDir, localPermissionCap: &permissions}
	linked := call("member", "GET", personalUIPath, "", "", 200)
	revision := linked.Header().Get(preferenceRevisionHeader)
	if revision == "" || !strings.Contains(linked.Body.String(), "host-view") || strings.Contains(linked.Body.String(), "member-view") {
		t.Fatal("approved login did not reopen host preferences")
	}
	other := call("independent", "GET", personalUIPath, "", "", 200)
	if strings.Contains(other.Body.String(), "host-view") || other.Header().Get(preferenceRevisionHeader) != "" {
		t.Fatal("another login inherited the link")
	}
	call("member", "PUT", personalUIPath, navigation("stale"), "", 409)
	linkedUpdate := strings.Replace(navigation("linked-edit"), `"revision":0`, `"revision":1`, 1)
	call("member", "PUT", personalUIPath, linkedUpdate, revision, 200)
	call("member", "POST", preferenceLinkPath, `{"action":"unlink"}`, "", 200)
	call("member", "PUT", personalUIPath, navigation("stale"), revision, 409)
	if !strings.Contains(call("member", "GET", personalUIPath, "", "", 200).Body.String(), "member-view") || !strings.Contains(call("desktop", "GET", personalUIPath, "", "", 200).Body.String(), "linked-edit") {
		t.Fatal("unlink changed stored navigation")
	}
}
