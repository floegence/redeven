package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
)

// Field locators identify data; they never grant authorization or execution.
func (s *Service) GetFlowerActivityStructure(ctx context.Context, meta *session.Meta, threadID string, input flruntime.ThreadActivityStructureInput) (flruntime.ThreadActivityStructurePage, error) {
	scope, err := s.flowerHistoryScope(ctx, meta, threadID)
	if err != nil {
		return flruntime.ThreadActivityStructurePage{}, err
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadActivityStructureReader)
	if !ok {
		return flruntime.ThreadActivityStructurePage{}, errors.New("published Floret activity structure contract is unavailable")
	}
	input.ThreadID = identity.ThreadID(threadID)
	return reader.ActivityStructure(ctx, scope, input)
}

func (s *Service) GetFlowerActivityField(ctx context.Context, meta *session.Meta, threadID string, input flruntime.ThreadActivityFieldInput) (flruntime.ThreadActivityFieldChunk, error) {
	scope, err := s.flowerHistoryScope(ctx, meta, threadID)
	if err != nil {
		return flruntime.ThreadActivityFieldChunk{}, err
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadActivityFieldReader)
	if !ok {
		return flruntime.ThreadActivityFieldChunk{}, errors.New("published Floret activity field contract is unavailable")
	}
	input.ThreadID = identity.ThreadID(threadID)
	return reader.ReadActivityField(ctx, scope, input)
}

// GetFlowerActivityValue reads one complete bounded subtree from one snapshot.
func (s *Service) GetFlowerActivityValue(ctx context.Context, meta *session.Meta, threadID string, input flruntime.ThreadActivityValueInput) (flruntime.ThreadActivityValue, error) {
	scope, err := s.flowerHistoryScope(ctx, meta, threadID)
	if err != nil {
		return flruntime.ThreadActivityValue{}, err
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadActivityValueReader)
	if !ok {
		return flruntime.ThreadActivityValue{}, errors.New("published Floret activity value contract is unavailable")
	}
	input.ThreadID = identity.ThreadID(threadID)
	value, err := reader.ReadActivityValue(ctx, scope, input)
	if err == nil && input.Path == "" && slices.Contains(input.Fields, "target_refs") {
		var members map[string]json.RawMessage
		if err := json.Unmarshal(value.Value, &members); err != nil {
			return flruntime.ThreadActivityValue{}, err
		}
		if raw, ok := members["target_refs"]; ok {
			var refs []any
			if err := json.Unmarshal(raw, &refs); err != nil {
				return flruntime.ThreadActivityValue{}, err
			}
			members["target_refs"], err = json.Marshal(sanitizeActivityTargetRefsValue(refs))
			if err == nil {
				value.Value, err = json.Marshal(members)
			}
		}
	}
	if err != nil || input.Path != "/payload" {
		return value, err
	}
	// Older windows can still request a canonical-only key. Keep the atomic
	// result and its typed nested targets, but never forward private payload keys.
	if input.Fields == nil || slices.ContainsFunc(input.Fields, activityPayloadForbiddenKey) {
		var members map[string]json.RawMessage
		if err := json.Unmarshal(value.Value, &members); err != nil {
			return flruntime.ThreadActivityValue{}, err
		}
		changed := false
		for key := range members {
			if activityPayloadForbiddenKey(key) {
				delete(members, key)
				changed = true
			}
		}
		if changed {
			value.Value, err = json.Marshal(members)
		}
	}
	if slices.ContainsFunc(input.TextFields, activityPayloadForbiddenKey) {
		value.TextFields = slices.DeleteFunc(slices.Clone(value.TextFields), func(field flruntime.ThreadActivityField) bool {
			return activityPayloadForbiddenKey(strings.TrimPrefix(field.Path, "/payload/"))
		})
	}
	return value, err
}
