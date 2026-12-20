package documents

import (
	"errors"
	"github.com/google/uuid"
	"path/filepath"
	"testing"
)

func TestSheetRoomAndThreads(t *testing.T) {
	ctx := t.Context()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	s, err := Open(filepath.Join(t.TempDir(), "docs.db"))
	check(err)
	defer s.Close()
	owner := Owner{Namespace: "n", Environment: "env", User: "owner"}
	guest := owner
	guest.User = "guest"
	id, tab := uuid.NewString(), uuid.NewString()
	book := &Workbook{Version: 1, Sheets: []Worksheet{{ID: tab, Name: "Rates", Cells: map[string]string{"A1": "private text"}}}}
	save := func(base int64) {
		t.Helper()
		_, err = s.Save(ctx, owner, id, Change{Base: base, Content: &Content{Title: "Pricing"}, Workbook: book})
		check(err)
	}
	save(0)
	inv, err := s.InviteRole(ctx, owner, id, "commenter")
	check(err)
	peer, err := s.Join(ctx, guest, inv.Code)
	check(err)
	client := uuid.NewString()
	room, err := s.Enter(ctx, owner, id, uuid.NewString())
	check(err)
	defer room.Leave()
	session, err := s.Enter(ctx, guest, id, client)
	check(err)
	defer session.Leave()
	for _, c := range []Cursor{{Revision: 1}, {Revision: 1, Cells: tab + "!A1:DA1"}, {Revision: 1, Cells: uuid.NewString() + "!A1:A1"}, {Revision: 1, Cells: tab + "!B2:A1"}, {Revision: 1, Cells: tab + "!A1:B2", End: 3}} {
		if err = s.Move(ctx, guest, id, client, c); !errors.Is(err, ErrInvalid) {
			t.Fatal(c, err)
		}
	}
	area := tab + "!A1:CZ10000"
	check(s.Move(ctx, guest, id, client, Cursor{Revision: 1, Cells: area}))
	r, err := room.Roster(ctx)
	check(err)
	if len(r.Peers) != 1 || r.Peers[0].Cursor == nil || r.Peers[0].Cursor.Cells != area {
		t.Fatal(r)
	}
	c := CommentChange{ID: uuid.NewString(), Message: "Confirm", Revision: 1}
	for _, cell := range []string{"", tab + "!A1:B2", tab + "!A0", uuid.NewString() + "!A1"} {
		c.Cell = cell
		if err = s.Discuss(ctx, guest, id, c); !errors.Is(err, ErrInvalid) {
			t.Fatal(c, err)
		}
	}
	c.Cell = tab + "!A1"
	check(s.Discuss(ctx, guest, id, c))
	check(s.Discuss(ctx, guest, id, c))
	c.Cell = tab + "!A2"
	if err = s.Discuss(ctx, guest, id, c); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	book.Sheets[0].Name = "Forecast"
	save(1)
	r, err = room.Roster(ctx)
	check(err)
	if r.Peers[0].Cursor != nil {
		t.Fatal("stale selection")
	}
	list, err := s.Discussions(ctx, guest, id)
	check(err)
	if len(list.Items) != 1 || list.Items[0].Quote != "Forecast · A1" || list.Items[0].Cell != tab+"!A1" || list.Items[0].Offset < 0 {
		t.Fatal(list)
	}
	book.Sheets[0].ID = uuid.NewString()
	save(2)
	list, err = s.Discussions(ctx, guest, id)
	check(err)
	if list.Items[0].Offset >= 0 {
		t.Fatal("comment attached to a different sheet")
	}
	check(s.ChangeMember(ctx, owner, id, peer.Grant, "viewer"))
	if _, err = session.Roster(ctx); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	if err = s.Discuss(ctx, guest, id, CommentChange{ID: uuid.NewString(), Revision: 3, Message: "No", Cell: book.Sheets[0].ID + "!A1"}); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
}
func TestSheetChartReview(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "docs.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	owner := Owner{Namespace: "n", Environment: "env", User: "author"}
	id, tab := uuid.NewString(), uuid.NewString()
	book := &Workbook{Version: 1, Sheets: []Worksheet{{ID: tab, Name: "Costs", Cells: map[string]string{"A1": "Cost", "B2": "1"}}}}
	_, err = s.Save(ctx, owner, id, Change{Content: &Content{Title: "Budget"}, Workbook: book})
	if err != nil {
		t.Fatal(err)
	}
	scope := WritingScope{ID: uuid.NewString(), Kind: "cells", Revision: 1, Selection: tab + "!A1:C4"}
	for _, bad := range []string{`{"kind":"line","kind":"column","title":"Duplicate","header":true}`, `{"kind":"column","title":"Outside","header":true,"range":"E1:F4"}`, `{"kind":"donut","title":"Extra series","header":true}`, `{"kind":"link","title":"Link","header":true}`, `{"kind":"line","title":" ","header":false}`, `{"kind":"line","title":"Title","header":null}`} {
		if _, err = scope.ChartProposal(book, bad); !errors.Is(err, ErrInvalid) {
			t.Fatal(bad, err)
		}
	}
	if err = s.AppendWriting(ctx, owner, id, scope, Exchange{Request: "Chart", Reply: `{"kind":"line","title":"Trend","header":true}`}); err != nil {
		t.Fatal(err)
	}
	review := &CellReview{Thread: scope.ID, Total: 1, Selected: []int{1}}
	if _, err = s.Save(ctx, owner, id, Change{Base: 1, CellReview: review}); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	review.Selected[0] = 0
	doc, err := s.Save(ctx, owner, id, Change{Base: 1, CellReview: review})
	if err != nil {
		t.Fatal(err)
	}
	if doc.Revision != 2 || doc.Workbook.Sheets[0].Charts[scope.ID].Range != "A1:C4" || sameWorkbook(book, doc.Workbook) {
		t.Fatal(doc)
	}
	if _, err = s.Save(ctx, owner, id, Change{Base: 2, CellReview: review}); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	old, err := s.Read(ctx, owner, id, 1)
	if err != nil || len(old.Workbook.Sheets[0].Charts) != 0 {
		t.Fatal(old, err)
	}
}
