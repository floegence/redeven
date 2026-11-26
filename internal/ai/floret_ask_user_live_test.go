package ai

import (
	"crypto/rand"
	"errors"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/settings"
)

// Explicit opt-in: the test uses the configured provider endpoint and credential,
// but owns all conversation state. Never run a migration on the source profile.
func TestE2EConfiguredModelStructuredAnswers(t *testing.T) {
	modelID := os.Getenv("REDEVEN_FLOWER_ASK_LIVE_MODEL")
	if modelID == "" {
		t.Skip("requires an explicit configured live model")
	}
	source := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	if !filepath.IsAbs(source) {
		t.Fatal("requires an absolute source state root")
	}
	profile, state, home := t.TempDir(), t.TempDir(), t.TempDir()
	for _, name := range []string{"config.json", "secrets.json"} {
		b, err := os.ReadFile(filepath.Join(source, name))
		if err != nil {
			t.Fatal("cannot read source profile")
		}
		if err := os.WriteFile(filepath.Join(profile, name), b, 0600); err != nil {
			t.Fatal("cannot snapshot source profile")
		}
	}
	cfg, err := config.Load(filepath.Join(profile, "config.json"))
	if err != nil || cfg.AI == nil {
		t.Fatal("invalid profile")
	}
	key := settings.NewSecretsStore(filepath.Join(profile, "secrets.json")).GetAIProviderAPIKey
	resolved := config.WithLocalModelCatalogs(cfg.AI, filepath.Join(source, "runtime", "model-catalog"), key)
	pid, local, _ := strings.Cut(modelID, "/")
	var selected *config.AIConfig
	for _, p := range resolved.Providers {
		if p.ID != pid {
			continue
		}
		for _, m := range p.EffectiveModels() {
			if m.ModelName != local {
				continue
			}
			t.Logf("configured provider=%s wire=%s", p.Name, m.EffectiveWireModelName())
			p.ModelSelection = nil
			p.Models = []config.AIProviderModel{m}
			selected = &config.AIConfig{CurrentModelID: modelID, Providers: []config.AIProvider{p}}
			break
		}
	}
	if selected == nil {
		t.Fatal("requested model not available; refusing to use default")
	}
	svc, err := NewService(Options{StateDir: state, AgentHomeDir: home, Shell: "/bin/sh", Config: selected,
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), ResolveProviderAPIKey: key})
	if err != nil {
		t.Fatal("service initialization failed")
	}
	defer svc.Close()
	meta := &session.Meta{EndpointID: "env_live_ask", ChannelID: "live_ask", NamespacePublicID: "live_ask", UserPublicID: "fixture", CanRead: true, CanWrite: true, CanExecute: true}
	ctx := t.Context()
	th, err := svc.CreateThread(ctx, meta, "Structured answers qualification", modelID, config.AIPermissionReadonly, home)
	if err != nil {
		t.Fatal(err)
	}
	const instruction = "Interview me using user_ask only. First ask exactly two write questions in ONE call: id region for a region label, and id marker for a synthetic test marker. Both are fictitious fixture labels. When I answer, call user_ask again with one write question, id confirm, quoting BOTH values verbatim directly in the question text. After my confirmation, finish with a short acknowledgment. No other tools."
	_, err = svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: th.ThreadID, ClientRequestID: "start-qualification", Model: modelID, Input: RunInput{Text: instruction}, Options: RunOptions{PermissionType: config.AIPermissionReadonly}})
	if err != nil {
		t.Fatal(err)
	}
	wait := func(status, previous string) *ThreadView {
		t.Helper()
		last := ""
		for deadline := time.Now().Add(2 * time.Minute); time.Now().Before(deadline); {
			v, e := svc.GetThread(ctx, meta, th.ThreadID)
			if e != nil {
				t.Fatal(e)
			}
			last = v.RunStatus
			if last == status && (status != "waiting_user" || v.WaitingPrompt != nil && v.WaitingPrompt.PromptID != previous) {
				return v
			}
			if last == "failed" || last == "error" {
				t.Fatalf("qualification failed: %s", safePromptQualificationError(errors.New(v.RunError)))
			}
			time.Sleep(100 * time.Millisecond)
		}
		t.Fatalf("timeout waiting for %s: last state %s", status, last)
		return nil
	}
	first := wait("waiting_user", "").WaitingPrompt
	region, marker := "region-"+rand.Text(), "sk-fixture-"+rand.Text()
	answers := map[string]RequestUserInputAnswer{"region": {Text: region}, "marker": {Text: marker}}
	if len(first.Questions) != len(answers) {
		t.Fatal("expected two questions")
	}
	for _, q := range first.Questions {
		if _, ok := answers[q.ID]; !ok || q.IsSecret || q.ResponseMode != "write" {
			t.Fatalf("unexpected question %s", q.ID)
		}
	}
	submit := func(prompt string, values map[string]RequestUserInputAnswer) {
		t.Helper()
		r, e := svc.SubmitRequestUserInputResponse(ctx, meta, SubmitRequestUserInputResponseRequest{ThreadID: th.ThreadID, Model: modelID, Response: RequestUserInputResponse{PromptID: prompt, Answers: values}})
		if e != nil || r.Kind != "accepted" || r.ConsumedWaitingPromptID != prompt {
			t.Fatal("answer admission failed")
		}
	}
	submit(first.PromptID, answers)
	second := wait("waiting_user", first.PromptID).WaitingPrompt
	if len(second.Questions) != 1 || second.Questions[0].ID != "confirm" || !strings.Contains(second.Questions[0].Question, region) || !strings.Contains(second.Questions[0].Question, marker) {
		t.Fatal("second question did not reproduce both fresh fixture values")
	}
	detail, e := svc.GetFlowerThreadDetail(ctx, meta, th.ThreadID)
	if e != nil {
		t.Fatal(e)
	}
	found := false
	for _, i := range detail.Current.Interactions {
		if i.Resolution != nil && i.Resolution.Input["marker"] == marker && i.Resolution.Input["region"] == region && !i.Resolution.Redacted {
			found = true
		}
	}
	if !found {
		t.Fatal("ordinary answers unavailable on public detail")
	}
	submit(second.PromptID, map[string]RequestUserInputAnswer{"confirm": {Text: "Confirmed"}})
	if wait("success", "").WaitingPrompt != nil {
		t.Fatal("completed thread retained a pending form")
	}
	t.Logf("thread=%s consumed=%s next=%s; waiting_user -> accepted -> waiting_user -> success", th.ThreadID, first.PromptID, second.PromptID)
}
