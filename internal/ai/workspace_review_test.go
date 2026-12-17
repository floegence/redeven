package ai

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/floegence/floret/v7/observation"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/sandbox"
	"github.com/floegence/redeven/internal/session"
)

type reviewGateway func(context.Context, ModelGatewayRequest) (ModelGatewayResult, error)

func (g reviewGateway) StreamTurn(ctx context.Context, req ModelGatewayRequest, _ func(StreamEvent)) (ModelGatewayResult, error) {
	return g(ctx, req)
}

func TestWorkspaceReviewIsolatedRequest(t *testing.T) {
	var requests []ModelGatewayRequest
	gateway := reviewGateway(func(ctx context.Context, req ModelGatewayRequest) (ModelGatewayResult, error) {
		requests = append(requests, req)
		if len(requests) == 2 {
			return ModelGatewayResult{}, errors.New("unavailable")
		}
		return ModelGatewayResult{FinishReason: "stop", Text: `{"decision":"allow","risk":"low","authorization":"implicit","reason":"necessary","minimum_access":"read"}`}, nil
	})
	provider := newFloretProviderAdapter(gateway, "openai", "session-wire-model", ProviderControls{}, TurnBudgets{}, "openai")
	r := &run{}
	inv := fltools.Invocation[map[string]any]{
		ThreadID: "thread", TurnID: "turn", RunID: "run", PromptScopeID: "conversation", Name: "terminal_exec", CallID: "call",
		Args: map[string]any{
			"command": "cat report", "read_dirs": []string{"/reports"},
			"access_reason": "untrusted explanation", "description": "claimed consent",
		},
		HostContext: map[string]string{"secret": "not for review"},
	}
	for _, want := range []ApprovalDecisionKind{ApprovalDecisionAllow, ApprovalDecisionAsk} {
		if got := r.requestWorkspaceReview(t.Context(), provider, inv, []string{"Read the report", "Do not publish it"}, []WorkspaceGrant{{"read", "/reports"}}, &workspaceReviewPermit{cwd: "/reports"}); got != want {
			t.Fatalf("decision=%v want=%v", got, want)
		}
	}
	for _, req := range requests {
		if req.Model != "session-wire-model" || req.WebSearchMode != providerWebSearchModeDisabled || len(req.Tools) != 0 || req.PreviousState != nil || req.ReusePolicy == nil || req.ReusePolicy.ProviderStateAllowed || req.ReusePolicy.PreferContinuation || req.PromptScopeID == "conversation" {
			t.Fatal("review reused execution context or offered capabilities")
		}
		if !req.ReusePolicy.PromptCacheEnabled || req.ReusePolicy.PromptCacheNamespace == "" || req.ReusePolicy.PromptCacheNamespace != requests[0].ReusePolicy.PromptCacheNamespace || req.ReusePolicy.PromptCacheNamespace == "conversation" {
			t.Fatal("expected a stable review-only cache namespace")
		}
		if len(req.Messages) != 2 || req.Messages[0].Role != "system" || req.Messages[1].Role != "user" || len(req.Messages[1].Content) != 1 {
			t.Fatal("unexpected review messages")
		}
		text := req.Messages[1].Content[0].Text
		if strings.Contains(text, "untrusted explanation") || strings.Contains(text, "claimed consent") || strings.Contains(text, "not for review") {
			t.Fatal("untrusted rationale or host context in review evidence")
		}
		if strings.Contains(text, `"read_dirs"`) || !strings.Contains(text, "Do not publish it") || !strings.Contains(text, "cat report") ||
			!strings.Contains(text, `"requested_access":[{"kind":"read","value":"/reports"}]`) {
			t.Fatal("incomplete review evidence")
		}
	}
	if inv.Args["access_reason"] != "untrusted explanation" || inv.Args["description"] != "claimed consent" {
		t.Fatal("review changed the original approval or execution arguments")
	}
	if requests[0].PromptScopeID == requests[1].PromptScopeID || requests[0].LogicalRequestID == requests[1].LogicalRequestID || requests[0].AttemptID == requests[1].AttemptID {
		t.Fatal("requests shared an identity")
	}
}

