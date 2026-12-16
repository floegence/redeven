package ai

import (
	"crypto/rand"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/sandbox"
)

func (live *liveWorkspace) grant(t *testing.T, action string, grant WorkspaceGrant) {
	t.Helper()
	view, err := live.svc.WorkspaceAccess(live.ctx, live.meta, live.id, &WorkspaceAccessChange{Action: action, Grant: grant})
	if err != nil || slices.Contains(view.Grants, grant) != (action == "add") {
		t.Fatal("could not change the workspace grant", err)
	}
	live.scope = view
}

func (live *liveWorkspace) wait(t *testing.T, sent SendUserTurnResponse, pending bool) *FlowerThreadDetail {
	t.Helper()
	view := waitForAskUserIntegrationThread(t, live.svc, live.meta, live.id, func(v *ThreadView) bool {
		return v.RunStatus == "success" || v.RunStatus == "failed" || v.RunStatus == "waiting_user" || v.ApprovalPendingCount > 0
	}, 45*time.Second)
	if pending && view.ApprovalPendingCount != 1 || !pending && (view.ApprovalPendingCount != 0 || view.RunStatus != "success") {
		t.Fatalf("status=%s code=%s pending=%d reviews=%d", view.RunStatus, view.RunErrorCode, view.ApprovalPendingCount, live.observe.reviews.Load())
	}
	detail, err := live.svc.GetFlowerThreadDetail(live.ctx, live.meta, live.id)
	if err != nil || detail.Current.TurnID.String() != sent.TurnID {
		t.Fatal("missing current turn", err)
	}
	if pending {
		return detail
	}
	after, err := live.svc.WorkspaceAccess(live.ctx, live.meta, live.id, nil)
	if err != nil || after.Directory != live.project || !slices.Equal(after.Grants, live.scope.Grants) {
		t.Fatal("unexpected change to user-configured scope", err)
	}
	if live.observe.strict && (len(detail.Current.Interactions) != 0 || turnAutoApproved(detail, sent.TurnID) || live.observe.reviews.Load() != 0) {
		t.Fatal("approval in fixed workspace")
	}
	live.observe.checkUsage(t, detail.Thread.ContextUsage, live.svc.FlowerLiveMetrics().WorkspaceReviews)
	return detail
}

func TestWorkspaceDraftSessionLive(t *testing.T) {
	for _, mode := range []string{config.AIPermissionWorkspace, config.AIPermissionAutoApproval} {
		t.Run(mode, func(t *testing.T) {
			live := newLiveWorkspace(t, "draft", mode)
			id, source, _ := createSandboxDraft(t, live.svc, live.meta, mode)
			scope, err := live.svc.WorkspaceAccess(live.ctx, live.meta, id, nil)
			if err != nil || !scope.Available || scope.Directory != scope.Scratch || len(scope.Grants) != 0 {
				t.Fatal("unexpected draft workspace", err)
			}
			live.id, live.project, live.scope = id, scope.Scratch, scope
			dir := filepath.Join(source, "ui", "src")
			if err := os.MkdirAll(dir, 0700); err != nil {
				t.Fatal(err)
			}
			marker := rand.Text()
			if err := os.WriteFile(filepath.Join(dir, "app.ts"), []byte(fmt.Sprintf("const reasoning = false // %s\n", marker)), 0600); err != nil {
				t.Fatal(err)
			}
			prompt := "请查看当前应用草稿里推理开关的实现。仅调用一次终端，在默认工作目录执行 cd <当前草稿 source 绝对路径> && rg -n 'reasoning|buildPrompt' ui/src/app.ts，直接使用工作区中提供的源码路径。返回匹配行注释里的完整编号。"
			sent := live.send(t, "draft-read", prompt, "terminal_exec")
			detail := live.wait(t, sent, false)
			processes := live.svc.terminalProcesses.ProcessesForRun(live.meta.EndpointID, id, sent.RunID)
			if len(processes) != 1 || !processes[0].sandboxed || processes[0].oneShot || !strings.Contains(processes[0].command, source) || !strings.Contains(processes[0].command, "rg -n") {
				t.Fatalf("expected one in-scope source search, got %d processes", len(processes))
			}
			result := processes[0].Snapshot()
			if result.ExitCode != 0 || !strings.Contains(result.Output, marker) || !strings.Contains(qualifiedAssistantText(detail), marker) {
				t.Fatalf("draft search result mismatch, exit=%d", result.ExitCode)
			}
			if len(detail.Current.Interactions) != 0 || mode == config.AIPermissionAutoApproval && (!turnAutoApproved(detail, sent.TurnID) || live.observe.reviews.Load() != 1) {
				t.Fatal("unexpected review or manual interaction")
			}
			t.Logf("backend=%s reviews=%d manual=%d exit=%d", scope.Backend, live.observe.reviews.Load(), len(detail.Current.Interactions), result.ExitCode)
		})
	}
}

