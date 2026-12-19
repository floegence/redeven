package ai

import (
	"slices"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/projects"
)

func TestWorkerNativeDelegation(t *testing.T) {
	for id, want := range map[string][]string{"codex": {"--no-daemon", "exec", "-"}, "pi": {"--mode", "rpc"}, "opencode": {"run", "--standalone", "--format", "json"}, "claude_code": {"--print", "--output-format", "json"}, "antigravity": {"--no-server", "--input-format", "stream-json", "--output-format", "stream-json"}} {
		t.Run(id, func(t *testing.T) {
			req := workerAgentStartRequest{WorkerID: id, Task: "Implement the change.", Scope: &projects.DeliveryScope{}}
			args, err := workerAgentInvocation(workerAgentCLI{id: id})
			if err != nil {
				t.Fatal(err)
			}
			prompt := buildWorkerAgentPrompt(req)
			text := strings.Join(args, " ") + " " + prompt
			for _, token := range []string{"redeven MCP", "verify=true", "mcp__redeven", "builtin:mcp", "--no-tools"} {
				if strings.Contains(text, token) {
					t.Errorf("unexpected workspace protocol %q", token)
				}
			}
			if !slices.Equal(args, want) || strings.Contains(prompt, "Do not use network") {
				t.Errorf("expected native CLI defaults, got %q, %q", args, prompt)
			}
			if strings.Count(prompt, req.Task) != 1 {
				t.Error("expected one assignment")
			}
		})
	}
}

func TestWorkerVerificationBelongsToApprovedCopy(t *testing.T) {
	for _, tc := range []struct {
		command         string
		approved, valid bool
	}{
		{"", false, true}, {"", true, false}, {" ", true, false}, {"exit 1", false, false}, {"test -s result", true, true}, {"test\x00", true, false}, {strings.Repeat("a", 8193), true, false},
	} {
		request := workerAgentStartRequest{WorkerID: "codex", VerificationCommand: tc.command}
		if tc.approved {
			request.Scope = &projects.DeliveryScope{}
		}
		if (request.validateVerification() == nil) != tc.valid {
			t.Errorf("command length=%d approved=%v", len(tc.command), tc.approved)
		}
		if tc.valid && tc.approved && strings.Contains(buildWorkerAgentPrompt(request), tc.command) {
			t.Error("independent check leaked to Worker")
		}
	}
}