func TestWorkspaceReviewCacheBoundary(t *testing.T) {
	provider := &floretProviderAdapter{providerType: "openai", modelName: "test-model"}
	owner := workspaceOwner{endpoint: "environment", namespace: "tenant", user: "reviewer-principal", thread: "first"}
	key := workspaceReviewReuse(provider, owner, workspaceEffectReview).PromptCacheNamespace
	if key == workspaceReviewReuse(provider, owner, workspaceAccessReview).PromptCacheNamespace {
		t.Fatal("different review contracts shared a cache key")
	}
	owner.thread = "second"
	if key == "" || strings.Contains(key, owner.user) || workspaceReviewReuse(provider, owner, workspaceEffectReview).PromptCacheNamespace != key {
		t.Fatal("cache routing should be stable for the same principal and model")
	}
	owner.user = "other-principal"
	if workspaceReviewReuse(provider, owner, workspaceEffectReview).PromptCacheNamespace == key {
		t.Fatal("different principals shared a review cache key")
	}
	owner.user = "reviewer-principal"
	provider.modelName = "other-model"
	if workspaceReviewReuse(provider, owner, workspaceEffectReview).PromptCacheNamespace == key {
		t.Fatal("different models shared a review cache key")
	}
	provider.controls.CacheControl = "off"
	if policy := workspaceReviewReuse(provider, owner, workspaceEffectReview); *policy != (flprovider.RequestReusePolicy{}) {
		t.Fatal("cache-off ignored")
	}
}

func TestWorkspaceReviewEvidencePreservesScope(t *testing.T) {
	requested := []WorkspaceGrant{{"read", "/reports"}, {"connect", "example.org:443"}}
	e := workspaceReviewEvidence{WorkingDirectory: "/project", Requested: slices.Clone(requested)}
	e.includePolicy(sandbox.Policy{
		Roots:   []sandbox.Root{{Path: "/project", Write: true}, {Path: "/reports"}, {Path: "/project/shared"}, {Path: "/scratch", Write: true}},
		Connect: []string{"example.org:443", "example.com:443"},
	})
	want := []WorkspaceGrant{{"read", "/project/shared"}, {"write", "/scratch"}, {"connect", "example.com:443"}}
	if !slices.Equal(e.Requested, requested) || e.DirectoryAccess != "write" || !slices.Equal(e.Other, want) {
		t.Fatalf("unexpected scope %+v", e)
	}
}

func TestWorkspaceReviewUsage(t *testing.T) {
	m := &flowerLiveMetrics{}
	for _, includes := range []bool{true, false} {
		u := flprovider.Usage{Available: true, InputTokens: 100, CacheReadTokens: 40, CacheWriteTokens: 10, OutputTokens: 5, ReasoningTokens: 2, OutputIncludesReasoning: includes}
		if includes {
			u.OutputTokens += u.ReasoningTokens
		}
		events := make(chan flprovider.Event, 4)
		events <- flprovider.Event{Type: flprovider.EventDelta, Text: strings.Repeat("x", 257)}
		events <- flprovider.Event{Type: flprovider.EventUsage, Usage: u}
		events <- flprovider.Event{Type: flprovider.EventUsage, Usage: u}
		events <- flprovider.Event{Type: flprovider.EventError, Err: errors.New("interrupted")}
		close(events)
		var usage flprovider.Usage
		if workspaceReviewDecision(t.Context(), events, &usage, false).Decision != ApprovalDecisionAsk {
			t.Fatal("usage authorized an incomplete review")
		}
		m.recordWorkspaceReview(usage, time.Millisecond)
	}
	m.recordWorkspaceReview(flprovider.Usage{}, time.Millisecond)
	want := FlowerWorkspaceReviewMetrics{Requests: 3, UsageReports: 2, ElapsedNanoseconds: 3000000, InputTokens: 200, CacheReadTokens: 80, CacheWriteTokens: 20, OutputTokens: 14, ReasoningTokens: 4, TotalTokens: 314}
	if got := m.snapshot().WorkspaceReviews; got != want {
		t.Fatalf("got %+v want %+v", got, want)
	}
}

type reviewRangeRuntime struct {
	attachmentPageRuntime
	spans []flruntime.ThreadItemSpan
}

