package ai

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	fltools "github.com/floegence/floret/v7/tools"
)

func TestFlowerArgumentPreviewChunkBoundaries(t *testing.T) {
	integer := func(n int) *int { return &n }
	for _, test := range []struct {
		name, tool, raw string
		want            *fltools.ArgumentPreview
	}{
		{"write", "file_write", `{"file_path":"/missing/a.txt","content":"a\r\nb\n"}`, &fltools.ArgumentPreview{DisplayName: "a.txt", Additions: integer(2)}},
		{"empty", "file_write", `{"content":""}`, &fltools.ArgumentPreview{Additions: integer(0)}},
		{"unicode", "file_write", `{"content":"\u4e2d\ud83d\ude00\n中文😀","ignored":[true,null,{"content":"ignored"}]}`, &fltools.ArgumentPreview{Additions: integer(2)}},
		{"escaped", "file_write", `{"content":"quote: \" / \\ \t \b \f \r"}`, &fltools.ArgumentPreview{Additions: integer(1)}},
	} {
		t.Run(test.name, func(t *testing.T) {
			for split := 0; split <= len(test.raw); split++ {
				parse := flowerArgumentPreviewFactory(test.tool)()
				if _, err := parse(test.raw[:split], false); err != nil {
					t.Fatalf("split %d: %v", split, err)
				}
				got, err := parse(test.raw[split:], true)
				if err != nil || !reflect.DeepEqual(got, test.want) {
					t.Fatalf("split %d: got %#v, %v; want %#v", split, got, err, test.want)
				}
			}
			parse := flowerArgumentPreviewFactory(test.tool)()
			for i := range len(test.raw) {
				got, err := parse(test.raw[i:i+1], i == len(test.raw)-1)
				if err != nil {
					t.Fatalf("byte %d: %v", i, err)
				}
				if i == len(test.raw)-1 && !reflect.DeepEqual(got, test.want) {
					t.Fatalf("bytewise got %#v; want %#v", got, test.want)
				}
			}
		})
	}
}

func TestFlowerArgumentPreviewPatchFormats(t *testing.T) {
	for _, patch := range []string{
		"*** Begin Patch\n*** Update File: missing.txt\n--- header-like content\n+++ header-like content\n context\n*** Add File: second.txt\n+\n+text\n*** End Patch",
		"diff --git a/missing.txt b/missing.txt\r\n--- a/missing.txt\r\n+++ b/missing.txt\r\n@@ -1,2 +1,2 @@\r\n--- header-like content\r\n+++ header-like content\r\n context\r\ndiff --git a/second.txt b/second.txt\r\n--- /dev/null\r\n+++ b/second.txt\r\n@@ -0,0 +1,2 @@\r\n+\r\n+text",
	} {
		raw, _ := json.Marshal(map[string]string{"input": patch})
		parse := flowerArgumentPreviewFactory("file_apply_patch")()
		for i := range len(raw) {
			got, err := parse(string(raw[i:i+1]), i == len(raw)-1)
			if err != nil {
				t.Fatal(err)
			}
			if i == len(raw)-1 && (got.Additions == nil || *got.Additions != 3 || got.Deletions == nil || *got.Deletions != 1) {
				t.Fatalf("counts %#v", got)
			}
		}
	}
}

func TestFlowerArgumentPreviewPartialAndIsolation(t *testing.T) {
	first, second := flowerArgumentPreviewFactory("file_write")(), flowerArgumentPreviewFactory("file_write")()
	got, err := first(`{"content":"a\nb`, false)
	if err != nil || got.Additions == nil || *got.Additions != 2 || got.Deletions != nil {
		t.Fatalf("partial %#v %v", got, err)
	}
	other, err := second(`{"content":"one"}`, true)
	if err != nil || other.Additions == nil || *other.Additions != 1 || other.Deletions != nil {
		t.Fatalf("independent %#v %v", other, err)
	}
	got, err = first(`\nc"}`, true)
	if err != nil || *got.Additions != 3 || got.Deletions != nil {
		t.Fatalf("complete %#v %v", got, err)
	}
	if flowerArgumentPreviewFactory("file.read") != nil {
		t.Fatal("read tool must not register a mutation preview")
	}
}

