package automation

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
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
			actual, actualErr := normalizeRunInput(args)
			expected, expectedErr := normalizeRunInput(n.Parameters)
			if actualErr != nil || expectedErr != nil || name != n.Tool || !bytes.Equal(actual, expected) {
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

// RetainFixedToolResult keeps full canonical output in the run workspace. It is
// a copy of observed evidence, never permission to replay the tool invocation.
func (s *Store) RetainFixedToolResult(r Run, a Attempt, data json.RawMessage) (string, error) {
	if a.FixedInvocation == nil || !identityPattern.MatchString(a.ID) || !json.Valid(data) {
		return "", ErrInvalid
	}
	root, err := s.openWorkspace(r)
	if err != nil {
		return "", err
	}
	defer root.Close()
	name := filepath.Join("shared", a.ID+"-tool-result.json")
	if existing, err := root.ReadFile(name); err == nil {
		if !bytes.Equal(existing, data) {
			return "", ErrConflict
		}
		return filepath.ToSlash(name), nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	temporary := name + "." + rand.Text() + ".tmp"
	defer root.Remove(temporary)
	file, err := root.OpenFile(temporary, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return "", err
	}
	_, err = file.Write(data)
	if err == nil {
		err = file.Sync()
	}
	err = errors.Join(err, file.Close())
	if err != nil {
		return "", err
	}
	if err := root.Rename(temporary, name); err != nil {
		return "", err
	}
	return filepath.ToSlash(name), nil
}