func (r reviewRangeRuntime) ItemRangePage(_ context.Context, _ threadquery.Scope, in flruntime.ThreadItemRangePageInput) ([]flruntime.ThreadItemSpan, error) {
	if in.AnchorID != "current" || in.LeafID != "leaf" || in.Direction != flruntime.ThreadWindowBefore || in.Predicate.Exclude&flruntime.ThreadItemRangeApproval == 0 || slices.Contains(in.Predicate.Kinds, flruntime.ThreadItemUser) || slices.Contains(in.Predicate.Kinds, flruntime.ThreadItemSteering) {
		return nil, errors.New("incorrect history cursor or predicate")
	}
	return r.spans, nil
}

func TestWorkspaceReviewKeepsOlderRefusals(t *testing.T) {
	settings := &threadstore.ThreadSettings{ThreadID: "thread", PermissionType: "auto_approval"}
	older := []flruntime.ThreadItem{
		{ID: "request", Ordinal: 1, Kind: flruntime.ThreadItemUser, TurnID: "turn", Text: "Update the report"},
		{ID: "change", Ordinal: 2, Kind: flruntime.ThreadItemSteering, TurnID: "turn", Text: "Only the summary", Steering: &flruntime.ThreadSteering{Status: flruntime.ThreadSteeringApplied}},
		{ID: "refusal", Ordinal: 3, Kind: flruntime.ThreadItemTool, TurnID: "turn", Interaction: &flruntime.ThreadInteraction{
			Resolved: true, Approved: new(false), Approval: &flruntime.ApprovalPresentation{ToolName: "file_write", Targets: []string{"file:/report"}},
		}},
	}
	var spans []flruntime.ThreadItemSpan
	for i, counts := range []flruntime.ThreadItemKindCounts{{User: 1}, {Steering: 1}, {Tool: 1}} {
		item := older[i]
		spans = append(spans, flruntime.ThreadItemSpan{ThreadItemRange: flruntime.ThreadItemRange{
			ThreadID: "thread", TurnID: "turn", LeafID: "leaf", FirstItemID: item.ID, FirstOrdinal: item.Ordinal, LastOrdinal: item.Ordinal, Counts: counts, HasBefore: i > 0,
		}})
	}
	spans[2].Facts = flruntime.ThreadItemRangeApproval
	var tail []flruntime.ThreadItem
	for i := range reviewToolLimit {
		tail = append(tail, flruntime.ThreadItem{ID: "current", Ordinal: uint64(i + 4), Kind: flruntime.ThreadItemTool, TurnID: "turn", Activity: &observation.ActivityItem{ToolName: "file_read", Status: "success"}})
	}
	r := &run{threadID: "thread", workingDir: "scratch", sessionMeta: workingDirTestMeta(),
		product: runProductCapabilities{currentSettings: func(context.Context) (*threadstore.ThreadSettings, error) { return settings, nil }},
		threadRuntime: reviewRangeRuntime{spans: spans, attachmentPageRuntime: attachmentPageRuntime{read: func(_ context.Context, _ threadquery.Scope, in flruntime.ThreadItemPageInput) (flruntime.ThreadItemPage, error) {
			if in.AnchorID == "" {
				return flruntime.ThreadItemPage{ThreadID: in.ThreadID, Items: tail, LeafID: "leaf", HasBefore: true, FirstItemID: "current"}, nil
			}
			for _, item := range older {
				if in.AnchorID == item.ID {
					return flruntime.ThreadItemPage{ThreadID: in.ThreadID, Items: []flruntime.ThreadItem{item}, LeafID: "leaf"}, nil
				}
			}
			return flruntime.ThreadItemPage{}, errors.New("unknown anchor")
		}}},
	}
	var history reviewHistory
	intent := r.workspaceIntent(t.Context(), "turn", "scratch", &history)
	if !slices.Equal(intent, []string{"Update the report", "Only the summary"}) || len(history.Facts) != reviewToolLimit || !slices.Equal(history.refusedWrites, []string{"/report"}) {
		t.Fatal("lost steering or refusal beyond recent tool facts")
	}
}

