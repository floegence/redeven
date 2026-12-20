package appserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/documents"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestDocumentsHTTP(t *testing.T) {
	store, err := documents.Open(filepath.Join(t.TempDir(), "docs.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	client := func(actor string, write bool) func(string, string, string, int) []byte {
		meta := session.Meta{NamespacePublicID: "ns", EndpointID: "env", UserPublicID: actor, CanRead: true, CanWrite: write}
		srv, origin := newFSFileTestServer(t, t.TempDir(), meta, nil)
		t.Cleanup(func() { _ = srv.Close() })
		srv.documents = store
		if code := performFSAPIRequest(srv, "GET", docsPath, origin, "").Code; code != 403 {
			t.Fatalf("missing editor scope returned %d", code)
		}
		return func(method, path, body string, status int) []byte {
			t.Helper()
			req := httptest.NewRequest(method, docsPath+path, strings.NewReader(body))
			req.Header.Set("Origin", origin)
			req.Header.Set(docsScopeHeader, uiCacheScope(&meta))
			req.Header.Set("Content-Type", "application/json")
			r := httptest.NewRecorder()
			srv.serveHTTP(r, req)
			if r.Code != status || r.Header().Get("Cache-Control") == "" {
				t.Fatalf("%s %s: %d %s", method, path, r.Code, r.Body)
			}
			if status != http.StatusOK {
				return nil
			}
			if r.Header().Get("Content-Type") == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" {
				return r.Body.Bytes()
			}
			return decodeFSAPIEnvelope(t, r).Data
		}
	}
	owner, editor, readonly := client("host", true), client("web", true), client("host", false)
	path := "/" + uuid.NewString()
	owner("PUT", path, `{"content":{"title":"Brief","markdown":"Hello"}}`, 200)
	owner("PUT", path, `{"owner":"abc"}`, 400)
	readonly("POST", "/spaces", `{"action":"create"}`, 403)
	readonly("POST", "/inbox", `{"seq":1}`, 403)
	readonly("POST", path+"/revisions", `{}`, 403)
	readonly("GET", "/inbox/all/0", "", 200)
	owner("GET", "/inbox/unread/-1", "", 400)
	editor("GET", path+"/directory", "", 404)
	owner("POST", path+"/revisions", `{"action":"accepted","base":1,"id":"no"}`, 400)
	owner("GET", path+"/revisions/0", "", 200)
	team := uuid.NewString()
	owner("POST", "/spaces", `{"action":"create","id":"`+team+`","name":"Release"}`, 200)
	editor("GET", "/spaces/"+team, "", 404)
	owner("GET", "/spaces/"+team, "", 200)
	owner("POST", "/spaces", `{"action":"invite","id":"`+team+`","version":1,"role":"owner"}`, 400)
	folder := "/folders/" + uuid.NewString()
	readonly("PUT", folder, `{"name":"Personal"}`, 403)
	owner("PUT", folder, `{"name":"Personal"}`, 200)
	owner("PUT", folder, `{"name":"Duplicate"}`, 409)
	owner("PUT", folder, `{"previous":"Personal","name":" "}`, 400)
	editor("POST", path+"/organize", `{"favorite":true}`, 404)
	owner("POST", path+"/organize", `{"pinned":true,"favorite":true,"visit":true}`, 200)
	owner("POST", path+"/organize", `{"actor":"fake"}`, 400)
	owner("GET", path+"/writing", "", 403)
	owner("GET", path+"/joint", "", 403)
	owner("POST", path+"/invite", `{"role":"owner"}`, 400)
	owner("POST", path+"/invite", `{"role":"commenter","editable":true}`, 400)
	owner("PUT", path+"/name", `{"name":"Owner name"}`, 200)
	owner("PUT", path+"/members", `{"grant":"unknown","role":"viewer"}`, 409)
	readonly("POST", path+"/comments", `{}`, 403)
	readonly("PUT", path+"/members", `{}`, 403)
	editor("GET", path+"/comments", "", 404)
	owner("GET", path+"/events/invalid", "", 400)
	editor("POST", path+"/joint", `{}`, 403)
	readonly("GET", path+"/links", "", 200)
	editor("GET", path+"/links", "", 404)
	if !strings.Contains(string(readonly("POST", "/search", `{"query":"hello"}`, 200)), "Hello") {
		t.Fatal("read-only search")
	}
	if strings.Contains(string(editor("POST", "/search", `{"query":"hello"}`, 200)), "Hello") {
		t.Fatal("private snippet disclosed")
	}
	readonly("POST", "/search", `{"owner":"untrusted"}`, 400)
	var library documents.Library
	if err := json.Unmarshal(owner("GET", "/library", "", 200), &library); err != nil || len(library.Items) != 1 || !library.Items[0].Favorite || !library.Items[0].Pinned || library.Items[0].Revision != 1 || len(library.Folders) != 1 {
		t.Fatal(err, library)
	}
	owner("DELETE", folder, `{"previous":"Personal"}`, 200)
	editor("GET", path, "", 404)
	readonly("GET", path, "", 200)
	readonly("PUT", path, `{}`, 403)
	var invite documents.Invitation
	if err := json.Unmarshal(owner("POST", path+"/invite", `{"editable":true}`, 200), &invite); err != nil {
		t.Fatal(err)
	}
	editor("POST", "/join", `{"code":"`+invite.Code+`"}`, 200)
	editor("GET", path+"/members", "", 404)
	var roster []documents.Member
	if err := json.Unmarshal(owner("GET", path+"/members", "", 200), &roster); err != nil || len(roster) != 1 || roster[0].Role != "editor" {
		t.Fatal(err, roster)
	}
	owner("PUT", path+"/members", `{"grant":"`+roster[0].Grant+`","role":"commenter"}`, 200)
	editor("PUT", path, `{"base_revision":1,"content":{"title":"Forbidden"}}`, 404)
	id := uuid.NewString()
	editor("POST", path+"/comments", `{"id":"`+id+`","revision":1,"quote":"Hello","message":"Review"}`, 200)
	owner("POST", path+"/comments", `{"id":"`+uuid.NewString()+`","thread":"`+id+`","version":1,"revision":1,"message":"Reply"}`, 200)
	if !strings.Contains(string(editor("GET", path+"/comments/"+id+"/0", "", 200)), "Reply") {
		t.Fatal("reply not visible")
	}
	if err := json.Unmarshal(owner("GET", path+"/members", "", 200), &roster); err != nil || roster[0].Role != "commenter" {
		t.Fatal(err, roster)
	}
	owner("PUT", path+"/members", `{"grant":"`+roster[0].Grant+`","role":"editor"}`, 200)
	editor("PUT", path, `{"base_revision":1,"content":{"title":"New","markdown":"## Edited"}}`, 200)
	owner("PUT", path, `{"base_revision":1,"content":{"title":"Stale"}}`, 409)
	owner("GET", path+"/history/0", "", 200)
	owner("GET", path+"/version/1", "", 200)
	editor("POST", path+"/suggest", `{"revision":2,"request":"edit"}`, 403)
	principal := documents.Owner{User: "host", Namespace: "ns", Environment: "env"}
	proposal, err := store.Propose(t.Context(), principal, path[1:], 2, "", documents.Content{Title: "Reviewed", Markdown: "Revised"}, documents.Origin{Thread: "chat", Run: "run"})
	if err != nil {
		t.Fatal(err)
	}
	review := path + "/proposal/" + proposal.ID
	var plan documents.Review
	if err := json.Unmarshal(owner("GET", review, "", 200), &plan); err != nil || len(plan.Parts) != 2 || !plan.Parts[0].Title || plan.Parts[1].Before != "## Edited" {
		t.Fatalf("invalid review: %+v %v", plan, err)
	}
	editor("GET", review, "", 404)
	readonly("DELETE", review, "", 403)
	editor("DELETE", review, "", 404)
	apply := `{"base_revision":2,"proposal_id":"` + proposal.ID + `"}`
	readonly("PUT", path, apply, 403)
	editor("PUT", path, apply, 404)
	partial := func(indices string) string {
		return strings.TrimSuffix(apply, "}") + `,"selected_changes":` + indices + "}"
	}
	for _, indices := range []string{"[]", "[-1]", "[0,0]", "[1,0]", "[9]"} {
		owner("PUT", path, partial(indices), 400)
	}
	owner("PUT", path, `{"base_revision":2,"content":{"title":"Bad"},"selected_changes":[1]}`, 400)
	owner("PUT", path, strings.TrimSuffix(partial("[1]"), "}")+`,"content":{"title":"Bad"}}`, 400)
	var accepted documents.Document
	if err := json.Unmarshal(owner("PUT", path, partial("[1]"), 200), &accepted); err != nil || accepted.Title != "New" || accepted.Markdown != "Revised" || accepted.Revision != 3 || accepted.ProposalID != "" {
		t.Fatalf("unexpected subset: %+v %v", accepted, err)
	}
	owner("GET", review, "", 404)
	owner("PUT", path, apply, 409)
	editor("DELETE", path+"/access", "", 404)
	owner("DELETE", path+"/access", "", 200)
	editor("GET", path, "", 404)
	book := "/" + uuid.NewString()
	owner("PUT", book, `{"content":{"title":"Costs"},"workbook":{"version":1,"sheets":[{"id":"`+uuid.NewString()+`","name":"Cost","cells":{"A1":"=1+2"}}]}}`, 200)
	owner("PUT", book, `{"base_revision":1,"cell_review":{"thread":"fake","total":1,"selected":[0]}}`, 403)
	editor("GET", book+"/xlsx/1", "", 404)
	owner("GET", book+"/xlsx/2", "", 409)
	readonly("POST", "/xlsx", "not a file", 403)
	owner("POST", "/xlsx", "not a file", 400)
	payload := readonly("GET", book+"/xlsx/1", "", 200)
	var converted documents.Workbook
	if err := json.Unmarshal(owner("POST", "/xlsx", string(payload), 200), &converted); err != nil || len(converted.Sheets) != 1 || converted.Sheets[0].Cells["A1"] != "=1+2" {
		t.Fatal(converted, err)
	}
}
