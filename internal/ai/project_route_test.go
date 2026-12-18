package ai

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectDelegationChoice(t *testing.T) {
	manager := newWorkerAgentManager(t.Context(), nil)
	route := projects.WorkerRoute{Workers: []string{"codex", "opencode"}, Preference: projects.WorkerPreference{Mode: "instruction", Instruction: "Use OpenCode for UI tasks."}}
	for _, test := range []struct {
		pin, previous, want string
		err                 error
	}{
		{"", "", "", errWorkerChoiceRequired}, {"pi", "", "", ErrDeliveryWorker},
		{"opencode", "", "opencode", nil}, {"", "codex", "codex", nil},
		{"opencode", "codex", "", projects.ErrConflict}, {"", "pi", "", ErrDeliveryWorker},
	} {
		got, reason, err := manager.delegationWorker(t.Context(), route, "", "", test.pin, test.previous)
		if got != test.want || !errors.Is(err, test.err) || test.previous != "" && err == nil && reason != "continuation" {
			t.Errorf("%+v: %s %s %v", test, got, reason, err)
		}
	}
	route.Preference = projects.WorkerPreference{Mode: "fixed", Worker: "opencode"}
	if _, _, err := manager.delegationWorker(t.Context(), route, "", "", "", "codex"); !errors.Is(err, ErrDeliveryWorker) {
		t.Fatal("continuation ignored changed project lock", err)
	}
}

func TestProjectPolicyRouting(t *testing.T) {
	candidates := []WorkerAgentCatalogItem{{ID: "codex", Available: true, TaskMode: "development"}, {ID: "opencode", Available: true, TaskMode: "development"}, {ID: "pi", TaskMode: "development"}}
	for _, test := range []struct {
		mode, worker, pin, want, reason string
		busy                            int
	}{
		{"prefer", "opencode", "", "opencode", "prefer", 0},
		{"prefer", "opencode", "", "codex", "capacity", 1},
		{"prefer", "pi", "", "codex", "alternative", 0},
		{"fixed", "opencode", "", "opencode", "fixed", 1},
		{"fixed", "pi", "", "", "", 0},
		{"fixed", "codex", "opencode", "", "", 0},
	} {
		for range 2 {
			slices.Reverse(candidates)
			selected, reason, err := choosePolicyWorker(candidates, map[string]int{"opencode": test.busy}, test.pin, projects.WorkerPreference{Mode: test.mode, Worker: test.worker})
			if selected.ID != test.want || (test.want == "") != (err != nil) || err == nil && reason != test.reason {
				t.Fatalf("%+v: %s %s %v", test, selected.ID, reason, err)
			}
		}
	}
}

func TestProjectPolicyRoutingInstruction(t *testing.T) {
	policy := projects.WorkerPreference{Mode: "instruction", Instruction: "Use OpenCode for UI tasks."}
	candidates := []WorkerAgentCatalogItem{
		{ID: "codex", Available: true, TaskMode: "development"}, {ID: "opencode", Available: true, TaskMode: "development"},
		{ID: "pi", TaskMode: "development"}, {ID: "text", Available: true, TaskMode: "text_only"},
	}
	load := map[string]int{"opencode": 2}
	var choices *WorkerPinRequired
	if item, _, err := choosePolicyWorker(candidates, load, "", policy); item.ID != "" || !errors.As(err, &choices) || !slices.Equal(choices.Workers, []string{"codex", "opencode"}) {
		t.Fatalf("missing choice must never dispatch: %+v %v", item, err)
	}
	for _, test := range []struct{ pin, want, reason string }{
		{"opencode", "opencode", "instruction"},
		{"other", "", ""}, {"pi", "", ""}, {"text", "", ""},
	} {
		item, reason, err := choosePolicyWorker(candidates, load, test.pin, policy)
		if item.ID != test.want || reason != test.reason || (test.want == "") != errors.Is(err, ErrDeliveryWorker) {
			t.Errorf("%+v: %s %s %v", test, item.ID, reason, err)
		}
	}
}