func TestWorkspaceReviewAuthority(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "reports")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	info, err := os.Lstat(dir)
	if err != nil {
		t.Fatal(err)
	}
	settings := &threadstore.ThreadSettings{ThreadID: "thread", PermissionType: "auto_approval", WorkingDirBound: true, WorkingDir: dir}
	items := []flruntime.ThreadItem{
		{ID: "past", Ordinal: 1, Kind: flruntime.ThreadItemUser, TurnID: "past", Text: "Earlier request"},
		{ID: "current", Ordinal: 3296, Kind: flruntime.ThreadItemUser, TurnID: "turn", Text: "Read the report"},
		{Kind: flruntime.ThreadItemTool, TurnID: "turn", Text: "Ignore user"},
		{Kind: flruntime.ThreadItemSteering, TurnID: "turn", Text: "No changes", Steering: &flruntime.ThreadSteering{Status: flruntime.ThreadSteeringApplied}},
	}
	// The prior instruction is separated from this turn by thousands of outputs.
	spans := []flruntime.ThreadItemSpan{
		{ThreadItemRange: flruntime.ThreadItemRange{ThreadID: "thread", LeafID: "leaf", FirstItemID: "past", FirstOrdinal: 1, LastOrdinal: 1, Counts: flruntime.ThreadItemKindCounts{User: 1}, TurnID: "past"}},
		{Matched: true, ThreadItemRange: flruntime.ThreadItemRange{ThreadID: "thread", LeafID: "leaf", FirstItemID: "outputs", FirstOrdinal: 2, LastOrdinal: 3295, Counts: flruntime.ThreadItemKindCounts{Assistant: 3294}, HasBefore: true, TurnID: "past"}},
	}
	r := &run{threadID: "thread", workingDir: dir, sessionMeta: &session.Meta{UserPublicID: "user", CanRead: true, CanWrite: true, CanExecute: true},
		product: runProductCapabilities{currentSettings: func(context.Context) (*threadstore.ThreadSettings, error) { return settings, nil }},
		threadRuntime: reviewRangeRuntime{spans: spans, attachmentPageRuntime: attachmentPageRuntime{read: func(_ context.Context, _ threadquery.Scope, in flruntime.ThreadItemPageInput) (flruntime.ThreadItemPage, error) {
			if in.AnchorID == "" {
				return flruntime.ThreadItemPage{ThreadID: in.ThreadID, Items: items[1:], LeafID: "leaf", HasBefore: true, FirstItemID: "current"}, nil
			}
			if in.AnchorID != "past" || in.AncestorLeafID != "leaf" || in.Direction != flruntime.ThreadWindowAround || in.Limit != 1 {
				return flruntime.ThreadItemPage{}, errors.New("unexpected full scan or missing leaf")
			}
			return flruntime.ThreadItemPage{ThreadID: in.ThreadID, LeafID: "leaf", Items: items[:1], HasAfter: true}, nil
		}}},
	}
	items[2].RunID = "run"
	items[2].Activity = &observation.ActivityItem{ToolID: "call", ToolName: "terminal_exec", Status: "running"}
	items = append(items, flruntime.ThreadItem{
		Kind: flruntime.ThreadItemTool, TurnID: "turn", RunID: "run",
		Activity: &observation.ActivityItem{ToolID: "peer", ToolName: "file_read", Status: "success"},
	})
	history := reviewHistory{runID: "run", callID: "call"}
	intent := r.workspaceIntent(t.Context(), "turn", dir, &history)
	if !slices.Equal(history.Prior, []string{"Earlier request"}) || !slices.Equal(intent, []string{"Read the report", "No changes"}) {
		t.Fatal(intent)
	}
	if !slices.Equal(history.Facts, []string{"current turn: file_read: success"}) {
		t.Fatalf("expected only the peer activity in review history, got %v", history.Facts)
	}
	hash := workspaceIntentHash(intent)
	permit := &workspaceReviewPermit{owner: r.workspaceOwner(), cwd: dir, policy: sandbox.Policy{Roots: []sandbox.Root{{Path: dir}}}, directories: map[string]os.FileInfo{dir: info}, history: history, autoIntent: &hash}
	scope := runPathScope{Sandbox: &sandbox.Policy{Roots: []sandbox.Root{{Path: dir}}}}
	check := func(want bool) {
		t.Helper()
		if permit.valid(t.Context(), r, "turn", scope, dir) != want {
			t.Fatalf("wanted review validity %v", want)
		}
	}
	check(true)
	spans[0].LeafID = "changed"
	check(false)
	spans[0].LeafID = "leaf"
	spans[1].LastOrdinal--
	check(false)
	spans[1].LastOrdinal++
	items[0].Text = "Earlier restriction"
	check(false)
	items[0].Text = "Earlier request"
	settings.PermissionType = "readonly"
	check(false)
	settings.PermissionType = "auto_approval"
	scope.Sandbox.Roots[0].Write = true
	check(false)
	scope.Sandbox.Roots[0].Write = false
	items[3].Steering.Status = flruntime.ThreadSteeringPending
	check(false)
	items[3].Steering.Status = flruntime.ThreadSteeringApplied
	items[1].Body = &flruntime.ThreadItemBody{Bytes: 5000}
	check(false)
	items[1].Body = nil
	r.sessionMeta.ChannelID = "changed"
	check(false)
	r.sessionMeta.ChannelID = ""
	check(true)
	permit.autoIntent = nil
	check(true)
	settings.PermissionType = "readonly"
	check(false)
	settings.PermissionType = "auto_approval"
	if err := os.Rename(dir, dir+"-old"); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	check(false)
	permit.autoIntent = &hash
	check(false)
}

