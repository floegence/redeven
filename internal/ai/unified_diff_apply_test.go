package ai

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/filesystemscope"
)

func TestApplyUnifiedDiff_AcceptsBeginPatchAddFile(t *testing.T) {
	t.Parallel()

	workingDir := t.TempDir()
	patch := strings.Join([]string{
		"*** Begin Patch",
		"*** Add File: note.txt",
		"+hello",
		"+world",
		"*** End Patch",
	}, "\n")

	if _, err := applyUnifiedDiff(workingDir, patch); err != nil {
		t.Fatalf("applyUnifiedDiff: %v", err)
	}
	got, err := os.ReadFile(filepath.Join(workingDir, "note.txt"))
	if err != nil {
		t.Fatalf("read note.txt: %v", err)
	}
	if string(got) != "hello\nworld\n" {
		t.Fatalf("note.txt=%q, want %q", string(got), "hello\nworld\n")
	}
}

func TestApplyUnifiedDiff_AddFileErrorExplainsContentLinePrefix(t *testing.T) {
	t.Parallel()

	workingDir := t.TempDir()
	patch := strings.Join([]string{
		"*** Begin Patch",
		"*** Add File: note.txt",
		"hello",
		"*** End Patch",
	}, "\n")

	if _, err := applyUnifiedDiff(workingDir, patch); err == nil {
		t.Fatal("applyUnifiedDiff succeeded, want add-file line error")
	} else if !strings.Contains(err.Error(), "must start with +") {
		t.Fatalf("error=%q, want actionable + prefix guidance", err.Error())
	}
}

func TestApplyUnifiedDiff_BeginPatchUpdateWithoutLineNumbers(t *testing.T) {
	t.Parallel()

	workingDir := t.TempDir()
	path := filepath.Join(workingDir, "large.txt")
	lines := make([]string, 0, 240)
	for i := 1; i <= 240; i++ {
		lines = append(lines, fmt.Sprintf("line%03d", i))
	}
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatalf("write large.txt: %v", err)
	}

	patch := strings.Join([]string{
		"*** Begin Patch",
		"*** Update File: large.txt",
		"@@",
		" line178",
		"-line179",
		"+line179-updated",
		" line180",
		"*** End Patch",
	}, "\n")

	if _, err := applyUnifiedDiff(workingDir, patch); err != nil {
		t.Fatalf("applyUnifiedDiff: %v", err)
	}

	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read large.txt: %v", err)
	}
	text := string(got)
	if !strings.Contains(text, "line179-updated\n") {
		t.Fatalf("missing updated line, content=%q", text)
	}
	if strings.Contains(text, "line179\n") {
		t.Fatalf("old line still present, content=%q", text)
	}
}

func TestSummarizeUnifiedDiff_BeginPatch(t *testing.T) {
	t.Parallel()

	patch := strings.Join([]string{
		"*** Begin Patch",
		"*** Update File: large.txt",
		"@@",
		" line178",
		"-line179",
		"+line179-updated",
		" line180",
		"*** End Patch",
	}, "\n")

	filesChanged, hunks, additions, deletions := summarizeUnifiedDiff(patch)
	if filesChanged != 1 || hunks != 1 || additions != 1 || deletions != 1 {
		t.Fatalf(
			"summary=(files=%d hunks=%d +%d -%d), want (1,1,+1,-1)",
			filesChanged,
			hunks,
			additions,
			deletions,
		)
	}
}

func TestApplyUnifiedDiff_ReportsInputAndNormalizedFormat(t *testing.T) {
	t.Parallel()

	workingDir := t.TempDir()
	patch := strings.Join([]string{
		"diff --git a/note.txt b/note.txt",
		"new file mode 100644",
		"--- /dev/null",
		"+++ b/note.txt",
		"@@ -0,0 +1 @@",
		"+hello",
	}, "\n")

	parsed, err := applyUnifiedDiff(workingDir, patch)
	if err != nil {
		t.Fatalf("applyUnifiedDiff: %v", err)
	}
	if parsed.inputFormat != patchInputFormatUnifiedDiff {
		t.Fatalf("inputFormat=%q, want %q", parsed.inputFormat, patchInputFormatUnifiedDiff)
	}
	if parsed.normalizedFormat != patchInputFormatBeginPatch {
		t.Fatalf("normalizedFormat=%q, want %q", parsed.normalizedFormat, patchInputFormatBeginPatch)
	}
}

