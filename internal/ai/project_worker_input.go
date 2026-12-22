package ai

import (
	"context"
	"strings"
	"sync/atomic"

	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/projects"
)

// A private agent can only report a blocker. The coordinator decides whether
// it already has the information or should publish a project question.
type workerInputNeeded struct {
	Disposition string   `json:"disposition"`
	Reason      string   `json:"reason"`
	Missing     []string `json:"missing"`
	Effect      string   `json:"effect_state"`
	Evidence    []string `json:"evidence_refs,omitempty"`
}

func (b *workerInputNeeded) Error() string { return b.Reason }

const workerInputTool = "worker_needs_input"

func recordWorkerInput(target *atomic.Pointer[workerInputNeeded], args map[string]any) error {
	var b workerInputNeeded
	if decodeAutomationArgs(args, &b) != nil || b.Disposition != "" || strings.TrimSpace(b.Reason) == "" || len(b.Reason) > 512 || len(b.Missing) == 0 || len(b.Missing) > 8 || len(b.Evidence) > 8 {
		return projects.ErrInvalid
	}
	if b.Effect != "no_change" && b.Effect != "changed" && b.Effect != "unknown" {
		return projects.ErrInvalid
	}
	for _, list := range [][]string{b.Missing, b.Evidence} {
		for _, value := range list {
			if strings.TrimSpace(value) == "" || len(value) > 256 {
				return projects.ErrInvalid
			}
		}
	}
	b.Disposition = "needs_input"
	if !target.CompareAndSwap(nil, &b) {
		return projects.ErrConflict
	}
	return nil
}
func workerInputReportTool(snapshot PermissionSnapshot, target *atomic.Pointer[workerInputNeeded]) (fltools.Tool, error) {
	text := map[string]any{"type": "string"}
	list := map[string]any{"type": "array", "items": text, "maxItems": 8}
	def, err := floretToolDefinitionForSnapshot(ToolDef{Name: workerInputTool, Source: "builtin", Namespace: "builtin.project_worker", Description: "Report missing information to the coordinating role once and finish. State the missing facts, known effects and evidence references. Never request credentials, grant access or contact a user.", Capabilities: []ToolCapabilityClass{ToolCapabilityReadonlyLocal}, InputSchema: toolSchemaRaw(map[string]any{"type": "object", "additionalProperties": false, "properties": map[string]any{"reason": text, "missing": list, "effect_state": map[string]any{"type": "string", "enum": []string{"no_change", "changed", "unknown"}}, "evidence_refs": list}, "required": []string{"reason", "missing", "effect_state"}})}, snapshot)
	if err != nil {
		return fltools.Tool{}, err
	}
	return fltools.Define[map[string]any](def, nil, floretToolResources, func(_ context.Context, inv fltools.Invocation[map[string]any]) (fltools.Result, error) {
		if err := recordWorkerInput(target, inv.Args); err != nil {
			return fltools.Result{}, err
		}
		return fltools.Result{Text: "Blocker recorded for the coordinator. End the attempt now."}, nil
	}), nil
}