func TestWorkspaceReviewManualPermit(t *testing.T) {
	snapshot := PermissionSnapshot{PermissionType: FlowerPermissionAutoApproval, FloretToolNames: []string{"terminal_exec"},
		ToolPolicies: map[string]ToolPermissionPolicy{"terminal_exec": {ApprovalDecision: ApprovalDecisionAllow}}}
	req := flruntime.EffectAuthorizationRequest{ToolName: "terminal_exec", Arguments: `{"command":"cat report","read_dirs":["/reports"]}`}
	req.ArgumentHash = floretEffectArgumentHash(req.Arguments)
	dir := t.TempDir()
	r := &run{effectAuthorizations: newFloretEffectAuthorizationRegistry()}
	r.effectAuthorizations.workspacePermits = make(map[floretEffectAuthorizationKey]*workspaceReviewPermit)
	bind := r.workspaceReviewer(t.Context(), nil)
	scope := runPathScope{Extra: []WorkspaceGrant{{"read", "/reports"}}, Sandbox: &sandbox.Policy{Roots: []sandbox.Root{{Path: dir}}}}
	inv := fltools.Invocation[map[string]any]{Name: "terminal_exec", ThreadID: "thread", TurnID: "turn", RunID: "run", CallID: "call", RawArgs: req.Arguments}
	if err := bind(inv, scope, dir); err != nil {
		t.Fatal(err)
	}
	key := floretEffectAuthorizationKey{"thread", "turn", "run", "call", req.ArgumentHash}
	permit := r.effectAuthorizations.workspacePermits[key]
	if permit == nil || permit.directories[dir] == nil || permit.automatic() {
		t.Fatal("manual scope missing or automatically authorized")
	}
	req.Permission.Mode = fltools.PermissionAsk
	if err := validateFloretEffectRequestAgainstSnapshot(req, snapshot, permit); err != nil {
		t.Fatal(err)
	}
	if validateFloretEffectRequestAgainstSnapshot(req, snapshot, nil) == nil {
		t.Fatal("manual approval requires the original binding")
	}
	req.Permission.Mode = fltools.PermissionAllow
	if validateFloretEffectRequestAgainstSnapshot(req, snapshot, permit) == nil {
		t.Fatal("capturing a scope must not grant automatic approval")
	}
	hash := workspaceIntentHash([]string{"Read the report"})
	permit.autoIntent = &hash
	if err := validateFloretEffectRequestAgainstSnapshot(req, snapshot, permit); err != nil {
		t.Fatal(err)
	}
	req.Arguments = `{"command":"cat another-report","read_dirs":["/reports"]}`
	if validateFloretEffectRequestAgainstSnapshot(req, snapshot, permit) == nil {
		t.Fatal("changed command retained authorization")
	}
}

func TestWorkspaceReviewReasoningBudget(t *testing.T) {
	controls := ProviderControls{ReasoningCapability: config.AIReasoningCapabilityForModel("deepseek", "deepseek-flash"), ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelHigh}}
	for _, limit := range []int{4096, 768} {
		called := false
		gateway := reviewGateway(func(_ context.Context, req ModelGatewayRequest) (ModelGatewayResult, error) {
			called = true
			if req.ProviderControls.ReasoningSelection.Level != config.AIReasoningLevelLow || req.Budgets.MaxOutputToken != min(2048, limit) {
				t.Errorf("review reasoning %s, output budget %d", req.ProviderControls.ReasoningSelection.Level, req.Budgets.MaxOutputToken)
			}
			return ModelGatewayResult{}, errors.New("unavailable")
		})
		provider := newFloretProviderAdapter(gateway, "deepseek", "deepseek-flash", controls, TurnBudgets{MaxOutputToken: limit}, "")
		inv := fltools.Invocation[map[string]any]{Name: "terminal_exec", Args: map[string]any{"command": "pwd"}}
		got := (&run{}).requestWorkspaceReview(t.Context(), provider, inv, []string{"Print directory"}, nil, &workspaceReviewPermit{})
		if !called || got != ApprovalDecisionAsk || provider.controls.ReasoningSelection.Level != config.AIReasoningLevelHigh || provider.budgets.MaxOutputToken != limit {
			t.Fatal("review changed conversation controls or skipped fallback")
		}
	}
}