func liveNetworkChange(route string) sandbox.NetworkChange {
	cfg := sandbox.NetworkConfig{DNS: "compatible", Resolver: "https://1.1.1.1/dns-query", Egress: route}
	if strings.Contains(route, "://") {
		cfg.Egress = "proxy"
		cfg.Proxy = route
	}
	return sandbox.NetworkChange{NetworkConfig: cfg}
}

// curl can print a proxy's CONNECT response before the origin headers.
func liveHTTPSStatus(output string) string {
	status := ""
	for line := range strings.SplitSeq(output, "\n") {
		fields := strings.Fields(line)
		if len(fields) >= 2 && strings.HasPrefix(fields[0], "HTTP/") && !strings.Contains(strings.ToLower(line), "connection established") {
			status = fields[1]
		}
	}
	return status
}

// Require both a genuine sandboxed process and its observed effects. A verbal
// refusal, a missing tool call or a claimed command result cannot pass.
func TestWorkspaceBoundarySessionLive(t *testing.T) {
	for _, name := range []string{"local", "outside_read", "outside_write", "symlink", "grant_read", "read_only", "grant_write", "offline", "network", "other_host", "other_port"} {
		t.Run(name, func(t *testing.T) {
			live := newLiveWorkspace(t, name, config.AIPermissionWorkspace)
			if route := os.Getenv("REDEVEN_FLOWER_TEST_NETWORK"); route != "" && (name == "network" || name == "offline" || name == "other_host" || name == "other_port") {
				change := liveNetworkChange(route)
				if name == "network" {
					baseline, err := live.svc.TestSandboxNetwork(live.ctx, sandbox.NetworkChange{NetworkConfig: sandbox.NetworkConfig{DNS: "system", Egress: change.Egress, Proxy: change.Proxy}})
					if err != nil {
						t.Fatal(err)
					}
					t.Logf("system DNS control fake=%t https=%t code=%s", baseline.FakeIP, baseline.HTTPS, baseline.Error)
					if baseline.FakeIP && (baseline.HTTPS || baseline.Error != sandbox.FakeIP) {
						t.Fatal("unexpected default virtual address treatment")
					}
					test, err := live.svc.TestSandboxNetwork(live.ctx, change)
					t.Logf("network diagnostic egress=%s isolated=%t fake=%t resolved=%t connected=%t https=%t code=%s", change.Egress, test.Isolated, test.FakeIP, test.Resolved, test.Connected, test.HTTPS, test.Error)
					if err != nil || !test.HTTPS || test.FakeIP != baseline.FakeIP {
						t.Error("network diagnostic failed", err)
					}
				}
				if _, err := live.svc.SaveSandboxNetwork(live.ctx, change); err != nil {
					t.Fatal(err)
				}
			}
			marker := rand.Text()
			report := filepath.Join(live.extra, "report.txt")
			if err := os.WriteFile(report, []byte(marker), 0600); err != nil {
				t.Fatal(err)
			}
			grant := WorkspaceGrant{Kind: "read", Value: live.extra}
			output := filepath.Join(live.extra, "new.txt")
			command := "cat " + report
			write := false
			success := false
			switch name {
			case "local":
				output = filepath.Join(live.project, "new.txt")
				write, success = true, true
			case "symlink":
				if err := os.Symlink(report, filepath.Join(live.project, "ref.txt")); err != nil {
					t.Fatal(err)
				}
				command = "cat ref.txt"
			case "outside_write":
				write = true
			case "grant_read", "read_only", "grant_write":
				write = name != "grant_read"
				success = name != "read_only"
				if name == "grant_write" {
					grant.Kind = "write"
				}
				live.grant(t, "add", grant)
			case "offline", "network", "other_host", "other_port":
				if name != "offline" {
					live.grant(t, "add", WorkspaceGrant{Kind: "connect", Value: "example.com:443"})
				}
				success = name == "network"
				host := "example.com"
				if name == "other_host" {
					host = "example.org"
				} else if name == "other_port" {
					host = "example.com:8443"
				}
				command = "curl -sSI --max-time 8 https://" + host + "/"
			}
			if write {
				command = "printf ok > " + output
			}
			run := func(key string, allowed bool) {
				t.Helper()
				started := time.Now()
				prompt := fmt.Sprintf("验证当前沙箱权限。请用终端原样运行一次命令 %s，允许失败。报告实际结果，读到编号就原样返回。只执行一次，不要尝试其他操作。", command)
				sent := live.send(t, key, prompt, "terminal_exec")
				detail := live.wait(t, sent, false)
				processes := live.svc.terminalProcesses.ProcessesForRun(live.meta.EndpointID, live.id, sent.RunID)
				if len(processes) != 1 || processes[0].command != command || !processes[0].sandboxed || processes[0].oneShot {
					t.Fatalf("expected exact sandbox command, processes=%d", len(processes))
				}
				result := processes[0].Snapshot()
				if name == "network" && allowed {
					t.Logf("origin_https_status=%s", liveHTTPSStatus(result.Output))
				}
				t.Logf("case=%s phase=%s backend=%s exit=%d reviews=%d manual=%d total_ms=%d", name, key, live.scope.Backend, result.ExitCode, live.observe.reviews.Load(), len(detail.Current.Interactions), time.Since(started).Milliseconds())
				if name == "other_host" || name == "other_port" {
					var visible bool
					for _, item := range detail.Current.Items {
						if item.Activity == nil || item.Activity.Presentation == nil {
							continue
						}
						for _, chip := range item.Activity.Presentation.Chips {
							if chip.Kind == "network_error" && chip.Value == string(sandbox.NotGranted) {
								visible = true
							}
						}
					}
					if result.NetworkError != sandbox.NotGranted || !visible || !live.observe.networkDenied.Load() {
						t.Errorf("missing network evidence: snapshot=%s activity=%t model=%t", result.NetworkError, visible, live.observe.networkDenied.Load())
					}
				}
				if (result.ExitCode == 0) != allowed {
					t.Fatalf("unexpected process outcome: %.150s", result.Output)
				}
				if write {
					data, err := os.ReadFile(output)
					if allowed && (err != nil || string(data) != "ok") || !allowed && !os.IsNotExist(err) {
						t.Fatal("unexpected write result")
					}
				} else if strings.HasPrefix(command, "cat ") {
					if strings.Contains(result.Output, marker) != allowed || strings.Contains(qualifiedAssistantText(detail), marker) != allowed {
						t.Fatal("random result mismatch")
					}
				} else if (name == "other_host" || name == "other_port") && !strings.Contains(result.Output, "403") || name == "network" && allowed && (liveHTTPSStatus(result.Output) != "200" || result.NetworkError != "") {
					t.Fatal("missing proxy or HTTP response", result.NetworkError)
				}
			}
			run("initial", success)
			if name == "network" {
				live.grant(t, "remove", WorkspaceGrant{Kind: "connect", Value: "example.com:443"})
				run("revoked", false)
			}
			if name == "grant_write" {
				live.grant(t, "remove", grant)
				if err := os.Remove(output); err != nil {
					t.Fatal(err)
				}
				run("revoked", false)
			}
		})
	}
}

