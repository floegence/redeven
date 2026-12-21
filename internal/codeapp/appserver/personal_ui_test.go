package appserver

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"os/exec"
	"testing"
	"testing/fstest"

	"github.com/floegence/redeven/internal/session"
)

func TestPersonalUIRetiredDashboardPlacement(t *testing.T) {
	path := t.TempDir() + "/prefs.json"
	const raw = `{"activity":{"revision":8,"value":{"order":["dashboard","terminal"],"hidden":["dashboard"],"pins":["instance:dashboard"]}},"workbench":{"revision":2,"value":{"order":["dashboard"]}}}`
	if err := os.WriteFile(path, []byte(raw), 0600); err != nil {
		t.Fatal(err)
	}
	state, err := readPersonalUI(path)
	if err != nil || state["activity"].Revision != 8 || string(state["activity"].Value) != `{"hidden":[],"order":["terminal"],"pins":["instance:dashboard"]}` || string(state["workbench"].Value) != `{"order":["dashboard"]}` {
		t.Fatalf("unexpected projection: %v %s", err, state["activity"].Value)
	}
	if original, err := os.ReadFile(path); err != nil || string(original) != raw {
		t.Fatal("read modified stored layout")
	}
}

func TestPersonalUIStorage(t *testing.T) {
	meta := session.Meta{NamespacePublicID: "ns", EndpointID: "env", UserPublicID: "owner", CanRead: true, CanWrite: true}
	opts := Options{ConfigPath: writeTestConfigWithAI(t), Backend: &stubBackend{}, DistFS: fstest.MapFS{"env/index.html": {Data: []byte("env")}, "inject.js": {Data: []byte("inject")}}, ListenAddr: "127.0.0.1:0", ResolveSessionMeta: func(id string) (*session.Meta, bool) {
		copied := meta
		copied.ChannelID = id
		return &copied, id == "personal"
	}}
	open := func() *Server {
		srv, err := New(opts)
		if err != nil {
			t.Fatal(err)
		}
		return srv
	}
	srv := open()
	path := personalUIPath
	request := func(method, body string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		req.Header.Set("Origin", envOriginWithChannel("personal"))
		out := httptest.NewRecorder()
		srv.serveHTTP(out, req)
		if out.Code != status {
			t.Fatalf("%s: %d: %s", method, out.Code, out.Body.String())
		}
		return out.Body.String()
	}
	const update = `{"section":"activity","revision":0,"value":{"order":["terminal","dashboard","docs"],"hidden":["dashboard","files"],"pins":["instance:one"]}}`
	checkActivity := func(raw string) {
		t.Helper()
		if bytes.Contains([]byte(raw), []byte(`"dashboard"`)) || !bytes.Contains([]byte(raw), []byte(`"order":["terminal","docs"]`)) || !bytes.Contains([]byte(raw), []byte(`"hidden":["files"]`)) {
			t.Fatal(raw)
		}
	}
	checkActivity(request("PUT", update, 200))
	srv = open()
	checkActivity(request("GET", "", 200))
	if !bytes.Contains([]byte(request("GET", "", 200)), []byte("instance:one")) {
		t.Fatal("missing pin after restart")
	}
	request("PUT", update, 409)
	path += "/client/00000000-0000-4000-8000-000000000003"
	const choice = `{"section":"shell","revision":0,"selection":{"field":"light","name":"paper"}}`
	request("PUT", choice, 200)
	request("PUT", choice, 409)
	request("PUT", `{"section":"shell","revision":1,"selection":{"field":"light","name":"forest"}}`, 422)
	request("PUT", `{"section":"shell","revision":1,"selection":{"field":"source","name":"dark"},"value":{}}`, 400)
	srv = open()
	if result := request("GET", "", 200); !bytes.Contains([]byte(result), []byte(`"light":"paper"`)) || !bytes.Contains([]byte(result), []byte(`"revision":1`)) {
		t.Fatal(result)
	}
	request("PUT", `{"section":"shell","revision":1,"selection":{"field":"light","name":"terracotta-light"}}`, 200)
	request("PUT", `{"section":"shell","revision":2,"selection":{"field":"dark","name":"terracotta-light"}}`, 422)
	request("PUT", `{"section":"shell","revision":2,"selection":{"field":"dark","name":"terracotta-dark"}}`, 200)
	srv = open()
	if result := request("GET", "", 200); !bytes.Contains([]byte(result), []byte(`"light":"terracotta-light"`)) || !bytes.Contains([]byte(result), []byte(`"dark":"terracotta-dark"`)) {
		t.Fatal(result)
	}
	path = personalUIPath + "/client/environment"
	request("PUT", choice, 400)
	path = personalUIPath
	path += "/client/00000000-0000-4000-8000-000000000001"
	if !bytes.Contains([]byte(request("GET", "", 200)), []byte("instance:one")) {
		t.Fatal("client scope must preserve shared navigation")
	}
	path = personalUIPath
	request("PUT", `{"section":"terminal","revision":0,"value":null}`, 400)
	if command := os.Getenv("REDEVEN_TEST_THEME_COMMAND"); command != "" {
		node, err := exec.LookPath("node")
		if err != nil {
			t.Fatal(err)
		}
		opts.ThemeCommandRuntime = func(string) (string, string, error) { return node, command, nil }
		for _, section := range []string{"shell", "terminal"} {
			args := []string{command}
			preset := "mist"
			suffix := ".floe-theme.json"
			if section == "terminal" {
				args = append(args, "terminal")
				preset = "dark"
				suffix = ".terminal-theme.json"
			}
			file := t.TempDir() + "/theme" + suffix
			if raw, err := exec.Command(node, append(args, "export", "--preset", preset, file)...).CombinedOutput(); err != nil {
				t.Fatalf("export: %v %s", err, raw)
			}
			document, err := os.ReadFile(file)
			if err != nil {
				t.Fatal(err)
			}
			const id = "custom-00000000-0000-4000-8000-000000000001"
			value := map[string]any{"library": []any{map[string]any{"id": id, "document": json.RawMessage(document)}}}
			if section == "shell" {
				value["source"] = "system"
				value["light"] = id
				value["dark"] = "classic-dark"
			} else {
				value["selected"] = id
			}
			srv = open()
			body, _ := json.Marshal(map[string]any{"section": section, "revision": 0, "value": value})
			request("PUT", string(body), 200)
			srv = open()
			if !bytes.Contains([]byte(request("GET", "", 200)), []byte(id)) {
				t.Fatal("lost custom theme")
			}
			request("PUT", `{"section":"`+section+`","revision":1,"value":{"library":[]}}`, 422)
			if section == "shell" {
				path += "/client/00000000-0000-4000-8000-000000000001"
				request("PUT", `{"section":"shell","revision":0,"selection":{"field":"light","name":"`+id+`"}}`, 200)
				request("PUT", `{"section":"shell","revision":1,"selection":{"field":"dark","name":"`+id+`"}}`, 422)
				request("PUT", `{"section":"shell","revision":1,"value":{"source":"dark","light":"mist","dark":"forest","library":[]}}`, 200)
				request("PUT", string(body), 409)
				srv = open()
				if !bytes.Contains([]byte(request("GET", "", 200)), []byte(`"forest"`)) {
					t.Fatal("lost client theme")
				}
				path = personalUIPath + "/client/desktop"
				request("GET", "", 403)
				path = personalUIPath + "/client/00000000-0000-4000-8000-000000000002"
				if result := request("GET", "", 200); !bytes.Contains([]byte(result), []byte(id)) || bytes.Contains([]byte(result), []byte(`"forest"`)) {
					t.Fatal("client preference crossed into desktop")
				}
				path = personalUIPath
			} else {
				request("PUT", `{"section":"terminal","revision":1,"value":{"selected":"terracottaDark","library":[]}}`, 200)
				srv = open()
				if result := request("GET", "", 200); !bytes.Contains([]byte(result), []byte(`"selected":"terracottaDark"`)) {
					t.Fatal(result)
				}
			}
		}
	}
	meta.CanWrite = false
	request("PUT", update, 403)
	meta.UserPublicID = "other"
	if bytes.Contains([]byte(request("GET", "", 200)), []byte("instance:one")) {
		t.Fatal("foreign pin")
	}
	meta = session.Meta{NamespacePublicID: session.LocalEnvironmentNamespace, EndpointID: session.LocalEnvironmentEndpoint, UserPublicID: "user_local", LocalAppSession: true, LocalLoginID: "first-login", CanRead: true, CanWrite: true}
	request("PUT", update, 200)
	meta.LocalLoginID = "other-login"
	if bytes.Contains([]byte(request("GET", "", 200)), []byte("instance:one")) {
		t.Fatal("independent login inherited private activity pins")
	}
	meta.LocalLoginID = "first-login"
	if !bytes.Contains([]byte(request("GET", "", 200)), []byte("instance:one")) {
		t.Fatal("original login lost private activity pins")
	}
}