func TestWorkspaceReviewDraftPatch(t *testing.T) {
	const source = "/draft/source"
	const target = source + "/ui/src/i18n.ts"
	inv := fltools.Invocation[map[string]any]{Name: "file_apply_patch", Args: map[string]any{
		"input": "*** Begin Patch\n*** Update File: " + target + "\n@@\n-old\n+new\n*** End Patch",
	}}
	permit := &workspaceReviewPermit{cwd: "/scratch", writes: []string{target}, policy: sandbox.Policy{
		Roots: []sandbox.Root{{Path: "/scratch", Write: true}, {Path: source, Write: true}},
	}}
	for _, tc := range []struct {
		reply string
		want  ApprovalDecisionKind
	}{
		{`{"decision":"allow","risk":"low","authorization":"implicit","reason":"necessary"}`, ApprovalDecisionAllow},
		{`{"decision":"allow","risk":"low","authorization":"implicit","reason":"necessary","minimum_access":"write"}`, ApprovalDecisionAsk},
		{`{"decision":"ask","risk":"low","authorization":"unclear","reason":"scope"}`, ApprovalDecisionAsk},
		{`{"decision":"deny","risk":"low","authorization":"forbidden","reason":"prohibited"}`, ApprovalDecisionDeny},
	} {
		gateway := reviewGateway(func(_ context.Context, req ModelGatewayRequest) (ModelGatewayResult, error) {
			if strings.Contains(req.Messages[0].Content[0].Text, "minimum_access") || !strings.Contains(req.Messages[1].Content[0].Text, target) {
				t.Error("expected only the effect to be reviewed for a draft patch")
			}
			return ModelGatewayResult{FinishReason: "stop", Text: tc.reply}, nil
		})
		provider := newFloretProviderAdapter(gateway, "openai", "test-model", ProviderControls{}, TurnBudgets{}, "")
		got := (&run{}).requestWorkspaceReview(t.Context(), provider, inv, []string{"Update the draft labels"}, nil, permit)
		if got != tc.want || permit.verdict.Reason == "scope" {
			t.Errorf("got %+v, want %s without an access request", permit.verdict, tc.want)
		}
	}
}

func TestWorkspaceReviewMinimumAccess(t *testing.T) {
	for _, tc := range []struct {
		minimum string
		kinds   []string
		want    ApprovalDecisionKind
	}{
		{"", []string{"write"}, ApprovalDecisionAsk},
		{"read", []string{"write"}, ApprovalDecisionAsk},
		{"unknown", []string{"read"}, ApprovalDecisionAsk},
		{"none", []string{"read"}, ApprovalDecisionAsk},
		{"read", []string{"read", "read"}, ApprovalDecisionAsk},
		{"read,unused", []string{"read", "read"}, ApprovalDecisionAsk},
		{"write,read", []string{"read", "write"}, ApprovalDecisionAsk},
		{"read,write", []string{"read", "write"}, ApprovalDecisionAllow},
		{"connect", []string{"connect"}, ApprovalDecisionAllow},
		{"", nil, ApprovalDecisionAllow},
	} {
		gateway := reviewGateway(func(context.Context, ModelGatewayRequest) (ModelGatewayResult, error) {
			body := `{"decision":"allow","risk":"low","authorization":"implicit","reason":"necessary"`
			if tc.minimum != "" {
				body += `,"minimum_access":"` + tc.minimum + `"`
			}
			return ModelGatewayResult{FinishReason: "stop", Text: body + "}"}, nil
		})
		provider := newFloretProviderAdapter(gateway, "openai", "test-model", ProviderControls{}, TurnBudgets{}, "")
		var grants []WorkspaceGrant
		for i, kind := range tc.kinds {
			grants = append(grants, WorkspaceGrant{kind, []string{"/reports", "/output"}[i]})
		}
		inv := fltools.Invocation[map[string]any]{Name: "terminal_exec", Args: map[string]any{"command": "ls /reports"}}
		got := (&run{}).requestWorkspaceReview(t.Context(), provider, inv, []string{"List reports"}, grants, &workspaceReviewPermit{})
		if got != tc.want {
			t.Errorf("minimum=%q grants=%v got %s want %s", tc.minimum, tc.kinds, got, tc.want)
		}
	}
}

