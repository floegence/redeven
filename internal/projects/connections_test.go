package projects

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/floegence/redeven/internal/projectaccess"
	"github.com/floegence/redeven/internal/projectaccess/testdata/sshfixture"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectConnectionLifecycle(t *testing.T) {
	ctx := t.Context()
	owner := session.PersonalDataOwner{User: "owner", Namespace: "test", Environment: "isolated"}
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if store != nil {
			store.Close()
		}
	}()
	create := func(name string) string {
		t.Helper()
		id, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: name})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	first, second := create("first"), create("second")
	workspace := func(id string) Workspace {
		t.Helper()
		data, err := store.Workspace(ctx, owner, id)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	secret := uuid.NewString()
	server, err := sshfixture.Start(secret)
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	logins := &server.Logins
	config := &projectaccess.Config{Driver: "ssh", Host: "127.0.0.1", Port: server.Port, User: "fixture", Secret: secret}
	input := ConnectionRequest{RequestID: uuid.NewString(), Action: "connect", Name: "Fixture", Revision: 1, Config: config}
	allow := func() bool { return true }
	challenge, err := store.Connection(ctx, owner, first, input, allow)
	if err != nil || challenge.Fingerprint == "" || len(workspace(first).Cloud) != 0 || logins.Load() != 0 {
		t.Fatal("challenge must not authenticate or save", err)
	}
	config.Fingerprint = challenge.Fingerprint
	if _, err = store.Connection(ctx, owner, first, input, func() bool { return logins.Load() == 0 }); !errors.Is(err, os.ErrPermission) || len(workspace(first).Cloud) != 0 {
		t.Fatal("expired lease persisted a connection", err)
	}
	for range 2 {
		if _, err = store.Connection(ctx, owner, first, input, allow); err != nil {
			t.Fatal(err)
		}
	}
	if logins.Load() != 2 {
		t.Fatal("duplicate submission reauthenticated")
	}
	input.Name = "Changed"
	if _, err = store.Connection(ctx, owner, first, input, allow); err != ErrConflict {
		t.Fatal("changed replay", err)
	}
	data := workspace(first)
	if len(data.Cloud) != 1 || data.Cloud[0].Connection == nil || data.Cloud[0].Connection.Driver != "ssh" || len(data.Resources) != 1 || data.Project.Revision != 2 {
		t.Fatal("missing connection")
	}
	encoded, _ := json.Marshal(data)
	if bytes.Contains(encoded, []byte(secret)) || bytes.Contains(encoded, []byte("fingerprint")) {
		t.Fatal("credential leaked into workspace")
	}
	id := data.Cloud[0].ID
	if _, err = store.Apply(ctx, owner, first, "cloud", id, Change{RequestID: uuid.NewString(), Name: "forged", Revision: 2, Cloud: &CloudInput{Kind: "database", Revision: 1}}); err != ErrConflict {
		t.Fatal("inventory edit replaced connection", err)
	}
	keyPath := store.keyPath
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	snapshot, err := os.ReadFile(path)
	if err != nil || bytes.Contains(snapshot, []byte(secret)) {
		t.Fatal("plaintext in database", err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	check := ConnectionRequest{Action: "check", RequestID: uuid.NewString(), Revision: 1, ID: id}
	if _, err = store.Connection(ctx, owner, second, check, allow); err != ErrMissing {
		t.Fatal("unbound check", err)
	}
	foreign := owner
	foreign.User = "other"
	if _, err = store.Connection(ctx, foreign, first, check, allow); err != ErrMissing {
		t.Fatal("other owner", err)
	}
	change := Change{RequestID: uuid.NewString(), Revision: 1, ResourceOwner: "cloud", ResourceID: id}
	if _, err = store.Apply(ctx, owner, second, "resources", "", change); err != nil {
		t.Fatal(err)
	}
	check.Revision = 2
	if _, err = store.Connection(ctx, owner, second, check, allow); err != nil || logins.Load() != 3 {
		t.Fatal("recheck after restart", err)
	}
	disconnect := ConnectionRequest{Action: "disconnect", RequestID: uuid.NewString(), Revision: 2, ID: id}
	if _, err = store.Connection(ctx, owner, first, disconnect, allow); err != ErrSharedConnection || len(workspace(first).Resources) != 1 {
		t.Fatal("shared delete", err)
	}
	change.RequestID = uuid.NewString()
	change.Revision = 3
	if _, err = store.Apply(ctx, owner, second, "resource-remove", "", change); err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(keyPath); err != nil {
		t.Fatal(err)
	}
	check.RequestID = uuid.NewString()
	if _, err = store.Connection(ctx, owner, first, check, allow); err != ErrConnectionKey {
		t.Fatal("missing key", err)
	}
	if _, err = os.Stat(keyPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("missing key silently recreated")
	}
	if _, err = store.Connection(ctx, owner, first, disconnect, allow); err != nil {
		t.Fatal(err)
	}
	var count int
	if err = store.db.QueryRow(`SELECT COUNT(*) FROM project_connections`).Scan(&count); err != nil || count != 0 || len(workspace(first).Cloud) != 0 {
		t.Fatal("credential not deleted", err)
	}
}

func TestProjectConnectionsMigrateV10(t *testing.T) {
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{User: "owner", Namespace: "test", Environment: "isolated"}
	id, err := store.Apply(t.Context(), owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Legacy"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(t.Context(), owner, id, "cloud", "", Change{RequestID: uuid.NewString(), Name: "Legacy inventory", Revision: 1, Cloud: &CloudInput{Kind: "server"}}); err != nil {
		t.Fatal(err)
	}
	before, err := store.Workspace(t.Context(), owner, id)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.db.Exec(dropChannelLinks + `DROP TABLE project_extensions; DROP TABLE project_resource_guides; DROP TABLE project_connections; PRAGMA user_version=10`); err != nil {
		t.Fatal(err)
	}
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	after, err := store.Workspace(t.Context(), owner, id)
	if err != nil || !reflect.DeepEqual(before, after) {
		t.Fatal("inventory changed", err)
	}
}