func TestProjectRouteBlockedSandbox(t *testing.T) {
	candidates := []WorkerAgentCatalogItem{
		{ID: "codex", Reason: "sandbox_unavailable", TaskMode: "development"},
		{ID: "opencode", Reason: "not_installed", TaskMode: "development"},
		{ID: "pi", Available: true, TaskMode: "development"},
	}
	for _, test := range []struct {
		pin, fixed, want string
		sandbox          bool
	}{
		{"", "", "pi", false},
		{"codex", "", "", true},
		{"", "codex", "", true},
		{"", "opencode", "", false},
		{"pi", "codex", "", false},
	} {
		preference := projects.WorkerPreference{}
		if test.fixed != "" {
			preference = projects.WorkerPreference{Mode: "fixed", Worker: test.fixed}
		}
		selected, _, err := choosePolicyWorker(candidates, nil, test.pin, preference)
		if selected.ID != test.want || (test.want == "") != errors.Is(err, ErrDeliveryWorker) || test.sandbox != errors.Is(err, ErrWorkerSandbox) {
			t.Errorf("%+v: %s %v", test, selected.ID, err)
		}
	}
}

func TestProjectRouteDevelopment(t *testing.T) {
	candidates := []WorkerAgentCatalogItem{
		{ID: "text", Available: true, TaskMode: "text_only"},
		{ID: "offline", TaskMode: "development"},
		{ID: "pi", Available: true, TaskMode: "development"},
		{ID: "codex", Available: true, TaskMode: "development"},
	}
	for _, test := range []struct {
		pin, want, reason string
		busy              map[string]int
	}{
		{"", "codex", "available", nil},
		{"", "pi", "capacity", map[string]int{"codex": 1}},
		{"", "pi", "available", map[string]int{"codex": 3, "pi": 2}},
		{"", "codex", "available", map[string]int{"codex": 1, "pi": 1}},
		{"pi", "pi", "specified", nil},
		{"unselected", "", "", nil},
		{"text", "", "", nil},
		{"offline", "", "", nil},
	} {
		for range 2 {
			slices.Reverse(candidates)
			selected, reason, err := chooseDevelopmentWorker(candidates, test.busy, test.pin)
			if selected.ID != test.want || reason != test.reason || (test.want == "") != errors.Is(err, ErrDeliveryWorker) {
				t.Fatalf("%+v: %s %s %v", test, selected.ID, reason, err)
			}
		}
	}
}

func TestProjectDeliveryReviewConsumedOnce(t *testing.T) {
	meta := testSendTurnMeta()
	manager := &workerAgentManager{previews: map[string]ProjectDeliveryPreview{"source": {owner: meta.PersonalOwner(), project: "books", until: time.Now().Add(time.Minute), ProjectDeliveryRequest: ProjectDeliveryRequest{RequestID: "one"}}}}
	service := &Service{workerAgents: manager}
	owner := meta.PersonalOwner()
	restored := *meta
	restored.RestoredPersonalOwner = &owner
	expired := *meta
	expired.ChannelID = "local-ui"
	expired.LocalEntry = &session.LocalEntryLease{Current: func() bool { return false }}
	for _, denied := range []*session.Meta{&restored, &expired} {
		if _, err := service.ProjectDeliveryPreview(t.Context(), denied, "books", "source"); !errors.Is(err, ErrProjectThreadScope) {
			t.Fatalf("preview without current authority: %v", err)
		}
		if err := service.ConsumeDeliveryPreview(denied, "books", "source", "one"); !errors.Is(err, ErrProjectThreadScope) {
			t.Fatalf("consumed without current authority: %v", err)
		}
		if _, err := service.BeginProjectDelivery(t.Context(), denied, "books", ProjectDeliveryRequest{RequestID: "one", SourceThread: "source"}); !errors.Is(err, ErrProjectThreadScope) {
			t.Fatalf("started without current authority: %v", err)
		}
	}
	other := &session.Meta{NamespacePublicID: "other", EndpointID: "other", UserPublicID: "other", CanRead: true, CanWrite: true, CanExecute: true}
	if service.ConsumeDeliveryPreview(other, "books", "source", "one") == nil || service.ConsumeDeliveryPreview(meta, "other", "source", "one") == nil || service.ConsumeDeliveryPreview(meta, "books", "source", "stale") == nil {
		t.Fatal("wrong owner, project or proposal could consume a review")
	}
	results := make(chan error, 2)
	for range 2 {
		go func() { results <- service.ConsumeDeliveryPreview(meta, "books", "source", "one") }()
	}
	if (<-results == nil) == (<-results == nil) {
		t.Fatal("a review must have exactly one consumer")
	}
}