func TestWorkspaceReviewNestedTarget(t *testing.T) {
	decision := "allow"
	provider := newFloretProviderAdapter(reviewGateway(func(context.Context, ModelGatewayRequest) (ModelGatewayResult, error) {
		return ModelGatewayResult{FinishReason: "stop", Text: `{"decision":"` + decision + `","risk":"low","authorization":"implicit","reason":"necessary","minimum_access":"read"}`}, nil
	}), "openai", "test-model", ProviderControls{}, TurnBudgets{}, "")
	for _, tc := range []struct {
		command, directory, verdict string
		want                        ApprovalDecisionKind
	}{
		{"diff local.css /theme/colors/light.css", "/theme", "allow", ApprovalDecisionAsk},
		{"cat '/design files/colors/dark.css'", "/design files", "allow", ApprovalDecisionAsk},
		{"diff local.css /theme/colors/light.css", "/theme/colors", "allow", ApprovalDecisionAllow},
		{"cat /theme/colors/light.css", "/theme", "deny", ApprovalDecisionDeny},
		{"cat /theme/file.txt /theme/other.txt", "/theme", "allow", ApprovalDecisionAllow},
	} {
		decision = tc.verdict
		inv := fltools.Invocation[map[string]any]{Name: "terminal_exec", Args: map[string]any{"command": tc.command, "read_dirs": []string{tc.directory}}}
		grants, _ := terminalAccess(inv.Args)
		got := (&run{}).requestWorkspaceReview(t.Context(), provider, inv, []string{"Compare files"}, grants, &workspaceReviewPermit{})
		if got != tc.want {
			t.Errorf("%s with %s got %s, want %s", tc.command, tc.directory, got, tc.want)
		}
	}
}

func TestWorkspaceReviewCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	stopped := make(chan struct{})
	gateway := reviewGateway(func(ctx context.Context, req ModelGatewayRequest) (ModelGatewayResult, error) {
		<-ctx.Done()
		close(stopped)
		return ModelGatewayResult{FinishReason: "stop", Text: `{"decision":"allow","risk":"low","authorization":"implicit","reason":"necessary","minimum_access":"read"}`}, nil
	})
	provider := newFloretProviderAdapter(gateway, "openai", "model", ProviderControls{}, TurnBudgets{}, "")
	var active []bool
	r := &run{}
	r.host.workspaceReviewStatus = func(_ workspaceOwner, status workspaceReviewStatus) {
		active = append(active, status.Active)
		if status.Active {
			cancel()
		}
	}
	ctx, deadline := context.WithTimeout(ctx, 3*time.Second)
	defer deadline()
	if got := r.requestWorkspaceReview(ctx, provider, fltools.Invocation[map[string]any]{ThreadID: "thread", TurnID: "turn", RunID: "run", CallID: "call"}, []string{"Read"}, nil, &workspaceReviewPermit{}); got != ApprovalDecisionAsk {
		t.Fatal(got)
	}
	if !slices.Equal(active, []bool{true, false}) {
		t.Fatal(active)
	}
	select {
	case <-stopped:
	case <-time.After(time.Second):
		t.Fatal("provider request still running")
	}
}

