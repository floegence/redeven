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

func fixtureBoard() (*Workbook, DashboardSource) {
	orders, geo := uuid.NewString(), uuid.NewString()
	return &Workbook{Version: 1, Sheets: []Worksheet{{ID: orders, Name: "Orders", Cells: map[string]string{"A1": "Region", "B1": "Sales", "B2": "4400"}}, {ID: geo, Name: "Geo", Cells: map[string]string{"A1": "Key", "B1": "Area"}}}}, DashboardSource{Book: uuid.NewString(), From: DashboardRange{orders, "A1:B20", []string{"Region", "Sales"}}, Lookup: &DashboardRange{geo, "A1:B12", []string{"Key", "Area"}}, Left: 1, Right: 1}
}

const boardReply = `{"title":"Quarter","metrics":[{"name":"Sales","aggregate":"sum","field":2}],"slicers":[4],"cards":[{"metric":1,"by":0,"kind":"kpi"},{"metric":1,"by":4,"kind":"bar"}]}`

func TestDashboardTeamLibrary(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "docs.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := Owner{User: "owner", Namespace: "ns", Environment: "env"}
	editor := owner
	editor.User = "editor"
	space := uuid.NewString()
	library := func() Library {
		t.Helper()
		l, e := store.Library(ctx, owner)
		if e != nil {
			t.Fatal(e)
		}
		return l
	}
	act := func(user Owner, c SpaceChange) SpaceResult {
		t.Helper()
		c.ID = space
		if c.Action != "create" && c.Action != "join" {
			c.Version = library().Spaces[0].Version
		}
		res, e := store.ChangeSpace(ctx, user, c)
		if e != nil {
			t.Fatal(e)
		}
		return res
	}
	act(owner, SpaceChange{Action: "create", Name: "Sales"})
	act(owner, SpaceChange{Action: "folder", Name: "Team"})
	folder := library().Spaces[0].Folders[0].ID
	inv := act(owner, SpaceChange{Action: "invite", Role: "editor"}).Invitation
	act(editor, SpaceChange{Action: "join", Name: "Editor", Code: inv.Code})
	book, source := fixtureBoard()
	plan, err := source.Propose(boardReply)
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.Save(ctx, editor, source.Book, Change{Content: &Content{Title: "Quarter"}, Workbook: book})
	if err != nil {
		t.Fatal(err)
	}
	doc := uuid.NewString()
	act(owner, SpaceChange{Action: "new", Document: doc, Folder: folder, Name: "Quarter"})
	id := uuid.NewString()
	change := SpaceChange{Action: "new", ID: space, Document: id, Folder: folder, Name: "Quarter", Board: &plan.Board, Version: library().Spaces[0].Version}
	if _, err = store.ChangeSpace(ctx, owner, change); !errors.Is(err, ErrMissing) {
		t.Fatalf("non-reader created dashboard: %v", err)
	}
	invalid := change
	invalid.Workbook = book
	if _, err = store.ChangeSpace(ctx, editor, invalid); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	act(editor, change)
	row, err := store.Read(ctx, owner, id, 0)
	if err != nil || row.Board == nil || !row.Owner || row.TeamFolder != folder || row.Title != "Quarter" {
		t.Fatal(row, err)
	}
	if _, err = store.Read(ctx, owner, source.Book, 0); !errors.Is(err, ErrMissing) {
		t.Fatalf("implicit workbook access: %v", err)
	}
	for kind, want := range map[string]string{"dashboard": id, "document": doc, "workbook": ""} {
		hits, e := store.Search(ctx, editor, SearchQuery{Filter: "f:" + folder, Kind: kind, Query: "quarter"}, 1)
		if e != nil || hits.More || (want == "" && len(hits.Items) != 0) || (want != "" && (len(hits.Items) != 1 || hits.Items[0].ID != want)) {
			t.Fatal(kind, hits, e)
		}
	}
	if _, err = store.Search(ctx, owner, SearchQuery{Kind: "unknown"}, 1); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
}