func TestProjectDeliveryWorkspace(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	original := filepath.Join(root, "source")
	if err := os.Mkdir(original, 0700); err != nil {
		t.Fatal(err)
	}
	initializeWorkerTestRepository(t, original, "before")
	base := workerTestGit(t, original, "rev-parse", "HEAD")
	if err := os.WriteFile(filepath.Join(original, "value.sh"), []byte("uncommitted"), 0600); err != nil {
		t.Fatal(err)
	}
	item := projects.WorkItem{ID: uuid.NewString(), Scope: &projects.DeliveryScope{Baseline: base}, LastRun: "run"}
	first, err := deliveryWorkspace(root, item.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(first), 0700); err != nil {
		t.Fatal(err)
	}
	second := filepath.Join(root, "second")
	for _, target := range []string{first, second} {
		if err := createDeliveryCopy(t.Context(), original, target, base); err != nil {
			t.Fatal(err)
		}
		if got := workerTestGit(t, target, "status", "--porcelain"); got != "" {
			t.Fatal(got)
		}
	}
	if err := os.WriteFile(filepath.Join(first, "value.sh"), []byte("echo updated\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(first, "new.txt"), []byte("new file\n"), 0600); err != nil {
		t.Fatal(err)
	}
	patch, err := deliveryPatch(t.Context(), first, base)
	if err != nil || !strings.Contains(patch, "+echo updated") || !strings.Contains(patch, "+new file") {
		t.Fatal(patch, err)
	}
	if got := workerTestGit(t, second, "status", "--porcelain"); got != "" {
		t.Fatal(got)
	}
	patchPath := filepath.Join(root, "result.patch")
	if err := os.WriteFile(patchPath, []byte(patch), 0600); err != nil {
		t.Fatal(err)
	}
	if err := gitruntime.New().ApplyProjectCheckPatch(t.Context(), second, patchPath); err != nil {
		t.Fatal(err)
	}
	if applied, err := deliveryPatch(t.Context(), second, base); err != nil || applied != patch {
		t.Fatalf("patch round-trip: %v %q", err, applied)
	}
	if err := gitruntime.New().ApplyProjectCheckPatch(t.Context(), second, patchPath); err == nil {
		t.Fatal("applied patch twice")
	}
	if body, err := os.ReadFile(filepath.Join(original, "value.sh")); err != nil || string(body) != "uncommitted" {
		t.Fatal(string(body), err)
	}
	claimed := 0
	apply := func(directory string) error {
		return gitruntime.New().ApplyReviewedPatch(t.Context(), directory, base, patchPath, func() error { claimed++; return nil })
	}
	if apply(original) == nil || claimed != 0 {
		t.Fatal("dirty source admitted")
	}
	clean := filepath.Join(root, "apply")
	if err := createDeliveryCopy(t.Context(), original, clean, base); err != nil {
		t.Fatal(err)
	}
	if gitruntime.New().ApplyReviewedPatch(t.Context(), clean, base, patchPath, func() error { return projects.ErrConflict }) == nil || workerTestGit(t, clean, "status", "--porcelain") != "" {
		t.Fatal("write without claim")
	}
	if err := apply(clean); err != nil {
		t.Fatal(err)
	}
	if apply(clean) == nil || claimed != 1 || workerTestGit(t, clean, "diff", "--cached", "--name-only") != "" || workerTestGit(t, clean, "rev-parse", "HEAD") != base {
		t.Fatal("repeated, staged or committed reviewed patch")
	}
	if body, err := os.ReadFile(filepath.Join(clean, "new.txt")); err != nil || !strings.Contains(string(body), "new file") {
		t.Fatal("missing result", err)
	}
	if err := createDeliveryCopy(t.Context(), original, first, base); err == nil {
		t.Fatal("overwrote a work item")
	}
	if err := createDeliveryCopy(t.Context(), original, filepath.Join(root, "stale"), strings.Repeat("0", 40)); err == nil {
		t.Fatal("accepted stale base")
	}
	proof := projects.DeliveryEvidence{RunID: item.LastRun, Patch: patch}
	if err := validateDeliverySnapshot(t.Context(), root, item, proof); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(first, "new.txt"), []byte("changed after verification"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := validateDeliverySnapshot(t.Context(), root, item, proof); err == nil {
		t.Fatal("accepted stale evidence")
	}
}