func TestFlowerArgumentPreviewNamesArriveBeforeArgumentsComplete(t *testing.T) {
	for _, tool := range []string{"file_write"} {
		t.Run(tool, func(t *testing.T) {
			parse := flowerArgumentPreviewFactory(tool)()
			preview, err := parse(`{"file_path":"src/exam`, false)
			if err != nil || preview.DisplayName != "" {
				t.Fatalf("incomplete path: %#v, %v", preview, err)
			}
			preview, err = parse(`ple.ts",`, false)
			if err != nil || preview.DisplayName != "example.ts" {
				t.Fatalf("complete path before body: %#v, %v", preview, err)
			}
		})
	}
}

func TestFlowerArgumentPreviewLongBodyFirstKeepsProgressUntilPathArrives(t *testing.T) {
	body := strings.Repeat("long body line\n", 4096)
	encoded, _ := json.Marshal(body)
	parse := flowerArgumentPreviewFactory("file_write")()
	prefix := `{"content":` + string(encoded)
	for start := 0; start < len(prefix); start += 137 {
		end := min(start+137, len(prefix))
		preview, err := parse(prefix[start:end], false)
		if err != nil || preview.DisplayName != "" {
			t.Fatalf("body-first preview=%#v err=%v", preview, err)
		}
		if end == len(prefix) && (preview.Additions == nil || *preview.Additions != 4096) {
			t.Fatalf("line progress missing: %#v", preview)
		}
	}
	preview, err := parse(`,"ignored":{"file_path":"wrong.txt"},"file_path":"src/\u4e2d`, false)
	if err != nil || preview.DisplayName != "" {
		t.Fatalf("incomplete escaped path: %#v %v", preview, err)
	}
	preview, err = parse(`\u6587\ud83d\ude00.txt"`, false)
	if err != nil || preview.DisplayName != "中文😀.txt" || *preview.Additions != 4096 {
		t.Fatalf("late complete path: %#v %v", preview, err)
	}
	preview, err = parse(`}`, true)
	if err != nil || preview.DisplayName != "中文😀.txt" {
		t.Fatalf("final preview: %#v %v", preview, err)
	}
}

func TestFlowerArgumentPreviewPatchNamesStreamFromCompleteHeaders(t *testing.T) {
	parse := flowerArgumentPreviewFactory("file_apply_patch")()
	for _, step := range []struct{ delta, name string }{
		{`{"input":"*** Begin Patch\n*** Update File: src/exam`, ""},
		{`ple.ts\n@@\n-old\n+new`, "example.ts"},
		{`\n*** Add File: src/second.ts`, "example.ts"},
		{`\n+second`, "example.ts (+1)"},
		{`\n*** Delete File: src/removed.ts\n`, "example.ts (+2)"},
		{`*** End Patch"}`, "example.ts (+2)"},
	} {
		preview, err := parse(step.delta, false)
		if err != nil || preview.DisplayName != step.name {
			t.Fatalf("delta %q: %#v, %v; want %q", step.delta, preview, err, step.name)
		}
	}
}

