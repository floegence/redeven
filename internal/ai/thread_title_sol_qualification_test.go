package ai

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"
	"unicode"

	flconfig "github.com/floegence/floret/v7/config"
	flruntime "github.com/floegence/floret/v7/runtime"
	flstorage "github.com/floegence/floret/v7/storage"
	"github.com/rivo/uniseg"
)

func TestLiveSolCompactTitles(t *testing.T) {
	if os.Getenv("REDEVEN_LIVE_SOL_TITLES") != "1" {
		t.Skip("requires configured mag/GPT-6.2 Sol")
	}
	p, m, key := loadSolQualificationProfile(t)
	wire := m.EffectiveWireModelName()
	g, err := newProviderAdapter(p.Type, p.BaseURL, key, nil)
	if err != nil {
		t.Fatal("configured transport unavailable")
	}
	adapter := newFloretProviderAdapter(g, p.Type, wire, ProviderControls{ReasoningCapability: m.ReasoningCapability}, TurnBudgets{}, "")
	adapter.identity, err = redevenFloretGatewayIdentity(p.ID, p.Type, p.BaseURL, wire, "title-qualification")
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("configured provider=%s model=%s wire=%s", p.Name, m.ModelName, wire)
	for _, tc := range []struct {
		input string
		han   bool
	}{
		{"为 redeven Flower 的搜索栏设计筛选下拉与可移除标签的交互原型。", true},
		{"梳理 JianDisk 的空间占用明细，列出最大的目录。", true},
		{"基于 Magpie 源码分析 Gemini 接入配置。", true},
		{"Help me compare SQLite and Postgres for local event storage.", false},
		{"Investigate why restoring a draft loses its attachments after restart.", false},
		{"设计搜索标签的键盘删除和焦点恢复，不改变普通搜索。", true},
		{"帮我诊断为什么同一条工具消息在重新连接后显示两次。", true},
		{"Find out why SMTP retries produce duplicate receipts.", false},
		{"计划从东京到京都的周末赏枫行程。", true},
		{"Compare two train routes from Kyoto to Osaka for a morning commute.", false},
		{"如何判断阳台的薄荷是浇水太多还是太少？", true},
		{"Compare autofocus settings for indoor volleyball photos.", false},
	} {
		t.Run(tc.input, func(t *testing.T) {
			a, err := flruntime.NewAgent(flconfig.AgentConfig{
				Profile:      flconfig.AgentProfile{ID: "title-qualification", Name: "Title qualification"},
				SystemPrompt: "Title qualification.",
				Context:      flconfig.ContextPolicy{ContextWindowTokens: int64(m.EffectiveInputWindowTokens())},
			}, titleOnlyGateway{Gateway: adapter, t: t}, flruntime.WithAgentThreadTitleMode(flruntime.ThreadTitleModeProvider))
			if err != nil {
				t.Fatal(err)
			}
			h, err := flruntime.Open(t.Context(), flruntime.Options{Storage: flstorage.Memory()})
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = h.Shutdown(context.Background()) }()
			s, err := h.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) { return a, nil }))
			if err != nil {
				t.Fatal(err)
			}
			c, err := s.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "create"})
			if err != nil {
				t.Fatal(err)
			}
			_, err = s.Send(t.Context(), flruntime.SendInput{ThreadID: c.ThreadID, RequestKey: "send", Input: flruntime.UserInput{Text: tc.input}})
			if err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
			defer cancel()
			for ctx.Err() == nil {
				rows, err := s.List(ctx, flruntime.ThreadScope{})
				if err != nil {
					t.Fatal(err)
				}
				if len(rows) == 1 && rows[0].TitleGeneration >= 2 {
					r := rows[0]
					if r.TitleStatus == flruntime.ThreadTitleStatusFailed {
						t.Fatal("provider title failed")
					}
					if r.TitleStatus == flruntime.ThreadTitleStatusReady {
						w := uniseg.StringWidth(r.Title)
						t.Logf("columns=%d title=%q", w, r.Title)
						if w < 1 || w > 40 || strings.ContainsFunc(r.Title, func(v rune) bool { return unicode.Is(unicode.Han, v) }) != tc.han {
							t.Fatal("unexpected title length or language")
						}
						return
					}
				}
				time.Sleep(50 * time.Millisecond)
			}
			t.Fatal("title did not settle")
		})
	}
}
