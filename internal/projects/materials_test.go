package projects

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func (store *Store) ReadMaterial(ctx context.Context, owner session.PersonalDataOwner, projectID, materialID string) (Material, []byte, error) {
	item, file, err := store.OpenMaterial(ctx, owner, projectID, materialID, false)
	if file == nil {
		return item, nil, err
	}
	defer file.Close()
	data, err := io.ReadAll(file)
	return item, data, err
}

func TestProjectRevokeUploadedMaterial(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "reader"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Books", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	for revision := int64(1); revision <= 2; revision++ {
		if _, err := store.Apply(ctx, owner, project, "materials", "", Change{RequestID: uuid.NewString(), Revision: revision, Name: "Rules", Material: &MaterialInput{Kind: "upload", Bytes: []byte("edition one")}}); err != nil {
			t.Fatal(err)
		}
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil || len(workspace.Materials) != 2 {
		t.Fatal(err)
	}
	first, second := workspace.Materials[0], workspace.Materials[1]
	if _, err := store.Apply(ctx, owner, project, "local-remove", first.ID, Change{RequestID: uuid.NewString(), Revision: 3}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.ReadMaterial(ctx, owner, project, first.ID); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	if _, data, err := store.ReadMaterial(ctx, owner, project, second.ID); err != nil || string(data) != "edition one" {
		t.Fatal(err)
	}
}

func TestProjectMaterialsLifecycleAndOwnership(t *testing.T) {
	ctx := context.Background()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "user"}
	other := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "other"}
	projectID, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Materials"})
	if err != nil {
		t.Fatal(err)
	}
	add := func(name string, material *MaterialInput, revision int64) string {
		t.Helper()
		id, err := store.Apply(ctx, owner, projectID, "materials", "", Change{RequestID: uuid.NewString(), Revision: revision, Name: name, Material: material})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	add("Readme", &MaterialInput{Kind: "document", Text: "Project notes."}, 1)
	add("Empty document", &MaterialInput{Kind: "document", Text: ""}, 2)
	add("Guide", &MaterialInput{Kind: "link", URL: "https://example.com/guide"}, 3)
	add("empty.bin", &MaterialInput{Kind: "upload", Bytes: []byte{}}, 4)
	add("image.bin", &MaterialInput{Kind: "upload", Bytes: []byte{0, 1, 2, 255}}, 5)
	workspace, err := store.Workspace(ctx, owner, projectID)
	if err != nil {
		t.Fatal(err)
	}
	if len(workspace.Materials) != 5 {
		t.Fatalf("materials: %+v", workspace.Materials)
	}
	for _, item := range workspace.Materials {
		got, data, err := store.ReadMaterial(ctx, owner, projectID, item.ID)
		if err != nil || got.ID != item.ID {
			t.Fatalf("read %q: %+v %v", item.Name, got, err)
		}
		switch item.Name {
		case "Readme":
			if !bytes.Equal(data, []byte("Project notes.")) {
				t.Fatalf("document: %q", data)
			}
		case "Empty document", "empty.bin":
			if len(data) != 0 {
				t.Fatalf("expected empty content for %q", item.Name)
			}
		case "Guide":
			if item.URL != "https://example.com/guide" || len(data) != 0 {
				t.Fatalf("link was fetched or altered: %+v %q", item, data)
			}
		case "image.bin":
			if !bytes.Equal(data, []byte{0, 1, 2, 255}) {
				t.Fatalf("upload bytes: %v", data)
			}
		}
		if _, _, err = store.ReadMaterial(ctx, other, projectID, item.ID); !errors.Is(err, ErrMissing) {
			t.Fatalf("foreign owner read %q: %v", item.Name, err)
		}
	}

	second, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Other"})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err = store.ReadMaterial(ctx, owner, second, workspace.Materials[0].ID); !errors.Is(err, ErrMissing) {
		t.Fatalf("cross-project read: %v", err)
	}
}

func TestProjectMaterialRejectsUnsafeLinksAndOversizeContent(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := context.Background()
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "user"}
	projectID, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Materials"})
	if err != nil {
		t.Fatal(err)
	}
	for _, address := range []string{
		"file:///etc/passwd", "javascript:alert(1)", "https://user:pass@example.com/", "https:///missing-host",
	} {
		if _, err := store.Apply(ctx, owner, projectID, "materials", "", Change{RequestID: uuid.NewString(), Revision: 1, Name: "unsafe", Material: &MaterialInput{Kind: "link", URL: address}}); !errors.Is(err, ErrInvalid) {
			t.Fatalf("accepted link %q: %v", address, err)
		}
	}
	if _, err := store.Apply(ctx, owner, projectID, "materials", "", Change{RequestID: uuid.NewString(), Revision: 1, Name: "large", Material: &MaterialInput{Kind: "upload", Bytes: make([]byte, maxInlineMaterialBytes+1)}}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("accepted oversized upload: %v", err)
	}
	if workspace, err := store.Workspace(ctx, owner, projectID); err != nil || len(workspace.Materials) != 0 || workspace.Project.Revision != 1 {
		t.Fatalf("invalid writes changed project: %+v %v", workspace, err)
	}
}

