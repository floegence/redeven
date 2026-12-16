package automation

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

func (s *Store) WorkflowForThread(ctx context.Context, o Owner, thread string) (Workflow, ThreadBinding, error) {
	binding, e := s.ForThread(ctx, o, thread)
	if e != nil {
		return Workflow{}, binding, e
	}
	w, e := s.Get(ctx, o, binding.WorkflowID)
	return w, binding, e
}
func ValidateOutput(schema, data json.RawMessage) error {
	if !json.Valid(data) {
		return ErrInvalid
	}
	if len(schema) == 0 {
		return nil
	}
	return validateJSONSchema(schema, data)
}

// RecoveryContext is included directly in the admitted task, even when the shared
// brief is full. It grants no additional tools, targets or effect authority.
func (r Run) RecoveryContext(a Attempt) string {
	if len(r.Retries) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("\nThis run is recovering failed work. Preserve confirmed successful work. Inspect retained evidence and files before acting; a failed attempt may have performed effects. Do not repeat an uncertain effect or broaden the assigned task.\n")
	for _, previous := range r.Attempts {
		if previous.NodeID == a.NodeID && previous.ItemID() == a.ItemID() && previous.Invalidated {
			fmt.Fprintf(&b, "Prior attempt %d: outcome=%s; thread=%s; files=%s\n", previous.Number, previous.State, previous.ThreadID, previous.Directory)
		}
	}
	if text := r.Retries[len(r.Retries)-1].Instruction; text != "" {
		fmt.Fprintf(&b, "User recovery guidance (within the pinned workflow and existing permissions):\n%s\n", text)
	}
	b.WriteString("Read automation_read_context for retained results and earlier guidance. Fixed tool names and arguments remain exact.\n")
	return b.String()
}
