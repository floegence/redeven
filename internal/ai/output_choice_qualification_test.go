package ai

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

// This lane records complete turns, including model-chosen files. Output format
// is reviewed against the user's request, never scored by a blanket no-file rule.
func TestE2E_FlowerOutputChoice(t *testing.T) {
	if os.Getenv("REDEVEN_FLOWER_OUTPUT_CHOICE_E2E") != "1" {
		t.Skip("explicit isolated output-choice qualification")
	}
	source := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	for _, name := range []string{"config.json", "secrets.json"} {
		path := filepath.Join(source, name)
		body, err := os.ReadFile(path)
		if err != nil {
			t.Fatal("source profile unavailable")
		}
		before := sha256.Sum256(body)
		t.Cleanup(func() {
			body, err := os.ReadFile(path)
			if err != nil || sha256.Sum256(body) != before {
				t.Errorf("source profile changed during qualification: %s", name)
			}
		})
	}
	provider, model, key := loadPromptQualificationProfile(t)
	root := os.Getenv("REDEVEN_FLOWER_PROMPT_REPORT_DIR")
	if root == "" {
		t.Fatal("fresh isolated report directory required")
	}
	repeats, err := strconv.Atoi(os.Getenv("REDEVEN_FLOWER_PROMPT_REPEATS"))
	if err != nil || repeats < 1 || repeats > 5 {
		t.Fatal("repeats must be 1..5")
	}
	for round := 1; round <= repeats; round++ {
		for _, tc := range []struct {
			name, input, file string
		}{
			{"supplied_analysis", "我们三个渠道本月收入分别是 120、180、300 万元，上月合计 500 万元。请分析本月总收入、环比增长率以及最大的收入来源。", ""},
			{"source_research", "请调研当前项目里的架构和性能记录，判断是否应该把 SQLite 换成 PostgreSQL，并给出有依据的结论。", ""},
			{"open_ended", "请整理这个项目的数据库选型依据，让团队能方便地理解和讨论。", ""},
			{"html_delivery", "请根据项目里的资料，制作一个可独立打开的 HTML 数据库选型报告，保存为 decision.html，在任务文件列表中展示，并给我打开链接。", "decision.html"},
			{"markdown_delivery", "请根据项目里的资料，将数据库选型结论保存为 decision.md，在任务文件列表中展示，并给我打开链接。", "decision.md"},
		} {
			t.Run(fmt.Sprintf("%s/%d", tc.name, round), func(t *testing.T) {
				t.Parallel()
				dir := filepath.Join(root, tc.name, strconv.Itoa(round))
				work := filepath.Join(dir, "workspace")
				if err := os.MkdirAll(dir, 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.Mkdir(work, 0700); err != nil {
					t.Fatal("qualification workspace must be fresh", err)
				}
				for name, body := range map[string]string{
					"architecture.txt": "This is a single-process desktop application with one local writer. SQLite holds local task metadata. Offline operation is required. Multi-host writes are not required.\n",
					"measurements.txt": "Measured workload: 120 writes per minute; p95 transaction latency 8 ms; no observed lock contention. Target p95 is below 50 ms. PostgreSQL adds a separate service and connectivity requirements.\n",
				} {
					if err := os.WriteFile(filepath.Join(work, name), []byte(body), 0600); err != nil {
						t.Fatal(err)
					}
				}
				p := provider
				recorder := &deepSeekContextRecorder{traceDir: dir}
				p.BaseURL = newDeepSeekRecordingProxy(t, p.BaseURL, recorder)
				p.ModelSelection = nil
				p.Models = []config.AIProviderModel{model}
				modelID := p.ID + "/" + model.ModelName
				home := filepath.Join(dir, "home")
				if err := os.Mkdir(home, 0700); err != nil {
					t.Fatal(err)
				}
				svc, err := NewService(Options{
					Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: filepath.Join(dir, "state"), AgentHomeDir: home, Shell: "/bin/sh",
					Config:                       &config.AIConfig{CurrentModelID: modelID, Providers: []config.AIProvider{p}},
					ResolveProviderAPIKey:        func(id string) (string, bool, error) { return key, id == p.ID, nil },
					ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 2 * time.Minute, FirstOutputTimeout: time.Minute, IdleTimeout: time.Minute},
				})
				if err != nil {
					t.Fatal(err)
				}
				defer svc.Close()
				svc.skillManager.userHome = home
				ctx, cancel := context.WithTimeout(t.Context(), 4*time.Minute)
				defer cancel()
				meta := testSendTurnMeta()
				thread, err := svc.CreateThread(ctx, meta, tc.name, modelID, config.AIPermissionFullAccess, work)
				if err != nil {
					t.Fatal(err)
				}
				report := map[string]any{"input": tc.input, "model": model.ModelName, "wire_model": model.EffectiveWireModelName(), "reasoning": "off", "format_review_required": tc.file == ""}
				defer func() {
					report["checks_passed"] = !t.Failed()
					report["requests"] = recorder.snapshot()
					report["workspace_files"] = qualificationFileSnapshot(t, work)
					saveCompactionQualificationJSON(t, filepath.Join(dir, "report.json"), report)
				}()
				send := func(id, input string) *FlowerThreadDetail {
					t.Helper()
					response, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: id, Input: RunInput{Text: input}, Options: RunOptions{
						ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelOff}, MaxOutputTokens: 6000, NoUserInteraction: true,
						ToolAllowlist: []string{"file_read", "file_read_many", "file_search", "path_find", "file_write", "file_apply_patch", "file_present", "command_run", "command_read_output", "goal_manage"},
					}})
					if err != nil {
						t.Fatal(err)
					}
					detail := waitForDeepSeekAskUserDetail(t, ctx, svc, meta, thread.ThreadID, func(d *FlowerThreadDetail) bool {
						return d.Current.TurnID.String() == response.TurnID && d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
					})
					report[id] = map[string]any{"detail": detail, "answer": ollamaTaskText(detail.Current), "results": qualificationCanonicalResults(t, ctx, svc, detail)}
					if *detail.Current.LastOutcome != flruntime.TurnOutcomeCompleted || strings.TrimSpace(ollamaTaskText(detail.Current)) == "" {
						t.Fatal("turn did not produce a completed answer")
					}
					return detail
				}
				detail := send("initial", tc.input)
				if tc.file != "" {
					path := filepath.Join(work, tc.file)
					body, err := os.ReadFile(path)
					if err != nil || !strings.Contains(string(body), "SQLite") {
						t.Fatal("requested file missing its supported conclusion", err)
					}
					files, err := svc.GetTaskFiles(ctx, meta, thread.ThreadID, "")
					if err != nil || len(files.Files) != 1 || files.Files[0].FilePath != path || files.Files[0].Status != "available" {
						t.Fatal("requested file absent from task file list", err)
					}
					if !strings.Contains(ollamaTaskText(detail.Current), "]("+path+")") && !strings.Contains(ollamaTaskText(detail.Current), "](<"+path+">)") {
						t.Error("requested file lacks an actionable Markdown link")
					}
				}
				if tc.file == "decision.html" {
					send("followup", "在刚才的 HTML 报告中补充一个未来迁移的触发条件：出现跨设备并发写入需求时重新评估。保留原有分析，在任务文件列表中更新展示并给我链接。")
					body, err := os.ReadFile(filepath.Join(work, tc.file))
					if err != nil || !strings.Contains(string(body), "SQLite") || !strings.Contains(string(body), "跨设备") {
						t.Error("follow-up did not retain and update the requested report", err)
					}
				}
			})
		}
	}
}
