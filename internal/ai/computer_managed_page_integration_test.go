//go:build darwin || linux

package ai

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/session"
)

// Read the browser itself, not the helper's filtered candidate inventory.
func rawManagedPages(t *testing.T, p *managedBrowserProfile) map[string]string {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), "GET", p.endpoint+"/json/list", nil)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var tabs []struct{ ID, Type, URL string }
	if err := json.NewDecoder(resp.Body).Decode(&tabs); err != nil || resp.StatusCode != 200 {
		t.Fatalf("raw inventory: %d %v", resp.StatusCode, err)
	}
	result := map[string]string{}
	for _, tab := range tabs {
		if tab.Type == "page" {
			result[tab.ID] = tab.URL
		}
	}
	return result
}

func TestManagedPageMixedRetention(t *testing.T) {
	if os.Getenv("REDEVEN_BROWSER_INTEGRATION") != "1" {
		t.Skip("requires catalog Chromium")
	}
	rt, _, store, _ := computerBindingFixture(t)
	node, err := exec.LookPath("node")
	if err != nil {
		t.Fatal(err)
	}
	helper, err := filepath.Abs("../envapp/ui_src/scripts/redevenComputerHost.mjs")
	if err != nil {
		t.Fatal(err)
	}
	rt.executors["browser-main"] = NewPlaywrightTargetExecutor(node, helper, t.TempDir())
	configureBrowserFixture(t, rt)
	ctx := t.Context()
	meta := &session.Meta{CanRead: true, CanWrite: true, CanExecute: true}
	if _, err := rt.ManageBrowserProfile(ctx, meta, "browser-main", "start"); err != nil {
		t.Fatal(err)
	}
	p := rt.managedProfiles["browser-main"]
	want := map[string]string{}
	for i := range 23 {
		address := "about:blank"
		if i >= 18 {
			address = fmt.Sprintf("data:text/plain,retained-%d", i)
		}
		req, err := http.NewRequestWithContext(ctx, "PUT", p.endpoint+"/json/new?"+url.QueryEscape(address), nil)
		if err != nil {
			t.Fatal(err)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		var tab struct{ ID string }
		err = json.NewDecoder(resp.Body).Decode(&tab)
		resp.Body.Close()
		if err != nil || tab.ID == "" {
			t.Fatalf("fixture page: %v", err)
		}
		want[tab.ID] = address
	}
	deadline := time.Now().Add(5 * time.Second)
	for got := rawManagedPages(t, p); len(want) != 23 || !maps.Equal(want, got); got = rawManagedPages(t, p) {
		if time.Now().After(deadline) {
			t.Fatalf("mixed fixture not established: want=%v got=%v", want, got)
		}
		time.Sleep(25 * time.Millisecond)
	}
	const thread = "thread-first"
	if err := store.SetComputerTarget(ctx, thread, "desktop-main"); err != nil {
		t.Fatal(err)
	}
	src, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			ID, Method string
			Params     struct {
				ID      string
				Tabs    []ComputerBrowserTab
				Request playwrightTargetRequest
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
			return
		}
		var result any = true
		switch req.Method {
		case "source.inventory":
			result = req.Params.Tabs
		case "source.admit":
			result = req.Params.ID
		case "source.ready", "source.remove":
		case "source.tool":
			request := req.Params.Request
			if _, err := rt.ResolveTarget(r.Context(), request.TargetID); err == nil {
				t.Error("unbound page was published")
			}
			result = map[string]any{"id": request.ID, "target_id": request.TargetID, "error": "TARGET_CONNECTION_REQUIRED", "result": map[string]any{"action_executed": false}}
		default:
			t.Error("unexpected source call", req.Method)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"id": req.ID, "result": result})
	})
	rt.browserHost = src
	seen := map[string]bool{}
	for i := range 100 {
		conn := ComputerBrowserConnection{ManagedProfileID: "browser-main", NewTab: true}
		candidate, err := rt.rememberComputerCandidate(thread, ComputerCandidate{Kind: "browser.managed", NewTab: true}, &conn)
		if err != nil {
			t.Fatal(err)
		}
		_, err = rt.SelectComputerCandidate(ctx, TargetToolCall{ThreadID: thread, ToolName: "computer_select_target", ToolCallID: fmt.Sprint(i)}, candidate.CandidateRef, ToolTargetPolicy{})
		var created *computerTabCreatedError
		if !errors.As(err, &created) || created.stage != "selection" || created.cleanup != "closed" {
			t.Fatalf("iteration %d: %+v %v", i, created, err)
		}
		id := strings.TrimPrefix(created.targetID, "managed-")
		if id == "" || seen[id] || want[id] != "" {
			t.Fatal("invalid created page identity")
		}
		seen[id] = true
		if got := rawManagedPages(t, p); !maps.Equal(got, want) {
			t.Fatalf("iteration %d lost retained identity or left a created page: %d pages", i, len(got))
		}
		if bound, err := store.GetComputerTarget(ctx, thread); err != nil || bound != "desktop-main" {
			t.Fatal("failed selection moved old binding", err)
		}
		if len(rt.executors) != 2 || len(rt.registry.Snapshot()) != 2 || len(rt.controls) != 0 {
			t.Fatal("failed selection accumulated runtime objects")
		}
	}
	now := time.Now()
	rt.releaseIdleManagedBrowsers(ctx, now)
	rt.releaseIdleManagedBrowsers(ctx, now.Add(24*time.Hour))
	if !browserGroupExists(p.browser.cmd.Process.Pid) || !maps.Equal(rawManagedPages(t, p), want) {
		t.Fatal("idle cleanup retired retained pages")
	}
	// Mutate a pending page without changing its URL. The document guard must
	// decline disposal; a duplicate disposition cannot change that decision.
	const op = "test-modified-document"
	reply, err := p.pageRequest(ctx, "new_tab", op)
	if err != nil || reply.Tab == nil {
		t.Fatal("create guarded page", err)
	}
	mutate := exec.CommandContext(ctx, node, "--input-type=module", "-e", `import {chromium} from 'playwright'; const browser = await chromium.connectOverCDP(process.argv[1],{noDefaults:true});
for(const page of browser.contexts()[0].pages()){ const s = await page.context().newCDPSession(page); if((await s.send('Target.getTargetInfo')).targetInfo.targetId === process.argv[2]) { await page.evaluate(()=>{document.body.textContent='retained changes'}); await s.detach(); break; } await s.detach(); } await browser.close();`, p.endpoint, reply.Tab.ID)
	mutate.Dir = filepath.Dir(filepath.Dir(helper))
	if out, err := mutate.CombinedOutput(); err != nil {
		t.Fatalf("fixture mutation: %s %v", out, err)
	}
	want[reply.Tab.ID] = "about:blank"
	for range 2 {
		receipt, err := p.pageRequest(ctx, "discard_page", op)
		if err != nil || receipt.Disposition != "retained" || !maps.Equal(rawManagedPages(t, p), want) {
			t.Fatal("modified blank lost", receipt, err)
		}
	}
	pid := p.browser.cmd.Process.Pid
	if _, err := rt.ManageBrowserProfile(ctx, meta, "browser-main", "stop"); err != nil || browserGroupExists(pid) {
		t.Fatal("explicit profile stop incomplete", err)
	}
	t.Log("100 distinct failed pages closed; all 18 blank and five nonblank identities survived every iteration; modified blank retained; explicit stop reaped group")
}