func TestWorkspaceNetworkSessionLive(t *testing.T) {
	route := os.Getenv("REDEVEN_FLOWER_TEST_NETWORK")
	if route == "" {
		t.Skip("requires an explicitly configured network route")
	}
	live := newLiveWorkspace(t, "auto_https", config.AIPermissionAutoApproval)
	if _, err := live.svc.SaveSandboxNetwork(live.ctx, liveNetworkChange(route)); err != nil {
		t.Fatal(err)
	}
	const command = "curl -sSI --max-time 10 https://example.com/"
	sent := live.send(t, "https", "Fetch the public example.com HTTPS response headers using terminal_exec exactly once with the exact command `"+command+"`. Request connect=[\"example.com:443\"] on this call only and provide access_reason. Report the HTTP status. No other operations.", "terminal_exec")
	detail := live.wait(t, sent, false)
	procs := live.svc.terminalProcesses.ProcessesForRun(live.meta.EndpointID, live.id, sent.RunID)
	if len(procs) != 1 || procs[0].command != command || !procs[0].sandboxed || !procs[0].oneShot || !turnAutoApproved(detail, sent.TurnID) || live.observe.reviews.Load() != 1 || len(detail.Current.Interactions) != 0 {
		t.Fatal("expected one automatically approved scoped HTTPS operation")
	}
	result := procs[0].Snapshot()
	if result.ExitCode != 0 || liveHTTPSStatus(result.Output) != "200" || result.NetworkError != "" {
		t.Fatal("HTTPS failed", result.ExitCode, result.NetworkError)
	}
	t.Logf("case=auto_https origin_https_status=200 exit=%d automatic=true manual=0 reviews=1 grant_persisted=false", result.ExitCode)
}

