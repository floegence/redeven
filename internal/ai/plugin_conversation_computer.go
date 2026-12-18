package ai

import (
	"context"
	"strings"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

// Only the authenticated parent can change computer authorization or targets.
// Thread identity always comes from its owned conversation, never a UI path.
type PluginFlowerComputerRequest struct {
	PluginFlowerConfigurationScope
	Operation    string         `json:"operation"`
	Access       ComputerAccess `json:"access,omitempty"`
	CandidateRef string         `json:"candidate_ref,omitempty"`
	TargetID     string         `json:"target_id,omitempty"`
	CDPURL       string         `json:"cdp_url,omitempty"`
}

func (s *Service) ConfigurePluginFlowerComputer(ctx context.Context, meta *session.Meta, in PluginFlowerComputerRequest) (any, error) {
	if s.temporaryParent == nil && strings.HasPrefix(in.ConversationID, "pft_") {
		child, release, err := s.temporaryDialog(ctx, meta, in.PluginFlowerConfigurationScope)
		if err != nil {
			return nil, err
		}
		defer release()
		return child.ConfigurePluginFlowerComputer(ctx, meta, in)
	}
	ctx, binding, err := s.pluginConfigurationContext(ctx, meta, in.PluginFlowerConfigurationScope)
	if err != nil {
		return nil, err
	}
	conversation, err := s.pluginFlower.Conversation(ctx, binding.Owner, binding.ID, in.ConversationID)
	if err != nil {
		return nil, err
	}
	if err := s.requirePluginThreadWritable(ctx, conversation.ThreadID); err != nil {
		return nil, err
	}
	switch in.Operation {
	case "access.get":
		return s.ComputerAccess(ctx, meta, conversation.ThreadID)
	case "access.set":
		return pluginEmpty{}, s.SetComputerAccess(ctx, meta, conversation.ThreadID, in.Access)
	case "candidates.list":
		return s.ComputerCandidates(ctx, meta, conversation.ThreadID, "")
	case "candidates.discover":
		return s.ComputerBrowserCandidates(ctx, meta, conversation.ThreadID, in.CDPURL)
	case "candidate.select":
		return s.SelectComputerCandidate(ctx, meta, conversation.ThreadID, in.CandidateRef)
	case "target.reveal":
		return pluginEmpty{}, s.RevealComputerTarget(ctx, meta, conversation.ThreadID, in.TargetID)
	default:
		return nil, pluginflower.ErrInvalid
	}
}

func pluginComputerRead[I, O any](fn func(*Service, context.Context, *session.Meta, string, I) (O, error)) pluginClientOperation {
	return pluginThreadOperation("read", func(s *Service, ctx context.Context, meta *session.Meta, id string, in I) (O, error) {
		var zero O
		scope, ok := pluginScope(ctx)
		if !ok {
			return zero, pluginflower.ErrUnavailable
		}
		binding, err := s.pluginFlower.Get(ctx, scope.Owner, scope.BindingID)
		if err != nil {
			return zero, err
		}
		profile, err := pluginflower.DecodeProfile(binding.Profile)
		if err != nil {
			return zero, err
		}
		grants, err := pluginflower.DecodeGrants(binding.Grants, profile)
		if err != nil {
			return zero, err
		}
		for _, name := range grants.HostTools {
			if strings.HasPrefix(name, "computer_") || strings.HasPrefix(name, "browser_") {
				return fn(s, ctx, meta, id, in)
			}
		}
		return zero, pluginflower.ErrUnavailable
	})
}