func TestPendingUploadSlotsAreOwnerScoped(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{Namespace: "tenant", Environment: "local", User: "one"}
	create := func(actor session.PersonalDataOwner) string {
		id, err := store.Apply(t.Context(), actor, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Demo"})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	project := create(owner)
	var request string
	for range maxPendingUploads {
		request = uuid.NewString()
		if _, err := store.WriteUpload(t.Context(), owner, project, request, 0, []byte("a")); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := store.WriteUpload(t.Context(), owner, project, uuid.NewString(), 0, nil); !errors.Is(err, ErrUploadBusy) {
		t.Fatalf("pending limit: %v", err)
	}
	if _, err := store.WriteUpload(t.Context(), owner, project, request, 1, []byte("b")); err != nil {
		t.Fatal(err)
	}
	other := owner
	other.User = "two"
	if _, err := store.WriteUpload(t.Context(), other, create(other), uuid.NewString(), 0, nil); err != nil {
		t.Fatal(err)
	}
	store.CancelUpload(owner, project, request)
	if _, err := store.WriteUpload(t.Context(), owner, project, uuid.NewString(), 0, nil); err != nil {
		t.Fatal(err)
	}
}

func TestProjectUploadPublicationGuards(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := t.Context()
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "dev", User: "owner"}
	other := owner
	other.User = "other"
	project, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Studio"})
	if err != nil {
		t.Fatal(err)
	}
	second, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Second"})
	if err != nil {
		t.Fatal(err)
	}
	request := uuid.NewString()
	data := []byte("draft")
	manifest := UploadManifest{Name: "notes", Revision: 1, Size: int64(len(data)), Digest: fmt.Sprintf("%x", sha256.Sum256(data))}
	allowed := func() bool { return true }
	stage := func() {
		t.Helper()
		if _, err := store.WriteUpload(ctx, owner, project, request, 0, data); err != nil {
			t.Fatal(err)
		}
	}
	stage()
	if _, err := store.WriteUpload(ctx, other, project, request, 0, data); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	if err := store.FinishUpload(ctx, owner, second, request, manifest, allowed); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	store.CancelUpload(other, project, request)
	checks := 0
	if err := store.FinishUpload(ctx, owner, project, request, manifest, func() bool { checks++; return checks == 1 }); !errors.Is(err, os.ErrPermission) {
		t.Fatal(err)
	}
	stage()
	wrong := manifest
	wrong.Digest = fmt.Sprintf("%x", sha256.Sum256(nil))
	if err := store.FinishUpload(ctx, owner, project, request, wrong, allowed); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	stage()
	if _, err := store.Apply(ctx, owner, project, "archive", "", Change{RequestID: uuid.NewString(), Revision: 1}); err != nil {
		t.Fatal(err)
	}
	if err := store.FinishUpload(ctx, owner, project, request, manifest, allowed); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	if _, err := store.WriteUpload(ctx, owner, project, request, 0, data); !errors.Is(err, ErrArchived) {
		t.Fatal(err)
	}
	if entries, err := os.ReadDir(filepath.Join(store.blobs, project)); err != nil || len(entries) != 0 {
		t.Fatalf("staging files %v, %v", entries, err)
	}
	if _, err := store.WriteUpload(ctx, owner, second, request, 0, nil); err != nil {
		t.Fatal(err)
	}
	wrong.Size = 0
	if err := store.FinishUpload(ctx, owner, second, request, wrong, allowed); err != nil {
		t.Fatal(err)
	}
	if _, err := store.WriteUpload(ctx, owner, second, uuid.NewString(), 0, data); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	if entries, err := os.ReadDir(filepath.Join(store.blobs, second)); err != nil || len(entries) != 1 || entries[0].Name() != wrong.Digest {
		t.Fatalf("published and pending files %v, %v", entries, err)
	}
}

func TestProjectMaterialDetectsBlobTampering(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := context.Background()
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "user"}
	projectID, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Materials"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, projectID, "materials", "", Change{RequestID: uuid.NewString(), Revision: 1, Name: "data.bin", Material: &MaterialInput{Kind: "upload", Bytes: []byte("authentic")}}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, projectID)
	if err != nil || len(workspace.Materials) != 1 {
		t.Fatalf("workspace: %+v %v", workspace, err)
	}
	path := filepath.Join(store.blobs, projectID, workspace.Materials[0].Digest)
	if err := os.WriteFile(path, []byte("tampered!"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.ReadMaterial(ctx, owner, projectID, workspace.Materials[0].ID); err == nil {
		t.Fatal("tampered blob accepted")
	}
}

func TestProjectThreadPageKeepsRoleVersionsAndProjectOwnership(t *testing.T) {
	ctx := context.Background()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "user"}
	other := session.PersonalDataOwner{Namespace: owner.Namespace, Environment: owner.Environment, User: "other"}
	createProject := func(name string) string {
		t.Helper()
		id, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: name})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	projectID := createProject("Project A")
	otherProjectID := createProject("Project B")
	if _, err := store.Apply(ctx, owner, projectID, "roles", "", Change{RequestID: uuid.NewString(), Revision: 1, Name: "Architect", Soul: "Version one"}); err != nil {
		t.Fatal(err)
	}
	roleID, err := store.db.QueryContext(ctx, `SELECT id FROM project_role_versions WHERE project_id=? AND name='Architect'`, projectID)
	if err != nil {
		t.Fatal(err)
	}
	if !roleID.Next() {
		roleID.Close()
		t.Fatal("role was not created")
	}
	var architectID string
	if err := roleID.Scan(&architectID); err != nil {
		roleID.Close()
		t.Fatal(err)
	}
	if err := roleID.Close(); err != nil {
		t.Fatal(err)
	}
	bindTestThread(t, ctx, store, owner, projectID, architectID, 1, "thread-a1")
	if _, err := store.Apply(ctx, owner, projectID, "roles", architectID, Change{RequestID: uuid.NewString(), Revision: 2, Name: "Architect", Soul: "Version two"}); err != nil {
		t.Fatal(err)
	}
	bindTestThread(t, ctx, store, owner, projectID, architectID, 2, "thread-a2")
	if _, err := store.Apply(ctx, owner, otherProjectID, "roles", "", Change{RequestID: uuid.NewString(), Revision: 1, Name: "Operator", Soul: "Other role"}); err != nil {
		t.Fatal(err)
	}
	var operatorID string
	if err := store.db.QueryRowContext(ctx, `SELECT id FROM project_role_versions WHERE project_id=? AND name='Operator'`, otherProjectID).Scan(&operatorID); err != nil {
		t.Fatal(err)
	}
	bindTestThread(t, ctx, store, owner, otherProjectID, operatorID, 1, "thread-b1")
	requestID := uuid.NewString()
	digest := sha256.Sum256([]byte("cross-project rebind"))
	if err := store.PrepareThread(ctx, owner, projectID, architectID, 2, requestID, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err := store.BindThread(ctx, owner, projectID, architectID, 2, requestID, "thread-a1"); !errors.Is(err, ErrConflict) {
		t.Fatalf("cross-project thread rebind = %v", err)
	}

	first, err := store.ThreadPage(ctx, owner, projectID, 1, "")
	if err != nil || len(first.Threads) != 1 || first.NextCursor == "" {
		t.Fatalf("first project page = %+v, %v", first, err)
	}
	second, err := store.ThreadPage(ctx, owner, projectID, 1, first.NextCursor)
	if err != nil || len(second.Threads) != 1 || second.NextCursor != "" || second.Threads[0].ThreadID == first.Threads[0].ThreadID {
		t.Fatalf("second project page = %+v, %v", second, err)
	}
	versions := map[string]int64{first.Threads[0].ThreadID: first.Threads[0].RoleVersion, second.Threads[0].ThreadID: second.Threads[0].RoleVersion}
	if versions["thread-a1"] != 1 || versions["thread-a2"] != 2 {
		t.Fatalf("role versions were not frozen: %+v", versions)
	}
	if _, err := store.ThreadPage(ctx, other, projectID, 1, ""); !errors.Is(err, ErrMissing) {
		t.Fatalf("foreign project page = %v", err)
	}
	if _, err := store.ThreadPage(ctx, owner, projectID, 1, "not-a-cursor"); !errors.Is(err, ErrInvalid) {
		t.Fatalf("invalid cursor = %v", err)
	}
}
