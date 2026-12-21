//go:build darwin

package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/filesystemscope"
	runtimefs "github.com/floegence/redeven/internal/fs"
	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/google/uuid"
)

func TestInstalledCodexRoleWorkContinuity(t *testing.T) {
	exerciseInstalledRoleWorkContinuity(t, "codex", false)
}

func TestReviewedProjectDeliveryWithInstalledCodex(t *testing.T) {
	exerciseInstalledRoleWorkContinuity(t, "codex", true)
}

func TestIsolatedProjectDeliveryWithInstalledCodex(t *testing.T) {
	exerciseRoleWorkInRepositories(t, "codex", true, false, true)
}

func TestReviewedProjectFileWorkerDelivery(t *testing.T) {
	for _, agent := range []string{"opencode", "pi"} {
		t.Run(agent, func(t *testing.T) { exerciseRoleWorkInRepositories(t, agent, true, false, true) })
	}
}

func TestClonedProjectDeliveryWithInstalledCodex(t *testing.T) {
	if os.Getenv("REDEVEN_PROJECT_TEST_GITHUB") != "1" {
		t.Skip("requires opt-in to a live public GitHub clone")
	}
	exerciseRoleWorkInRepositories(t, "codex", true, true, false)
}

func TestInstalledOpenCodeRoleWorkContinuity(t *testing.T) {
	exerciseInstalledRoleWorkContinuity(t, "opencode", false)
}

func TestInstalledSharedConversation(t *testing.T) {
	for _, worker := range []string{"pi", "opencode"} {
		t.Run(worker, func(t *testing.T) { exerciseRoleWorkInRepositories(t, worker, false, false, true) })
	}
}

func TestInstalledPiRoleWorkContinuity(t *testing.T) {
	exerciseInstalledRoleWorkContinuity(t, "pi", false)
}

func exerciseInstalledRoleWorkContinuity(t *testing.T, agent string, reviewed bool) {
	t.Helper()
	exerciseRoleWorkInRepositories(t, agent, reviewed, false, false)
}

