package ai

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/floret/v7/identity"
)

type flowerUpgradeFixture struct {
	ApprovalThreadID  string            `json:"approval_thread_id"`
	ParentThreadID    string            `json:"parent_thread_id"`
	ChildThreadID     string            `json:"child_thread_id"`
	CancelledThreadID string            `json:"cancelled_thread_id"`
	CrashedThreadID   string            `json:"crashed_thread_id"`
	ArchiveSHA256     string            `json:"archive_sha256"`
	Files             map[string]string `json:"files"`
	ThreadIDs         []string          `json:"thread_ids"`
	AttachmentForkID  string            `json:"attachment_fork_id"`
	WaitingThreadID   string            `json:"waiting_thread_id"`
	AttachmentID      string            `json:"attachment_id"`
}

// The archive was produced by the locked historical writer. Tests verify and
// extract its exact bytes; no current DTO serializes or refreshes these inputs.
func loadFlowerUpgradeFixture(t *testing.T, name string) (string, flowerUpgradeFixture) {
	t.Helper()
	root := filepath.Join("testdata", "upgrade", name)
	var manifest flowerUpgradeFixture
	raw, err := os.ReadFile(filepath.Join(root, "manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	archive, err := os.ReadFile(filepath.Join(root, "state.tar.gz"))
	if err != nil {
		t.Fatal(err)
	}
	if digest := sha256.Sum256(archive); hex.EncodeToString(digest[:]) != manifest.ArchiveSHA256 {
		t.Fatal("historical archive checksum changed")
	}
	gz, err := gzip.NewReader(bytes.NewReader(archive))
	if err != nil {
		t.Fatal(err)
	}
	defer gz.Close()
	reader := tar.NewReader(gz)
	state := t.TempDir()
	seen := make(map[string]bool)
	for {
		header, err := reader.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		if header.Typeflag != tar.TypeReg || !filepath.IsLocal(header.Name) || seen[header.Name] || manifest.Files[header.Name] == "" {
			t.Fatalf("unexpected archive entry %q", header.Name)
		}
		data, err := io.ReadAll(reader)
		if err != nil {
			t.Fatal(err)
		}
		digest := sha256.Sum256(data)
		if hex.EncodeToString(digest[:]) != manifest.Files[header.Name] {
			t.Fatalf("historical file checksum changed: %s", header.Name)
		}
		if strings.HasPrefix(header.Name, "ai/floret_threads.sqlite") {
			seen[header.Name] = true
			continue
		}
		path := filepath.Join(state, header.Name)
		if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
		seen[header.Name] = true
	}
	if len(seen) != len(manifest.Files) {
		t.Fatal("historical archive is incomplete")
	}
	installThreadLayoutFixture(t, state, name)
	return state, manifest
}

func fixtureMaintenanceOptions(t *testing.T, state string) Options {
	t.Helper()
	return Options{StateDir: state, AgentHomeDir: t.TempDir(), Shell: "/bin/sh", BuildVersion: "test-v1", DeferExecution: true, Logger: slog.New(slog.NewTextHandler(io.Discard, nil))}
}

func TestFlowerUpgradeReusesDataWithoutAutomaticSnapshots(t *testing.T) {
	state, fixture := loadFlowerUpgradeFixture(t, "10ce4c152")
	opts := fixtureMaintenanceOptions(t, state)
	obsolete := filepath.Join(state, flowerMaintenanceDir, "upgrade.json")
	if err := os.MkdirAll(filepath.Dir(obsolete), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(obsolete, []byte("damaged obsolete record"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, version := range []string{"test-v1", "test-v2"} {
		opts.BuildVersion = version
		service, err := NewServiceContext(t.Context(), opts)
		if err != nil {
			t.Fatal(err)
		}
		for _, id := range fixture.ThreadIDs {
			view, err := service.threadRuntime.View(t.Context(), identity.ThreadID(id))
			if err != nil || len(view.Items) == 0 {
				t.Fatalf("history=%+v %v", view, err)
			}
		}
		if err := service.Activate(t.Context()); err != nil {
			t.Fatal(err)
		}
		if err := service.Close(); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(filepath.Join(state, flowerMaintenanceDir, "snapshots")); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("automatic snapshot directory: %v", err)
		}
		if raw, err := os.ReadFile(obsolete); err != nil || string(raw) != "damaged obsolete record" {
			t.Fatalf("startup touched an unrelated file: %v", err)
		}
	}
}

func TestFlowerUpgradePreservesAttachmentAuthorityInHistoricalFork(t *testing.T) {
	state, fixture := loadFlowerUpgradeFixture(t, "10ce4c152")
	service, err := NewServiceContext(t.Context(), fixtureMaintenanceOptions(t, state))
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	owner, err := NewUploadOwner("fixture_endpoint", "fixture_user", "fixture_channel")
	if err != nil {
		t.Fatal(err)
	}
	attachment, err := service.openCanonicalLiveAttachment(t.Context(), owner, fixture.AttachmentForkID, fixture.AttachmentID)
	if err != nil || attachment.Upload == nil {
		t.Fatalf("historical fork lost canonical attachment access: %v", err)
	}
	foreign, err := NewUploadOwner("fixture_endpoint", "foreign_user", "foreign_channel")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.openCanonicalLiveAttachment(t.Context(), foreign, fixture.AttachmentForkID, fixture.AttachmentID); err == nil {
		t.Fatal("fork retention granted another user attachment access")
	}
	if err := service.DeleteThread(t.Context(), fixtureProductMeta(), fixture.ThreadIDs[0], false); err != nil {
		t.Fatal(err)
	}
	if _, err := service.openCanonicalLiveAttachment(t.Context(), owner, fixture.AttachmentForkID, fixture.AttachmentID); err != nil {
		t.Fatalf("source deletion removed fork attachment: %v", err)
	}
}
