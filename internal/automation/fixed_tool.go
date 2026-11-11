package automation

import (
	"context"
	"encoding/json"
	"reflect"
)

type FixedInvocation struct {
	TurnID string `json:"turn_id"`
	RunID  string `json:"run_id"`
	CallID string `json:"call_id"`
}

// BindFixedInvocation narrows the published authority to one exact canonical
// invocation. Floret alone records whether the effect happened and its result.
func (s *Store) BindFixedInvocation(ctx context.Context, o Owner, id, attempt, name string, args json.RawMessage, invocation FixedInvocation) error {
	_, err := s.UpdateRun(ctx, o, id, func(r *Run) error {
		for i := range r.Attempts {
			a := &r.Attempts[i]
			if a.ID != attempt {
				continue
			}
			n, ok := r.Node(a.NodeID)
			if !ok || n.Tool == "" || r.Definition.Format != FlowFormat {
				return nil
			}
			if a.Invalidated || a.State != "submitted" || r.CancelRequested {
				return ErrConflict
			}
			var actual, expected any
			if json.Unmarshal(args, &actual) != nil || json.Unmarshal(n.Parameters, &expected) != nil || name != n.Tool || !reflect.DeepEqual(actual, expected) {
				return ErrUnauthorized
			}
			if a.FixedInvocation != nil {
				if *a.FixedInvocation != invocation {
					return ErrConflict
				}
				return nil
			}
			a.FixedInvocation = &invocation
			return nil
		}
		return ErrNotFound
	})
	return err
}
