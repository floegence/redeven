package appserver

import (
	"bytes"
	"context"
	"encoding/json"
	"encoding/pem"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectCloneCheckout(t *testing.T) {
	home, originRoot := t.TempDir(), t.TempDir()
	t.Setenv("HOME", t.TempDir())
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	git := func(dir string, args ...string) string {
		t.Helper()
		cmd := exec.Command("git", args...)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %s: %v: %s", args[0], err, out)
		}
		return string(bytes.TrimSpace(out))
	}
	git(originRoot, "init", "-q")
	if err := os.WriteFile(filepath.Join(originRoot, "README"), []byte("checkout evidence"), 0600); err != nil {
		t.Fatal(err)
	}
	git(originRoot, "add", "README")
	git(originRoot, "-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "initial")
	git(originRoot, "update-server-info")
	head := git(originRoot, "rev-parse", "HEAD")
	var requests atomic.Int32
	started := make(chan struct{}, 1)
	files := http.StripPrefix("/sample.git", http.FileServer(http.Dir(filepath.Join(originRoot, ".git"))))
	remote := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if strings.HasPrefix(r.URL.Path, "/stall.git/") {
			select {
			case started <- struct{}{}:
			default:
			}
			select {
			case <-r.Context().Done():
			case <-time.After(10 * time.Second):
			}
			return
		}
		files.ServeHTTP(w, r)
	}))
	defer remote.Close()
	cert := filepath.Join(t.TempDir(), "ca.pem")
	if err := os.WriteFile(cert, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: remote.Certificate().Raw}), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GIT_SSL_CAINFO", cert)
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "owner", CanRead: true, CanWrite: true, CanExecute: true}
	server, origin := newFSFileTestServer(t, home, meta, nil, gitruntime.New())
	defer server.Close()
	server.projects = store
	owner := meta.PersonalOwner()
	id, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Studio"})
	if err != nil {
		t.Fatal(err)
	}
	url := remote.URL + "/sample.git"
	_, err = store.Apply(t.Context(), owner, id, "remotes", "", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: "Library", RemoteURL: url})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(t.Context(), owner, id)
	if err != nil {
		t.Fatal(err)
	}
	input := map[string]any{"request_id": uuid.NewString(), "revision": 2, "remote_url": url, "parent": home, "folder": "sample code", "name": "Library", "remote_id": workspace.Remotes[0].ID}
	postTo := func(server *Server, origin, scope string, status int) []byte {
		t.Helper()
		body, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodPost, projectPath+"/"+id+"/clone", bytes.NewReader(body))
		req.Header.Set("Origin", origin)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(projectScopeHeader, scope)
		rr := httptest.NewRecorder()
		server.serveHTTP(rr, req)
		if rr.Code != status {
			t.Fatalf("clone: %d want %d: %s", rr.Code, status, rr.Body)
		}
		return rr.Body.Bytes()
	}
	post := func(scope string, status int) []byte { t.Helper(); return postTo(server, origin, scope, status) }
	post(uuid.NewString(), 403)
	for _, restricted := range []session.Meta{
		{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "owner", CanRead: true, CanWrite: true},
		{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "other", CanRead: true, CanWrite: true, CanExecute: true},
	} {
		other, otherOrigin := newFSFileTestServer(t, home, restricted, nil, gitruntime.New())
		other.projects = store
		defer other.Close()
		if restricted.CanExecute {
			postTo(other, otherOrigin, id, 404)
		} else {
			postTo(other, otherOrigin, id, 403)
		}
	}
	for _, test := range []struct {
		field  string
		value  any
		status int
	}{
		{"folder", "../escape", 400}, {"folder", ".git", 400}, {"folder", "foo/bar", 400}, {"parent", t.TempDir(), 403},
		{"remote_url", "file:///repo", 400}, {"remote_url", "https://user@example.com/repo", 400}, {"remote_url", url + "?token=redacted", 400},
		{"revision", 1, 412}, {"remote_id", uuid.NewString(), 412},
	} {
		original := input[test.field]
		input[test.field] = test.value
		post(id, test.status)
		input[test.field] = original
	}
	target := filepath.Join(home, "sample code")
	if err := os.Mkdir(target, 0700); err != nil {
		t.Fatal(err)
	}
	post(id, 409)
	if err := os.Remove(target); err != nil {
		t.Fatal(err)
	}
	if requests.Load() != 0 {
		t.Fatal("preflight made a network request")
	}
	request := projects.CloneRequest{RequestID: uuid.NewString(), Name: "Temporary", Revision: 2, RemoteURL: remote.URL + "/stall.git", Parent: home, Folder: "in-flight"}
	allow := func() bool { return true }
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	finished := make(chan error, 1)
	go func() {
		_, err := store.CloneRepository(ctx, owner, id, request, server.fs, server.stateDir, allow)
		finished <- err
	}()
	select {
	case <-started:
	case err := <-finished:
		t.Fatalf("clone did not start: %v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	if _, err := store.CloneRepository(ctx, owner, id, request, server.fs, server.stateDir, allow); !errors.Is(err, projects.ErrConflict) {
		t.Fatalf("duplicate admitted: %v", err)
	}
	cancel()
	if err := <-finished; !errors.Is(err, context.Canceled) {
		t.Fatalf("cancel: %v", err)
	}
	request.RemoteURL = url
	before := requests.Load()
	if _, err := store.CloneRepository(t.Context(), owner, id, request, server.fs, server.stateDir, func() bool { return requests.Load() == before }); !errors.Is(err, os.ErrPermission) {
		t.Fatalf("revocation: %v", err)
	}
	if entries, err := os.ReadDir(home); err != nil || len(entries) != 0 {
		t.Fatal("cancelled or revoked checkout left files")
	}
	if ws, err := store.Workspace(t.Context(), owner, id); err != nil || ws.Project.Revision != 2 || len(ws.Repositories) != 0 || len(ws.Remotes) != 1 {
		t.Fatal("failed checkout changed project")
	}
	request.RemoteURL = remote.URL + "/missing.git"
	if _, err := store.CloneRepository(t.Context(), owner, id, request, server.fs, server.stateDir, allow); err == nil {
		t.Fatal("missing remote was registered")
	}
	request.RemoteURL = url
	request.Folder = "collision"
	before = requests.Load()
	collision := filepath.Join(home, request.Folder)
	if _, err := store.CloneRepository(t.Context(), owner, id, request, server.fs, server.stateDir, func() bool {
		if requests.Load() > before {
			if err := os.WriteFile(collision, []byte("untouched"), 0600); err != nil {
				t.Fatal(err)
			}
		}
		return true
	}); err == nil {
		t.Fatal("late collision was overwritten")
	}
	if data, err := os.ReadFile(collision); err != nil || string(data) != "untouched" {
		t.Fatal("late collision lost user data")
	}
	if err := os.Remove(collision); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(t.TempDir(), target); err != nil {
		t.Fatal(err)
	}
	post(id, 403)
	if err := os.Remove(target); err != nil {
		t.Fatal(err)
	}
	response := post(id, 200)
	count := requests.Load()
	if count == 0 || !bytes.Equal(response, post(id, 200)) || count != requests.Load() {
		t.Fatal("receipt did not prevent duplicate download")
	}
	if git(target, "rev-parse", "HEAD") != head || git(target, "remote", "get-url", "origin") != url || git(target, "status", "--porcelain") != "" {
		t.Fatal("not a clean clone of the requested commit")
	}
	workspace, err = store.Workspace(t.Context(), owner, id)
	if err != nil || len(workspace.Remotes) != 0 || len(workspace.Repositories) != 1 || workspace.Project.Revision != 3 || workspace.Repositories[0].Path != target || !bytes.Contains(response, []byte(workspace.Repositories[0].ID)) {
		t.Fatalf("invalid checkout binding: %v", err)
	}
	input["folder"] = "elsewhere"
	post(id, 412)
	input["request_id"], input["revision"], input["parent"] = uuid.NewString(), 3, target
	delete(input, "remote_id")
	post(id, 422)
	if _, err := store.Apply(t.Context(), owner, id, "archive", "", projects.Change{Revision: 3, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	input["revision"], input["parent"] = 4, home
	post(id, 412)
	if requests.Load() != count {
		t.Fatal("invalid retry contacted the remote")
	}
	if entries, err := os.ReadDir(home); err != nil || len(entries) != 1 {
		t.Fatal("staging residue or duplicate checkout")
	}
}