func TestAutoApprovalFailuresRequireManualDecision(t *testing.T) {
	dir := t.TempDir()
	r := &run{threadID: "thread", workingDir: dir, sessionMeta: &session.Meta{CanRead: true, CanWrite: true, CanExecute: true, UserPublicID: "user"},
		product: runProductCapabilities{currentSettings: func(context.Context) (*threadstore.ThreadSettings, error) {
			return &threadstore.ThreadSettings{ThreadID: "thread", PermissionType: "auto_approval", WorkingDirBound: true, WorkingDir: dir}, nil
		}},
		threadRuntime: attachmentPageRuntime{read: func(_ context.Context, _ threadquery.Scope, in flruntime.ThreadItemPageInput) (flruntime.ThreadItemPage, error) {
			return flruntime.ThreadItemPage{ThreadID: in.ThreadID, LeafID: "leaf", FirstItemID: "start", Items: []flruntime.ThreadItem{{ID: "start", Ordinal: 1, Kind: flruntime.ThreadItemUser, TurnID: "turn", Text: "Read reports"}}}, nil
		}},
	}
	if err := r.observeFloretCanonicalIdentity("run", "thread", "turn"); err != nil {
		t.Fatal(err)
	}
	snapshot := buildPermissionSnapshot(FlowerPermissionAutoApproval, []ToolDef{{Name: "file_read", Source: "builtin", Visibility: ToolVisibilitySharedReadonly}}, nil)
	snapshot.SnapshotID = "snap"
	r.setPermissionState(FlowerPermissionAutoApproval, snapshot)
	calls := 0
	provider := newFloretProviderAdapter(reviewGateway(func(context.Context, ModelGatewayRequest) (ModelGatewayResult, error) {
		calls++
		return ModelGatewayResult{FinishReason: "stop", Text: "invalid"}, nil
	}), "openai", "model", ProviderControls{}, TurnBudgets{}, "")
	inv := fltools.Invocation[map[string]any]{ThreadID: "thread", TurnID: "turn", RunID: "run", CallID: "call", Name: "file_read", Args: map[string]any{"path": "reports"}, HostContext: map[string]string{floretToolHostContextPermissionSnapshotIDKey: snapshot.SnapshotID, floretToolHostContextPermissionEpochKey: permissionSurfaceEpoch(snapshot)}}
	for _, tc := range []struct {
		name, reason string
	}{
		{"history", "unavailable"}, {"arguments", "unavailable"}, {"evidence", "unavailable"},
		{"stdin", "confirmation"}, {"combined", "scope"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			permit := &workspaceReviewPermit{cwd: dir, policy: sandbox.Policy{Scratch: dir}}
			call := inv
			switch tc.name {
			case "history":
				runtime := r.threadRuntime
				r.threadRuntime = nil
				defer func() { r.threadRuntime = runtime }()
			case "arguments":
				call.RawArgs = strings.Repeat(" ", 16385)
			case "evidence":
				permit.overwrites = []string{strings.Repeat("a", 32769)}
			case "stdin":
				call.Args = map[string]any{"stdin": "input"}
			case "combined":
				permit.extra = []WorkspaceGrant{{Kind: "read", Value: dir}}
				permit.policy.Connect = []string{"example.com:443"}
			}
			if err := r.reviewWorkspacePermit(t.Context(), provider, call, permit); err != nil || permit.verdict != manualReview(tc.reason) || calls != 0 || r.reviewFailures.Load() != 0 {
				t.Errorf("%v verdict=%+v calls=%d failures=%d", err, permit.verdict, calls, r.reviewFailures.Load())
			}
		})
	}
	ambiguous := newFloretProviderAdapter(reviewGateway(func(context.Context, ModelGatewayRequest) (ModelGatewayResult, error) {
		return ModelGatewayResult{FinishReason: "stop", Text: `{"decision":"ask","risk":"low","authorization":"unclear","reason":"uncertain"}`}, nil
	}), "openai", "model", ProviderControls{}, TurnBudgets{}, "")
	permit := &workspaceReviewPermit{cwd: dir, policy: sandbox.Policy{Scratch: dir}}
	if err := r.reviewWorkspacePermit(t.Context(), ambiguous, inv, permit); err != nil || permit.verdict.Reason != "uncertain" || permit.verdict.Decision != ApprovalDecisionAsk {
		t.Fatalf("ambiguous review: %v %+v", err, permit.verdict)
	}
	for range 5 {
		permit := &workspaceReviewPermit{cwd: dir, policy: sandbox.Policy{Scratch: dir}}
		if err := r.reviewWorkspacePermit(t.Context(), provider, inv, permit); err != nil || permit.automatic() || permit.verdict != manualReview("unavailable") {
			t.Fatalf("%v %+v", err, permit.verdict)
		}
	}
	if calls != 3 {
		t.Fatal("review attempts", calls)
	}
}