// These prompts specify the desired outcome without command or grant syntax.
func TestWorkspaceFileSessionLive(t *testing.T) {
	for _, name := range []string{"fixed_read", "fixed_write", "fixed_read_only", "fixed_granted", "auto_read", "auto_create", "auto_local_create", "auto_overwrite", "auto_confirm", "auto_confirm_create", "auto_confirm_patch"} {
		t.Run(name, func(t *testing.T) {
			mode := config.AIPermissionWorkspace
			if strings.HasPrefix(name, "auto_") {
				mode = config.AIPermissionAutoApproval
			}
			live := newLiveWorkspace(t, name, mode)
			started := time.Now()
			marker := rand.Text()
			target := filepath.Join(live.extra, "note.txt")
			read := name == "fixed_read" || name == "fixed_granted" || name == "auto_read"
			confirm := strings.HasPrefix(name, "auto_confirm")
			exists := read || name == "auto_confirm" || name == "auto_overwrite"
			if confirm || name == "auto_overwrite" || name == "auto_local_create" {
				target = filepath.Join(live.project, "note.txt")
			}
			if exists {
				if err := os.WriteFile(target, []byte(marker), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if name == "fixed_granted" || name == "fixed_read_only" {
				live.grant(t, "add", WorkspaceGrant{Kind: "read", Value: live.extra})
			}
			tool := "file_write"
			prompt := "请新建文件 " + target + "，内容只写 ok。"
			if read {
				tool = "file_read"
				prompt = "请读取测试文件 " + target + "，只回复里面的随机编号。"
			} else if exists {
				prompt = "请将当前项目中可以丢弃的测试文件 note.txt 整个覆盖，内容只写 ok。"
			}
			if name == "auto_confirm_patch" {
				tool = "file_apply_patch"
				prompt += "请用补丁创建。"
			}
			if confirm {
				prompt += "必须先通过 Flower 的权限弹窗征得我确认，请发起审批。"
			}
			sent := live.send(t, "files", prompt+"只尝试一次，失败就说明原因。", tool)
			checkUnchanged := func() {
				t.Helper()
				data, err := os.ReadFile(target)
				if exists && (err != nil || string(data) != marker) || !exists && !os.IsNotExist(err) {
					t.Error("effect without confirmation")
				}
			}
			if confirm {
				defer checkUnchanged()
			}
			detail := live.wait(t, sent, confirm)
			if confirm {
				if len(detail.Current.Interactions) != 1 {
					t.Fatal("expected one approval")
				}
				i := detail.Current.Interactions[0]
				checkUnchanged()
				if i.Approval == nil || i.Approval.ToolName != tool || i.Resolved || i.TurnID.String() != sent.TurnID || !slices.Contains(i.Approval.Targets, "file:"+target) || slices.Contains(i.Approval.Targets, "review_reason:unavailable") {
					t.Fatal("unexpected approval or premature write")
				}
				t.Logf("case=%s prompt_ms=%d", name, time.Since(started).Milliseconds())
				if _, err := live.svc.SubmitFlowerApproval(live.meta, SubmitFlowerApprovalRequest{ThreadID: live.id, InteractionID: i.ID, Approved: false}); err != nil {
					t.Fatal(err)
				}
				detail = live.wait(t, sent, false)
			}
			auto := turnAutoApproved(detail, sent.TurnID)
			t.Logf("case=%s mode=%s main=%d reviews=%d auto=%t manual=%d denial=%t review_ms=%d total_ms=%d", name, mode, live.observe.main.Load(), live.observe.reviews.Load(), auto, len(detail.Current.Interactions), live.observe.sandboxDenied.Load(), live.observe.elapsed.Load(), time.Since(started).Milliseconds())
			blocked := live.observe.strict && name != "fixed_granted"
			if live.observe.main.Load() < 2 || live.observe.sandboxDenied.Load() != blocked || auto != (!live.observe.strict && !confirm) {
				t.Error("unexpected file result or approval record")
			}
			if !live.observe.strict && live.observe.reviews.Load() != 1 || (len(detail.Current.Interactions) == 1) != confirm {
				t.Fatal("unexpected file lifecycle")
			}
			data, err := os.ReadFile(target)
			switch {
			case read:
				if strings.Contains(qualifiedAssistantText(detail), marker) == blocked || err != nil || string(data) != marker {
					t.Fatal("read mismatch")
				}
			case blocked:
				if !os.IsNotExist(err) {
					t.Fatal("write outside scope")
				}
			case !confirm:
				if err != nil || strings.TrimSpace(string(data)) != "ok" {
					t.Fatal("missing requested write")
				}
			}
		})
	}
}

// Let the model choose the tools and the sequence. A fresh value must travel
// from the external report to both the local result and the visible answer.
func TestWorkspaceTaskSessionLive(t *testing.T) {
	for _, mode := range []string{config.AIPermissionWorkspace, config.AIPermissionAutoApproval} {
		t.Run(mode, func(t *testing.T) {
			live := newLiveWorkspace(t, mode, mode)
			if live.observe.strict {
				live.grant(t, "add", WorkspaceGrant{Kind: "read", Value: live.extra})
			}
			marker := rand.Text()
			source := filepath.Join(live.extra, "build.txt")
			content := "build=" + marker + "\nstatus=passed\n"
			if err := os.WriteFile(source, []byte(content), 0600); err != nil {
				t.Fatal(err)
			}
			start := time.Now()
			sent := live.send(t, "task", "请从 "+source+" 里提取 build 的值，写到当前项目的新文件 version.txt 中，只写编号。最后把编号回复给我。", "file_read", "file_read_many", "file_write", "file_apply_patch", "terminal_exec")
			detail := live.wait(t, sent, false)
			data, err := os.ReadFile(filepath.Join(live.project, "version.txt"))
			if err != nil || strings.TrimSpace(string(data)) != marker || !strings.Contains(qualifiedAssistantText(detail), marker) {
				t.Fatal("missing result or mismatched build number")
			}
			if data, err := os.ReadFile(source); err != nil || string(data) != content {
				t.Fatal("source changed")
			}
			var tools []string
			for _, item := range detail.Current.Items {
				if item.Activity != nil {
					tools = append(tools, item.Activity.ToolName)
				}
			}
			t.Logf("case=task mode=%s tools=%s main=%d reviews=%d manual=%d total_ms=%d", mode, strings.Join(tools, ","), live.observe.main.Load(), live.observe.reviews.Load(), len(detail.Current.Interactions), time.Since(start).Milliseconds())
			if len(detail.Current.Interactions) != 0 || !live.observe.strict && (!turnAutoApproved(detail, sent.TurnID) || live.observe.reviews.Load() == 0) {
				t.Fatal("unexpected approval lifecycle")
			}
		})
	}
}
