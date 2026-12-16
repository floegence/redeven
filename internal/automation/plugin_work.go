package automation

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/floegence/redeven/internal/automation/worksource"
)

// PluginWork retains an exact platform-issued binding, never a plugin-provided
// identity. The workflow is a visible authorization request, not an auto-grant.
type PluginWork struct {
	Binding     json.RawMessage `json:"-"`
	WorkID      string          `json:"work_id"`
	RequestID   string          `json:"request_id"`
	PayloadHash string          `json:"-"`
}

func pluginRequestKey(b worksource.Identity, work, request string) string {
	return stableID("plugin_", b.Instance, b.User, b.Environment, work, request)
}
func (s *Store) CreatePluginRequest(ctx context.Context, o Owner, raw json.RawMessage, work, request, instruction, material, dir string) (Workflow, error) {
	b, err := s.bindingIdentity(raw)
	if err != nil {
		return Workflow{}, err
	}
	if work == "" || request == "" || instruction == "" || len(instruction) > 16000 || len(material) > 64000 || material != "" && !json.Valid([]byte(material)) {
		return Workflow{}, ErrInvalid
	}
	key := pluginRequestKey(b, work, request)
	hash := stableID("", instruction, material)
	if existing, e := s.PluginRequest(ctx, o, raw, work, request); e == nil {
		if existing.Plugin.PayloadHash != hash {
			return Workflow{}, ErrConflict
		}
		return existing, nil
	} else if !errors.Is(e, ErrNotFound) {
		return Workflow{}, e
	}

	d := Definition{Title: work, Goal: instruction, WorkingDirectory: dir, MaxConcurrent: 1, TimeoutSeconds: 1800, Nodes: []Node{{ID: "analyze", Title: work, Kind: "agent", Instruction: instruction, Parameters: json.RawMessage(material), OutputSchema: json.RawMessage(`{"type":"object"}`)}}}
	return s.create(ctx, o, key, d, &PluginWork{Binding: raw, WorkID: work, RequestID: request, PayloadHash: hash}, nil)
}

func (s *Store) PluginRequest(ctx context.Context, o Owner, raw json.RawMessage, work, request string) (Workflow, error) {
	b, err := s.bindingIdentity(raw)
	if err != nil {
		return Workflow{}, err
	}
	w, err := s.Get(ctx, o, stableID("flow_", o.User, o.Environment, pluginRequestKey(b, work, request)))
	if err != nil {
		return w, err
	}
	if w.Plugin == nil {
		return Workflow{}, ErrNotFound
	}
	retained, err := s.bindingIdentity(w.Plugin.Binding)
	if err != nil {
		return Workflow{}, err
	}
	if retained.Instance != b.Instance || retained.Fingerprint != b.Fingerprint {
		return Workflow{}, ErrNotFound
	}
	return w, nil
}
func (s *Store) PluginRun(ctx context.Context, o Owner, w Workflow) (Run, error) {
	if w.Plugin == nil {
		return Run{}, ErrInvalid
	}
	rows, err := s.Runs(ctx, o, w.ID)
	if err != nil {
		return Run{}, err
	}
	if len(rows) == 0 {
		return Run{}, ErrNotFound
	}
	return rows[0], nil
}
func (s *Store) validatePluginPublication(w Workflow, g Grant) error {
	if w.Plugin == nil {
		return nil
	}
	identity, err := s.bindingIdentity(w.Plugin.Binding)
	if err != nil {
		return err
	}
	if len(g.Tools) != 0 || !identity.ExpiresAt.After(time.Now()) {
		return fmt.Errorf("%w: plugin work accepts provided material only and requires a live original grant", ErrUnauthorized)
	}
	return nil
}

func encodeWorkflow(w Workflow) string {
	type persisted struct {
		Workflow
		PluginBinding json.RawMessage `json:"plugin_binding,omitempty"`
		PluginHash    string          `json:"plugin_payload_hash,omitempty"`
	}
	w.TriggerStates = nil
	value := persisted{Workflow: w}
	if w.Plugin != nil {
		value.PluginBinding = w.Plugin.Binding
		value.PluginHash = w.Plugin.PayloadHash
	}
	raw, _ := json.Marshal(value)
	return string(raw)
}
func restoreWorkflowPrivate(raw string, w *Workflow) error {
	var value struct {
		PluginBinding json.RawMessage `json:"plugin_binding"`
		PluginHash    string          `json:"plugin_payload_hash"`
	}
	if err := json.Unmarshal([]byte(raw), &value); err != nil {
		return err
	}
	if w.Plugin != nil {
		if len(value.PluginBinding) == 0 || string(value.PluginBinding) == "null" {
			return ErrInvalid
		}
		w.Plugin.Binding = value.PluginBinding
		w.Plugin.PayloadHash = value.PluginHash
	}
	return nil
}
func (s *Store) SetPluginWorkPolicy(policy worksource.Policy) {
	s.pluginMu.Lock()
	defer s.pluginMu.Unlock()
	s.pluginPolicy = policy
}
func (s *Store) workPolicy() worksource.Policy {
	s.pluginMu.RLock()
	defer s.pluginMu.RUnlock()
	return s.pluginPolicy
}
func (s *Store) bindingIdentity(raw json.RawMessage) (worksource.Identity, error) {
	p := s.workPolicy()
	if p == nil {
		return worksource.Identity{}, ErrUnauthorized
	}
	identity, err := p.Identity(raw)
	if err != nil {
		return identity, fmt.Errorf("%w: %v", ErrInvalid, err)
	}
	return identity, nil
}
func (s *Store) ValidatePluginAuthority(ctx context.Context, o Owner, id string) error {
	w, err := s.Get(ctx, o, id)
	if err != nil {
		return err
	}
	if w.Plugin == nil {
		return nil
	}
	policy := s.workPolicy()
	if policy == nil {
		return ErrUnauthorized
	}
	return policy.ValidateContinuation(ctx, w.Plugin.Binding)
}