func TestApplyUnifiedDiff_RejectsOutsideAndEscapingPatchPaths(t *testing.T) {
	t.Parallel()

	workingDir := t.TempDir()
	absolutePatch := strings.Join([]string{
		"*** Begin Patch",
		"*** Add File: /tmp/escape.txt",
		"+hello",
		"*** End Patch",
	}, "\n")
	if _, err := applyUnifiedDiff(workingDir, absolutePatch); err == nil || !strings.Contains(err.Error(), "invalid path") {
		t.Fatalf("absolute patch err=%v, want invalid path", err)
	}

	escapePatch := strings.Join([]string{
		"*** Begin Patch",
		"*** Add File: ../escape.txt",
		"+hello",
		"*** End Patch",
	}, "\n")
	if _, err := applyUnifiedDiff(workingDir, escapePatch); err == nil || !strings.Contains(err.Error(), "invalid path") {
		t.Fatalf("escape patch err=%v, want invalid path", err)
	}
}

func TestApplyUnifiedDiff_HunkMatchTrimsTrailingWhitespace(t *testing.T) {
	t.Parallel()

	workingDir := t.TempDir()
	path := filepath.Join(workingDir, "note.txt")
	if err := os.WriteFile(path, []byte("alpha   \nbeta\n"), 0o644); err != nil {
		t.Fatalf("write note.txt: %v", err)
	}

	patch := strings.Join([]string{
		"*** Begin Patch",
		"*** Update File: note.txt",
		"@@",
		"-alpha",
		"+alpha updated",
		" beta",
		"*** End Patch",
	}, "\n")

	if _, err := applyUnifiedDiff(workingDir, patch); err != nil {
		t.Fatalf("applyUnifiedDiff: %v", err)
	}

	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read note.txt: %v", err)
	}
	if string(got) != "alpha updated\nbeta\n" {
		t.Fatalf("note.txt=%q, want %q", string(got), "alpha updated\nbeta\n")
	}
}

func TestApplyUnifiedDiff_HunkMatchNormalizesUnicodePunctuation(t *testing.T) {
	t.Parallel()

	workingDir := t.TempDir()
	path := filepath.Join(workingDir, "note.txt")
	if err := os.WriteFile(path, []byte("title: “ready to merge”\nstatus: pending\n"), 0o644); err != nil {
		t.Fatalf("write note.txt: %v", err)
	}

	patch := strings.Join([]string{
		"*** Begin Patch",
		"*** Update File: note.txt",
		"@@",
		"-title: \"ready to merge\"",
		"+title: \"merged\"",
		" status: pending",
		"*** End Patch",
	}, "\n")

	if _, err := applyUnifiedDiff(workingDir, patch); err != nil {
		t.Fatalf("applyUnifiedDiff: %v", err)
	}

	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read note.txt: %v", err)
	}
	if string(got) != "title: \"merged\"\nstatus: pending\n" {
		t.Fatalf("note.txt=%q, want %q", string(got), "title: \"merged\"\nstatus: pending\n")
	}
}

func TestFindHunkStart_PrefersExactMatchMode(t *testing.T) {
	t.Parallel()

	hunk := unifiedDiffHunk{
		oldStart: 1,
		oldCount: 1,
		newStart: 1,
		newCount: 1,
		lines: []string{
			"-alpha",
			"+alpha updated",
			" beta",
		},
	}

	match, ok := findPatchSequence([]string{"alpha", "beta"}, patchOldLines(hunk), 0, 0, 0)
	if !ok {
		t.Fatal("findHunkStart: want match")
	}
	if match.start != 0 {
		t.Fatalf("start=%d, want 0", match.start)
	}
	if match.mode != hunkMatchModeExact {
		t.Fatalf("mode=%q, want %q", match.mode, hunkMatchModeExact)
	}
}

func applyUnifiedDiff(workingDir string, patchText string) (parsedPatch, error) {
	parsed, err := parsePatchText(patchText)
	if err != nil {
		return parsedPatch{}, &patchApplyError{cause: err}
	}
	registry, err := filesystemscope.NewRegistry(&config.Config{AgentHomeDir: workingDir, FilesystemScope: &config.FilesystemScope{
		SchemaVersion: 1, DefaultRootID: "workspace", Roots: []config.FilesystemRootPolicy{{ID: "workspace", Label: "Workspace", Path: workingDir, Kind: config.FilesystemRootCustom, Permissions: config.FilesystemPermissionSet{Read: true, Write: true}}},
	}})
	if err != nil {
		return parsedPatch{}, err
	}
	return applyParsedPatch(context.Background(), runPathScope{Registry: registry, WorkingDirAbs: workingDir}, parsed, nil)
}
