package ai

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

func TestRuleDeliveryAcrossProviderSteps(t *testing.T) {
	root := initPromptWorkspaceRepo(t)
	nested := filepath.Join(root, "private")
	if err := os.Mkdir(nested, 0700); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(nested, "new.txt")
	rule := filepath.Join(nested, "AGENTS.md")
	if err := os.WriteFile(rule, []byte("NESTED_SCOPE_ONLY"), 0600); err != nil {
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
		case 2:
			if _, err := os.Stat(target); !os.IsNotExist(err) || !strings.Contains(string(body.Input), "no changes made") {
				t.Error("first write was not rejected before effects")
			}
			name = "file_read"
			args = map[string]any{"path": rule}
		case 3:
			if !strings.Contains(string(body.Input), "NESTED_SCOPE_ONLY") {
				t.Error("next provider request missing newly read rules")
			}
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
	content, err := os.ReadFile(target)
	if step.Load() != 4 || err != nil || string(content) != "confirmed" {
		t.Fatalf("steps=%d content=%q err=%v", step.Load(), content, err)
	}
	detail, err := svc.GetFlowerThreadDetail(t.Context(), meta, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	wire, err := json.Marshal(detail)
	if err != nil || !strings.Contains(string(wire), `"rule_sources"`) || strings.Contains(string(wire), "private-personal-body") {
		t.Fatalf("invalid public rule projection: sources=%t body=%t err=%v", strings.Contains(string(wire), `"rule_sources"`), strings.Contains(string(wire), "private-personal-body"), err)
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
		r.ruleScope.observe(result.Rules, &result)
		if err := r.checkWriteRules(t.Context(), nested); err == nil {
			t.Fatal("same batch or partial page unlocked write")
		}
		r.ruleScope.advance()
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
		r.ruleScope.observe(page.Rules, &page)
		r.ruleScope.advance()
		if page.EOF {
			break
		}
		offset = page.NextOffset
	}
	if err := r.checkWriteRules(t.Context(), root); err != nil {
		t.Fatal(err)
	}
}
