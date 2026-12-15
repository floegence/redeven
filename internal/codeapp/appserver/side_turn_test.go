package appserver

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/session"
)

// Independent wire client: hash byte-framed fields, not serialized JSON.
func sideWireCommand(t *testing.T, parent, nonce, question string, passages []ai.SideTurnPassage, contextOnly bool) (string, string) {
	t.Helper()
	prefix, fields := "side1-", []string{"flower.side-turn.v1"}
	if contextOnly {
		prefix, fields = "side2-", []string{"flower.side-turn.v2", "context_only"}
	}
	fields = append(fields, nonce, parent, "", question, "", strconv.Itoa(len(passages)))
	for _, p := range passages {
		fields = append(fields, p.ItemID, p.SourceSHA256, strconv.FormatBool(p.ReuseSnapshot), p.Label, p.Text)
	}
	h := sha256.New()
	for _, field := range append(fields, "0") {
		h.Write(binary.BigEndian.AppendUint64(nil, uint64(len(field))))
		io.WriteString(h, field)
	}
	key := prefix + hex.EncodeToString(h.Sum(nil))
	b, err := json.Marshal(ai.StartSideTurnRequest{ContextOnly: contextOnly, Nonce: nonce, ClientRequestID: key, Question: question, Passages: passages})
	if err != nil {
		t.Fatal(err)
	}
	return key, string(b)
}

func TestSideWorkspaceBusyResponse(t *testing.T) {
	w := httptest.NewRecorder()
	writeAIUserTurnError(w, ai.ErrSideParentWorkspaceBusy)
	var response apiResp
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil || w.Code != http.StatusConflict || response.ErrorCode != "SIDE_PARENT_WORKSPACE_BUSY" {
		t.Fatalf("workspace busy: %d %s", w.Code, w.Body)
	}
	w = httptest.NewRecorder()
	writeAIUserTurnError(w, ai.ErrThreadBusy)
	if strings.Contains(w.Body.String(), "SIDE_PARENT_WORKSPACE_BUSY") {
		t.Fatal("generic busy released the frozen request")
	}
}

