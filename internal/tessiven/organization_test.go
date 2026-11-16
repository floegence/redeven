package tessiven

import (
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"database/sql"
	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

func TestOrganizationPersistsWithoutChangingDocuments(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { s.Close() }()
	original, err := s.Create(t.Context(), "organization", "Business")
	if err != nil {
		t.Fatal(err)
	}
	pin, tags := true, []string{" production ", "架构", "production"}
	result, err := s.Organize(t.Context(), original.Canvas.ID, OrganizationRequest{Pinned: &pin, Tags: &tags})
	if err != nil || !result.Organization.Pinned || !reflect.DeepEqual(result.Organization.Tags, []string{"production", "架构"}) {
		t.Fatalf("organization: %+v %v", result, err)
	}
	result.Organization = nil
	if result != original.Canvas {
		t.Fatalf("document metadata changed: %+v", result)
	}
	if _, err := s.Organize(t.Context(), original.Canvas.ID, OrganizationRequest{Pinned: &pin}); !errors.Is(err, ErrOrganizationConflict) {
		t.Fatalf("stale write: %v", err)
	}
	if err := s.Archive(t.Context(), original.Canvas.ID, 1, true); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	read, err := s.Canvas(t.Context(), original.Canvas.ID)
	if err != nil || !read.Archived || read.Organization.Revision != 1 || !read.Organization.Pinned {
		t.Fatalf("restart: %+v %v", read, err)
	}
	version, err := s.Version(t.Context(), read.ID, 1)
	if err != nil || version.DocumentYAML != original.Version.DocumentYAML || version.Digest != original.Version.Digest {
		t.Fatal("organization changed immutable source")
	}
	pin = false
	empty := []string{}
	read, err = s.Organize(t.Context(), read.ID, OrganizationRequest{ExpectedRevision: 1, Pinned: &pin, Tags: &empty})
	if err != nil || read.Organization.Pinned || len(read.Organization.Tags) != 0 || read.Organization.Revision != 2 {
		t.Fatalf("clear: %+v %v", read, err)
	}
	if err := s.DeleteWithoutConversations(t.Context(), read.ID, 1); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM canvas_organization`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("delete cleanup: %d %v", count, err)
	}
}
func TestOrganizationValidationAndDeletingFence(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "library.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	saved, err := s.Create(t.Context(), "validate", "Business")
	if err != nil {
		t.Fatal(err)
	}
	for _, tags := range [][]string{{""}, {"  "}, {"bad\nline"}, {strings.Repeat("长", 49)}, make([]string, 13)} {
		if _, err := s.Organize(t.Context(), saved.Canvas.ID, OrganizationRequest{Tags: &tags}); !errors.Is(err, ErrInvalidRequest) {
			t.Fatalf("accepted tags %q: %v", tags, err)
		}
	}
	if _, err := s.Organize(t.Context(), saved.Canvas.ID, OrganizationRequest{}); !errors.Is(err, ErrInvalidRequest) {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`INSERT INTO canvas_deletions VALUES(?,1,'deleting')`, saved.Canvas.ID); err != nil {
		t.Fatal(err)
	}
	pin := true
	if _, err := s.Organize(t.Context(), saved.Canvas.ID, OrganizationRequest{Pinned: &pin}); !errors.Is(err, ErrDeleting) {
		t.Fatal(err)
	}
}
func TestLibraryPinOrderingPaginationAndTagFacets(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "library.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ids := []string{}
	for i := 0; i < 105; i++ {
		saved, err := s.Create(t.Context(), fmt.Sprintf("item-%d", i), fmt.Sprintf("Library item %03d", i))
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, saved.Canvas.ID)
		// Deterministic equal timestamps exercise the ID tiebreaker.
		if _, err := s.db.Exec(`UPDATE canvases SET updated_at=100 WHERE id=?`, saved.Canvas.ID); err != nil {
			t.Fatal(err)
		}
	}
	pin, tags := true, []string{"design"}
	if _, err := s.Organize(t.Context(), ids[104], OrganizationRequest{Pinned: &pin, Tags: &tags}); err != nil {
		t.Fatal(err)
	}
	tags = []string{"operations"}
	if _, err := s.Organize(t.Context(), ids[0], OrganizationRequest{Tags: &tags}); err != nil {
		t.Fatal(err)
	}
	first, err := s.List(t.Context(), "Library item", "", false)
	if err != nil || len(first.Canvases) != 100 || first.Canvases[0].ID != ids[104] || first.NextCursor == "" {
		t.Fatalf("first: %d %v", len(first.Canvases), err)
	}
	next, err := s.List(t.Context(), "Library item", first.NextCursor, false)
	if err != nil || len(next.Canvases) != 5 || next.NextCursor != "" {
		t.Fatalf("next: %+v %v", next, err)
	}
	seen := map[string]bool{}
	for _, c := range append(first.Canvases, next.Canvases...) {
		if seen[c.ID] {
			t.Fatal("duplicate page item")
		}
		seen[c.ID] = true
	}
	filtered, err := s.List(t.Context(), "Library item", "", false, "design")
	if err != nil || len(filtered.Canvases) != 1 || filtered.Canvases[0].ID != ids[104] || !reflect.DeepEqual(filtered.Tags, []string{"design", "operations"}) {
		t.Fatalf("filter: %+v %v", filtered, err)
	}
	if _, err := s.List(t.Context(), "", "malformed", false); !errors.Is(err, ErrInvalidRequest) {
		t.Fatal(err)
	}
}
func TestV4OrganizationMigrationPreservesHistoryAndRollsBack(t *testing.T) {
	for _, fail := range []bool{false, true} {
		t.Run(fmt.Sprint(fail), func(t *testing.T) {
			path, _, original := createV1Library(t)
			v4 := schemaSpec()
			v4.CurrentVersion = 4
			v4.Migrations = v4.Migrations[:3]
			v4.Verify = func(tx *sql.Tx) error { return verifySchemaVersion(tx, 4) }
			db, err := sqliteutil.Open(path, v4)
			if err != nil {
				t.Fatal(err)
			}
			db.Close()
			spec := schemaSpec()
			failure := errors.New("injected organization migration failure")
			if fail {
				spec.Migrations[3].Apply = func(tx *sql.Tx) error {
					if err := migrateToV5(tx); err != nil {
						return err
					}
					return failure
				}
			}
			db, err = sqliteutil.Open(path, spec)
			if fail {
				if !errors.Is(err, failure) {
					t.Fatal(err)
				}
				inspection, err := sqliteutil.Inspect(path, schemaSpec())
				if err != nil || inspection.Version != 4 {
					t.Fatalf("rollback: %+v %v", inspection, err)
				}
			} else {
				if err != nil {
					t.Fatal(err)
				}
				db.Close()
			}
			s, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			canvas, err := s.Canvas(t.Context(), original.Canvas.ID)
			if err != nil || canvas != original.Canvas {
				t.Fatalf("migration changed record: %+v %v", canvas, err)
			}
			version, err := s.Version(t.Context(), canvas.ID, 2)
			if err != nil || version.DocumentYAML != original.Version.DocumentYAML {
				t.Fatal("history changed")
			}
		})
	}
}
