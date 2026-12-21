package documents

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestReopenWorkbookWriting(t *testing.T) {
	ctx := t.Context()
	owner := Owner{Namespace: "n", Environment: "e", User: "me"}
	book, src := fixtureBoard()
	path := filepath.Join(t.TempDir(), "db")
	s, e := Open(path)
	if e != nil {
		t.Fatal(e)
	}
	defer func() {
		if s != nil {
			s.Close()
		}
	}()
	if _, e = s.Save(ctx, owner, src.Book, Change{Content: &Content{}, Workbook: book}); e != nil {
		t.Fatal(e)
	}
	scope := WritingScope{ID: uuid.NewString(), Revision: 1, Kind: "cells", Selection: src.From.Tab + "!A1:B2"}
	if e = s.AppendWriting(ctx, owner, src.Book, scope, Exchange{Ask: true, Request: "Report", Reply: "Answer"}); e != nil {
		t.Fatal(e)
	}
	if e = s.Close(); e != nil {
		t.Fatal(e)
	}
	s, e = Open(path)
	if e != nil {
		t.Fatal(e)
	}
}
func TestDashboardLinkedModels(t *testing.T) {
	book, src := fixtureBoard()
	other, link := fixtureBoard()
	books := map[string]*Workbook{src.Book: book, link.Book: other}
	src.Links = []Relation{{src.Book, *src.Lookup, 1, 1}, {link.Book, link.From, 4, 1}}
	src.Lookup = nil
	src.Left = 0
	src.Right = 0
	if !src.matches(books) || src.Matches(book) {
		t.Fatal("expected two workbooks")
	}
	const answer = `{"title":"Trends","date":1,"metrics":[{"name":"Income","field":2,"aggregate":"sum"},{"name":"Fees","field":6,"aggregate":"sum"},{"name":"Ratio","field":2,"aggregate":"calculated","op":"%","operand":1}],"cards":[{"metric":3,"by":0,"kind":"kpi"}],"slicers":[4]}`
	plan, err := src.Propose(answer)
	if err != nil {
		t.Fatal(err)
	}
	plan.Board.PreserveLayout([]Tile{{X: 3, Y: 8, W: 6, H: 4}})
	if plan.Board.Cards[0].Y != 8 {
		t.Fatal("lost saved position")
	}
	for _, p := range [][2]string{{`"operand":1`, `"operand":3`}, {`"op":"%"`, `"op":"pow"`}, {`"date":1`, `"date":7`}, {`"field":2`, `"op":"+","field":2`}, {`"date":1`, `"date":-1`}} {
		if _, e := src.Propose(strings.Replace(answer, p[0], p[1], 1)); !errors.Is(e, ErrInvalid) {
			t.Errorf("%v: %v", p, e)
		}
	}
	src.Links[1].Left = 5
	if src.matches(books) {
		t.Fatal("forward link")
	}
	src.Links[1].Left = 4
	src.Links = append(src.Links, src.Links[1])
	if src.matches(books) {
		t.Fatal("duplicate table")
	}
}

func TestDashboardConversationWithSharedSource(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "db")
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	owner := Owner{Namespace: "n", Environment: "e", User: "me"}
	peer := owner
	peer.User = "peer"
	store, err := Open(path)
	must(err)
	defer func() {
		if store != nil {
			store.Close()
		}
	}()
	first, src := fixtureBoard()
	second, other := fixtureBoard()
	id := uuid.NewString()
	src.Links = []Relation{{other.Book, *other.Lookup, 1, 1}}
	src.Lookup = nil
	src.Left = 0
	src.Right = 0
	_, err = store.Save(ctx, owner, src.Book, Change{Content: &Content{}, Workbook: first})
	must(err)
	_, err = store.Save(ctx, peer, other.Book, Change{Content: &Content{}, Workbook: second})
	must(err)
	plan, err := src.Propose(boardReply)
	must(err)
	change := Change{Content: &Content{Title: "Report"}, Board: &plan.Board}
	if _, e := store.Save(ctx, owner, id, change); !errors.Is(e, ErrMissing) {
		t.Fatal(e)
	}
	grant := func(who, to Owner, doc string, editor bool) string {
		inv, e := store.Invite(ctx, who, doc, editor)
		must(e)
		v, e := store.Join(ctx, to, inv.Code)
		must(e)
		return v.Grant
	}
	token := grant(peer, owner, other.Book, false)
	_, err = store.Save(ctx, owner, id, change)
	must(err)
	stamps := []DashboardStamp{{src.Book, 1, ""}, {other.Book, 1, token}}
	create := DashboardRequest{Revision: 1, Source: &src, Sources: stamps}
	if _, e := store.DashboardContext(ctx, owner, src.Book, create); !errors.Is(e, ErrMissing) {
		t.Fatal("viewer sent model context", e)
	}
	stamps[1].Grant = grant(peer, owner, other.Book, true)
	c, e := store.DashboardContext(ctx, owner, src.Book, create)
	must(e)
	if c.Design != nil || len(c.Source.Headers()) != 4 {
		t.Fatal(c)
	}
	r := DashboardRequest{Revision: 1, Sources: stamps, Request: "Show regions", Thread: &WritingScope{ID: uuid.NewString(), Revision: 1, Kind: "dashboard"}}
	if _, e := store.DashboardContext(ctx, owner, id, r); e != nil {
		t.Fatal(e)
	}
	must(store.AppendDashboard(ctx, owner, id, r, plan))
	if e := store.AppendDashboard(ctx, owner, id, r, plan); !errors.Is(e, ErrConflict) {
		t.Fatal("duplicate turn", e)
	}
	r.Thread.Total++
	grant(owner, peer, id, true)
	if _, e := store.Writing(ctx, peer, id, r.Thread.ID, 0); !errors.Is(e, ErrMissing) {
		t.Fatal("private history", e)
	}
	must(store.Close())
	store, err = Open(path)
	must(err)
	c, e = store.DashboardContext(ctx, owner, id, r)
	must(e)
	if len(c.History) != 1 || c.Design == nil || strings.Contains(c.History[0].Reply, other.Book) || strings.Contains(c.History[0].Reply, "4400") {
		t.Fatal(c)
	}
	_, e = store.Save(ctx, peer, other.Book, Change{Base: 1, Content: &Content{Title: "Updated"}, Workbook: second})
	must(e)
	if e = store.AppendDashboard(ctx, owner, id, r, plan); !errors.Is(e, ErrConflict) {
		t.Fatal("stale revision", e)
	}
	stamps[1].Revision = 2
	_, e = store.DashboardContext(ctx, owner, id, r)
	must(e)
	must(store.Revoke(ctx, peer, other.Book))
	if e = store.AppendDashboard(ctx, owner, id, r, plan); !errors.Is(e, ErrMissing) {
		t.Fatal("revoked while waiting", e)
	}
	if _, e = store.Save(ctx, owner, id, Change{Base: 1, Restore: 1}); !errors.Is(e, ErrMissing) {
		t.Fatal("restore after revoke", e)
	}
	grant(peer, owner, other.Book, true)
	if _, e = store.DashboardContext(ctx, owner, id, r); !errors.Is(e, ErrConflict) {
		t.Fatal("replaced grant", e)
	}
}
