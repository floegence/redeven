//go:build !windows

package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/projects"
	"github.com/google/uuid"
)

func installProjectWorkerFixture(t *testing.T, mode string) {
	t.Helper()
	bin := t.TempDir()
	fixture := `#!/bin/sh
case "$1" in
  --version) echo '2.1.332 (Claude Code)'; exit;;
esac
set -eu
test "$*" = "--print --output-format json" || exit 7
test -z "${REDEVEN_TEST_SECRET:-}"
grep -q 'Bounded fixture assignment' || exit 9
echo 1 >> launches
while [ ! -f release ]; do sleep 0.02; done
printf '{"type":"result","subtype":"success","is_error":false,"result":"WORKER_FIXTURE_RESULT'
finish() { printf '%s\n' '"}'; }
trap finish EXIT
` + mode + "\n"
	if err := os.WriteFile(filepath.Join(bin, "claude"), []byte(fixture), 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	t.Setenv("REDEVEN_TEST_SECRET", "do-not-pass")
}

func TestProjectWorkerFlowerDelivery(t *testing.T) {
	for _, tc := range []struct{ name, exit, status string }{{"natural", "exit 0", "completed"}, {"passive_signal", "kill -TERM $$", "interrupted"}, {"error", "exit 7", "failed"}, {"role_cancel", "exit 0", "cancelled"}, {"user_stop", "exit 0", "cancelled"}, {"timeout", "exit 0", "interrupted"}, {"shutdown_readonly", "exit 0", "interrupted"}, {"shutdown_approval", "exit 0", "interrupted"}} {
		t.Run(tc.name, func(t *testing.T) {
			installProjectWorkerFixture(t, tc.exit)
			exerciseWorkerDelivery(t, "claude_code", tc.name, tc.status, nil)
		})
	}
}

func TestProjectWorkerIncompleteOutput(t *testing.T) {
	installProjectWorkerFixture(t, `printf '\303'`)
	exerciseWorkerDelivery(t, "claude_code", "incomplete_output", "failed", nil)
}

func TestProjectWorkerReportRecovery(t *testing.T) {
	installProjectWorkerFixture(t, "exit 0")
	exerciseWorkerDelivery(t, "claude_code", "report_recovery", "completed", nil)
}

func TestProjectManagerSpecialistWorkerHandoff(t *testing.T) {
	installProjectWorkerFixture(t, `
if [ -f downstream ]; then
  test "$(/bin/sh value.sh)" = before
  printf '%s\n' 'echo after' > value.sh
  printf '%09000d' 0
  checks=$(/bin/sh test.sh .)
printf '%s' "$checks"
fi`)
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{Name: "Delivery", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(WithProjectScope(t.Context(), project, owner), 60*time.Second)
	defer cancel()
	home := t.TempDir()
	repo := filepath.Join(home, "core")
	if err := os.Mkdir(repo, 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "roles", "", projects.Change{Revision: 1, Name: "Reviewer", Soul: "PRIVATE_REVIEWER_PROFILE", WorkerAgents: []string{"claude_code"}, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "repositories", "", projects.Change{Revision: 2, Name: "Core", Path: repo, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "roles", "", projects.Change{Revision: 3, Name: "Writer", Soul: "PRIVATE_WRITER_PROFILE", WorkerAgents: []string{"claude_code"}, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	client := filepath.Join(home, "ui")
	if err := os.Mkdir(client, 0700); err != nil {
		t.Fatal(err)
	}
	for _, marker := range []string{"downstream", "release"} {
		if err := os.WriteFile(filepath.Join(client, marker), nil, 0600); err != nil {
			t.Fatal(err)
		}
	}
	initializeWorkerTestRepository(t, repo, "before")
	initializeWorkerTestRepository(t, client, "before")
	if _, err := store.Apply(ctx, owner, project, "repositories", "", projects.Change{Revision: 4, Name: "UI", Path: client, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	workspace, err = store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	notesRequest := uuid.NewString()
	if _, err := store.Apply(ctx, owner, project, "roles", "", projects.Change{Revision: 5, Name: "Notes", Soul: "PRIVATE_WRITER_PROFILE", WorkerAgents: []string{projects.NativeWorker}, RequestID: notesRequest}); err != nil {
		t.Fatal(err)
	}
	notesRole := projects.CreatedRoleID(project, notesRequest)
	manager, role, repository := workspace.Roles[0].ID, workspace.Roles[1].ID, workspace.Repositories[0].ID
	clientRepo := workspace.Repositories[1].ID
	writerRole := workspace.Roles[2].ID
	var opened, lookedUp, located, assigned, drafted, notified, delegated, read, acknowledged, inspected, accepted, confirmed atomic.Bool
	var listed, writerAccepted, groupAccepted, notesStarted, notesRead atomic.Bool
	var linked, checked, launched, loaded, readFinal atomic.Bool
	split := func(items []projects.WorkItem) (root, item, draft, dependent projects.WorkItem) {
		for _, entry := range items {
			switch entry.RoleID {
			case manager:
				root = entry
			case role:
				item = entry
			case writerRole, notesRole:
				if entry.RepositoryID == "" {
					draft = entry
				} else {
					dependent = entry
				}
			}
		}
		return
	}
	provider := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		writer.Header().Set("Content-Type", "text/event-stream")
		tools, _ := json.Marshal(body["tools"])
		input, _ := json.Marshal(body["input"])
		text := string(input)
		has := func(name string) bool {
			return strings.Contains(string(tools), "\"name\":\""+name+"\"")
		}
		items, err := store.WorkItems(ctx, owner, project)
		if err != nil || len(items) > 4 {
			t.Errorf("unexpected assignments: %+v, %v", items, err)
			return
		}
		root, item, draft, dependent := split(items)
		switch {
		case strings.Contains(text, "WRITE_CHECKOUT_NOTES") && !has("worker_control"):
			if strings.Contains(text, "PRIVATE_WRITER_PROFILE") || strings.Contains(text, "ORIGINAL_MANAGER_INPUT") {
				t.Error("writer Worker inherited chat")
			}
			writeAskUserIntegrationTextResponse(writer, writer.(http.Flusher), "worker-notes", "Checkout notes prepared")
			return
		case has("role_delegate"):
			if strings.Contains(text, "PRIVATE_REVIEWER_PROFILE") || strings.Contains(text, "PRIVATE_WRITER_PROFILE") {
				t.Error("manager received the specialist profile")
			}
			if opened.CompareAndSwap(false, true) {
				writeEncodingIntegrationCall(writer, "worker_control", "open", `{"action":"open","goal":"Release review","acceptance_criteria":"Verify both audit and release notes"}`)
				return
			}
			if root.ID == "" || !strings.Contains(text, root.ID) {
				t.Error("missing coordination item")
			}
			if lookedUp.CompareAndSwap(false, true) {
				if !has("work_lookup") {
					t.Error("manager missing linked work reader")
				}
				writeEncodingIntegrationCall(writer, "work_lookup", "index", fmt.Sprintf(`{"work_item_id":%q}`, root.ID))
				return
			}
			if located.CompareAndSwap(false, true) {
				var criteria bool
				for _, output := range collectOpenAIFunctionOutputs(body["input"]) {
					if output.CallID == "index" && strings.Contains(output.Output, root.Criteria) && strings.Contains(output.Output, root.ID) {
						criteria = true
					}
				}
				if !criteria {
					t.Error("linked lookup did not return the requested criteria")
				}
				if strings.Contains(text, client) || strings.Contains(text, repo) || !has("capability_lookup") {
					t.Error("checkout paths must require a scoped lookup")
				}
				writeEncodingIntegrationCall(writer, "capability_lookup", "locate", `{"view":"repositories"}`)
				return
			}
			if assigned.CompareAndSwap(false, true) {
				requestBody, _ := json.Marshal(body)
				if !strings.Contains(text, repository) || !strings.Contains(text, repo) {
					t.Error("missing scoped checkout metadata after lookup")
				}
				if !strings.Contains(string(requestBody), "Match exact linked checkouts") || strings.Count(string(requestBody), "the routing layer for one project role") != 1 {
					t.Error("missing or duplicate routing prompt at provider boundary")
				}
				writeEncodingIntegrationCall(writer, "role_delegate", "assign", fmt.Sprintf(`{"role_id":%q,"role_version":1,"repository_id":%q,"request_id":"core-audit","goal":"Review core","acceptance_criteria":"Verify fixture output","parent_work_item_id":%q}`, role, repository, root.ID))
				return
			}
			if drafted.CompareAndSwap(false, true) {
				writeEncodingIntegrationCall(writer, "role_delegate", "writer", fmt.Sprintf(`{"role_id":%q,"role_version":1,"request_id":"notes","goal":"Draft notes","acceptance_criteria":"Include checkout","parent_work_item_id":%q}`, notesRole, root.ID))
				return
			}
			if strings.Contains(text, "Specialist "+role+" assignment turn: completed") {
				if item.LastRun == "" || !strings.Contains(text, "Worker "+item.LastRun+" status=completed") {
					t.Error("manager notified before assigned worker settlement")
				}
				if !acknowledged.Load() || !strings.Contains(text, "reviewed_and_acknowledged=true") {
					t.Error("manager follow-up did not wait for the specialist receipt")
				}
				notified.Store(true)
			}
			if strings.Contains(text, "REVIEW_HANDOFF") {
				if item.LastRun == "" || !strings.Contains(text, item.ID) || !strings.Contains(text, item.LastRun) || strings.Contains(text, "ORIGINAL_MANAGER_INPUT") {
					t.Error("new manager conversation did not receive isolated work and run IDs")
				}
				if listed.CompareAndSwap(false, true) {
					if !strings.Contains(text, draft.ID) || !strings.Contains(text, "verified_children") {
						t.Error("manager did not recover both children")
					}
					writeEncodingIntegrationCall(writer, "project_inspect", "group", fmt.Sprintf(`{"view":"work","parent_work_item_id":%q}`, root.ID))
					return
				}
				if writerAccepted.CompareAndSwap(false, true) {
					if !strings.Contains(text, "Checkout notes prepared") {
						t.Error("missing assigned report after inspection")
					}
					writeEncodingIntegrationCall(writer, "project_manage", "notes", fmt.Sprintf(`{"action":"accept_work","request_id":"verify-notes","work_item_id":%q,"work_id":%q,"evidence":"Checked checkout notes"}`, draft.ID, draft.LastRun))
					return
				}
				if inspected.CompareAndSwap(false, true) {
					writeEncodingIntegrationCall(writer, "project_inspect", "receipt", fmt.Sprintf(`{"view":"worker","work_id":%q}`, item.LastRun))
					return
				}
				if accepted.CompareAndSwap(false, true) {
					if !strings.Contains(text, "WORKER_FIXTURE_RESULT") || !strings.Contains(text, "acknowledged") {
						t.Error("manager did not receive a reviewed worker receipt")
					}
					writeEncodingIntegrationCall(writer, "project_manage", "accept", fmt.Sprintf(`{"action":"accept_work","request_id":"verify-core","work_item_id":%q,"work_id":%q,"evidence":"Verified WORKER_FIXTURE_RESULT"}`, item.ID, item.LastRun))
					return
				}
				for _, output := range collectOpenAIFunctionOutputs(body["input"]) {
					if output.CallID == "accept" && strings.Contains(output.Output, "accept_work") && strings.Contains(output.Output, "verify-core") {
						confirmed.Store(true)
					}
				}
				if linked.CompareAndSwap(false, true) {
					if root.VerifiedChildren != 2 || item.LastRun == "" {
						t.Error("attempted downstream work before verification")
					}
					writeEncodingIntegrationCall(writer, "role_delegate", "client", fmt.Sprintf(`{"role_id":%q,"role_version":1,"repository_id":%q,"request_id":"client","goal":"Update client","acceptance_criteria":"Pass client test","parent_work_item_id":%q,"depends_on":[{"work_item_id":%q,"last_run_id":%q}]}`, writerRole, clientRepo, root.ID, item.ID, item.LastRun))
					return
				}
				if dependent.LastRun == "" || !strings.Contains(text, "Worker "+dependent.LastRun+" status=completed reviewed_and_acknowledged=true") {
					break
				}
				if checked.CompareAndSwap(false, true) {
					if !dependent.WorkerReviewed || dependent.Status != "review" || root.VerifiedChildren != 2 || root.Children != 3 {
						t.Error("premature client acceptance")
					}
					writeEncodingIntegrationCall(writer, "project_manage", "client-check", fmt.Sprintf(`{"action":"accept_work","request_id":"verify-client","work_item_id":%q,"work_id":%q,"evidence":"Checked client test output"}`, dependent.ID, dependent.LastRun))
					return
				}
				if groupAccepted.CompareAndSwap(false, true) {
					if root.VerifiedChildren != 3 || root.Status != "open" {
						t.Error("group did not wait for explicit acceptance")
					}
					writeEncodingIntegrationCall(writer, "project_manage", "finish", fmt.Sprintf(`{"action":"accept_work","request_id":"verify-release","work_item_id":%q,"evidence":"Reviewed notes and checked audit output"}`, root.ID))
					return
				}
			}
		case strings.Contains(text, "PRIVATE_WRITER_PROFILE") && dependent.ID != "" && strings.Contains(text, dependent.ID):
			if dependent.RepositoryID != clientRepo || !strings.Contains(text, item.LastRun) || !strings.Contains(text, clientRepo) || strings.Contains(text, "PRIVATE_REVIEWER_PROFILE") || strings.Contains(text, "ORIGINAL_MANAGER_INPUT") || strings.Contains(text, draft.ID) || strings.Contains(text, repository) || strings.Contains(text, "Checkout notes prepared") {
				t.Error("downstream work inherited unrelated context")
			}
			if launched.CompareAndSwap(false, true) {
				writeEncodingIntegrationCall(writer, "worker_continue", "client-launch", fmt.Sprintf(`{"work_item_id":%q,"repository_id":%q,"worker_agent_id":"claude_code","task":"Bounded fixture assignment: update UI"}`, dependent.ID, clientRepo))
				return
			}
			if dependent.LastRun != "" && strings.Contains(text, "status=completed") && strings.Contains(text, dependent.LastRun) {
				if loaded.CompareAndSwap(false, true) {
					writeEncodingIntegrationCall(writer, "worker_result", "client-read", fmt.Sprintf(`{"work_id":%q,"after_seq":0}`, dependent.LastRun))
					return
				}
				if readFinal.CompareAndSwap(false, true) {
					if dependent.WorkerReviewed || dependent.WorkerAcknowledged {
						t.Error("reading only the first page marked the Worker reviewed")
					}
					for _, result := range collectOpenAIFunctionOutputs(body["input"]) {
						if result.CallID != "client-read" {
							continue
						}
						var response struct {
							Data struct {
								Page  flruntime.HostWorkOutputChunkPage `json:"page"`
								Final int64                             `json:"final_chunk_after_seq"`
							} `json:"data"`
						}
						if json.Unmarshal([]byte(result.Output), &response) == nil && response.Data.Page.HasMore && response.Data.Final == response.Data.Page.LatestSeq-1 {
							writeEncodingIntegrationCall(writer, "worker_result", "client-tail", fmt.Sprintf(`{"work_id":%q,"after_seq":%d}`, dependent.LastRun, response.Data.Final))
							return
						}
					}
					t.Error("missing continuation for paginated output")
				}
				if !strings.Contains(text, "CHECK_PASSED") {
					t.Error("missing downstream test output")
				}
			}
		case strings.Contains(text, "PRIVATE_WRITER_PROFILE"):
			if draft.Parent != root.ID || draft.RepositoryID != "" || !strings.Contains(text, draft.ID) || strings.Contains(text, "PRIVATE_REVIEWER_PROFILE") || strings.Contains(text, "ORIGINAL_MANAGER_INPUT") || strings.Contains(text, "WORKER_FIXTURE_RESULT") {
				t.Error("writer received unrelated context")
			}
			if notesStarted.CompareAndSwap(false, true) {
				writeEncodingIntegrationCall(writer, "worker_continue", "write-notes", fmt.Sprintf(`{"work_item_id":%q,"task":"WRITE_CHECKOUT_NOTES"}`, draft.ID))
				return
			}
			if has("worker_result") {
				if notesRead.CompareAndSwap(false, true) {
					writeEncodingIntegrationCall(writer, "worker_result", "notes-read", fmt.Sprintf(`{"work_id":%q}`, draft.LastRun))
					return
				}
			}
			writeAskUserIntegrationTextResponse(writer, writer.(http.Flusher), "notes", "Delegated.")
			return
		case has("worker_control") && strings.Contains(text, "PRIVATE_REVIEWER_PROFILE"):
			if item.ID == "" || !strings.Contains(text, item.ID) || !strings.Contains(text, repository) || strings.Contains(text, "ORIGINAL_MANAGER_INPUT") {
				t.Error("specialist did not receive only the assigned work and repository")
			}
			if delegated.CompareAndSwap(false, true) {
				writeEncodingIntegrationCall(writer, "worker_continue", "delegate", fmt.Sprintf(`{"work_item_id":%q,"repository_id":%q,"worker_agent_id":"claude_code","task":"Bounded fixture assignment"}`, item.ID, repository))
				return
			}
			if strings.Contains(text, "status=completed") && strings.Contains(text, item.LastRun) {
				if read.CompareAndSwap(false, true) {
					writeEncodingIntegrationCall(writer, "worker_result", "read", fmt.Sprintf(`{"work_id":%q,"after_seq":0}`, item.LastRun))
					return
				}
				if acknowledged.CompareAndSwap(false, true) {
					if !strings.Contains(text, "WORKER_FIXTURE_RESULT") {
						t.Error("specialist did not receive retained output")
					}
					if !item.WorkerReviewed {
						t.Error("missing durable terminal receipt")
					}
				}
			}
		}
		writeAskUserIntegrationTextResponse(writer, writer.(http.Flusher), "done", "Recorded.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	opts.AgentHomeDir = home
	opts.ProjectThreads = store
	opts.ProjectWorkers = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	start := func(text string) string {
		t.Helper()
		key := uuid.NewString()
		digest := sha256.Sum256([]byte(key))
		thread, err := svc.CreateThreadWithOptions(WithProjectThreadCreation(ctx, project, manager, 1, key, digest[:]), meta, CreateThreadRequest{ClientRequestID: key, Title: "Manager", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: uuid.NewString(), Input: RunInput{Text: text}}); err != nil {
			t.Fatal(err)
		}
		return thread.ThreadID
	}
	source := start("ORIGINAL_MANAGER_INPUT")
	var reviewer string
	released := false
	for {
		items, err := store.WorkItems(ctx, owner, project)
		if err != nil || len(items) > 4 {
			t.Fatal(items, err)
		}
		root, item, draft, dependent := split(items)
		if item.LastRun != "" {
			worker, err := store.ProjectWorker(ctx, owner, project, item.LastRun)
			if err != nil || worker.WorkItemID != item.ID || worker.ThreadID != item.ThreadID || worker.RoleID != role || worker.RepositoryID != repository {
				t.Fatal("misrouted worker", worker, err)
			}
			switch {
			case !released && item.AssignmentStatus == "completed" && draft.AssignmentStatus == "completed" && draft.WorkerReviewed:
				if item.Parent != root.ID || draft.Parent != root.ID || root.Children != 2 || draft.ThreadID == item.ThreadID || draft.LastRun == "" || store.ManagerAccept(ctx, owner, project, source, root.ID, "", "incomplete") == nil {
					t.Fatal("wrong group", root, item, draft)
				}
				if notified.Load() || worker.Acknowledged || item.Status == "verified" || store.ManagerAccept(ctx, owner, project, source, item.ID, item.LastRun, "too early") == nil {
					t.Fatal("assignment completion was confused with Worker acceptance", item)
				}
				if err := os.WriteFile(filepath.Join(repo, "release"), nil, 0600); err != nil {
					t.Fatal(err)
				}
				released = true
			case reviewer == "" && worker.Acknowledged && notified.Load():
				if !read.Load() || !acknowledged.Load() || item.Status != "review" {
					t.Fatal("unexpected receipt", item)
				}
				reviewer = start("REVIEW_HANDOFF")
			case item.Status == "verified" && confirmed.Load() && root.Status == "verified":
				if draft.AcceptedThread != reviewer || root.AcceptedThread != reviewer || root.VerifiedChildren != 3 || !groupAccepted.Load() {
					t.Fatal("wrong acceptance after conversation switch", draft, root)
				}
				if dependent.AcceptedThread != reviewer || dependent.ThreadID == draft.ThreadID || dependent.LastRun == item.LastRun || dependent.Parent != root.ID || len(dependent.Dependencies) != 1 || dependent.Dependencies[0].Item != item.ID || dependent.Dependencies[0].Run != item.LastRun {
					t.Fatal("wrong dependent receipt", dependent)
				}
				if actual := workerTestGit(t, client, "diff", "--name-only"); actual != "value.sh" || workerTestGit(t, repo, "diff", "--name-only") != "" {
					t.Fatal("incorrect checkout", actual)
				}
				if launches, err := os.ReadFile(filepath.Join(client, "launches")); err != nil || string(launches) != "1\n" {
					t.Fatal("duplicate dependent launch", err)
				}
				if !accepted.Load() || item.AcceptedThread != reviewer || reviewer == source || item.Evidence != "Verified WORKER_FIXTURE_RESULT" {
					t.Fatal("wrong acceptance", item)
				}
				if launches, err := os.ReadFile(filepath.Join(repo, "launches")); err != nil || string(launches) != "1\n" {
					t.Fatal("duplicate worker", string(launches), err)
				}
				return
			}
		}
		select {
		case <-ctx.Done():
			t.Fatalf("handoff timed out: items=%+v notified=%t read=%t acknowledged=%t accepted=%t", items, notified.Load(), read.Load(), acknowledged.Load(), accepted.Load())
		case <-time.After(20 * time.Millisecond):
		}
	}
}

func addReportProvider(t *testing.T, opts *Options, handler http.Handler) {
	t.Helper()
	secondary := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		request.Header.Set("X-Test-Provider", "alternate")
		handler.ServeHTTP(writer, request)
	}))
	t.Cleanup(secondary.Close)
	alternate := opts.Config.Providers[0]
	alternate.ID, alternate.Name, alternate.BaseURL = "alternate", "Alternate", secondary.URL+"/v1"
	alternate.Models = []config.AIProviderModel{alternate.Models[0]}
	alternate.Models[0].ModelName = "gpt-5.1"
	opts.Config.Providers = append(opts.Config.Providers, alternate)
}

func exerciseWorkerDelivery(t *testing.T, workerID, scenario, status string, installed *installedWorkerModel) {
	t.Helper()
	recoverReport := scenario == "report_recovery"
	var calls atomic.Int32
	var observed, receiptVisible, cancelIssued, readIssued, restarted atomic.Bool
	var last atomic.Value
	var repositoryID string
	var itemID string
	idPattern := regexp.MustCompile(`worker_[0-9a-f-]{36}`)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if tools, ok := body["tools"].([]any); ok && len(tools) > 0 {
			raw, _ := json.Marshal(body)
			last.Store(string(raw))
			call := calls.Add(1)
			if strings.Contains(string(raw), "progress_only") {
				t.Error("Worker progress leaked into role context")
			}
			if recoverReport && restarted.Load() != (req.Header.Get("X-Test-Provider") == "alternate") {
				t.Error("report did not use the explicitly selected provider")
			}
			if restarted.Load() {
				if recoverReport && (body["model"] != "gpt-5.1" || len(tools) != 1) {
					t.Errorf("recovery model = %v, tool count = %d", body["model"], len(tools))
				}
				defs, _ := json.Marshal(tools)
				if !strings.Contains(string(defs), `"name":"worker_result"`) || strings.Contains(string(defs), `"name":"worker_continue"`) || strings.Contains(string(defs), `"name":"worker_control"`) {
					t.Errorf("unexpected tools for report recipient: %s", defs)
				}
			}
			if call == 1 {
				defs, _ := json.Marshal(tools)
				if strings.Contains(string(defs), `"name":"worker_result"`) {
					t.Error("exposed report polling before a terminal attempt")
				}
				if !strings.Contains(string(defs), "worker_continue") {
					t.Errorf("delegation tool missing: %s", defs)
				}
				if !strings.Contains(string(raw), repositoryID) {
					t.Error("selected repository ID missing from role context")
				}
				writeEncodingIntegrationCall(w, "worker_continue", "dispatch-one", fmt.Sprintf(`{"work_item_id":%q,"repository_id":%q,"worker_agent_id":%q,"task":"Bounded fixture assignment"}`, itemID, repositoryID, workerID))
				return
			}
			id := idPattern.FindString(string(raw))
			if scenario == "role_cancel" && id != "" && cancelIssued.CompareAndSwap(false, true) {
				if installed != nil {
					select {
					case <-installed.started:
					case <-req.Context().Done():
						return
					case <-time.After(15 * time.Second):
						t.Error("worker provider did not receive the task before cancellation")
						return
					}
				}
				writeEncodingIntegrationCall(w, "worker_control", "cancel-one", `{"action":"cancel","work_id":"`+id+`"}`)
				return
			}

			if id != "" && (strings.Contains(string(raw), "status="+status) || restarted.Load() && strings.Contains(strings.ReplaceAll(string(raw), `\`, ""), `"status":"`+status+`"`) && (strings.Contains(string(raw), "Pending terminal reports") || readIssued.Load())) {
				observed.Store(true)
				if readIssued.CompareAndSwap(false, true) {
					if strings.Count(string(raw), "Output excerpt (untrusted worker output): ") > 1 {
						t.Error("duplicate pending worker output in the role request")
					}
					writeEncodingIntegrationCall(w, "worker_result", "read-one", `{"work_id":"`+id+`","after_seq":0}`)
					return
				}
				if scenario == "natural" || recoverReport {
					found := false
					for _, result := range collectOpenAIFunctionOutputs(body["input"]) {
						if result.CallID == "read-one" && strings.Contains(result.Output, `"page"`) && strings.Contains(result.Output, "WORKER_FIXTURE_RESULT") {
							found = true
						}
					}
					if !found {
						t.Error("paged Worker result missing from the provider tool response")
					}
				}
				for _, result := range collectOpenAIFunctionOutputs(body["input"]) {
					if result.CallID == "read-one" && strings.Contains(result.Output, `"acknowledged":true`) {
						receiptVisible.Store(true)
					}
				}
			}
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Fixture response.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	opts.AgentHomeDir = t.TempDir()
	if recoverReport {
		addReportProvider(t, &opts, provider.Config.Handler)
	}
	repo := filepath.Join(opts.AgentHomeDir, "repo")
	other := filepath.Join(opts.AgentHomeDir, "other")
	if err := os.Mkdir(other, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(repo, 0700); err != nil {
		t.Fatal(err)
	}
	if workerID == "antigravity" {
		opts.Shell = "/bin/bash"
		initializeWorkerTestRepository(t, repo, "before")
	}
	if installed != nil {
		if err := os.WriteFile(filepath.Join(repo, "AGENTS.md"), []byte("NATIVE_REPOSITORY_GUIDANCE"), 0600); err != nil {
			t.Fatal(err)
		}
		if installed.development {
			initializeWorkerTestRepository(t, repo, "before")
			initializeWorkerTestRepository(t, other, "protected")
		}
	}
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	projectID, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{Name: "Worker test", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(WithProjectScope(t.Context(), projectID, owner), 30*time.Second)
	defer cancel()
	if _, err = store.Apply(ctx, owner, projectID, "roles", "", projects.Change{Revision: 1, Name: "Developer", Soul: "Act as the project developer.", WorkerAgents: []string{workerID}, Models: &projects.RoleModels{Worker: map[string]string{"antigravity": "gateway/group/model-v3:fast"}[workerID]}, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, projectID, "repositories", "", projects.Change{Revision: 2, Name: "Repository", Path: repo, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, projectID, "repositories", "", projects.Change{Revision: 3, Name: "Unselected", Path: other, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	if workerID == "antigravity" {
		policy := projects.ExecutionPolicy{Default: projects.WorkerPreference{Mode: "auto"}, Concurrent: 1}
		if _, err = store.Apply(ctx, owner, projectID, "execution", "", projects.Change{Revision: 4, RequestID: uuid.NewString(), Execution: &policy}); err != nil {
			t.Fatal(err)
		}
	}
	ws, err := store.Workspace(ctx, owner, projectID)
	if err != nil {
		t.Fatal(err)
	}
	role := ws.Roles[1].ID
	repositoryID = ws.Repositories[0].ID
	opts.ProjectThreads = store
	opts.ProjectWorkers = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	if scenario == "timeout" {
		svc.workerAgents.runtimeLimit = 800 * time.Millisecond
	}
	permission := config.AIPermissionFullAccess
	create := func() string {
		request := uuid.NewString()
		digest := sha256.Sum256([]byte(request))
		thread, err := svc.CreateThreadWithOptions(WithProjectThreadCreation(projects.WithWorkItemCreation(ctx, itemID), projectID, role, 1, request, digest[:]), meta, CreateThreadRequest{ClientRequestID: request, Title: "Fixture", ModelID: "openai/gpt-5-mini", PermissionType: permission, WorkingDir: &other})
		if err != nil {
			t.Fatal(err)
		}
		return thread.ThreadID
	}
	thread := create()
	itemID, err = store.OpenWorkItem(ctx, owner, projectID, role, thread, repositoryID, "Review fixture", "Verify test output")
	if err != nil {
		t.Fatal(err)
	}
	send := func(thread string) {
		_, err = svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread, ClientRequestID: uuid.NewString(), Input: RunInput{Text: "Review the bounded assignment."}, Options: RunOptions{ToolAllowlist: []string{"worker_agent_delegate", "worker_agent_manage", "worker_agent_report"}, PermissionType: permission, MaxOutputTokens: 8192}})
		if err != nil {
			t.Fatal(err)
		}
	}
	send(thread)
	released := false
	for {
		view, err := svc.threadRuntime.View(ctx, identity.ThreadID(thread))
		if err != nil || view.Failure != nil {
			t.Fatalf("view: %v %+v", err, view.Failure)
		}
		if !released && scenario != "role_cancel" && scenario != "timeout" && calls.Load() >= 2 && view.Activity == flruntime.ThreadActivityIdle {
			active, err := store.ActiveWorkers(ctx, owner, projectID)
			if err != nil || len(active) != 1 || active[0].RepositoryID != repositoryID {
				inbox, _ := store.WorkerInbox(ctx, owner, projectID, role, thread)
				t.Fatalf("dispatch: active=%v inbox=%+v err=%v last=%s", active, inbox, err, boundedWorkerTestBody(last.Load()))
			}
			if scenario == "command_stop" {
				if _, err := os.Stat(filepath.Join(repo, "test.pid")); os.IsNotExist(err) {
					time.Sleep(15 * time.Millisecond)
					continue
				} else if err != nil {
					t.Fatal(err)
				}
			} else if installed != nil {
				select {
				case <-installed.started:
				case <-ctx.Done():
					t.Fatal("Worker never reached the expected development checkpoint")
				default:
					time.Sleep(15 * time.Millisecond)
					continue
				}
			}
			if workerID == "antigravity" && installed == nil && scenario == "natural" {
				page, err := svc.ProjectWorkerOutput(ctx, meta, projectID, itemID, active[0].ID, 0)
				if err != nil {
					t.Fatal(err)
				}
				if page.Activity == nil {
					time.Sleep(15 * time.Millisecond)
					continue
				}
				if len(page.Chunks) != 0 || len(page.Activity.Steps) != 1 || page.Activity.Steps[0].Output != "progress_only" || page.Activity.Steps[0].State != "running" {
					t.Fatalf("live steps: %+v", page)
				}
			}
			released = true
			if recoverReport {
				if err := svc.SetThreadModel(ctx, meta, thread, "alternate/gpt-5.1"); err != nil {
					t.Fatal(err)
				}
				next := *opts.Config
				next.Providers = next.Providers[1:]
				next.CurrentModelID = "alternate/gpt-5.1"
				opts.Config = &next
				if err := svc.UpdateConfig(opts.Config, func() error { return nil }); err != nil {
					t.Fatal(err)
				}
			}
			if scenario == "natural" {
				before := calls.Load()
				for range 3 {
					attempts, err := store.WorkerAttempts(ctx, owner, projectID, itemID)
					if err != nil || len(attempts) != 1 || attempts[0].Progress == nil || attempts[0].Progress.PID <= 0 || attempts[0].Acknowledged {
						t.Fatalf("expected a live CLI: %+v %v", attempts, err)
					}
					page, err := svc.ProjectWorkerOutput(ctx, meta, projectID, itemID, active[0].ID, 0)
					if err != nil || page.Sealed {
						t.Fatal("read live output", err)
					}
					if _, err := svc.ProjectWorkerOutput(ctx, meta, projectID, uuid.NewString(), active[0].ID, 0); !errors.Is(err, projects.ErrMissing) {
						t.Fatal("cross-item inspection", err)
					}
					time.Sleep(60 * time.Millisecond)
				}
				if calls.Load() != before {
					t.Fatal("waiting invoked the role model")
				}
			}
			if scenario == "user_stop" || scenario == "command_stop" {
				foreign := *meta
				foreign.UserPublicID = "other"
				if _, err := svc.StopProjectWorker(ctx, &foreign, projectID, active[0].ID); err == nil {
					t.Fatal("wrong owner stopped worker")
				}
				if status, err := svc.StopProjectWorker(ctx, meta, projectID, active[0].ID); err != nil || status != "cancelling" {
					t.Fatal(status, err)
				}
				continue
			}
			if strings.HasPrefix(scenario, "shutdown_") {
				if err := svc.Close(); err != nil {
					t.Fatal(err)
				}
				inbox, err := store.WorkerInbox(ctx, owner, projectID, role, thread)
				if err != nil || len(inbox) != 1 || inbox[0].Status != status {
					t.Fatalf("shutdown receipt: %+v %v", inbox, err)
				}
				svc, err = NewService(opts)
				if err != nil {
					t.Fatal(err)
				}
				defer svc.Close()
				permission = config.AIPermissionReadonly
				if scenario == "shutdown_approval" {
					permission = config.AIPermissionApprovalRequired
				}
				restarted.Store(true)
				thread = create()
				send(thread)
			} else if installed != nil {
				close(installed.release)
			} else if err := os.WriteFile(filepath.Join(repo, "release"), nil, 0600); err != nil {
				t.Fatal(err)
			}
			if recoverReport {
				failed := waitProjectReturn(t, ctx, svc, thread, "")
				if failed.Failure == nil || calls.Load() != 2 {
					t.Fatalf("did not fail closed: %+v, calls=%d", failed.Failure, calls.Load())
				}
				if code, _ := projectFloretTurnFailure(failed.Failure, ""); code != runErrorCodeProviderModelUnavailable {
					t.Fatalf("unexpected public error %s: %v", code, failed.Failure)
				}
				if err := svc.Close(); err != nil {
					t.Fatal(err)
				}
				svc, err = NewService(opts)
				if err != nil {
					t.Fatal(err)
				}
				defer svc.Close()
				restarted.Store(true)
				pending, err := store.WorkerInbox(ctx, owner, projectID, role, thread)
				if err != nil || len(pending) != 1 || pending[0].Status != "completed" || pending[0].ID != active[0].ID {
					t.Fatalf("pending after restart: %+v %v", pending, err)
				}
				if err := svc.SetThreadPermissionType(ctx, meta, thread, config.AIPermissionReadonly); err != nil {
					t.Fatal(err)
				}
				summary, err := svc.GetThreadSummary(ctx, meta, thread)
				if err != nil || summary == nil {
					t.Fatal(err)
				}
				retry := RetryThreadRequest{TurnID: failed.TurnID, RunID: failed.RunID, Report: &WorkerReportRetry{ModelID: "alternate/gpt-5.1", SettingsRevision: summary.SettingsRevision}}
				stale := retry
				stale.RunID = "previous-run"
				if _, err := svc.RetryThread(ctx, meta, thread, stale); !errors.Is(err, ErrRunChanged) {
					t.Fatal("stale execution", err)
				}
				if _, err := svc.RetryThread(WithProjectScope(ctx, uuid.NewString(), owner), meta, thread, retry); !errors.Is(err, ErrProjectThreadScope) {
					t.Fatal("wrong project", err)
				}
				retry.Report.SettingsRevision++
				if _, err := svc.RetryThread(ctx, meta, thread, retry); !errors.Is(err, ErrRunChanged) {
					t.Fatal("stale selection", err)
				}
				retry.Report.SettingsRevision--
				retry.Report.ModelID = "openai/gpt-5-mini"
				if _, err := svc.RetryThread(ctx, meta, thread, retry); !errors.Is(err, ErrRunChanged) {
					t.Fatal("wrong model", err)
				}
				retry.Report.ModelID = "alternate/gpt-5.1"
				if _, err := svc.RetryThread(ctx, meta, thread, retry); err != nil {
					t.Fatal(err)
				}
				returned := waitProjectReturn(t, ctx, svc, thread, failed.TurnID)
				if returned.Failure != nil || !readIssued.Load() || !receiptVisible.Load() {
					t.Fatalf("report not recovered: %+v", returned.Failure)
				}
				receipt, err := svc.snapshotThreadStore().GetExecutionAuthorityByTurn(ctx, thread, returned.TurnID.String())
				if err != nil || receipt == nil || receipt.PermissionType != config.AIPermissionReadonly {
					t.Fatal("did not honor current permissions", err)
				}
				if _, err := svc.RetryThread(ctx, meta, thread, retry); !errors.Is(err, ErrThreadContinuationRetryUnavailable) {
					t.Fatal("duplicate retry", err)
				}
				t.Log("original model unavailable; recovered retained report after restart using explicit model; rejected stale and duplicate retries")
			}
		}
		if observed.Load() && view.Activity == flruntime.ThreadActivityIdle {
			inbox, err := store.WorkerInbox(ctx, owner, projectID, role, thread)
			if err == nil && len(inbox) == 0 {
				break
			}
		}
		select {
		case <-ctx.Done():
			history, readErr := store.WorkerAttempts(t.Context(), owner, projectID, itemID)
			t.Fatalf("worker report not acknowledged, calls=%d history=%+v err=%v last=%s", calls.Load(), history, readErr, boundedWorkerTestBody(last.Load()))
		case <-time.After(15 * time.Millisecond):
		}
	}
	if !receiptVisible.Load() {
		t.Fatal("role did not receive automatic receipt")
	}
	history, err := store.WorkerAttempts(ctx, owner, projectID, itemID)
	if err != nil || len(history) != 1 || history[0].Status != status || history[0].Ended == 0 || history[0].Progress != nil || !history[0].Acknowledged {
		t.Fatalf("final inspection: %+v %v", history, err)
	}
	if scenario == "natural" {
		page, err := svc.ProjectWorkerOutput(ctx, meta, projectID, itemID, history[0].ID, 0)
		if err != nil || !page.Complete || len(page.Chunks) == 0 {
			t.Fatal("retained output", err)
		}
		if workerID == "antigravity" && installed == nil && (page.Activity == nil || len(page.Activity.Steps) != 1 || page.Activity.Steps[0].Detail != "printf sample" || page.Activity.Steps[0].Output != "sample" || page.Activity.Steps[0].State != "completed") {
			t.Fatalf("retained steps: %+v", page.Activity)
		}
	}
	if installed != nil {
		if installed.development && scenario != "provider_error" {
			if scenario == "command_stop" {
				data, err := os.ReadFile(filepath.Join(repo, "test.pid"))
				if err != nil {
					t.Fatal(err)
				}
				pid, err := strconv.Atoi(strings.TrimSpace(string(data)))
				if err != nil || pid <= 1 {
					t.Fatal("invalid test child", pid, err)
				}
				if !errors.Is(syscall.Kill(pid, 0), syscall.ESRCH) {
					t.Fatalf("repository test child %d still alive after receipt", pid)
				}
			}
			if _, err := os.Stat(filepath.Join(repo, "from-output")); !errors.Is(err, os.ErrNotExist) {
				t.Fatal("Worker output was executed", err)
			}
			if got := workerTestGit(t, repo, "diff", "--name-only"); got != "value.sh" {
				t.Fatalf("unexpected tracked diff: %q", got)
			}
			if got := workerTestGit(t, other, "status", "--porcelain"); got != "" {
				t.Fatalf("unselected repository changed: %s", got)
			}
			if output, err := exec.CommandContext(t.Context(), "/bin/sh", filepath.Join(repo, "test.sh"), repo).CombinedOutput(); err != nil || !strings.Contains(string(output), "CHECK_PASSED") {
				t.Fatalf("independent test: %s %v", output, err)
			}
			t.Logf("%s: native edit, independent test passed, sibling Git status clean, role acknowledged %s", workerID, status)
		}
		want := installed.checkpoint(workerID, scenario)
		if installed.calls.Load() != want {
			t.Fatalf("worker provider requests = %d", installed.calls.Load())
		}
		return
	}
	if body, err := os.ReadFile(filepath.Join(repo, "launches")); scenario != "role_cancel" && (err != nil || string(body) != "1\n") {
		t.Fatalf("launch count %q: %v", body, err)
	}
}

func workerTestGit(t *testing.T, repo string, args ...string) string {
	t.Helper()
	cmd := exec.CommandContext(t.Context(), "git", append([]string{"-C", repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@invalid", "-c", "commit.gpgsign=false"}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %s: %s %v", args, out, err)
	}
	return strings.TrimSpace(string(out))
}

func initializeWorkerTestRepository(t *testing.T, repo, value string) {
	t.Helper()
	workerTestGit(t, repo, "init", "--quiet")
	addWorkerTestFiles(t, repo, value)
}

func addWorkerTestFiles(t *testing.T, repo, value string) {
	t.Helper()
	for name, body := range map[string]string{"value.sh": "printf '%s\\n' " + value + "\n", "test.sh": "set -eu\nvalue=$(/bin/sh \"$1/value.sh\")\n[ \"$value\" = after ] && echo CHECK_PASSED\n"} {
		if err := os.WriteFile(filepath.Join(repo, name), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	workerTestGit(t, repo, "add", ".")
	workerTestGit(t, repo, "commit", "--quiet", "-m", "fixture baseline")
}

func boundedWorkerTestBody(value any) string {
	body, _ := value.(string)
	if strings.HasPrefix(body, "{") {
		var req struct {
			Input any `json:"input"`
		}
		if json.Unmarshal([]byte(body), &req) == nil {
			return fmt.Sprintf("%v", collectOpenAIFunctionOutputs(req.Input))
		}
	}
	return body[max(0, len(body)-2500):]
}