func TestFlowerArgumentPreviewPatchNamesRespectPatchStructure(t *testing.T) {
	for _, test := range []struct{ name, patch, want string }{
		{"move", "*** Begin Patch\n*** Update File: src/old.ts\n*** Move to: src/new.ts\n@@\n-old\n+new\n*** End Patch", "old.ts → new.ts"},
		{"body and duplicates", "*** Begin Patch\n*** Add File: src/real.ts\n+*** Update File: fake.ts\n+*** Delete File: fake.ts\n*** Update File: src/real.ts\n@@\n-old\n+new\n*** End Patch", "real.ts"},
		{"unicode", "*** Begin Patch\r\n*** Delete File: src/中文😀.ts\r\n*** End Patch", "中文😀.ts"},
		{"no canonical envelope", "*** Update File: fake.ts\n+text", ""},
		{"after end", "*** Begin Patch\n*** Delete File: real.ts\n*** End Patch\n*** Delete File: fake.ts\n", "real.ts"},
		{"invalid path", "*** Begin Patch\n*** Update File: ../outside.ts\n*** Add File: /\n+text\n*** End Patch", ""},
		{"absolute rename", "*** Begin Patch\n*** Update File: /private/source/old.ts\n*** Move to: /private/target/new.ts\n@@\n-old\n+new\n*** End Patch", "old.ts → new.ts"},
		{"unified add and delete", "diff --git a/first.ts b/first.ts\n--- /dev/null\n+++ b/first.ts\n@@ -0,0 +1 @@\n+new\ndiff --git a/second.ts b/second.ts\n--- a/second.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n", "first.ts (+1)"},
		{"unified rename", "diff --git a/old.ts b/new.ts\n@@ -1 +1 @@\n-old\n+new\n", "old.ts → new.ts"},
		{"final header without newline", "diff --git a/path/file.ts b/path/file.ts", "file.ts"},
		{"identical basenames", "*** Begin Patch\n*** Delete File: /one/same.ts\n*** Delete File: /two/same.ts\n*** End Patch", "same.ts (+1)"},
		{"unsafe display characters", "*** Begin Patch\n*** Delete File: /private/file\u202etxt\n*** End Patch", ""},
		{"unified header-like content", "diff --git a/stub b/stub\n--- a/right.ts\tdate\n+++ b/right.ts\tdate\n@@ -1 +1 @@\n--- fake.ts\n+++ other.ts\n", "right.ts"},
	} {
		t.Run(test.name, func(t *testing.T) {
			raw, _ := json.Marshal(map[string]string{"input": test.patch})
			parse := flowerArgumentPreviewFactory("file_apply_patch")()
			for i := range len(raw) {
				preview, err := parse(string(raw[i:i+1]), i == len(raw)-1)
				if err != nil {
					t.Fatal(err)
				}
				if i == len(raw)-1 && preview.DisplayName != test.want {
					t.Fatalf("got %q; want %q", preview.DisplayName, test.want)
				}
			}
		})
	}
}

func TestFlowerPatchPreviewNamesAbsoluteTargetBeforeBody(t *testing.T) {
	parse := flowerArgumentPreviewFactory("file_apply_patch")()
	for _, step := range []struct {
		delta, name string
		adds        int
	}{
		{`{"input":"*** Begin Patch\n*** Update File: /workspace/reports/rep`, "", 0},
		{`ort.md\n`, "report.md", 0},
		{`@@\n` + strings.Repeat(`+line\n`, 22), "report.md", 22},
	} {
		preview, err := parse(step.delta, false)
		if err != nil || preview.DisplayName != step.name || preview.Additions == nil || *preview.Additions != step.adds || preview.Deletions == nil || *preview.Deletions != 0 {
			t.Fatalf("expected %q +%d/-0, got %+v (%v)", step.name, step.adds, preview, err)
		}
	}
}

func TestFlowerArgumentPreviewRejectsMalformedAndBoundedInput(t *testing.T) {
	for _, raw := range []string{
		`{"content":"a","content":"b"}`, `{"content":1}`, `{"content":"bad\q"}`,
		`{"content":"\ud800x"}`, `{"content":"\udc00"}`, `{"content":"open`,
		`{"content":"ok",}`, `{"content":"ok"} false`, `{"ignored":[1,]}`, `[]`,
		`{"content":"` + strings.Repeat("x", maxFlowerArgumentPreviewBytes) + `"}`,
		`{"ignored":` + strings.Repeat("[", 65) + strings.Repeat("]", 65) + `}`,
	} {
		if _, err := flowerArgumentPreviewFactory("file_write")()(raw, true); err == nil {
			t.Fatalf("accepted malformed input %.80q", raw)
		}
	}
}

func TestFlowerArgumentPreviewPatchNamesStayBounded(t *testing.T) {
	var patch strings.Builder
	patch.WriteString("*** Begin Patch\n")
	for i := range 1000 {
		patch.WriteString("*** Delete File: src/" + strings.Repeat("x", i+1) + ".ts\n")
	}
	patch.WriteString("*** End Patch")
	raw, _ := json.Marshal(map[string]string{"input": patch.String()})
	preview, err := flowerArgumentPreviewFactory("file_apply_patch")()(string(raw), true)
	if err != nil || preview.DisplayName != "x.ts (+999)" {
		t.Fatalf("unbounded display name: %#v, %v", preview, err)
	}
}