func TestDashboardProposalScope(t *testing.T) {
	book, s := fixtureBoard()
	if !s.Matches(book) {
		t.Fatal("source")
	}
	plan, err := s.Propose(boardReply)
	if err != nil || plan.Board.Cards[1].Y != 2 {
		t.Fatal(err, plan)
	}
	for _, change := range [][2]string{{"[4]", "[4,4]"}, {"[4]", "[5]"}, {"sum", "code"}, {`"by":0`, `"by":1`}, {`"by":4`, `"by":5`}, {`"metric":1`, `"metric":2`}, {`"field":2`, `"field":2,"field":3`}, {`"kind":"bar"`, `"kind":"bar","x":9`}, {`"title"`, `"source":{},"title"`}} {
		if _, err = s.Propose(strings.Replace(boardReply, change[0], change[1], 1)); !errors.Is(err, ErrInvalid) {
			t.Error(change, err)
		}
	}
	plan.Board.Cards[1].Y = 1
	if plan.Board.valid() {
		t.Error("overlap")
	}
	plan.Board.Cards[1].Y = 129
	if plan.Board.valid() {
		t.Error("overflow")
	}
	book.Sheets[1].Cells["B1"] = "Moved"
	if s.Matches(book) {
		t.Fatal("moved column")
	}
}
func TestDashboardV7MigrationAndHistory(t *testing.T) {
	path := filepath.Join(t.TempDir(), "docs.db")
	ctx := t.Context()
	owner := Owner{Namespace: "n", Environment: "e", User: "me"}
	peer := owner
	peer.User = "other"
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	book, source := fixtureBoard()
	id := uuid.NewString()
	plan, err := source.Propose(boardReply)
	must(err)
	db, err := sqliteutil.Open(path, sqliteutil.Spec{Kind: "documents", MinimumVersion: 7, CurrentVersion: 7, Initialize: func(tx *sql.Tx) error {
		for n := 1; n <= 4; n++ {
			if err := createTables(tx, n); err != nil {
				return err
			}
		}
		if err := migrateCollaboration(tx); err != nil {
			return err
		}
		if err := migrateTeams(tx); err != nil {
			return err
		}
		if err := migrateWorkbooks(tx); err != nil {
			return err
		}
		if _, err := tx.Exec("INSERT INTO documents VALUES(?,?,1,0)", source.Book, key(owner)); err != nil {
			return err
		}
		return appendSnapshot(ctx, tx, source.Book, 1, Document{Workbook: book}, false, key(owner), "createdDoc")
	}, Verify: func(tx *sql.Tx) error { return verifyDocs(tx, 7) }})
	must(err)
	must(db.Close())
	store, err := Open(path)
	must(err)
	defer func() { store.Close() }()
	doc, err := store.Read(ctx, owner, source.Book, 0)
	must(err)
	if !sameWorkbook(book, doc.Workbook) {
		t.Fatal("changed during migration")
	}
	change := Change{Board: &plan.Board, Content: &Content{Title: "Quarter"}}
	if _, err = store.Save(ctx, peer, id, change); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	doc, err = store.Save(ctx, owner, id, change)
	must(err)
	if !doc.Dashboard || doc.Spreadsheet || doc.Markdown != "" || doc.Revision != 1 {
		t.Fatal(doc)
	}
	_, err = store.Save(ctx, owner, id, change)
	must(err)
	if _, err = store.Save(ctx, owner, id, Change{Base: 1, Content: &Content{Markdown: "replace"}}); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	change.Base = 1
	change.Board.Metrics[0].Name = "Volume"
	_, err = store.Save(ctx, owner, id, change)
	must(err)
	change.Board.Metrics[0].Name = "Race"
	if _, err = store.Save(ctx, owner, id, change); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	doc, err = store.Save(ctx, owner, id, Change{Base: 2, Restore: 1})
	must(err)
	if doc.Revision != 3 || doc.Board.Metrics[0].Name != "Sales" {
		t.Fatal(doc)
	}
	result, err := store.Search(ctx, owner, SearchQuery{Filter: "sheetBoards", Query: "Quarter"}, 10)
	must(err)
	if len(result.Items) != 1 || !result.Items[0].Dashboard {
		t.Fatal(result)
	}
	_, err = store.Save(ctx, owner, uuid.NewString(), Change{Content: &Content{Title: "Notes", Markdown: "[Sales](#docs/" + id + "/dashboard)"}})
	must(err)
	links, err := store.Connections(ctx, owner, id)
	must(err)
	if len(links.Incoming) != 1 {
		t.Fatal(links)
	}
	book.Sheets[0].Cells["B1"] = "Units"
	_, err = store.Save(ctx, owner, source.Book, Change{Base: 1, Workbook: book, Content: &Content{}})
	must(err)
	for _, mutation := range []Change{{Base: 3, Restore: 1}, {Base: 3, Content: &Content{Title: "Stale"}, Board: doc.Board}} {
		if _, err = store.Save(ctx, owner, id, mutation); !errors.Is(err, ErrConflict) {
			t.Fatal("source changed", err)
		}
	}
	must(store.Close())
	store, err = Open(path)
	must(err)
	doc, err = store.Read(ctx, owner, id, 0)
	must(err)
	if doc.Board.Metrics[0].Name != "Sales" {
		t.Fatal(doc)
	}
}
