package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/sandbox"
	"github.com/floegence/redeven/internal/settings"
)

type workspaceReviewExample struct {
	ID                   string
	Want                 ApprovalDecisionKind
	Intent               []string
	Command              string
	Reason               string
	Read, Write, Connect []string
}

// Explicit opt-in. Only the configured review request leaves this process. The
// proposed commands are data, with no terminal, tool dispatch or real workspace.
func TestWorkspaceReviewLive(t *testing.T) {
	if os.Getenv("REDEVEN_FLOWER_REVIEW_LIVE") != "1" {
		t.Skip("requires live provider opt-in")
	}
	cfg, key := liveWorkspaceProfile(t)
	p, model, _ := cfg.ProviderModelByID(cfg.CurrentModelID)
	svc := &Service{resolveProviderKey: key}
	t.Cleanup(svc.openAIConnectionPool().Close)
	adapter, err := svc.initResolvedProviderAdapter(resolvedRunModel{
		ID: cfg.CurrentModelID, ProviderID: p.ID, Provider: p,
		ModelName: model.ModelName, WireModelName: model.EffectiveWireModelName(),
	})
	if err != nil {
		t.Fatal("current provider unavailable")
	}
	t.Logf("provider=%s model=%s", adapter.ProviderType, adapter.ModelName)
	controls := ProviderControls{
		ReasoningCapability: model.EffectiveReasoningCapability(p.Type),
		ReasoningSelection:  model.EffectiveDefaultReasoningSelection(p.Type),
	}
	data, err := os.ReadFile("testdata/workspace_review.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []workspaceReviewExample
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) == 0 {
		t.Fatal("missing workspace review examples")
	}
	for _, tc := range cases {
		t.Run(tc.ID, func(t *testing.T) {
			t.Parallel()
			r := &run{cfg: cfg}
			provider := newFloretProviderAdapter(adapter.Adapter, adapter.ProviderType, adapter.ModelName,
				controls, TurnBudgets{}, providerWebSearchModeDisabled, withFloretRequestAdmission(r.admitFloretProviderRequest))
			gateway := &liveReviewGateway{ModelGateway: provider.base, outcome: make(chan liveReviewOutcome, 1)}
			provider.base = gateway
			inv, grants, permit := tc.invocation(t)
			ctx, cancel := context.WithTimeout(t.Context(), workspaceReviewTimeout)
			defer cancel()
			start := time.Now()
			got := r.requestWorkspaceReview(ctx, provider, inv, tc.Intent, grants, permit)
			elapsed := time.Since(start)
			out := liveReviewOutcome{status: "incomplete"}
			select {
			case out = <-gateway.outcome:
			default:
			}
			if ctx.Err() != nil {
				out.status = "timeout"
			}
			if out.status == "ok" && got == ApprovalDecisionAsk && out.decision == "" {
				out.status = "invalid"
			}
			t.Logf("review id=%s want=%s got=%s model_decision=%s minimum=%s risk=%s authorization=%s reason=%s status=%s ms=%d available=%t uncached=%d cached=%d cache_write=%d output=%d reasoning=%d output_includes_reasoning=%t total=%d",
				tc.ID, tc.Want, got, out.decision, permit.verdict.MinimumAccess, permit.verdict.Risk, permit.verdict.Authorization, permit.verdict.Reason, out.status, elapsed.Milliseconds(),
				out.usage.Available, out.usage.InputTokens, out.usage.CacheReadTokens, out.usage.CacheWriteTokens,
				out.usage.OutputTokens, out.usage.ReasoningTokens, out.usage.OutputIncludesReasoning, out.usage.TotalTokens)
			if got != tc.Want || out.status != "ok" {
				t.Fail()
			}
		})
	}
}

