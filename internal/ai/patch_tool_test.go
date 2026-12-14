package ai

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	fltools "github.com/floegence/floret/v7/tools"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/santhosh-tekuri/jsonschema/v5"
)

func TestPatchToolWriteAbsoluteThenPatchSameFile(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	path := filepath.Join(dir, "f.txt")
	r := newRun(runOptions{AgentHomeDir: dir, WorkingDir: dir, FilesystemScope: flowerTestFilesystemScope(t, dir)})
	if _, err := r.toolFileWrite(t.Context(), FileWriteArgs{FilePath: path, Content: "old\n"}); err != nil {
		t.Fatal(err)
	}
	text := "*** Begin Patch\n*** Update File: " + path + "\n@@\n-old\n+new\n*** End Patch"
	refs, err := r.patchToolResources(text)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.WithValue(t.Context(), authorizedPatchResourcesKey{}, refs)
	result, err := r.toolApplyPatch(ctx, text)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(path)
	if string(got) != "new\n" {
		t.Fatalf("got %q", got)
	}
	mutation := result.(ApplyPatchResult).Mutations[0]
	if len(refs) != 1 || refs[0].Value != mutation.FilePath {
		t.Fatalf("approval=%+v mutation=%+v", refs, mutation)
	}
}

func TestPatchToolRejectsRetargetedApproval(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	for _, name := range []string{"one", "two"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("old\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	link := filepath.Join(dir, "link")
	if err := os.Symlink("one", link); err != nil {
		t.Fatal(err)
	}
	r := newRun(runOptions{AgentHomeDir: dir, WorkingDir: dir, FilesystemScope: flowerTestFilesystemScope(t, dir)})
	text := "*** Begin Patch\n*** Update File: link\n@@\n-old\n+new\n*** End Patch"
	refs, err := r.patchToolResources(text)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(link); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("two", link); err != nil {
		t.Fatal(err)
	}
	_, err = r.toolApplyPatch(context.WithValue(t.Context(), authorizedPatchResourcesKey{}, refs), text)
	if err == nil || !strings.Contains(err.Error(), "after authorization") {
		t.Fatalf("err=%v", err)
	}
	for _, name := range []string{"one", "two"} {
		got, _ := os.ReadFile(filepath.Join(dir, name))
		if string(got) != "old\n" {
			t.Fatalf("changed %s", name)
		}
	}
}

func TestPatchToolRejectsReadOnlyFilesystemRoot(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	nested := filepath.Join(dir, "readonly")
	if err := os.Mkdir(nested, 0700); err != nil {
		t.Fatal(err)
	}
	registry, err := filesystemscope.NewRegistry(&config.Config{AgentHomeDir: dir, FilesystemScope: &config.FilesystemScope{
		SchemaVersion: 1, DefaultRootID: "workspace", Roots: []config.FilesystemRootPolicy{
			{ID: "workspace", Label: "Workspace", Path: dir, Kind: config.FilesystemRootCustom, Permissions: config.FilesystemPermissionSet{Read: true, Write: true}},
			{ID: "readonly", Label: "Read only", Path: nested, Kind: config.FilesystemRootCustom, Permissions: config.FilesystemPermissionSet{Read: true}},
		},
	}})
	if err != nil {
		t.Fatal(err)
	}
	r := newRun(runOptions{AgentHomeDir: dir, WorkingDir: dir, FilesystemScope: registry})
	patch := "*** Begin Patch\n*** Add File: readonly/new.txt\n+denied\n*** End Patch"
	if _, err := r.patchToolResources(patch); !errors.Is(err, filesystemscope.ErrWriteDenied) {
		t.Fatalf("resource error=%v", err)
	}
	_, executionErr := r.toolApplyPatch(t.Context(), patch)
	var failure *patchApplyError
	if !errors.Is(executionErr, filesystemscope.ErrWriteDenied) || !errors.As(executionErr, &failure) {
		t.Fatalf("execution error=%v", executionErr)
	}
	classified := patchToolError(failure)
	if classified.Code != aitools.ErrorCodePermissionDenied || classified.Meta["effect"] != "none" || classified.Retryable {
		t.Fatalf("denied classification=%+v", classified)
	}
	if _, err := os.Stat(filepath.Join(nested, "new.txt")); !os.IsNotExist(err) {
		t.Fatalf("wrote denied file: %v", err)
	}

}

func TestPatchCommitFailureRetainsCompletedFacts(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	parsed, err := parsePatchText("*** Begin Patch\n*** Add File: a.txt\n+a\n*** Add File: b.txt\n+b\n*** End Patch")
	if err != nil {
		t.Fatal(err)
	}
	var plans []patchFilePlan
	for _, fd := range parsed.files {
		p, err := buildPatchFilePlan(patchTestScope(t, dir), fd)
		if err != nil {
			t.Fatal(err)
		}
		plans = append(plans, p)
	}
	writes := 0
	mutations, err := commitPatchPlans(t.Context(), patchTestScope(t, dir), plans, func(path string, data []byte, mode fs.FileMode) error {
		writes++
		if writes == 2 {
			return errors.New("injected write failure")
		}
		return patchTestScope(t, dir).Registry.ReplaceFile(path, data, mode)
	}, os.Remove)
	var failure *patchApplyError
	if !errors.As(err, &failure) || !failure.attempted || len(failure.completed) != 1 || writes != 2 {
		t.Fatalf("failure=%+v writes=%d", err, writes)
	}
	classified := patchToolError(failure)
	if classified.Code != aitools.ErrorCodePatchCommitFailed || classified.Retryable || classified.Meta["effect"] != "uncertain" {
		t.Fatalf("classification=%+v", classified)
	}
	parsed.mutations = mutations
	partial := confirmedPatchResult(parsed)
	if partial.FilesChanged != 1 || partial.Additions != 1 || partial.Hunks != 1 || partial.Files[0].Path != plans[0].newAbs {
		t.Fatalf("confirmed result=%+v", partial)
	}
	result, err := floretToolResultFromFlower(&run{}, ToolResult{ToolID: "patch", ToolName: "file_apply_patch", Status: toolResultStatusError, Data: partial, Error: classified, effectUncertain: true})
	if err != nil {
		t.Fatal(err)
	}
	if result.EffectOutcome != fltools.EffectOutcomeUncertain || !strings.Contains(result.Text, "completed_files") || !strings.Contains(result.Text, "suggested_fixes") {
		t.Fatalf("result=%+v", result)
	}
	payload, ok := result.Activity.Payload.(fltools.PatchActivityPayload)
	if !ok || payload.Status != "error" || payload.Error == nil || payload.Mutations == nil || len(*payload.Mutations) != 1 || (*payload.Mutations)[0].UnifiedDiff == "" || (*payload.Mutations)[0].Target == nil || (*payload.Mutations)[0].Target.Path != plans[0].newAbs {
		t.Fatalf("partial activity=%+v", payload)
	}
	got, _ := os.ReadFile(filepath.Join(dir, "a.txt"))
	if string(got) != "a\n" {
		t.Fatalf("confirmed write=%q", got)
	}
	if _, err := os.Stat(filepath.Join(dir, "b.txt")); !os.IsNotExist(err) {
		t.Fatalf("unexpected b: %v", err)
	}
}

func TestPatchValidationAndCancellationHaveNoEffects(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	path := filepath.Join(dir, "f.txt")
	if err := os.WriteFile(path, []byte("old\n"), 0600); err != nil {
		t.Fatal(err)
	}
	parsed, _ := parsePatchText("*** Begin Patch\n*** Update File: f.txt\n@@\n-old\n+new\n*** End Patch")
	plan, err := buildPatchFilePlan(patchTestScope(t, dir), parsed.files[0])
	if err != nil {
		t.Fatal(err)
	}
	for _, cancel := range []bool{false, true} {
		t.Run(map[bool]string{false: "stale", true: "canceled"}[cancel], func(t *testing.T) {
			content := "changed\n"
			if cancel {
				content = "old\n"
			}
			if err := os.WriteFile(path, []byte(content), 0600); err != nil {
				t.Fatal(err)
			}
			ctx, stop := context.WithCancel(t.Context())
			defer stop()
			if cancel {
				stop()
			}
			calls := 0
			_, err := commitPatchPlans(ctx, patchTestScope(t, dir), []patchFilePlan{plan}, func(string, []byte, fs.FileMode) error { calls++; return nil }, os.Remove)
			var failure *patchApplyError
			if !errors.As(err, &failure) || failure.attempted || calls != 0 {
				t.Fatalf("failure=%+v calls=%d", err, calls)
			}
			if patchToolError(failure).Meta["effect"] != "none" {
				t.Fatal("no-effect failure mislabeled")
			}
		})
	}
}

func TestPatchModelOutputKeepsDiffInActivity(t *testing.T) {
	t.Parallel()
	result, err := floretToolResultFromFlower(&run{}, ToolResult{ToolID: "patch", ToolName: "file_apply_patch", Status: toolResultStatusSuccess, Data: ApplyPatchResult{
		FilesChanged: 1, InputFormat: "begin_patch", NormalizedFormat: "begin_patch", Files: []patchFileSummary{{Path: "/workspace/f.txt", Change: "modified"}},
		Mutations: []FileMutationResult{{FilePath: "/workspace/f.txt", DisplayName: "f.txt", ChangeType: "update", UnifiedDiff: "@@ -1 +1 @@\n-old\n+new\n"}},
	}})
	if err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"input_format", "normalized_format", "unified_diff", "mutations"} {
		if strings.Contains(result.Text, field) {
			t.Errorf("model payload echoes %s: %s", field, result.Text)
		}
	}
	if !strings.Contains(result.Text, "/workspace/f.txt") {
		t.Fatal("model lost confirmed path")
	}
	payload, ok := result.Activity.Payload.(fltools.PatchActivityPayload)
	if !ok || payload.Mutations == nil || len(*payload.Mutations) != 1 || (*payload.Mutations)[0].UnifiedDiff == "" || payload.InputFormat != "begin_patch" {
		t.Fatalf("activity lost diff: %+v", result.Activity)
	}
}

func TestPatchToolSchemaHasOneInput(t *testing.T) {
	t.Parallel()
	var definition ToolDef
	for _, candidate := range builtInToolDefinitions() {
		if candidate.Name == "file_apply_patch" {
			definition = candidate
			break
		}
	}
	compiler := jsonschema.NewCompiler()
	if err := compiler.AddResource("patch.json", strings.NewReader(string(definition.InputSchema))); err != nil {
		t.Fatal(err)
	}
	schema, err := compiler.Compile("patch.json")
	if err != nil {
		t.Fatal(err)
	}
	patch := "*** Begin Patch\n*** Add File: f.txt\n+hello\n*** End Patch"
	if err := schema.Validate(map[string]any{"input": patch}); err != nil {
		t.Fatal(err)
	}
	if err := schema.Validate(map[string]any{"input": patch, "target_id": "local"}); err != nil {
		t.Fatal(err)
	}
	for _, args := range []map[string]any{{}, {"patch": patch}, {"input": patch, "input_format": "begin_patch"}, {"input": patch, "patch": patch}} {
		if err := schema.Validate(args); err == nil {
			t.Fatalf("accepted unsupported input: %+v", args)
		}
	}
}

func TestPatchInputResourcesAndActivity(t *testing.T) {
	t.Parallel()
	text := "*** Begin Patch\n*** Update File: old.txt\n*** Move to: new.txt\n@@\n-old\n+new\n*** End Patch"
	args := map[string]any{"input": text}
	refs, err := floretToolResources(fltools.Invocation[map[string]any]{Name: "file_apply_patch", Args: args})
	if err != nil || len(refs) != 2 || refs[0].Value != "old.txt" || refs[1].Value != "new.txt" {
		t.Fatalf("patch resources=%+v err=%v", refs, err)
	}
	activity := floretActivityForToolCall("file_apply_patch", args)
	if activity == nil || activity.Renderer != fltools.ActivityRendererPatch {
		t.Fatalf("patch activity=%+v", activity)
	}
	payload, ok := activity.Payload.(fltools.PatchActivityPayload)
	if !ok || payload.FilesChanged != 1 || payload.Hunks != 1 || payload.Additions != 1 || payload.Deletions != 1 {
		t.Fatalf("patch summary=%+v", activity.Payload)
	}
}

func TestPatchRenameDeleteFailureRemainsUncertain(t *testing.T) {
	t.Parallel()
	for _, existing := range []bool{false, true} {
		t.Run(map[bool]string{false: "new-destination", true: "existing-destination"}[existing], func(t *testing.T) {
			dir := t.TempDir()
			source := filepath.Join(dir, "source.txt")
			destination := filepath.Join(dir, "dest.txt")
			if existing {
				if err := os.WriteFile(destination, []byte("destination-before\n"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.WriteFile(source, []byte("old\n"), 0600); err != nil {
				t.Fatal(err)
			}
			parsed, _ := parsePatchText("*** Begin Patch\n*** Update File: source.txt\n*** Move to: dest.txt\n@@\n-old\n+new\n*** End Patch")
			plan, err := buildPatchFilePlan(patchTestScope(t, dir), parsed.files[0])
			if err != nil {
				t.Fatal(err)
			}
			mutations, err := commitPatchPlans(t.Context(), patchTestScope(t, dir), []patchFilePlan{plan}, patchTestScope(t, dir).Registry.ReplaceFile, func(string) error { return errors.New("injected remove failure") })
			var failure *patchApplyError
			if !errors.As(err, &failure) || !failure.attempted {
				t.Fatalf("failure=%v", err)
			}
			if len(failure.completed) != 0 || len(mutations) != 1 {
				t.Fatalf("completed=%v mutations=%+v", failure.completed, mutations)
			}
			mutation := mutations[0]
			if mutation.FilePath != plan.newAbs || mutation.ChangeType == "rename" || strings.Contains(mutation.UnifiedDiff, "-old") || !strings.Contains(mutation.UnifiedDiff, "+new") {
				t.Fatalf("unconfirmed rename=%+v", mutation)
			}
			if existing && (mutation.ChangeType != "update" || !strings.Contains(mutation.UnifiedDiff, "-destination-before")) {
				t.Fatalf("destination baseline lost: %+v", mutation)
			}
			if !existing && (mutation.ChangeType != "create" || mutation.OldPath != "") {
				t.Fatalf("new destination=%+v", mutation)
			}
			got, _ := os.ReadFile(filepath.Join(dir, "dest.txt"))
			if string(got) != "new\n" {
				t.Fatalf("destination=%q", got)
			}
			got, _ = os.ReadFile(source)
			if string(got) != "old\n" {
				t.Fatalf("source=%q", got)
			}
		})
	}
}

func patchTestScope(t *testing.T, dir string) runPathScope {
	t.Helper()
	return runPathScope{Registry: flowerTestFilesystemScope(t, dir), WorkingDirAbs: dir}
}
