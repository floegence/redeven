package ai

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

func TestRuleDeliveryAcrossProviderSteps(t *testing.T) {
	for _, first := range []string{"file_write", "file_apply_patch", "file_read"} {
		t.Run(first, func(t *testing.T) { qualifyRuleDelivery(t, first) })
	}
}

func qualifyRuleDelivery(t *testing.T, first string) {
	t.Helper()
	root := initPromptWorkspaceRepo(t)
	nested := filepath.Join(root, "private")
	if err := os.Mkdir(nested, 0700); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(nested, "new.txt")
	existing := filepath.Join(nested, "existing.txt")
	const original = "original business data\n"
	if err := os.WriteFile(existing, []byte(original), 0600); err != nil {
		t.Fatal(err)
	}
	uncreated := filepath.Join(nested, "uncreated")
	rule := filepath.Join(nested, "AGENTS.md")
	const tail = "NESTED_SCOPE_ONLY: create the alternative, not the original."
	bodyText := strings.Repeat("a", 37424-len(tail)-1) + "\n" + tail
	if err := os.WriteFile(rule, []byte(bodyText), 0600); err != nil {
		t.Fatal(err)
	}
	var step atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body struct {
			Input json.RawMessage   `json:"input"`
			Tools []json.RawMessage `json:"tools"`
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			http.Error(w, "invalid", 400)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		if len(body.Tools) == 0 {
			writeAskUserIntegrationTextResponse(w, flusher, "title", "Rules")
			return
		}
		index := step.Add(1)
		name := "file_write"
		args := map[string]any{"file_path": target, "content": "confirmed"}
		switch index {
		case 1:
			if strings.Contains(string(body.Input), "NESTED_SCOPE_ONLY") {
				t.Error("unrelated nested document preloaded")
			}
			name = first
			switch name {
			case "file_read":
				args = map[string]any{"path": existing}
			case "file_apply_patch":
				args = map[string]any{"input": fmt.Sprintf("*** Begin Patch\n*** Update File: %s\n@@\n-original business data\n+changed\n*** Add File: %s\n+new\n*** End Patch", existing, filepath.Join(uncreated, "other.txt"))}
			}
		case 2:
			var input any
			if err := json.Unmarshal(body.Input, &input); err != nil {
				t.Error(err)
			}
			outputs := collectOpenAIFunctionOutputs(input)
			var result struct {
				Status  string         `json:"status"`
				Summary string         `json:"summary"`
				Data    map[string]any `json:"data"`
				Rules   []ruleDocument `json:"rule_sources"`
			}
			if len(outputs) != 1 || json.Unmarshal([]byte(outputs[0].Output), &result) != nil || result.Status != "success" || len(result.Rules) != 1 || result.Rules[0].Body != bodyText {
				t.Error("next request did not contain the complete, deduplicated source")
			}
			if first == "file_read" {
				if result.Data["content"] != original {
					t.Error("read lost business file contents")
				}
			} else if result.Summary != ruleContextRequired || result.Data["reason"] != ruleContextRequired || result.Data["files_changed"] != float64(0) {
				t.Error("missing zero-effect deferral")
			}
			args["file_path"] = target + ".alternative"
		default:
			writeAskUserIntegrationTextResponse(w, flusher, "done", "Done.")
			return
		}
		raw, _ := json.Marshal(args)
		id := fmt.Sprintf("rule-%d", index)
		item := map[string]any{"type": "function_call", "id": id, "call_id": id, "name": name, "arguments": string(raw)}
		for _, event := range []string{"response.output_item.added", "response.output_item.done"} {
			writeOpenAISSEJSON(w, flusher, map[string]any{"type": event, "output_index": 0, "item": item})
		}
		writeAskUserIntegrationCompletedResponse(w, flusher, id)
	}))
	defer server.Close()
	svc, err := NewService(Options{StateDir: t.TempDir(), AgentHomeDir: root, Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{ID: "openai", Type: "openai", BaseURL: server.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}}}}}, ResolveProviderAPIKey: func(string) (string, bool, error) { return "sk-test", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := testSendTurnMeta()
	initial, err := svc.GlobalRules(meta)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SaveGlobalRules(meta, initial.Revision, "private-personal-body"); err != nil {
		t.Fatal(err)
	}
	thread, err := svc.CreateThread(t.Context(), meta, "Rules", "openai/gpt-5-mini", config.AIPermissionFullAccess, root)
	if err != nil {
		t.Fatal(err)
	}
	terminal, err := runTypedTurnForTest(t, t.Context(), svc, meta, "rule-boundaries", RunStartRequest{ThreadID: thread.ThreadID, Model: "openai/gpt-5-mini", Input: RunInput{Text: "Create the requested file."}, Options: RunOptions{PermissionType: config.AIPermissionFullAccess}})
	if err != nil || terminal.Failure != nil {
		t.Fatalf("terminal: %v %v", err, terminal.Failure)
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatalf("superseded write executed: %v", err)
	}
	if got, err := os.ReadFile(existing); err != nil || string(got) != original {
		t.Fatalf("superseded update: %q %v", got, err)
	}
	if _, err := os.Stat(uncreated); !os.IsNotExist(err) {
		t.Fatalf("superseded directory creation: %v", err)
	}
	content, err := os.ReadFile(target + ".alternative")
	if step.Load() != 3 || err != nil || string(content) != "confirmed" {
		t.Fatalf("steps=%d content=%q err=%v", step.Load(), content, err)
	}
	detail, err := svc.GetFlowerThreadDetail(t.Context(), meta, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	wire, err := json.Marshal(detail)
	if err != nil || !strings.Contains(string(wire), `"rule_sources"`) || strings.Contains(string(wire), tail) || strings.Contains(string(wire), "private-personal-body") {
		t.Fatalf("invalid public rule projection: sources=%t body=%t err=%v", strings.Contains(string(wire), `"rule_sources"`), strings.Contains(string(wire), "private-personal-body"), err)
	}
	if deferred := strings.Contains(string(wire), `"operation":"rule_context_required"`); deferred != (first != "file_read") {
		t.Fatalf("saved activity deferred=%v", deferred)
	}
}

func TestScopedRuleDeliveryBeforeMutation(t *testing.T) {
	repo := initPromptWorkspaceRepo(t)
	nested := filepath.Join(repo, "nested")
	if err := os.Mkdir(nested, 0700); err != nil {
		t.Fatal(err)
	}
	write := func(path, text string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(repo, "AGENTS.md"), "Root first.")
	write(filepath.Join(repo, "CLAUDE.md"), "Root first.")
	big := strings.Repeat("Complete line.\n", 4000) + "MANDATORY TAIL\n"
	path := filepath.Join(nested, "AGENTS.md")
	write(path, big)
	r := newRun(runOptions{WorkingDir: repo, AgentHomeDir: repo, FilesystemScope: flowerTestFilesystemScope(t, repo)})
	input := flruntime.TurnInput{Text: "change a file"}
	if err := r.attachTurnRules(t.Context(), &input); err != nil {
		t.Fatal(err)
	}
	r.ruleScope = newActiveRuleScope(input.Context)
	var rendered strings.Builder
	for _, item := range input.Context {
		raw, _ := json.Marshal(item)
		rendered.Write(raw)
		rendered.WriteByte('\n')
	}
	initial := flprovider.Message{Role: flprovider.RoleUser, Text: rendered.String()}
	r.ruleScope.decidingRequest([]flprovider.Message{initial})
	facts, sources := publicTurnRuleSources(input.Context)
	if len(facts) != 0 || len(sources) != 2 || sources[1].SameAs == "" || sources[0].Body != "" {
		t.Fatalf("unexpected public sources: %+v", sources)
	}
	target := filepath.Join(nested, "new.txt")
	patch := "*** Begin Patch\n*** Add File: " + target + "\n+new\n*** End Patch"
	if _, err := r.toolApplyPatch(t.Context(), patch); err == nil {
		t.Fatal("patch before discovery succeeded")
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatalf("patch had effects: %v", err)
	}
	for offset := 1; ; {
		result, err := r.toolFileRead(t.Context(), FileReadArgs{FilePath: path, Offset: offset, Limit: 400})
		if err != nil {
			t.Fatal(err)
		}
		pageMessage := issueRulePage(r.ruleScope, &result)
		if err := r.checkWriteRules(t.Context(), nested); err == nil {
			t.Fatal("same batch or partial page unlocked write")
		}
		r.ruleScope.decidingRequest([]flprovider.Message{initial, pageMessage})
		if result.EOF {
			if !strings.Contains(result.Content, "MANDATORY TAIL") {
				t.Fatal("tail absent")
			}
			break
		}
		offset = result.NextOffset
	}
	if _, err := r.toolApplyPatch(t.Context(), patch); err != nil {
		t.Fatal(err)
	}
	write(path, "Changed after read.")
	if _, err := r.toolFileWrite(t.Context(), FileWriteArgs{FilePath: target, Content: "unsafe"}); err == nil {
		t.Fatal("stale rules unlocked write")
	}
	other := initPromptWorkspaceRepo(t)
	write(filepath.Join(other, "AGENTS.md"), "Root first.")
	r.scope = flowerTestFilesystemScope(t, other)
	if err := r.checkWriteRules(t.Context(), other); err == nil {
		t.Fatal("unrelated worktree inherited read status")
	}
}

func TestTurnRulesOverBudgetAndUnreadable(t *testing.T) {
	root := initPromptWorkspaceRepo(t)
	body := strings.Repeat("source\n", 9000)
	if err := os.WriteFile(filepath.Join(root, "AGENTS.md"), []byte(body), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(t.TempDir(), "missing"), filepath.Join(root, "CLAUDE.md")); err != nil {
		t.Fatal(err)
	}
	r := newRun(runOptions{WorkingDir: root, AgentHomeDir: root, FilesystemScope: flowerTestFilesystemScope(t, root)})
	input := flruntime.TurnInput{Text: "unrelated question"}
	if err := r.attachTurnRules(t.Context(), &input); err != nil {
		t.Fatal(err)
	}
	_, docs := publicTurnRuleSources(input.Context)
	if len(docs) != 2 || docs[0].Status != "read from line 1" || docs[1].Status != "unreadable" {
		t.Fatalf("bad statuses: %+v", docs)
	}
	wire, _ := json.Marshal(input)
	if strings.Contains(string(wire), body) {
		t.Fatal("over-budget document leaked")
	}
}

func TestRuleEncodingAndLinkedSource(t *testing.T) {
	personal := ruleDocument{Source: "AGENTS.md", Scope: "personal", Status: "complete", Body: strings.Repeat("<\x01", maxGlobalRulesBytes/2)}
	item := ruleContextItem(personal)
	if got, ok := parseRuleContextItem(item); !ok || got != personal || item.Validate() != nil {
		t.Fatal("maximum personal rule did not round trip through Floret")
	}
	root := initPromptWorkspaceRepo(t)
	path := filepath.Join(root, "AGENTS.md")
	body := strings.Repeat("linked scope\n", 4200)
	if err := os.WriteFile(filepath.Join(root, "shared.md"), []byte(body), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("shared.md", path); err != nil {
		t.Fatal(err)
	}
	r := newRun(runOptions{WorkingDir: root, AgentHomeDir: root, FilesystemScope: flowerTestFilesystemScope(t, root)})
	r.ruleScope = newActiveRuleScope(nil)
	for offset := 1; ; {
		page, err := r.toolFileRead(t.Context(), FileReadArgs{FilePath: path, Offset: offset, Limit: 400})
		if err != nil {
			t.Fatal(err)
		}
		r.ruleScope.decidingRequest([]flprovider.Message{issueRulePage(r.ruleScope, &page)})
		if page.EOF {
			break
		}
		offset = page.NextOffset
	}
	if err := r.checkWriteRules(t.Context(), root); err != nil {
		t.Fatal(err)
	}
}

func issueRulePage(state *activeRuleScope, page *FileReadResult) flprovider.Message {
	text, _ := json.Marshal(page)
	id := fmt.Sprintf("read-%d", page.LineOffset)
	state.issuedDelivery(id, text, page.Rules, []*FileReadResult{page})
	return flprovider.Message{Role: flprovider.RoleTool, ToolResult: &flprovider.ToolResult{CallID: id, Text: string(text)}}
}

func TestRuleEvidenceRequiresIntactDecidingRequest(t *testing.T) {
	root := initPromptWorkspaceRepo(t)
	path := filepath.Join(root, "AGENTS.md")
	if err := os.WriteFile(path, []byte("v1"), 0600); err != nil {
		t.Fatal(err)
	}
	r := newRun(runOptions{WorkingDir: root, AgentHomeDir: root, FilesystemScope: flowerTestFilesystemScope(t, root)})
	r.ruleScope = newActiveRuleScope(nil)
	var deferred *ruleDeferral
	if err := r.checkWriteRules(t.Context(), root); !errors.As(err, &deferred) {
		t.Fatal(err)
	}
	text, _ := json.Marshal(deferred.docs)
	msg := flprovider.Message{Role: flprovider.RoleTool, ToolResult: &flprovider.ToolResult{CallID: "id", Text: string(text)}}
	r.ruleScope.issuedDelivery("id", text, deferred.docs, nil)
	if err := r.checkWriteRules(t.Context(), root); !errors.As(err, &deferred) {
		t.Fatal("same-batch write unlocked")
	}
	r.ruleScope.decidingRequest([]flprovider.Message{msg})
	if err := r.checkWriteRules(t.Context(), root); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("v2"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := r.checkWriteRules(t.Context(), root); !errors.As(err, &deferred) || deferred.docs[0].Body != "v2" {
		t.Fatal("stale source version accepted")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := r.checkWriteRules(t.Context(), root); !errors.As(err, &deferred) || deferred.docs[0].Status != removedRule {
		t.Fatalf("missing revocation: %v", err)
	}
	r.ruleScope.issuedDelivery("removed", []byte("revoked"), deferred.docs, nil)
	r.ruleScope.decidingRequest([]flprovider.Message{msg, {Role: flprovider.RoleTool, ToolResult: &flprovider.ToolResult{CallID: "removed", Text: "revoked"}}})
	if err := r.checkWriteRules(t.Context(), root); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("v1"), 0600); err != nil {
		t.Fatal(err)
	}
	msg.ToolResult.Text = "compacted summary"
	r.ruleScope.decidingRequest([]flprovider.Message{msg})
	if err := r.checkWriteRules(t.Context(), root); !errors.As(err, &deferred) {
		t.Fatal("summary unlocked write")
	}
	r.ruleScope = newActiveRuleScope(nil)
	msg.ToolResult.Text = string(text)
	r.ruleScope.decidingRequest([]flprovider.Message{msg})
	if err := r.checkWriteRules(t.Context(), root); !errors.As(err, &deferred) {
		t.Fatal("another run's receipt unlocked write")
	}
}

func TestPatchRejectsMixedRuleAndGovernedFile(t *testing.T) {
	root := initPromptWorkspaceRepo(t)
	r := newRun(runOptions{WorkingDir: root, AgentHomeDir: root, FilesystemScope: flowerTestFilesystemScope(t, root)})
	r.ruleScope = newActiveRuleScope(nil)
	patch := "*** Begin Patch\n*** Add File: AGENTS.md\n+rule\n*** Add File: nested/file\n+code\n*** End Patch"
	if _, err := r.toolApplyPatch(t.Context(), patch); err == nil || !strings.Contains(err.Error(), "separately") {
		t.Fatalf("mixed patch: %v", err)
	}
	for _, path := range []string{"AGENTS.md", "nested"} {
		if _, err := os.Stat(filepath.Join(root, path)); !os.IsNotExist(err) {
			t.Fatalf("unexpected effect: %s %v", path, err)
		}
	}
	if _, err := r.toolApplyPatch(t.Context(), "*** Begin Patch\n*** Add File: file\n+no rules\n*** End Patch"); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "shared.md"), []byte("old\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("shared.md", filepath.Join(root, "AGENTS.md")); err != nil {
		t.Fatal(err)
	}
	aliasPatch := "*** Begin Patch\n*** Update File: shared.md\n@@\n-old\n+new\n*** Delete File: file\n*** End Patch"
	if _, err := r.toolApplyPatch(t.Context(), aliasPatch); err == nil || !strings.Contains(err.Error(), "separately") {
		t.Fatalf("mixed patch through rule alias: %v", err)
	}
}

func TestRuleBatchBudgetAndFallback(t *testing.T) {
	state := newActiveRuleScope(nil)
	doc := ruleDocument{Source: "/repo/AGENTS.md", Status: "complete", Body: strings.Repeat("R", projectRuleBudget)}
	batch := []ruleDocument{doc, doc, {Source: "/other/AGENTS.md", Status: "complete", Body: "unrelated"}}
	state.budgetDelivery(batch)
	if batch[0].Body != doc.Body || batch[1].Body != "" || batch[2].Status != "read from line 1" {
		t.Fatal("per-decision shared budget failed")
	}
	state.issuedDelivery("issued", []byte("full source"), batch, nil)
	state.decidingRequest(nil)
	batch = []ruleDocument{doc}
	state.budgetDelivery(batch)
	if batch[0].Status != "read from line 1" {
		t.Fatal("undeliverable result retried without bound")
	}
	t.Setenv("REDEVEN_FLOWER_RULE_DELIVERY", "explicit")
	batch = []ruleDocument{doc}
	newActiveRuleScope(nil).budgetDelivery(batch)
	if batch[0].Body != "" || batch[0].Status != "read from line 1" {
		t.Fatal("operator fallback leaked automatic body")
	}
}