func TestServerSideTurnParentScope(t *testing.T) {
	t.Setenv("REDEVEN_DESKTOP_DEV_INSTANCE_ID", "dev-menu-test")
	const parentText = "parent-evidence-32be"
	const question = "child-question-95fe"
	payloads := make(chan string, 8)
	followEntered, followEnded := make(chan struct{}, 1), make(chan struct{}, 1)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			return
		}
		var wire struct {
			Tools []json.RawMessage `json:"tools"`
		}
		if err := json.Unmarshal(body, &wire); err != nil {
			t.Error(err)
			return
		}
		// Title generation is a separate, tool-free provider call.
		if len(wire.Tools) > 0 {
			if strings.Contains(string(body), "child-quote-738b") {
				followEntered <- struct{}{}
				select {
				case <-r.Context().Done():
					followEnded <- struct{}{}
				case <-t.Context().Done():
				}
				return
			}
			select {
			case payloads <- string(body):
			default:
				t.Error("unexpected extra model request")
			}
		}
		// A failed answer does not undo canonical admission or publication.
		http.Error(w, `{"error":{"message":"fixture refusal"}}`, http.StatusBadRequest)
	}))
	t.Cleanup(provider.Close)
	cfg := appserverTestAIConfig()
	cfg.Providers[0].BaseURL = provider.URL + "/v1"
	opts := ai.Options{Config: cfg, StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", ResolveProviderAPIKey: func(string) (string, bool, error) { return "sk-test", true, nil }}
	meta := session.Meta{EndpointID: "test-side-env", NamespacePublicID: "test-side-ns", UserPublicID: "user", CanRead: true, CanWrite: true, CanExecute: true}
	service, err := ai.NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = service.Close() })
	parent, err := service.CreateThread(t.Context(), &meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	other, err := service.CreateThread(t.Context(), &meta, "Other", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := service.Close(); err != nil {
		t.Fatal(err)
	}
	seedFloretThreadTurn(t, opts.StateDir, parent.ThreadID, "turn_side_parent", "run_side_parent", parentText, "parent-answer-9f41")
	service, err = ai.NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	srv, err := New(Options{Backend: &stubBackend{}, ListenAddr: "127.0.0.1:0", DistFS: fstest.MapFS{"env/index.html": {Data: []byte("env")}, "inject.js": {}}, AIServiceProvider: newStaticAIServiceProvider(service), ConfigPath: writeTestConfig(t), ResolveSessionMeta: func(ch string) (*session.Meta, bool) {
		m := meta
		switch ch {
		case "rw":
		case "ro":
			m.CanWrite, m.CanExecute = false, false
		case "otherns":
			m.NamespacePublicID = "other"
		case "otheruser":
			m.UserPublicID = "another-user"
		case "otherendpoint":
			m.EndpointID = "another-env"
		default:
			return nil, false
		}
		m.ChannelID = ch
		return &m, true
	}})
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, channel, body string, want int) string {
		t.Helper()
		r := performServerRequest(srv, method, "/_redeven_proxy/api/ai/threads/"+path, envOriginWithChannel(channel), body)
		if r.Code != want {
			t.Fatalf("%s %s: HTTP %d want %d: %.1000s", method, path, r.Code, want, r.Body.String())
		}
		return r.Body.String()
	}
	base := parent.ThreadID + "/side"
	if detail := call("GET", parent.ThreadID, "rw", "", 200); !strings.Contains(detail, `"persistent_side_threads":"create"`) || !strings.Contains(detail, `"side_context_only":true`) {
		t.Fatal("parent did not advertise creation")
	}
	call("GET", base, "ro", "", 200)
	for _, q := range []string{"limit=wrong", "limit=101", "limit=1&limit=2", "cursor=", "cursor=%2F", "extra=1"} {
		call("GET", base+"?"+q, "ro", "", 400)
	}
	call("POST", base+"/start", "ro", `{}`, 403)
	call("GET", base, "otherns", "", 404)
	for _, b := range []string{`{"extra":1}`, `{} {}`, `{"staging_scope_id":"not-in-headers"}`} {
		call("POST", base+"/start", "rw", b, 400)
	}
	key, b := sideWireCommand(t, parent.ThreadID, "nonce-test", question, nil, false)
	link := filepath.Join(opts.StateDir, "task-files", parent.ThreadID, "scratch", "LICENSE")
	if err := os.Symlink("missing", link); err != nil {
		t.Fatal(err)
	}
	if raw := call("POST", base+"/start", "rw", string(b), 409); !strings.Contains(raw, "SIDE_WORKING_FILES_NOT_PREPARED") {
		t.Fatal(raw)
	}
	if err := os.WriteFile(filepath.Join(filepath.Dir(link), "missing"), []byte("license"), 0600); err != nil {
		t.Fatal(err)
	}
	response := call("POST", base+"/start", "rw", string(b), 202)
	var receipt struct {
		Data sideTurnAdmission `json:"data"`
	}
	if err := json.Unmarshal([]byte(response), &receipt); err != nil {
		t.Fatal(err)
	}
	ack := receipt.Data
	if ack.ParentID != parent.ThreadID || ack.ChildID == "" || ack.ChildID == parent.ThreadID || ack.FirstTurnAck.ClientRequestID != key || ack.FirstTurnAck.TurnID == "" || strings.Contains(response, "side-send-") || strings.Contains(response, `"current"`) {
		t.Fatal("unexpected first-turn receipt", response)
	}
	child := base + "/" + ack.ChildID
	select {
	case payload := <-payloads:
		for _, marker := range []string{parentText, "parent-answer-9f41", question} {
			if !strings.Contains(payload, marker) {
				t.Fatalf("model request missing %q", marker)
			}
		}
	case <-time.After(10 * time.Second):
		t.Fatal("no provider request")
	}
	if replay := call("POST", base+"/start", "rw", string(b), 202); replay != response {
		t.Fatal("changed replay receipt", replay)
	}
	page := call("GET", base+"?limit=1", "ro", "", 200)
	if !strings.Contains(page, ack.ChildID) || !strings.Contains(page, `"read_status"`) {
		t.Fatal("missing published child", page)
	}
	for _, req := range []struct{ method, path, body string }{{"GET", child, ""}, {"POST", child + "/history", `{}`}, {"POST", child + "/history-page", `{}`}} {
		out := call(req.method, req.path, "ro", req.body, 200)
		if !strings.Contains(out, question) || strings.Contains(out, parentText) {
			t.Fatalf("direct history mismatch: %s", out)
		}
	}
	call("GET", other.ThreadID+"/side/"+ack.ChildID, "ro", "", 404)
	call("GET", other.ThreadID+"/side?cursor="+ack.ChildID, "ro", "", 404)
	call("GET", ack.ChildID, "ro", "", 404)
	call("GET", child, "otherns", "", 404)
	call("GET", child, "otherendpoint", "", 404)
	call("GET", child, "otheruser", "", 404)
	call("POST", child+"/history", "otheruser", `{}`, 404)
	const rootPage = `{"parent":{"kind":"","id":""},"direction":"before","limit":40}`
	sendDigest := sha256.Sum256([]byte(ack.FirstTurnAck.ClientRequestID))
	firstItemID := "user:side-send-" + hex.EncodeToString(sendDigest[:])
	if out := call("POST", child+"/reading-page", "ro", rootPage, 200); !strings.Contains(out, ack.ChildID) || !strings.Contains(out, `"id":"`+firstItemID+`"`) || !strings.Contains(out, question) || strings.Contains(out, parentText) {
		t.Fatal("published side page is not the child's direct history", out)
	}
	for _, action := range []string{"reading-page", "reading-locate", "reading-details", "activity-structure", "activity-field", "activity-value"} {
		call("POST", child+"/"+action, "ro", `{"thread_id":"override"}`, 400)
		call("POST", other.ThreadID+"/side/"+ack.ChildID+"/"+action, "ro", `{}`, 404)
		call("POST", child+"/"+action, "otheruser", `{}`, 404)
	}
	call("POST", ack.ChildID+"/reading-page", "ro", rootPage, 404)
	call("POST", child+"/reading-controls", "ro", `{}`, 403)
	call("POST", child+"/reading-children", "rw", `{}`, 404)
	call("POST", child+"/reading-stop-scope", "rw", `{}`, 404)
	call("POST", base+"/start", "otheruser", string(b), 404)
	if foreign := call("GET", base, "otheruser", "", 200); strings.Contains(foreign, ack.ChildID) {
		t.Fatal("side listed for different user")
	}
	call("POST", child+"/turns", "ro", `{}`, 403)
	call("POST", child+"/fork", "rw", `{}`, 404)
	call("POST", child+"/side/start", "rw", `{}`, 404)
	call("POST", child+"/read", "ro", `{"snapshot":{"activity_revision":0}}`, 200)
	call("GET", child+"/stream?cursor=1", "ro", "", 400)
	call("POST", child+"/stream", "ro", "{}", 404)

	// Open a real, cancellable SSE response through the read-only session.
	httpServer := httptest.NewServer(http.HandlerFunc(srv.serveHTTP))
	defer httpServer.Close()
	streamCtx, cancelStream := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancelStream()
	streamReq, err := http.NewRequestWithContext(streamCtx, http.MethodGet, httpServer.URL+"/_redeven_proxy/api/ai/threads/"+child+"/stream", nil)
	if err != nil {
		t.Fatal(err)
	}
	streamReq.Header.Set("Origin", envOriginWithChannel("ro"))
	stream, err := httpServer.Client().Do(streamReq)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Body.Close()
	if stream.StatusCode != http.StatusOK || !strings.HasPrefix(stream.Header.Get("Content-Type"), "text/event-stream") {
		t.Fatal("missing side stream", stream.Status)
	}
	scanner := bufio.NewScanner(stream.Body)
	var lastFrame string
	nextFrame := func() ai.FlowerLiveStreamEnvelope {
		t.Helper()
		for scanner.Scan() {
			if raw, ok := strings.CutPrefix(scanner.Text(), "data: "); ok {
				lastFrame = raw
				var frame ai.FlowerLiveStreamEnvelope
				if err := json.Unmarshal([]byte(raw), &frame); err != nil {
					t.Fatal(err)
				}
				if frame.ThreadID != "" && frame.ThreadID != ack.ChildID {
					t.Fatal("unexpected thread on side stream", frame.ThreadID)
				}
				return frame
			}
		}
		t.Fatal("side stream ended before observation", scanner.Err())
		return ai.FlowerLiveStreamEnvelope{}
	}
	ready := nextFrame()
	if ready.Kind != ai.FlowerLiveStreamReady || ready.ObserverID == "" {
		t.Fatal("missing side observer")
	}
	if summary := nextFrame(); len(summary.Summaries) != 1 || summary.Summaries[0].ThreadID != ack.ChildID {
		t.Fatal("wrong side summary")
	}
	if viewer := nextFrame(); viewer.Kind != ai.FlowerLiveStreamViewerReadState || viewer.ThreadID != ack.ChildID || viewer.ReadStatus == nil {
		t.Fatal("missing side read state", viewer.Kind)
	}
	opening := call("POST", child+"/history", "ro", `{"reading_tail":true,"observer_id":"`+ready.ObserverID+`","reading_revision":1}`, 200)
	if !strings.Contains(opening, `"reading_page"`) || strings.Contains(opening, parentText) {
		t.Fatal("missing private published opening", opening)
	}
	if baseline := nextFrame(); baseline.Current == nil || baseline.SubagentCurrent != nil || baseline.ThreadID != ack.ChildID || baseline.ReadingRevision != 1 {
		t.Fatal("published side reading did not use its independent root slot", baseline.Kind)
	}
	historyInput := `{"observer_id":"` + ready.ObserverID + `","reading_revision":2}`
	if history := call("POST", child+"/history", "ro", historyInput, 200); !strings.Contains(history, question) {
		t.Fatal("side observer lost direct history")
	}

	deletion := base + "/deletion"
	review := func(count int) string {
		t.Helper()
		raw := call("GET", deletion, "rw", "", 200)
		var out struct{ Data ai.SideDeletionReview }
		if err := json.Unmarshal([]byte(raw), &out); err != nil || out.Data.Count != count || len(out.Data.Scope) != 64 || strings.Contains(raw, ack.ChildID) {
			t.Fatal("unexpected review", raw)
		}
		return `{"scope":"` + out.Data.Scope + `"}`
	}
	old := review(1)
	call("GET", deletion, "ro", "", 403)
	call("POST", deletion, "ro", old, 403)
	call("GET", deletion, "otheruser", "", 404)
	call("POST", deletion, "otheruser", old, 404)
	call("GET", deletion+"?force=true", "rw", "", 400)
	call("POST", deletion+"/history", "rw", `{}`, 404)
	call("POST", deletion, "rw", old+` {}`, 400)
	call("POST", deletion, "rw", `{"scope":"bad","other":true}`, 400)
	call("POST", other.ThreadID+"/side/deletion", "rw", old, 409)
	call("DELETE", parent.ThreadID+"?force=true", "rw", "", 409)

	// Two selections from the same source require two independent decisions
	// after an actual parent edit. The edit cannot rewrite a published fork.
	var edit struct{ Data ai.MessageEditDraft }
	if err := json.Unmarshal([]byte(call("GET", parent.ThreadID+"/message-edit", "rw", "", 200)), &edit); err != nil || edit.Data.Prompt != parentText {
		t.Fatal("missing original editable message", err)
	}
	digest := sha256.Sum256([]byte(edit.Data.Prompt))
	passages := []ai.SideTurnPassage{{ItemID: edit.Data.ItemID, SourceSHA256: hex.EncodeToString(digest[:]), Label: "Quote", Text: "evidence"}, {ItemID: edit.Data.ItemID, SourceSHA256: hex.EncodeToString(digest[:]), Label: "Quote", Text: "32be"}}
	editBody, err := json.Marshal(ai.EditMessageRequest{ClientRequestID: "test-side-edit", StorageGeneration: edit.Data.StorageGeneration, ItemID: edit.Data.ItemID, Content: ai.EditQueuedContent{Text: "replacement message", ExpectedInputFingerprint: edit.Data.InputFingerprint}})
	if err != nil {
		t.Fatal(err)
	}
	call("POST", parent.ThreadID+"/message-edit", "rw", string(editBody), 200)
	for deadline := time.Now().Add(10 * time.Second); ; {
		// Poll execution, not a multi-read history snapshot that can legitimately
		// invalidate its baseline while the replacement is being published.
		state, err := service.GetThread(t.Context(), &meta, parent.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		if state.ActiveRunID == "" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("parent edit did not settle")
		}
		time.Sleep(10 * time.Millisecond)
	}
	for i := range passages {
		_, frozen := sideWireCommand(t, parent.ThreadID, "changed-test", question, passages, false)
		raw := call("POST", base+"/start", "rw", frozen, 409)
		var rejected struct {
			ErrorCode string `json:"error_code"`
			Data      struct {
				Index *int `json:"passage_index"`
			}
		}
		if err := json.Unmarshal([]byte(raw), &rejected); err != nil || rejected.ErrorCode != "SIDE_PASSAGE_CHANGED" || rejected.Data.Index == nil || *rejected.Data.Index != i {
			t.Fatal("wrong passage conflict", raw)
		}
		if review(1) != old {
			t.Fatal("rejected selection created a conversation")
		}
		passages[i].ReuseSnapshot = true
	}
	_, frozen := sideWireCommand(t, parent.ThreadID, "confirmed-test", question, passages, true)
	call("POST", base+"/start", "rw", strings.Replace(frozen, `"context_only":true`, `"context_only":false`, 1), 409)
	newAck := call("POST", base+"/start", "rw", frozen, 202)
	var sibling struct{ Data sideTurnAdmission }
	if err := json.Unmarshal([]byte(newAck), &sibling); err != nil || sibling.Data.ChildID == "" || sibling.Data.ChildID == ack.ChildID {
		t.Fatal("missing sibling receipt", newAck)
	}
	if replay := call("POST", base+"/start", "rw", frozen, 202); replay != newAck {
		t.Fatal("confirmed selection replay changed")
	}
	if raw := call("POST", deletion, "rw", old, 409); !strings.Contains(raw, "SIDE_DELETE_REVIEW_REQUIRED") {
		t.Fatal("missing review conflict", raw)
	}
	call("GET", child, "ro", "", 200)
	siblingPath := base + "/" + sibling.Data.ChildID
	call("GET", siblingPath, "ro", "", 200)
	editPath := siblingPath + "/message-edit"
	call("GET", editPath, "ro", "", 403)
	call("GET", editPath, "otheruser", "", 404)
	call("GET", other.ThreadID+"/side/"+sibling.Data.ChildID+"/message-edit", "rw", "", 404)
	var sideDraft struct{ Data ai.MessageEditDraft }
	if err := json.Unmarshal([]byte(call("GET", editPath, "rw", "", 200)), &sideDraft); err != nil || sideDraft.Data.Prompt != question {
		t.Fatal("expected editable private question", err, sideDraft.Data.Prompt)
	}
	source := sideDraft.Data
	privateRevision, err := json.Marshal(ai.EditMessageRequest{ClientRequestID: "private-revision", StorageGeneration: source.StorageGeneration, ItemID: source.ItemID, StopActive: true,
		Content: ai.EditQueuedContent{Text: "Revised private question", ExpectedInputFingerprint: source.InputFingerprint, RetainedReferenceIDs: source.ReferenceIDs}})
	if err != nil {
		t.Fatal(err)
	}
	call("POST", editPath, "ro", string(privateRevision), 403)
	call("POST", editPath, "rw", string(privateRevision), 200)
	if history := call("GET", editPath+"?revision_request_key=edit-message:private-revision", "rw", "", 200); !strings.Contains(history, question) {
		t.Fatal("missing private revision history")
	}
	call("DELETE", siblingPath+"?force=true", "otheruser", "", 404)
	call("DELETE", other.ThreadID+"/side/"+sibling.Data.ChildID+"?force=true", "rw", "", 404)
	_, third := sideWireCommand(t, parent.ThreadID, "individual-delete", question, nil, false)
	var single struct{ Data sideTurnAdmission }
	if err := json.Unmarshal([]byte(call("POST", base+"/start", "rw", third, 202)), &single); err != nil || single.Data.ChildID == "" {
		t.Fatal("missing receipt", err)
	}
	nextConfig := *cfg
	nextConfig.SideThreadCreationEnabled = new(false)
	if err := service.UpdateConfig(&nextConfig, func() error { return nil }); err != nil {
		t.Fatal(err)
	}
	if detail := call("GET", parent.ThreadID, "rw", "", 200); !strings.Contains(detail, `"persistent_side_threads":"existing_only"`) || strings.Contains(detail, `"side_context_only"`) {
		t.Fatal("rollout did not advertise existing access")
	}
	if detail := call("GET", child, "rw", "", 200); strings.Contains(detail, `"persistent_side_threads"`) {
		t.Fatal("child advertised nested side conversations")
	}
	_, disabled := sideWireCommand(t, parent.ThreadID, "disabled-first", question, nil, false)
	if raw := call("POST", base+"/start", "rw", disabled, 403); !strings.Contains(raw, "SIDE_CREATION_DISABLED") {
		t.Fatal("missing rollout response", raw)
	}
	if raw := call("POST", base+"/start", "rw", frozen, 202); raw != newAck {
		t.Fatal("rollout lost admitted receipt")
	}
	origin := envOriginWithChannel("rw")
	scope := createUploadRouteStagingScope(t, srv, origin, ack.ChildID)
	const attachmentBody = "private attachment bytes"
	posted := httptest.NewRecorder()
	srv.serveHTTP(posted, uploadMultipartRequest(t, []byte(attachmentBody), "private-upload", origin, scope))
	var uploaded struct{ Data ai.UploadResponse }
	if err := json.Unmarshal(posted.Body.Bytes(), &uploaded); err != nil || posted.Code != 200 || uploaded.Data.AttachmentID == "" {
		t.Fatal("private upload failed", posted.Code, err)
	}
	followUp := fmt.Sprintf(`{"client_request_id":"existing-followup","staging_scope_id":%q,"input":{"attachments":[{"attachment_id":%q}],"text":"next question","context_action":{
		"schema_version":2,"action_id":"assistant.ask.flower","provider":"flower","target":{"target_id":"current","locality":"auto"},
		"source":{"surface":"flower_composer"},"presentation":{"label":"Flower","priority":100},"context":[
		{"kind":"reference_snapshot","reference_snapshot":{"kind":"text","label":"Quoted passage 1","text":"child-quote-738b"}}]}}}`, scope.StagingScopeID, uploaded.Data.AttachmentID)
	req := httptest.NewRequest("POST", "/_redeven_proxy/api/ai/threads/"+child+"/turns", strings.NewReader(followUp))
	req.Header.Set("Origin", origin)
	req.Header.Set("Content-Type", "application/json")
	authorizeUploadRouteRequest(req, scope)
	accepted := httptest.NewRecorder()
	srv.serveHTTP(accepted, req)
	var next struct{ Data ai.SideTurnAck }
	if err := json.Unmarshal(accepted.Body.Bytes(), &next); err != nil || accepted.Code != 202 || next.Data.RunID == "" || next.Data.TurnID == "" {
		t.Fatal("missing follow-up execution", accepted.Body.String(), err)
	}
	media := "/_redeven_proxy/api/ai/uploads/" + uploaded.Data.AttachmentID + "?preview=1&thread_id=" + ack.ChildID + "&turn_id=" + next.Data.TurnID
	for _, read := range []struct {
		parent, channel string
		status          int
	}{{parent.ThreadID, "ro", 200}, {"", "ro", 404}, {other.ThreadID, "ro", 404}, {parent.ThreadID, "otheruser", 404}} {
		path := media
		if read.parent != "" {
			path += "&side_parent_id=" + read.parent
		}
		result := performServerRequest(srv, "GET", path, envOriginWithChannel(read.channel), "")
		if result.Code != read.status || (result.Body.String() == attachmentBody) != (read.status == 200) {
			t.Fatalf("scoped attachment read: %d, expected %d", result.Code, read.status)
		}
	}
	for {
		frame := nextFrame()
		if frame.ReadingRevision == 2 && frame.ThreadID == ack.ChildID && (frame.Update != nil || frame.Current != nil) && strings.Contains(lastFrame, `"text":"next question"`) {
			break
		}
	}
	singlePath := base + "/" + single.Data.ChildID
	select {
	case <-followEntered:
	case <-time.After(5 * time.Second):
		t.Fatal("follow-up did not reach provider")
	}
	stop := func(path, channel, turn, run string, want int) string {
		t.Helper()
		body, err := json.Marshal(ai.StopThreadRequest{ExpectedTurnID: turn, ExpectedRunID: run, ClientRequestID: "stop-" + run})
		if err != nil {
			t.Fatal(err)
		}
		return call("POST", path+"/cancel", channel, string(body), want)
	}
	stop(child, "ro", next.Data.TurnID, next.Data.RunID, 403)
	call("POST", child+"/retry", "ro", `{}`, 403)
	call("POST", other.ThreadID+"/side/"+ack.ChildID+"/retry", "rw", `{}`, 404)
	call("POST", child+"/retry", "rw", `{}`, 400)
	call("POST", child+"/retry", "rw", `{"turn_id":"stale-turn","run_id":"stale-run"}`, 409)
	stop(other.ThreadID+"/side/"+ack.ChildID, "rw", next.Data.TurnID, next.Data.RunID, 404)
	for _, invalid := range []string{"", `{}`, `{"expected_turn_id":"alone"}`, `{"subtree":{}}`, `{"unexpected":1}`} {
		call("POST", child+"/cancel", "rw", invalid, 400)
	}
	stop(child, "rw", ack.FirstTurnAck.TurnID, ack.FirstTurnAck.RunID, 409)
	stop(child, "rw", next.Data.TurnID, ack.FirstTurnAck.RunID, 409)
	stop(siblingPath, "rw", next.Data.TurnID, next.Data.RunID, 409)
	if raw := stop(child, "rw", next.Data.TurnID, next.Data.RunID, 200); !strings.Contains(raw, `"data":{"ok":true}`) {
		t.Fatal("stop not admitted", raw)
	}
	select {
	case <-followEnded:
	case <-time.After(5 * time.Second):
		t.Fatal("provider request survived exact stop")
	}
	stop(child, "rw", next.Data.TurnID, next.Data.RunID, 200)
	type execution struct {
		TurnID    string `json:"turn_id"`
		RunID     string `json:"run_id"`
		CanResume bool   `json:"can_resume"`
	}
	readExecution := func(path string) (execution, int64) {
		t.Helper()
		var view struct {
			Data struct {
				Thread struct {
					SettingsRevision int64 `json:"settings_revision"`
				}
				Current execution
			}
		}
		if err := json.Unmarshal([]byte(call("POST", path+"/history", "ro", `{}`, 200)), &view); err != nil {
			t.Fatal(err)
		}
		return view.Data.Current, view.Data.Thread.SettingsRevision
	}
	stopped, revision := readExecution(child)
	if !stopped.CanResume || stopped.TurnID != string(next.Data.TurnID) || stopped.RunID != string(next.Data.RunID) || revision <= 0 {
		t.Fatalf("missing stopped child target: %+v revision=%d", stopped, revision)
	}
	body := func(rev int64) string {
		return fmt.Sprintf(`{"turn_id":%q,"run_id":%q,"expected_settings_revision":%d}`, stopped.TurnID, stopped.RunID, rev)
	}
	parentBefore, _ := readExecution(parent.ThreadID)
	call("POST", child+"/resume", "ro", body(revision), 403)
	call("POST", child+"/resume", "otheruser", body(revision), 404)
	call("POST", other.ThreadID+"/side/"+ack.ChildID+"/resume", "rw", body(revision), 404)
	call("POST", child+"/resume", "rw", body(revision-1), 409)
	call("POST", child+"/resume", "rw", body(revision), 200)
	select {
	case <-followEntered:
	case <-time.After(5 * time.Second):
		t.Fatal("resumed child did not reach the provider")
	}
	resumed, _ := readExecution(child)
	parentAfter, _ := readExecution(parent.ThreadID)
	if resumed.RunID == "" || resumed.RunID == stopped.RunID || parentAfter != parentBefore {
		t.Fatalf("unexpected resume destination: child=%+v parent=%+v", resumed, parentAfter)
	}
	stop(child, "rw", resumed.TurnID, resumed.RunID, 200)
	for _, path := range []string{child, parent.ThreadID, siblingPath} {
		history := call("POST", path+"/history", "ro", `{}`, 200)
		if strings.Contains(history, "child-quote-738b") != (path == child) {
			t.Fatalf("continuation quote projected to the wrong history: %s", path)
		}
	}
	call("DELETE", singlePath+"?force=true", "ro", "", 403)
	call("DELETE", singlePath+"?force=true", "rw", "", 200)
	call("GET", singlePath, "rw", "", 404)
	call("GET", child, "ro", "", 200)
	call("GET", siblingPath, "ro", "", 200)
	call("POST", deletion, "rw", review(2), 200)
	for scanner.Scan() {
	} // The server, not a client timeout, ends a deleted child's stream.
	if scanner.Err() != nil || streamCtx.Err() != nil {
		t.Fatal("side stream not closed cleanly", scanner.Err(), streamCtx.Err())
	}
	call("GET", child+"/stream", "ro", "", 404)
	call("GET", child, "ro", "", 404)
	call("GET", siblingPath, "ro", "", 404)
	call("GET", parent.ThreadID, "rw", "", 404)
	call("GET", other.ThreadID, "rw", "", 200)
}