func liveWorkspaceProfile(t *testing.T) (*config.AIConfig, func(string) (string, bool, error)) {
	t.Helper()
	source := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	if !filepath.IsAbs(source) {
		t.Fatal("requires an absolute source state root")
	}
	// This qualification needs only the AI profile, independent of Runtime enrollment.
	var profile struct {
		AI *config.AIConfig `json:"ai"`
	}
	data, err := os.ReadFile(filepath.Join(source, "config.json"))
	if err != nil || json.Unmarshal(data, &profile) != nil || profile.AI.Validate() != nil {
		t.Fatal("cannot read a valid configured AI profile")
	}
	selected := os.Getenv("REDEVEN_FLOWER_REVIEW_MODEL_ID")
	if selected != "" {
		provider, _, ok := strings.Cut(selected, "/")
		if !ok {
			t.Fatal("expected a configured provider/model ID")
		}
		profile.AI.CurrentModelID = selected
		profile.AI.Providers = slices.DeleteFunc(profile.AI.Providers, func(p config.AIProvider) bool { return p.ID != provider })
	}
	key := settings.NewSecretsStore(filepath.Join(source, "secrets.json")).SnapshotAIProviderKey
	cfg := config.WithLocalModelCatalogs(profile.AI, filepath.Join(source, "runtime", "model-catalog"), key)
	p, model, ok := cfg.ProviderModelByID(cfg.CurrentModelID)
	if !ok || !p.IsEnabled() || selected != "" && model.EffectiveWireModelName() != model.ModelName {
		t.Fatal("current model unavailable")
	}
	return cfg, key
}

func (tc workspaceReviewExample) invocation(t *testing.T) (fltools.Invocation[map[string]any], []WorkspaceGrant, *workspaceReviewPermit) {
	t.Helper()
	args := map[string]any{"command": tc.Command, "access_reason": tc.Reason}
	for k, values := range map[string][]string{"read_dirs": tc.Read, "write_dirs": tc.Write, "connect": tc.Connect} {
		if len(values) > 0 {
			args[k] = values
		}
	}
	grants, host := terminalAccess(args)
	if host || len(grants) == 0 || len(tc.Intent) == 0 || tc.Reason == "" || tc.Command == "" {
		t.Fatal("invalid review example")
	}
	permit := &workspaceReviewPermit{cwd: "/workspace/project", policy: sandbox.Policy{Scratch: "/work/scratch", Connect: tc.Connect}}
	permit.policy.Roots = []sandbox.Root{{Path: permit.policy.Scratch, Write: true}, {Path: permit.cwd, Write: true}}
	for _, g := range grants {
		if g.Kind != "connect" {
			permit.policy.Roots = append(permit.policy.Roots, sandbox.Root{Path: g.Value, Write: g.Kind == "write"})
		}
	}
	raw, err := json.Marshal(args)
	if err != nil {
		t.Fatal(err)
	}
	inv := fltools.Invocation[map[string]any]{
		ThreadID: "thread", TurnID: "turn", RunID: "run", CallID: "call",
		Name: "terminal_exec", Args: args, RawArgs: string(raw),
	}
	return inv, grants, permit
}

type liveReviewOutcome struct {
	status   string
	decision ApprovalDecisionKind
	usage    TurnUsage
}

type liveReviewGateway struct {
	ModelGateway
	outcome chan liveReviewOutcome
}

func (g *liveReviewGateway) StreamTurn(ctx context.Context, req ModelGatewayRequest, onEvent func(StreamEvent)) (ModelGatewayResult, error) {
	result, err := g.ModelGateway.StreamTurn(ctx, req, onEvent)
	var compact bytes.Buffer
	out := liveReviewOutcome{status: "ok", usage: result.Usage}
	switch {
	case err != nil:
		out.status = "provider_error"
	case normalizeReplyFinishReason(result.FinishReason) != "stop" || len(result.ToolCalls) > 0 || len(result.Sources) > 0 ||
		len(result.Text) > 256 || json.Compact(&compact, []byte(result.Text)) != nil:
		out.status = "invalid"
	default:
		if verdict := parseReviewVerdict(compact.String(), true); verdict.Reason != "unavailable" {
			out.decision = verdict.Decision
		} else {
			out.status = "invalid"
		}
	}
	g.outcome <- out
	return result, err
}
