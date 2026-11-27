//go:build darwin || linux

package ai

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

// Real model and real Chrome. Only post-creation source admission is faulted.
func TestManagedPageSolLifecycle(t *testing.T) {
	if os.Getenv("REDEVEN_MANAGED_PAGE_SOL") != "1" {
		t.Skip("requires configured Sol and catalog Chrome")
	}
	p, m, key := loadSolQualificationProfile(t)
	p.Models = []config.AIProviderModel{m}
	p.ModelSelection = nil
	model := p.ID + "/" + m.ModelName
	node, err := exec.LookPath("node")
	if err != nil {
		t.Fatal(err)
	}
	helper, err := filepath.Abs("../envapp/ui_src/scripts/redevenComputerHost.mjs")
	if err != nil {
		t.Fatal(err)
	}
	rt := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"browser-main": NewPlaywrightTargetExecutor(node, helper, t.TempDir())}, t.TempDir())
	configureBrowserFixture(t, rt)
	t.Cleanup(func() {
		if err := rt.Close(); err != nil {
			t.Error(err)
		}
	})
	src, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "controlled source admission failure", http.StatusServiceUnavailable)
	})
	rt.browserHost = src
	svc, e := NewService(Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", TargetResolver: rt, TargetToolExecutor: rt, Config: &config.AIConfig{CurrentModelID: model, Providers: []config.AIProvider{p}}, ResolveProviderAPIKey: func(id string) (string, bool, error) { return key, id == p.ID, nil }})
	if e != nil {
		t.Fatal(e)
	}
	defer svc.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()
	meta := testSendTurnMeta()
	th, e := svc.CreateThread(ctx, meta, "Browser cleanup qualification", model, config.AIPermissionFullAccess, t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	res, e := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: th.ThreadID, ClientRequestID: "select-once", Model: model, Input: RunInput{Text: "Discover managed browser targets and select the new background tab candidate exactly once. Do not open any URL. If selection fails, report its outcome without retrying."}, Options: RunOptions{NoUserInteraction: true, PermissionType: config.AIPermissionFullAccess, ToolAllowlist: []string{"computer_list_targets", "computer_select_target"}}})
	if e != nil {
		t.Fatal(e)
	}
	d := waitForDeepSeekAskUserDetail(t, ctx, svc, meta, th.ThreadID, func(d *FlowerThreadDetail) bool {
		return d.Current.TurnID.String() == res.TurnID && d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
	})
	created, selections := 0, 0
	for _, r := range qualificationCanonicalResults(t, ctx, svc, d) {
		if r.ToolName != "computer_select_target" {
			continue
		}
		selections++
		var out struct {
			Data struct {
				Completed []string `json:"completed_actions"`
				Selected  bool     `json:"selected"`
				Cleanup   string   `json:"cleanup_state"`
				Target    struct {
					ID string `json:"target_id"`
				} `json:"created_target"`
			}
		}
		if err := json.Unmarshal([]byte(strings.TrimPrefix(strings.TrimSpace(r.Content), "ERROR: ")), &out); err != nil {
			t.Fatal(err)
		}
		if len(out.Data.Completed) == 1 && out.Data.Completed[0] == "new_tab" && !out.Data.Selected && out.Data.Cleanup == "closed" && strings.HasPrefix(out.Data.Target.ID, "managed-") {
			created++
		}
		t.Logf("model=%s thread=%s select=%s created=%v cleanup=%s", m.ModelName, th.ThreadID, r.Status, out.Data.Completed, out.Data.Cleanup)
	}
	if created != 1 || selections != 1 {
		t.Fatalf("expected one confirmed unselected creation, got %d", created)
	}
	rt.connectMu.Lock()
	profile := rt.managedProfiles["browser-main"]
	rt.connectMu.Unlock()
	if profile == nil || profile.browser == nil {
		t.Fatal("no real Chrome owner")
	}
	pid := profile.browser.cmd.Process.Pid
	if got := rawManagedPages(t, profile); len(got) != 0 {
		t.Fatalf("raw Chrome inventory has %d pages", len(got))
	}
	answer := qualificationAssistantText(d.Current, true)
	if strings.TrimSpace(answer) == "" {
		t.Fatal("no final user-visible answer")
	}
	t.Logf("final answer: %s", answer)
	tabs, e := profile.call(ctx, "inventory")
	if e != nil {
		t.Fatal(e)
	}
	if len(tabs) != 0 {
		t.Errorf("failed selection retained %d pages", len(tabs))
	}
	now := time.Now()
	if os.Getenv("REDEVEN_MANAGED_PAGE_REAL_IDLE") == "1" {
		select {
		case <-profile.done:
		case <-time.After(managedBrowserIdleTimeout + 3*time.Minute):
			t.Fatal("maintenance did not release helper")
		}
		if !waitBrowserGroup(pid, 5*time.Second) || time.Since(now) < managedBrowserIdleTimeout-time.Minute {
			t.Fatal("unexpected wall-clock idle lifecycle")
		}
		t.Logf("maintenance elapsed: %s", time.Since(now).Round(time.Second))
	} else {
		rt.releaseIdleManagedBrowsers(ctx, now)
		rt.releaseIdleManagedBrowsers(ctx, now.Add(managedBrowserIdleTimeout+time.Second))
	}
	if browserGroupExists(pid) {
		t.Errorf("owned Chrome group %d survived idle release", pid)
	} else {
		t.Logf("idle release confirmed for Chrome group %d", pid)
	}
	select {
	case <-profile.done:
	default:
		t.Error("managed helper survived idle release")
	}
	endpoint, err := url.Parse(profile.endpoint)
	if err != nil {
		t.Fatal(err)
	}
	if conn, err := net.DialTimeout("tcp", endpoint.Host, time.Second); err == nil {
		conn.Close()
		t.Error("owned CDP port still listening")
	}
}
