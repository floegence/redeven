package documents

import (
	"database/sql"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/google/uuid"
)

func TestDocumentKnowledgeMigration(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "docs.db")
	a := Owner{User: "owner", Namespace: "ns", Environment: "runtime"}
	b := a
	b.User = "guest"
	source, target, ignored := uuid.NewString(), uuid.NewString(), uuid.NewString()
	link := func(id string) string { return "[label](#docs/" + id + ")" }
	body := "A **Mixed** Case 100% done. " + link(target) + " " + link(target) + " `" + link(ignored) + "`" + "\n\n~~~\n" + link(ignored) + "\n~~~\n\n![x](data:image/png;base64,NotSearchable)"
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := sqliteutil.Open(path, sqliteutil.Spec{Kind: "documents", MinimumVersion: 3, CurrentVersion: 3, Initialize: func(tx *sql.Tx) error {
		for v := 1; v <= 3; v++ {
			if err := createTables(tx, v); err != nil {
				return err
			}
		}
		for id, markdown := range map[string]string{source: body, target: "Other", ignored: "Example"} {
			if _, err := tx.Exec("INSERT INTO documents VALUES(?,?,1,0)", id, key(a)); err != nil {
				return err
			}
			if _, err := tx.Exec("INSERT INTO versions VALUES(?,1,'Existing',?,1)", id, markdown); err != nil {
				return err
			}
		}
		return nil
	}, Verify: func(tx *sql.Tx) error { return verifySchema(tx, 3) }})
	check(err)
	check(db.Close())
	s, err := Open(path)
	check(err)
	defer s.Close()
	find := func(actor Owner, term string, n int) {
		t.Helper()
		result, err := s.Search(ctx, actor, SearchQuery{Query: term}, 12)
		check(err)
		if len(result.Items) != n {
			t.Fatalf("%q results %v", term, result)
		}
		if n == 1 && !strings.Contains(result.Items[0].Snippet, "Mixed Case") {
			t.Fatal(result)
		}
	}
	find(a, "mixed case", 1)
	find(a, "100%", 1)
	find(a, "NotSearchable", 0)
	find(b, "mixed case", 0)
	links, err := s.Connections(ctx, a, source)
	check(err)
	if len(links.Outgoing) != 1 || links.Outgoing[0].ID != target {
		t.Fatal(links)
	}
	grant := func(id string) {
		code, err := s.Invite(ctx, a, id, false)
		check(err)
		_, err = s.Join(ctx, b, code.Code)
		check(err)
	}
	grant(target)
	links, err = s.Connections(ctx, b, target)
	check(err)
	if len(links.Incoming) != 0 {
		t.Fatal("inaccessible backlink")
	}
	grant(source)
	links, err = s.Connections(ctx, b, target)
	check(err)
	if len(links.Incoming) != 1 {
		t.Fatal(links)
	}
	check(s.Revoke(ctx, a, source))
	find(b, "mixed case", 0)
	links, err = s.Connections(ctx, b, target)
	check(err)
	if len(links.Incoming) != 0 {
		t.Fatal(links)
	}
	_, err = s.Save(ctx, a, source, Change{Base: 1, Content: &Content{Markdown: "Other"}})
	check(err)
	find(a, "mixed case", 0)
	links, err = s.Connections(ctx, a, target)
	check(err)
	if len(links.Incoming) != 0 {
		t.Fatal(links)
	}
	_, err = s.Save(ctx, a, source, Change{Base: 2, Restore: 1})
	check(err)
	find(a, "mixed case", 1)
	links, err = s.Connections(ctx, a, target)
	check(err)
	if len(links.Incoming) != 1 {
		t.Fatal(links)
	}
}

func TestDocumentSearchScopes(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "s.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	a := Owner{User: "a", Namespace: "ns", Environment: "runtime"}
	folder := uuid.NewString()
	if err := s.ChangeFolder(ctx, a, folder, "", "Projects"); err != nil {
		t.Fatal(err)
	}
	term := "\u6307\u6807"
	titleID, bodyID := uuid.NewString(), uuid.NewString()
	_, err = s.Save(ctx, a, titleID, Change{Content: &Content{Title: term}})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.Save(ctx, a, bodyID, Change{Content: &Content{Markdown: strings.Repeat("before ", 1000) + term}, Folder: folder})
	if err != nil {
		t.Fatal(err)
	}
	page := func(filter string, offset int) Results {
		t.Helper()
		r, err := s.Search(ctx, a, SearchQuery{Query: term, Filter: filter, Offset: offset}, 1)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	if r := page("all", 0); !r.More || r.Items[0].ID != titleID {
		t.Fatal(r)
	}
	if r := page("all", 1); r.More || !strings.HasSuffix(r.Items[0].Snippet, term) || len(r.Items[0].Snippet) > 100 {
		t.Fatal(r)
	}
	if r := page(folder, 0); r.More || r.Items[0].ID != bodyID {
		t.Fatal(r)
	}
	yes := true
	_, err = s.Save(ctx, a, bodyID, Change{Base: 1, Archived: &yes})
	if err != nil {
		t.Fatal(err)
	}
	if page("all", 0).More || page("archived", 0).Items[0].ID != bodyID {
		t.Fatal("archive scope")
	}
	if _, err := s.Search(ctx, a, SearchQuery{Query: strings.Repeat("a", 161)}, 1); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
}
