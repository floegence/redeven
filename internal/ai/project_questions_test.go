package ai

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectAttentionTargets(t *testing.T) {
	input := &flruntime.InputPresentation{Questions: []flruntime.InputQuestion{{Header: " New directory ", Prompt: "Choose a path"}}}
	if projectInputTitle(input) != "New directory" {
		t.Fatal("missing current question header")
	}
	input.Questions[0].Header = ""
	if projectInputTitle(input) != "Choose a path" {
		t.Fatal("missing question")
	}
	input.Questions[0].Secret = true
	if projectInputTitle(input) != "" {
		t.Fatal("secret prompt in list")
	}
	rows := []projects.WorkerHandoff{
		{TurnID: "old", RunID: "r", WorkItemID: "weather", ID: "old"},
		{TurnID: "t", RunID: "r", WorkItemID: "calculator", ID: "pi"},
		{TurnID: "t", RunID: "retry", WorkItemID: "calculator", ID: "new"},
	}
	entry := ProjectAttention{Run: "r"}
	entry.matchDispatch("t", rows)
	if entry.Item != "calculator" || entry.Attempt != "pi" {
		t.Fatal(entry)
	}
	entry = ProjectAttention{Run: "r"}
	entry.matchDispatch("t", append(rows, projects.WorkerHandoff{TurnID: "t", RunID: "r", WorkItemID: "other", ID: "other"}))
	if entry.Item != "" || entry.Attempt != "" {
		t.Fatal("ambiguous association", entry)
	}
	entry = ProjectAttention{Run: "r", Item: "bound"}
	entry.matchDispatch("t", rows)
	if entry.Item != "bound" || entry.Attempt != "" {
		t.Fatal("lost scope", entry)
	}
}

func TestProjectQuestionDeliveryRecovery(t *testing.T) {
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := projects.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var input map[string]any
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Error(err)
			return
		}
		if len(toAnySlice(input["tools"])) != 0 {
			raw, _ := json.Marshal(input["input"])
			data := string(raw)
			if !strings.Contains(data, "question_id") || !strings.Contains(data, "New location") || !strings.Contains(data, "Choose path") {
				t.Error("missing answer context")
			}
			calls.Add(1)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Received.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	opts.ProjectThreads = store
	opts.ProjectWorkers = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := testSendTurnMeta()
	meta.ChannelID = "local-ui"
	meta.LocalAppSession = true
	meta.LocalLoginID = "question-test"
	meta.NamespacePublicID = session.LocalEnvironmentNamespace
	meta.EndpointID = session.LocalEnvironmentEndpoint
	meta.FloeApp = "com.floegence.redeven.agent"
	var revoked atomic.Bool
	meta.LocalEntry = &session.LocalEntryLease{Current: func() bool { return !revoked.Load() }}
	owner := meta.PersonalOwner()
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Question"})
	if err != nil {
		t.Fatal(err)
	}
	ctx := WithProjectScope(t.Context(), project, owner)
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	key := uuid.NewString()
	digest := sha256.Sum256([]byte(key))
	scoped := WithProjectThreadCreation(ctx, project, ws.Roles[0].ID, 1, key, digest[:])
	thread, err := svc.CreateThreadWithOptions(scoped, meta, CreateThreadRequest{ClientRequestID: key, Title: "Question", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionApprovalRequired})
	if err != nil {
		t.Fatal(err)
	}
	b, _, err := store.Thread(ctx, owner, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	q, err := store.PublishQuestion(ctx, owner, b, "turn", "run", "tool", "effect", projects.Ask{Request: "where", Title: "Choose path", Fields: []projects.QuestionField{{ID: "location", Kind: "select", Label: "Where?", Options: []projects.QuestionOption{{ID: "new", Label: "New location"}}}}})
	if err != nil {
		t.Fatal(err)
	}
	answer := projects.Reply{Answers: []projects.Answer{{ID: "location", Option: "new"}}}
	revoked.Store(true)
	if _, err = svc.AnswerProjectQuestion(ctx, meta, project, q.ID, answer); err != ErrProjectThreadScope {
		t.Fatal("expired login accepted", err)
	}
	revoked.Store(false)
	if _, err = svc.AnswerProjectQuestion(t.Context(), meta, project, q.ID, answer); err != ErrProjectThreadScope {
		t.Fatal("unscoped answer accepted", err)
	}
	// Simulate the first crash after the Projects commit and before Floret admission.
	if _, err = store.AnswerQuestion(ctx, owner, project, q.ID, svc.StorageGeneration(), answer); err != nil {
		t.Fatal(err)
	}
	deliver := func() {
		t.Helper()
		got, err := svc.AnswerProjectQuestion(ctx, meta, project, q.ID, answer)
		if err != nil || got.State != "delivered" || got.Key != q.Key {
			t.Fatal(got, err)
		}
	}
	deliver()
	// Recreate a lost post-admission receipt in this test's own Projects database.
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("UPDATE project_questions SET receipt='' WHERE id=?", q.ID); err != nil {
		t.Fatal(err)
	}
	deliver()
	deliver()
	deadline := time.Now().Add(5 * time.Second)
	for calls.Load() == 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if calls.Load() != 1 {
		t.Fatal("provider admissions", calls.Load())
	}
}
