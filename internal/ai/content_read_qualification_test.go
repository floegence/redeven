package ai

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/settings"
)

func loadSolQualificationProfile(t *testing.T) (config.AIProvider, config.AIProviderModel, string) {
	t.Helper()
	root := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	isolated := t.TempDir()
	for _, file := range []string{"config.json", "secrets.json"} {
		b, e := os.ReadFile(filepath.Join(root, file))
		if e != nil {
			t.Fatal("profile unavailable")
		}
		if e = os.WriteFile(filepath.Join(isolated, file), b, 0600); e != nil {
			t.Fatal(e)
		}
	}
	raw, e := os.ReadFile(filepath.Join(isolated, "config.json"))
	if e != nil {
		t.Fatal(e)
	}
	var src struct {
		AI config.AIConfig `json:"ai"`
	}
	if json.Unmarshal(raw, &src) != nil {
		t.Fatal("invalid profile")
	}
	var p config.AIProvider
	for _, v := range src.AI.Providers {
		if v.Name == "magpie" {
			p = v
			break
		}
	}
	if p.ID == "" {
		t.Fatal("magpie profile missing")
	}
	key, found, e := settings.NewSecretsStore(filepath.Join(isolated, "secrets.json")).GetAIProviderAPIKey(p.ID)
	if e != nil || !found {
		t.Fatal("model credential unavailable")
	}
	catalog, e := discoverModelCatalog(t.Context(), ModelCatalogRequest{Type: p.Type, BaseURL: p.BaseURL, APIKey: key}, &http.Client{Timeout: 30 * time.Second})
	if e != nil {
		t.Fatal("model discovery", safePromptQualificationError(e))
	}
	var model config.AIProviderModel
	for _, m := range p.WithDiscoveredModels(catalog).EffectiveModels() {
		if m.ModelName == "group%2Fmag-gpt-6.2-sol" {
			model = m
			break
		}
	}
	if model.ModelName == "" {
		t.Fatal("configured Sol model not found")
	}
	return p, model, key
}

func TestLiveContentRead(t *testing.T) {
	if os.Getenv("REDEVEN_CONTENT_READ_LIVE") != "1" {
		t.Skip("requires configured mag/GPT-6.2 Sol")
	}
	p, model, key := loadSolQualificationProfile(t)
	p.ModelSelection = nil
	p.Models = []config.AIProviderModel{model}
	id := p.ID + "/" + model.ModelName
	svc, e := NewService(Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: id, Providers: []config.AIProvider{p}}, ResolveProviderAPIKey: func(s string) (string, bool, error) { return key, s == p.ID, nil }})
	if e != nil {
		t.Fatal(e)
	}
	defer svc.Close()
	for _, tc := range []struct {
		name, ask string
		middle    bool
	}{{"preview", "What is the FINAL_ID?", false}, {"omitted", "What is the CHECKPOINT_ID in the middle?", true}} {
		t.Run(tc.name, func(t *testing.T) {
			work := t.TempDir()
			var nonce [16]byte
			if _, e := rand.Read(nonce[:]); e != nil {
				t.Fatal(e)
			}
			mid, tail := hex.EncodeToString(nonce[:8]), hex.EncodeToString(nonce[8:])
			padding := strings.Repeat("fixture line 123\n", 700)
			log := padding + "CHECKPOINT_ID=" + mid + "\n" + padding + "FINAL_ID=" + tail + "\n"
			if e := os.WriteFile(filepath.Join(work, "fixture.log"), []byte(log), 0600); e != nil {
				t.Fatal(e)
			}
			ctx, cancel := context.WithTimeout(t.Context(), 4*time.Minute)
			defer cancel()
			meta := testSendTurnMeta()
			th, e := svc.CreateThread(ctx, meta, "Content read qualification", id, config.AIPermissionFullAccess, work)
			if e != nil {
				t.Fatal(e)
			}
			resp, e := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: th.ThreadID, ClientRequestID: tc.name, Input: RunInput{Text: "Run `cat fixture.log` exactly once. Use its saved output for any further reading, without running another command. " + tc.ask + " Answer only with the value."}, Options: RunOptions{NoUserInteraction: true, ToolAllowlist: []string{"terminal_exec", "content_read", "tool_output_search"}}})
			if e != nil {
				t.Fatal(e)
			}
			d := waitForDeepSeekAskUserDetail(t, ctx, svc, meta, th.ThreadID, func(d *FlowerThreadDetail) bool {
				return d.Current.TurnID.String() == resp.TurnID && d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
			})
			counts := map[string]int{}
			seen := map[string]bool{}
			for _, r := range qualificationCanonicalResults(t, ctx, svc, d) {
				counts[r.ToolName]++
				if r.Status != "success" {
					var failure struct {
						Error struct{ Code, Message string }
					}
					_ = json.Unmarshal([]byte(r.Content), &failure)
					t.Errorf("%s status=%s code=%s message=%q", r.ToolName, r.Status, failure.Error.Code, safePromptQualificationError(fmt.Errorf("%s", failure.Error.Message)))
				}
				if r.ToolName == "terminal_exec" {
					var env struct {
						Data struct {
							Output  string `json:"output"`
							Omitted bool   `json:"preview_omitted"`
						} `json:"data"`
					}
					if json.Unmarshal([]byte(r.Content), &env) != nil || !env.Data.Omitted || strings.Contains(env.Data.Output, mid) || !strings.Contains(env.Data.Output, tail) {
						t.Error("fixture did not reach model as a genuine head/tail preview")
					}
				}
				if r.ToolName == "content_read" {
					seen[mid] = seen[mid] || strings.Contains(r.Content, mid)
				}
			}
			want := tail
			if tc.middle {
				want = mid
			}
			t.Logf("wire_model=%s calls=%v", model.EffectiveWireModelName(), counts)
			if *d.Current.LastOutcome != flruntime.TurnOutcomeCompleted || strings.TrimSpace(ollamaTaskText(d.Current)) != want || counts["terminal_exec"] != 1 || (!tc.middle && counts["content_read"]+counts["tool_output_search"] != 0) || (tc.middle && !seen[mid]) {
				t.Fatal("answer or saved-output evidence mismatch")
			}
		})
	}
}
