package ai

import (
	"strings"
	"testing"
)

func assertFlowerSystemPrompt(t *testing.T, prompt string) {
	t.Helper()
	const want = flowerIdentityIntroduction + "\n\n" + flowerResourceInstruction + "\n\n" + flowerRuleGuidance + "\n\n" + flowerHTMLPreviewInstruction + "\n\n" + flowerLocalFileLinks
	if prompt != want {
		t.Fatalf("core system prompt differs from its expected contract:\ngot: %q\nwant: %q", prompt, want)
	}
	for _, forbidden := range []string{"Proactively use", "Three.js", "For 3D scenes"} {
		if strings.Contains(prompt, forbidden) {
			t.Fatalf("HTML capability imposes guidance: %s", forbidden)
		}
	}
}

func assertPromptContains(t *testing.T, prompt string, want string) {
	t.Helper()
	if !strings.Contains(prompt, want) {
		t.Fatalf("prompt missing %q:\n%s", want, prompt)
	}
}

func assertPromptNotContains(t *testing.T, prompt string, forbidden string) {
	t.Helper()
	if strings.Contains(prompt, forbidden) {
		t.Fatalf("prompt unexpectedly contains %q:\n%s", forbidden, prompt)
	}
}

func TestFlowerPromptLocalFileLinkSyntax(t *testing.T) {
	prompt := buildFlowerSystemPrompt()
	for _, required := range []string{
		"Local-file Markdown links use full absolute paths",
		"angle brackets around destinations containing spaces or parentheses",
		"Link only to existing files",
		"do not use file:// URLs",
	} {
		if !strings.Contains(prompt, required) {
			t.Errorf("local-file link syntax missing %q", required)
		}
	}
}

func TestToolDefinitionsRetainTheirOperationContracts(t *testing.T) {
	contracts := map[string][]string{
		"okf_get_index":        {"Redeven repository knowledge"},
		"okf_search":           {"candidate summaries"},
		"okf_open":             {"Summary and the section catalog"},
		"image_read":           {"exactly one of file_path or a media:v1 locator", "reject target_id"},
		"subagent_manage":      {"direct child threads", "inherited history does not transfer ownership"},
		"subagent_report":      {"child task managed by your direct parent", "question, blocker", "automatically notifies the parent", "subagent_manage await, inspect or bounded wait"},
		"subagent_read_events": {"Completion events contain no final report", "subagent_manage await, inspect or bounded wait"},
	}
	for _, def := range builtInToolDefinitions() {
		required, ok := contracts[def.Name]
		if !ok {
			continue
		}
		for _, want := range required {
			if !strings.Contains(def.Description, want) {
				t.Errorf("%s definition omits %q", def.Name, want)
			}
		}
		if def.Name == "subagent_manage" {
			assertPromptContains(t, string(def.InputSchema), "1-5 English Title Case words")
		}
		delete(contracts, def.Name)
	}
	if len(contracts) != 0 {
		t.Fatalf("tool definitions missing: %v", contracts)
	}
}