func exerciseRoleWorkInRepositories(t *testing.T, agent string, reviewed, clone, bothFromChat bool) {
	t.Helper()
	shared := bothFromChat && !reviewed
	isolated := reviewed
	if os.Getenv("REDEVEN_WORKER_TEST_AGENTS") != agent {
		t.Skipf("requires REDEVEN_WORKER_TEST_AGENTS=%s", agent)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	const instruction = "Use Codex for the isolation check."
	markers := []string{"ALPHA_PRIVATE", "BRAVO_PRIVATE"}
	barrier := make(chan string, 2)
	release := make(chan struct{})
	var cliMu sync.Mutex
	paths := []string{}
	rounds := map[string]int{}
	scenario := "work_items"
	if reviewed {
		scenario = "reviewed_manager"
	}
	var workerModel string
	configureInstalledWorker(t, agent, scenario, func(w http.ResponseWriter, req *http.Request, body map[string]any) {
		if workerModel != "" && body["model"] != strings.TrimPrefix(workerModel, "qualification/") {
			t.Errorf("worker model = %v, want %s", body["model"], workerModel)
		}
		raw, _ := json.Marshal(body)
		text := string(raw)
		if strings.Contains(text, "ORIGINAL_TURN_ONLY") || strings.Contains(text, instruction) {
			t.Error("worker received conversation-private input outside its assignment")
		}
		key := ""
		for _, marker := range markers {
			if strings.Contains(text, marker) {
				if key != "" {
					t.Error("worker saw two assignments")
				}
				key = marker
			}
		}
		if shared && strings.Contains(text, "INDEPENDENT_QUERY") {
			if key != "" || strings.Contains(text, "ORIGINAL_TURN_ONLY") {
				t.Error("independent CLI received earlier assignments")
			}
			writeWorkerModelReply(w, req.URL.Path, "SEPARATE_RESULT")
			return
		}
		if key == "" {
			t.Error("missing assignment")
			return
		}
		resume := strings.Contains(text, "REMAINING_ONLY")
		if resume {
			key += "/resume"
		}
		cliMu.Lock()
		rounds[key]++
		round := rounds[key]
		cliMu.Unlock()
		var command string
		if round == 1 {
			selected := "bravo"
			if key == markers[0] {
				selected = "alpha"
			}
			before := "before"
			after := "after"
			if key == markers[1] {
				after = "partial"
			}
			if resume {
				before = "partial"
			}
			if agent != "codex" {
				writeNativeFile(w, req, "write", "value.sh", "echo "+after+"\n")
				return
			}
			command = fmt.Sprintf(`set -eu; test "${PWD##*/}" = %s; test "$(/bin/sh value.sh)" = %s; echo 'echo %s' > value.sh; echo WORKTREE_VERIFIED`, selected, before, after)
			if isolated {
				command = strings.Replace(command, `test "${PWD##*/}" = `+selected+`; `, "", 1)
			}
			if clone {
				command = `test "$(cat README)" = 'Hello World!' || exit 33; ` + command
			}
			if after == "after" {
				command += `; /bin/sh test.sh "$PWD"`
			}
		} else if round == 2 {
			observed := workerTestObservation(body)
			if agent == "codex" && (!strings.Contains(observed, "WORKTREE_VERIFIED") || key != markers[1] && !strings.Contains(observed, "CHECK_PASSED")) {
				t.Errorf("%s command evidence missing: %q", key, observed)
			}
			t.Logf("%s command observation: %q", key, observed)
			if !resume {
				barrier <- key
				select {
				case <-release:
				case <-ctx.Done():
					return
				case <-req.Context().Done():
					return
				}
			}
			if key == markers[1] {
				select {
				case <-req.Context().Done():
				case <-ctx.Done():
				}
				return
			}
			writeWorkerModelReply(w, req.URL.Path, "EDIT_COMPLETE "+key)
			return
		} else {
			t.Errorf("unexpected repeated command: %s %d", key, round)
			http.Error(w, "unexpected", 400)
			return
		}
		writeNativeCommand(w, req, command)
	})
	var mu sync.Mutex
	directRouting := !reviewed && agent == "codex"
	byDescription := agent == "codex" && !clone
	stage := map[string]int{}
	var interruptedID, followedItem, annotatedRun string
	repoIDs := map[string]string{}
	activeReceipt := regexp.MustCompile(`worker_[0-9a-f-]{36}`)
	itemRef := regexp.MustCompile(`work_item_id[^0-9a-z-]+([0-9a-f-]{36})`)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		raw, _ := json.Marshal(body)
		text := string(raw)
		mu.Lock()
		defer mu.Unlock()
		if shared && (body["model"] == "gpt-5.1") != (req.Header.Get("X-Test-Provider") == "alternate") {
			t.Errorf("unexpected provider for model %v", body["model"])
		}
		done := func() { writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Fixture response.") }
		checkDecision := func() {
			for _, want := range []string{instruction, "active_runs", "development", "worker_agent_id", agent} {
				if !strings.Contains(text, want) {
					t.Errorf("missing role routing context %q", want)
				}
			}
		}
		if defs, _ := body["tools"].([]any); len(defs) == 0 {
			if strings.Contains(text, instruction) || strings.Contains(text, "routing_instruction") {
				t.Error("unexpected independent routing request")
			}
			done()
			return
		} else if isolated && strings.Contains(text, "PREVIEW_ONLY") {
			if !strings.Contains(text, `"name":"project_prepare_delivery"`) || strings.Contains(text, `"name":"worker_continue"`) {
				t.Error("ordinary chat must offer a preview, not a launch")
			}
			if !strings.Contains(text, "awaiting_user_review") {
				marker := markers[0]
				if strings.Contains(text, markers[1]) {
					marker = markers[1]
				}
				args := map[string]string{"goal": marker, "acceptance_criteria": "CHECK_PASSED and isolation", "repository_id": repoIDs[marker]}
				if byDescription {
					checkDecision()
					args["worker_agent_id"] = agent
				}
				payload, _ := json.Marshal(args)
				writeEncodingIntegrationCall(w, "project_prepare_delivery", "preview", string(payload))
			} else {
				done()
			}
			return
		} else if reviewed {
			if strings.Contains(text, instruction) {
				t.Error("approved work received a new routing choice")
			}
			for _, def := range defs {
				tool := def.(map[string]any)
				name, _ := tool["name"].(string)
				if !slices.Contains(deliveryTools(), name) {
					t.Errorf("unreviewed tool: %v", tool["name"])
				}
			}
		}
		if shared && strings.Contains(text, "INTERLEAVED_CHAT") && stage["chat"] < 2 {
			if body["model"] != "gpt-5.1" {
				t.Errorf("interleaved message model = %v", body["model"])
			}
			stage["chat"]++
			if stage["chat"] == 1 {
				writeEncodingIntegrationCall(w, "worker_control", "add-note", fmt.Sprintf(`{"action":"note","work_id":%q,"note":"VERIFY_ADDITIONAL_CONSTRAINT"}`, annotatedRun))
				return
			}
			if !strings.Contains(text, "recorded_for_review") {
				t.Error("supplement was not saved")
			}
			done()
			return
		}
		if shared && strings.Contains(text, "FRESH_RECIPIENT") && followedItem == "" {
			switch stage["follow"] {
			case 0:
				if strings.Contains(text, "ORIGINAL_TURN_ONLY") || strings.Contains(text, "EDIT_COMPLETE") {
					t.Error("new conversation received another chat's messages")
				}
				stage["follow"]++
				writeEncodingIntegrationCall(w, "work_lookup", "find-work", `{}`)
				return
			case 1:
				for _, result := range collectOpenAIFunctionOutputs(body["input"]) {
					if result.CallID != "find-work" {
						continue
					}
					var catalog struct {
						Data struct {
							Items []projects.WorkItem `json:"items"`
						} `json:"data"`
					}
					if err := json.Unmarshal([]byte(result.Output), &catalog); err != nil {
						t.Error(err)
					}
					for _, entry := range catalog.Data.Items {
						if entry.Goal == markers[1] && entry.Status == "interrupted" {
							stage["follow"]++
							writeEncodingIntegrationCall(w, "worker_control", "link-work", fmt.Sprintf(`{"action":"follow","work_item_id":%q}`, entry.ID))
							return
						}
					}
				}
			case 2:
				for _, result := range collectOpenAIFunctionOutputs(body["input"]) {
					if result.CallID == "link-work" {
						var linked struct {
							Data struct {
								Item projects.WorkItem `json:"item"`
							} `json:"data"`
						}
						if err := json.Unmarshal([]byte(result.Output), &linked); err == nil && linked.Data.Item.Goal == markers[1] && linked.Data.Item.Status == "interrupted" {
							followedItem, interruptedID = linked.Data.Item.ID, linked.Data.Item.LastRun
						}
					}
				}
			}
			if followedItem == "" {
				t.Errorf("cannot follow selected work at stage %d", stage["follow"])
				done()
				return
			}
		}
		if shared && strings.Contains(text, "INDEPENDENT_QUERY") {
			if body["model"] != "gpt-5.1" {
				t.Errorf("new request ignored conversation selection: %v", body["model"])
			}
			switch stage["independent"] {
			case 0:
				stage["independent"]++
				writeEncodingIntegrationCall(w, "worker_start", "separate-run", fmt.Sprintf(`{"goal":"INDEPENDENT_QUERY","acceptance_criteria":"Return the independent answer","worker_agent_id":%q,"task":"Bounded fixture assignment INDEPENDENT_QUERY"}`, agent))
			default:
				done()
			}
			return
		}
		key := ""
		for _, marker := range markers {
			if strings.Contains(text, marker) {
				if key != "" && !shared {
					t.Error("role provider received both work contexts")
					done()
					return
				}
				key = marker
			}
		}
		if key == "" {
			done()
			return
		}
		resume := strings.Contains(text, "FRESH_RECIPIENT")
		if shared && !resume && strings.Contains(text, "status=completed") {
			if body["model"] != "gpt-5-mini" {
				t.Errorf("return ignored dispatch selection: %v", body["model"])
			}
			key = markers[0]
		}
		repo := repoIDs[key]
		if resume {
			key += "/resume"
		}
		if reviewed && !resume && stage[key] == 0 {
			stage[key] = 1
		}
		step := stage[key]
		prefix := "step-"
		if shared {
			prefix = key + "-step-"
		}
		toolOutput := func(step int) string {
			for _, result := range collectOpenAIFunctionOutputs(body["input"]) {
				if result.CallID == fmt.Sprintf("%s%d", prefix, step) {
					return result.Output
				}
			}
			return ""
		}
		call := func(tool string, args map[string]string) {
			if tool == "worker_continue" && (isolated || directRouting && resume) {
				delete(args, "worker_agent_id")
				if isolated {
					args["verification_command"] = `/bin/sh test.sh "$PWD"`
				}
			}
			stage[key]++
			payload, _ := json.Marshal(args)
			writeEncodingIntegrationCall(w, tool, fmt.Sprintf("%s%d", prefix, step), string(payload))
		}
		match := itemRef.FindStringSubmatch(text)
		if shared && resume {
			match = []string{"", followedItem}
		}
		if shared && !resume && step > 0 {
			match = itemRef.FindStringSubmatch(toolOutput(0))
		}
		runs := activeReceipt.FindAllString(text, -1)
		if !resume && step == 0 {
			if !strings.Contains(text, repo) {
				t.Error("role cannot see selected repository")
			}
			call("worker_control", map[string]string{"action": "open", "goal": key, "repository_id": repo, "acceptance_criteria": "The repository test prints CHECK_PASSED; neighboring repository stays unchanged."})
			return
		}
		if len(match) != 2 {
			t.Errorf("missing provider-visible work item at %s/%d", key, step)
			done()
			return
		}
		item := match[1]
		if !resume && step == 1 {
			if directRouting {
				checkDecision()
			}
			call("worker_continue", map[string]string{"work_item_id": item, "repository_id": repo, "worker_agent_id": agent, "task": "Bounded fixture assignment " + key})
			return
		}
		if resume && step == 0 {
			if shared && interruptedID == "" || !shared && (len(runs) == 0 || !strings.Contains(text, "status=interrupted") && !(strings.Contains(text, "Pending terminal reports") && strings.Contains(strings.ReplaceAll(text, `\`, ""), `"status":"interrupted"`))) || strings.Contains(text, "ORIGINAL_TURN_ONLY") {
				t.Error("new conversation did not receive isolated interruption evidence")
				done()
				return
			}
			if !shared {
				interruptedID = runs[0]
			}
			call("worker_result", map[string]string{"work_id": interruptedID})
			return
		}
		if resume && step == 1 {
			if output := toolOutput(0); !strings.Contains(output, `"page"`) || !strings.Contains(output, interruptedID) || !strings.Contains(output, "interrupted") || isolated && !strings.Contains(output, "+echo partial") {
				t.Error("interrupted attempt evidence missing")
			}
		}
		if resume && (step == 1 || step == 2) {
			if receipt := toolOutput(0); !strings.Contains(receipt, `"acknowledged"`) || !strings.Contains(receipt, interruptedID) {
				t.Error("no interruption receipt")
			}
			call("worker_continue", map[string]string{"work_item_id": item, "repository_id": repo, "previous_run_id": interruptedID, "worker_agent_id": agent, "task": "Bounded fixture assignment BRAVO_PRIVATE REMAINING_ONLY"})
			return
		}
		if key == markers[1] || !strings.Contains(text, "status=completed") {
			done()
			return
		}
		latest := ""
		for _, id := range runs {
			if !resume || id != runs[0] {
				latest = id
				break
			}
		}
		if shared && !resume {
			latest = activeReceipt.FindString(toolOutput(1))
		}
		if resume {
			latest = activeReceipt.FindString(toolOutput(1))
		}
		if latest == "" {
			done()
			return
		}
		base := 2
		if resume {
			base = 3
			if step == base && !strings.Contains(toolOutput(2), "not newly admitted") {
				t.Error("duplicate dispatch was not rejected at the role boundary")
			}
		}
		switch step - base {
		case 0:
			call("worker_result", map[string]string{"work_id": latest})
		case 1:
			if shared && !resume && !strings.Contains(toolOutput(base), "VERIFY_ADDITIONAL_CONSTRAINT") {
				t.Error("missing run-specific review note")
			}
			if isolated && (!strings.Contains(toolOutput(base), "independent_check") || !strings.Contains(toolOutput(base), "patch_sha256") || !strings.Contains(toolOutput(base), "+echo after")) {
				t.Error("independent test or patch missing at role review")
			}
			if output := toolOutput(base); !strings.Contains(output, `"page"`) || !strings.Contains(output, latest) || !strings.Contains(output, "EDIT_COMPLETE "+key) {
				t.Error("missing acceptance evidence")
			}
			if !strings.Contains(toolOutput(base), `"acknowledged":true`) {
				t.Error("missing terminal receipt")
			}
			call("worker_control", map[string]string{"action": "accept", "work_id": latest, "evidence": "Reviewed the Worker report for " + latest})
		default:
			done()
		}
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	if shared {
		addReportProvider(t, &opts, provider.Config.Handler)
	}
	opts.AgentHomeDir = t.TempDir()
	storePath := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := projects.Open(storePath)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	apply := func(project, action string, change projects.Change) string {
		change.RequestID = uuid.NewString()
		id, err := store.Apply(ctx, owner, project, action, "", change)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	project := apply("", "create", projects.Change{Name: "Two repositories"})
	ctx = WithProjectScope(ctx, project, owner)
	revision := int64(1)
	if !reviewed {
		apply(project, "roles", projects.Change{Revision: revision, Name: "Developer", Soul: "Act as the project developer.", WorkerAgents: []string{agent}})
		revision++
	}
	scope, err := filesystemscope.NewDefaultRegistry(opts.AgentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	files := runtimefs.NewServiceWithCoordinator(scope, gitruntime.New())
	for index, name := range []string{"alpha", "bravo"} {
		path := filepath.Join(opts.AgentHomeDir, name)
		if clone {
			const url = "https://github.com/octocat/Hello-World.git"
			repo, err := store.CloneRepository(ctx, owner, project, projects.CloneRequest{RequestID: uuid.NewString(), Revision: revision + int64(index), Name: name, RemoteURL: url, Parent: opts.AgentHomeDir, Folder: name}, files, opts.StateDir, func() bool { return true })
			if err != nil || repo.Path != path || repo.ID == "" || workerTestGit(t, path, "remote", "get-url", "origin") != url || workerTestGit(t, path, "rev-parse", "HEAD") != "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d" {
				t.Fatalf("unexpected GitHub checkout: %+v %v", repo, err)
			}
			t.Logf("%s cloned and bound as %s from %s at %s", name, repo.ID, url, workerTestGit(t, path, "rev-parse", "HEAD"))
			addWorkerTestFiles(t, path, "before")
		} else {
			if err := os.Mkdir(path, 0700); err != nil {
				t.Fatal(err)
			}
			initializeWorkerTestRepository(t, path, "before")
			apply(project, "repositories", projects.Change{Revision: revision + int64(index), Name: name, Path: path})
		}
		paths = append(paths, path)
		if isolated {
			if err := exec.CommandContext(ctx, "/bin/sh", filepath.Join(path, "test.sh"), path).Run(); err == nil {
				t.Fatal("expected the original regression test to fail")
			}
		}
	}
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := ws.Roles[0].ID
	if !reviewed {
		role = ws.Roles[1].ID
	}
	policy := ws.Execution
	if reviewed && !byDescription {
		policy.Default = projects.WorkerPreference{Mode: "fixed", Worker: agent}
	}
	if byDescription {
		pref := projects.WorkerPreference{Mode: "instruction", Instruction: instruction}
		if directRouting {
			policy.Default = pref
		} else {
			policy.Roles[role] = pref
		}
	}
	if !clone {
		cli, err := resolveWorkerAgent(t.Context(), agent, opts.Shell, paths[0], opts.StateDir)
		if err != nil {
			t.Fatal(err)
		}
		models, err := workerModels(ctx, cli, opts.StateDir, paths[0])
		if err != nil || len(models) == 0 {
			t.Fatal("worker models unavailable", err)
		}
		workerModel = "qualification/fixture"
		if agent == "codex" {
			workerModel = "gpt-5.5"
		}
		if !slices.Contains(models, workerModel) {
			t.Fatal("test model missing from CLI catalog")
		}
		policy.WorkerModels = map[string]string{agent: workerModel}
		apply(project, "execution", projects.Change{Revision: ws.Project.Revision, Execution: &policy})
	}
	for index, repo := range ws.Repositories {
		repoIDs[markers[index]] = repo.ID
	}
	opts.ProjectThreads = projectThreadDirectoryTestAdapter{store: store}
	opts.ProjectWorkers = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	create := func(item, path string) string {
		request := uuid.NewString()
		digest := sha256.Sum256([]byte(request))
		thread, err := svc.CreateThreadWithOptions(WithProjectThreadCreation(projects.WithWorkItemCreation(ctx, item), project, role, 1, request, digest[:]), meta, CreateThreadRequest{ClientRequestID: request, Title: "Fixture", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess, WorkingDir: &path})
		if err != nil {
			t.Fatal(err)
		}
		return thread.ThreadID
	}
	send := func(thread, text string) {
		options := RunOptions{PermissionType: config.AIPermissionFullAccess, MaxOutputTokens: 8192}
		if !reviewed {
			options.ToolAllowlist = deliveryTools()
		}
		_, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread, ClientRequestID: uuid.NewString(), Input: RunInput{Text: text}, Options: options})
		if err != nil {
			t.Fatal(err)
		}
	}
	var first, second string
	if reviewed {
		begin := func(marker string) string {
			request := ProjectDeliveryRequest{RequestID: uuid.NewString(), RoleID: role, Version: 1, ModelID: "openai/gpt-5-mini", Delivery: projects.Delivery{Goal: marker, Repository: repoIDs[marker], Criteria: "CHECK_PASSED and isolation", Workers: []string{agent}}}
			if bothFromChat || marker == markers[0] {
				if _, err := resolveWorkerAgent(t.Context(), agent, opts.Shell, paths[0], opts.StateDir); err != nil {
					t.Fatalf("development adapter %s: %v", agent, err)
				}
				key := uuid.NewString()
				digest := sha256.Sum256([]byte(key))
				source, err := svc.CreateThreadWithOptions(WithProjectThreadCreation(ctx, project, role, 1, key, digest[:]), meta, CreateThreadRequest{ClientRequestID: key, Title: "Conversation", ModelID: request.ModelID, PermissionType: config.AIPermissionApprovalRequired})
				if err != nil {
					t.Fatal(err)
				}
				_, err = svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: source.ThreadID, ClientRequestID: uuid.NewString(), Input: RunInput{Text: "PREVIEW_ONLY: " + marker}, Options: RunOptions{PermissionType: config.AIPermissionApprovalRequired}})
				if err != nil {
					t.Fatal(err)
				}
				for {
					preview, err := svc.ProjectDeliveryPreview(ctx, meta, project, source.ThreadID)
					if err != nil || ctx.Err() != nil {
						t.Fatalf("preview: %v, %v", err, ctx.Err())
					}
					if preview != nil {
						if !slices.Equal(preview.Workers, []string{agent}) || preview.Repository != request.Repository || preview.Baseline == "" {
							t.Fatalf("wrong scope: %+v", preview)
						}
						request = preview.ProjectDeliveryRequest
						if byDescription && preview.Reason != "instruction" {
							t.Fatal("wrong routing reason", preview.Reason)
						}
						if request.WorkerModel != workerModel || request.ModelID != "openai/gpt-5-mini" {
							t.Fatal("wrong model on proposal", request.ModelID)
						}
						break
					}
					time.Sleep(50 * time.Millisecond)
				}
				if _, err := svc.BeginProjectDelivery(ctx, meta, project, request); !errors.Is(err, projects.ErrInvalid) {
					t.Fatal("legacy client authorized native execution", err)
				}
				request.NativePermissions = true
				changed := request
				changed.WorkerModel = "different"
				if _, err := svc.BeginProjectDelivery(ctx, meta, project, changed); !errors.Is(err, projects.ErrConflict) {
					t.Fatal("changed Worker model", err)
				}
				changed = request
				changed.Goal = "different"
				if _, err := svc.BeginProjectDelivery(ctx, meta, project, changed); !errors.Is(err, projects.ErrConflict) {
					t.Fatalf("preview change: %v", err)
				}
				if item, err := store.ThreadWorkItem(ctx, owner, project, role, source.ThreadID); !errors.Is(err, projects.ErrMissing) {
					t.Fatalf("preview occupied source: %+v %v", item, err)
				}
			} else if marker == markers[1] {
				channel := uuid.NewString()
				if err := store.SetChannel(ctx, owner, project, channel, role, 0); err != nil {
					t.Fatal(err)
				}
				if err := store.ReceiveChannel(ctx, project, channel, projects.ChannelRequest{Message: "fixture", Sender: "fixture", Address: "fixture", Body: "ORIGINAL_TURN_ONLY", Created: time.Now().UnixMilli()}); err != nil {
					t.Fatal(err)
				}
				state, err := store.Channel(ctx, owner, project, channel)
				if err != nil || len(state.Requests) != 1 {
					t.Fatal(state, err)
				}
				request.Source = state.Requests[0].ID
				if _, err := svc.BeginProjectDelivery(ctx, meta, project, request); !errors.Is(err, projects.ErrInvalid) {
					t.Fatal("unreviewed request", err)
				}
				if byDescription {
					unpinned := request
					unpinned.Workers = []string{agent, "opencode"}
					if _, err := svc.PreviewChannelDelivery(ctx, meta, project, unpinned); !errors.Is(err, projects.ErrInvalid) {
						t.Fatal("channel accepted multiple Workers", err)
					}
				}
				preview, err := svc.PreviewChannelDelivery(ctx, meta, project, request)
				if byDescription && preview.Reason != "specified" {
					t.Fatalf("channel choice: %q, %v", preview.Reason, err)
				}
				if err != nil || preview.Baseline == "" || preview.WorkerVersion == "" || !slices.Equal(preview.Workers, []string{agent}) {
					t.Fatal("missing channel scope", err)
				}
				request = preview.ProjectDeliveryRequest
			}
			request.NativePermissions = true
			receipt, err := svc.BeginProjectDelivery(ctx, meta, project, request)
			if err != nil || receipt.WorkerModel != workerModel || receipt.DeliveryStatus != "admitted" {
				t.Fatalf("delivery: %+v %v", receipt, err)
			}
			again, err := svc.BeginProjectDelivery(ctx, meta, project, request)
			if err != nil || again.ID != receipt.ID {
				t.Fatalf("duplicate: %+v %v", again, err)
			}
			if request.Source != "" {
				duplicate := request
				duplicate.RequestID = uuid.NewString()
				if _, err := svc.BeginProjectDelivery(ctx, meta, project, duplicate); !errors.Is(err, projects.ErrConflict) {
					t.Fatal("reused channel request", err)
				}
			}
			request.Goal = "changed"
			if _, err := svc.BeginProjectDelivery(ctx, meta, project, request); !errors.Is(err, projects.ErrConflict) {
				t.Fatalf("changed delivery: %v", err)
			}
			return receipt.ThreadID
		}
		first, second = begin(markers[0]), begin(markers[1])
	} else {
		if shared {
			first = create("", opts.AgentHomeDir)
			second = first
		} else {
			first = create("", paths[0])
			second = create("", paths[1])
		}
		send(first, markers[0])
		if shared {
			for {
				view, err := svc.threadRuntime.View(ctx, identity.ThreadID(first))
				if err != nil || ctx.Err() != nil {
					t.Fatalf("first turn: %v %v", err, ctx.Err())
				}
				active, err := store.ActiveWorkers(ctx, owner, project)
				if err != nil {
					t.Fatal(err)
				}
				if view.Activity == flruntime.ThreadActivityIdle && len(active) == 1 {
					break
				}
				time.Sleep(30 * time.Millisecond)
			}
		}
		send(second, markers[1]+" ORIGINAL_TURN_ONLY")
	}
	for range 2 {
		select {
		case <-barrier:
		case <-ctx.Done():
			t.Fatal("both workers did not reach command barrier")
		}
	}
	active, err := store.ActiveWorkers(ctx, owner, project)
	if err != nil || len(active) != 2 || active[0].Status != "running" || active[1].Status != "running" || active[0].WorkItemID == active[1].WorkItemID {
		t.Fatalf("overlap: %+v %v", active, err)
	}
	t.Logf("overlap: role=%s; running=%s,%s", role, active[0].ID, active[1].ID)
	if shared {
		waitForFloretThreadIdle(t, svc.threadRuntime, identity.ThreadID(first))
		for _, model := range []string{"alternate/gpt-5.1", "openai/gpt-5-mini", "alternate/gpt-5.1"} {
			if err := svc.SetThreadModel(ctx, meta, first, model); err != nil {
				t.Fatal(err)
			}
		}
		mu.Lock()
		for _, attempt := range active {
			if strings.Contains(attempt.Task, markers[0]) {
				annotatedRun = attempt.ID
			}
		}
		mu.Unlock()
		send(first, "INTERLEAVED_CHAT: record a constraint for review without delegating.")
		waitForFloretThreadIdle(t, svc.threadRuntime, identity.ThreadID(first))
		mu.Lock()
		chat := stage["chat"]
		mu.Unlock()
		if current, err := store.ActiveWorkers(ctx, owner, project); err != nil || len(current) != 2 || chat != 2 {
			t.Fatalf("interleaved chat: active=%d, responses=%d, err=%v", len(current), chat, err)
		}
		t.Log("switched coordinator model three times and sent a new message while both processes were active")
	}
	// Stop the second live runtime after the edit, while its CLI awaits the
	// provider. No simulated repository command can signal a Worker.
	svc.workerAgents.mu.Lock()
	var interrupted *workerAgentProcess
	for _, process := range svc.workerAgents.processes {
		if process.threadID == second && slices.ContainsFunc(active, func(run projects.WorkerRun) bool {
			return run.ID == process.workID && run.RepositoryID == repoIDs[markers[1]]
		}) {
			interrupted = process
		}
	}
	svc.workerAgents.mu.Unlock()
	if interrupted == nil {
		t.Fatal("missing second CLI")
	}
	interrupted.cancel()
	close(release)
	wait := func(thread, status string) projects.WorkItem {
		for ctx.Err() == nil {
			item, err := store.ThreadWorkItem(ctx, owner, project, role, thread)
			if shared && thread == first {
				target := markers[0]
				if status == "interrupted" {
					target = markers[1]
				}
				for _, run := range active {
					if run.RepositoryID == repoIDs[target] {
						item, err = store.ConversationItem(ctx, owner, project, role, thread, run.WorkItemID)
					}
				}
			}
			if err == nil && item.Status == status {
				return item
			}
			time.Sleep(20 * time.Millisecond)
		}
		items, _ := store.WorkItems(t.Context(), owner, project)
		t.Fatalf("waiting for %s: %+v", status, items)
		return projects.WorkItem{}
	}
	alpha := wait(first, "verified")
	bravo := wait(second, "interrupted")
	if shared {
		if first != second || alpha.ThreadID != first || bravo.ThreadID != first || alpha.ID == bravo.ID {
			t.Fatal("not the same conversation")
		}
		if _, err := store.WorkForAcceptance(ctx, owner, project, role, first, bravo.ID, alpha.LastRun); !errors.Is(err, projects.ErrConflict) {
			t.Fatal("accepted mismatched work", err)
		}
		t.Log("two concurrent CLI processes launched by one role conversation", first)
	} else {
		for _, pair := range [][2]string{{first, bravo.LastRun}, {second, alpha.LastRun}} {
			if _, err := store.ThreadWorker(ctx, owner, project, role, pair[0], pair[1]); !errors.Is(err, projects.ErrMissing) {
				t.Fatal("unexpected sibling report result", err)
			}
			if err := store.AcknowledgeWorker(ctx, owner, project, role, pair[0], pair[1]); !errors.Is(err, projects.ErrConflict) {
				t.Fatal("unexpected sibling acknowledgment result", err)
			}
			if err := store.AcceptWorkItem(ctx, owner, project, role, pair[0], pair[1], "wrong"); !errors.Is(err, projects.ErrConflict) {
				t.Fatal("unexpected sibling acceptance result", err)
			}
		}
	}
	unread, err := store.WorkerInbox(ctx, owner, project, role, second)
	if err != nil || len(unread) != 1 || unread[0].ID != bravo.LastRun || unread[0].Status != "interrupted" || bravo.AcceptedThread != "" || bravo.Evidence != "" {
		t.Fatalf("invalid interruption receipt: %+v %+v %v", unread, bravo, err)
	}
	checkedPaths := slices.Clone(paths)
	if isolated {
		for index, item := range []projects.WorkItem{alpha, bravo} {
			checkedPaths[index] = filepath.Join(storagecontract.LocationPath(opts.StateDir, "projects"), "workspaces", item.ID)
		}
	}
	if data, _ := os.ReadFile(filepath.Join(checkedPaths[1], "value.sh")); string(data) != "echo partial\n" {
		t.Fatalf("partial edit missing: %q", data)
	}
	var fresh string
	if shared {
		fresh = create("", opts.AgentHomeDir)
		if _, err := store.ThreadWorker(ctx, owner, project, role, fresh, bravo.LastRun); !errors.Is(err, projects.ErrMissing) {
			t.Fatal("unlinked attempt exposed", err)
		}
		if _, err := store.ThreadWorker(ctx, owner, project, role, fresh, alpha.LastRun); !errors.Is(err, projects.ErrMissing) {
			t.Fatal("follow-up saw unrelated output", err)
		}
	} else {
		fresh = create(bravo.ID, paths[1])
	}
	if fresh == second {
		t.Fatal("not a new conversation")
	}
	if items, err := store.ActiveWorkers(ctx, owner, project); err != nil || len(items) != 0 {
		t.Fatal("opening conversation launched work", items, err)
	}
	send(fresh, "FRESH_RECIPIENT: find and review the interrupted work and finish only what remains.")
	finished := wait(fresh, "verified")
	if finished.LastRun == bravo.LastRun || finished.ID != bravo.ID {
		t.Fatal("wrong continuation", finished)
	}
	for {
		view, err := svc.threadRuntime.View(ctx, identity.ThreadID(fresh))
		if err != nil || ctx.Err() != nil {
			t.Fatalf("waiting for final role response: %v %v", err, ctx.Err())
		}
		if view.Activity == flruntime.ThreadActivityIdle {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	audit, err := sql.Open("sqlite", "file:"+storePath+"?mode=ro")
	if err != nil {
		t.Fatal(err)
	}
	defer audit.Close()
	var admissions int
	if err := audit.QueryRowContext(ctx, `SELECT count(*) FROM project_worker_runs WHERE project_id=?`, project).Scan(&admissions); err != nil || admissions != 3 {
		t.Fatalf("admitted %d runs, want exactly 3: %v", admissions, err)
	}
	for _, proof := range []struct {
		item                                         projects.WorkItem
		thread, recipient, repo, status, predecessor string
	}{{alpha, first, first, repoIDs[markers[0]], "completed", ""}, {bravo, second, fresh, repoIDs[markers[1]], "interrupted", ""}, {finished, fresh, fresh, repoIDs[markers[1]], "completed", bravo.LastRun}} {
		run, err := store.ThreadWorker(ctx, owner, project, role, proof.recipient, proof.item.LastRun)
		if err != nil || run.RoleID != role || run.WorkItemID != proof.item.ID || run.RepositoryID != proof.repo || run.ThreadID != proof.thread || run.WorkerID != agent || run.Status != proof.status || run.Predecessor != proof.predecessor || !run.Acknowledged {
			t.Fatalf("incorrect run provenance: %+v; expected %+v: %v", run, proof, err)
		}
		var recipient, version string
		if err := audit.QueryRowContext(ctx, `SELECT ack_thread,cli_version FROM project_worker_runs WHERE id=?`, run.ID).Scan(&recipient, &version); err != nil || recipient != proof.recipient {
			t.Fatalf("incorrect acknowledgment: %q: %v", recipient, err)
		}
		if proof.status == "completed" && (proof.item.AcceptedThread != recipient || !strings.Contains(proof.item.Evidence, run.ID)) {
			t.Fatalf("incorrect acceptance: %+v", proof.item)
		}
		t.Logf("%s: item=%s repo=%s run=%s predecessor=%q origin=%s status=%s acknowledged_by=%s accepted_by=%q evidence=%q", version, run.WorkItemID, run.RepositoryID, run.ID, run.Predecessor, run.ThreadID, run.Status, recipient, proof.item.AcceptedThread, proof.item.Evidence)
	}
	if shared {
		send(first, "INDEPENDENT_QUERY: use the requested CLI without a repository")
		for {
			items, err := store.ConversationWork(ctx, owner, project, role, first)
			if err != nil || ctx.Err() != nil {
				t.Fatalf("independent task not delivered: %v %v", err, ctx.Err())
			}
			if len(items) == 3 && items[0].Goal == "INDEPENDENT_QUERY" && items[0].Status == "review" {
				run, err := store.ThreadWorker(ctx, owner, project, role, first, items[0].LastRun)
				if err != nil || run.WorkerID != agent || run.RepositoryID != "" || run.Predecessor != "" || run.Status != "completed" {
					t.Fatal("unrelated request inherited a target", run, err)
				}
				t.Logf("independent task: %s run=%s, no repository or predecessor", agent, run.ID)
				break
			}
			time.Sleep(30 * time.Millisecond)
		}
	}
	if isolated {
		for index, item := range []projects.WorkItem{alpha, finished} {
			if got := workerTestGit(t, paths[index], "status", "--porcelain"); got != "" {
				t.Fatalf("source changed: %s", got)
			}
			evidence, err := store.DeliveryEvidence(ctx, owner, project, item.ID)
			if err != nil || item.Scope == nil || !item.HasEvidence || evidence.RunID != item.LastRun || evidence.ExitCode != 0 || !strings.Contains(evidence.Output, "CHECK_PASSED") || !strings.Contains(evidence.Patch, "+echo after") {
				t.Fatal(evidence, err)
			}
		}
	}
	for _, path := range checkedPaths {
		if diff := workerTestGit(t, path, "status", "--porcelain"); diff != "M value.sh" {
			t.Fatalf("unexpected changes %s", diff)
		}
		output, err := exec.CommandContext(ctx, "/bin/sh", filepath.Join(path, "test.sh"), path).CombinedOutput()
		if err != nil || strings.TrimSpace(string(output)) != "CHECK_PASSED" {
			t.Fatal(string(output), err)
		}
		t.Logf("independent verification: %s HEAD=%s; only value.sh changed; %s", filepath.Base(path), workerTestGit(t, path, "rev-parse", "HEAD"), strings.TrimSpace(string(output)))
	}
	cliMu.Lock()
	defer cliMu.Unlock()
	const expected = 2
	if len(rounds) != 3 || rounds[markers[0]] != expected || rounds[markers[1]] != expected || rounds[markers[1]+"/resume"] != expected {
		t.Fatalf("unexpected CLI calls: %v", rounds)
	}
	t.Log("two concurrently running workers; one runtime interruption with partial edit; fresh recipient reviewed prior output and finished remaining work; three repository assignments, both repository tests passed")
}
