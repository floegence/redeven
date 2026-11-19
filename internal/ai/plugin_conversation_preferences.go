package ai

import (
	"context"
	"encoding/json"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
	"reflect"
)

func init() {
	pluginFlowerClientOperations["preferences.get"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, _ pluginEmpty) (pluginflower.ConversationPreferences, error) {
		return c.service.pluginFlower.ConversationPreferences(ctx, c.owner, c.bindingID)
	})
	pluginFlowerClientOperations["preferences.patch"] = pluginOperation("write", func(ctx context.Context, c pluginClientScope, patch ConversationPreferencePatch) (pluginflower.ConversationPreferences, error) {
		if err := requireRWX(c.meta); err != nil {
			return pluginflower.ConversationPreferences{}, err
		}
		if patch.WorkingDir != nil {
			if _, err := c.workspaceScope(ctx); err != nil {
				return pluginflower.ConversationPreferences{}, err
			}
		}
		followDefault := patch.ModelID != nil && *patch.ModelID == ""
		if followDefault {
			patch.ModelID = nil
		}
		update, err := c.service.validateConversationPreferencePatch(ctx, c.meta, patch)
		if err != nil {
			return pluginflower.ConversationPreferences{}, err
		}
		current, err := c.service.pluginFlower.ConversationPreferences(ctx, c.owner, c.bindingID)
		if err != nil {
			return current, err
		}
		if followDefault {
			current.ModelID = ""
		} else if update.ModelID != nil {
			current.ModelID = *update.ModelID
		}
		if update.WorkingDir != nil {
			current.WorkingDir = *update.WorkingDir
		}
		if update.Reasoning != nil {
			var selection config.AIReasoningSelection
			if err := json.Unmarshal([]byte(update.Reasoning.SelectionJSON), &selection); err != nil {
				return current, err
			}
			current.ReasoningByModel[update.Reasoning.ModelID] = selection
		}
		return c.service.pluginFlower.SaveConversationPreferences(ctx, c.owner, c.bindingID, update.ExpectedRevision, current)
	})
}

type pluginConversationPreferences struct {
	HostAgent          bool                        `json:"host_agent,omitempty"`
	ModelID            string                      `json:"model_id,omitempty"`
	PermissionType     string                      `json:"permission_type,omitempty"`
	WorkingDir         *string                     `json:"working_dir,omitempty"`
	ReasoningSelection config.AIReasoningSelection `json:"reasoning_selection,omitempty"`
}

func (p pluginConversationPreferences) matches(other pluginConversationPreferences) bool {
	return (p.ModelID == "" || p.ModelID == other.ModelID) && (p.PermissionType == "" || p.PermissionType == other.PermissionType) && (p.WorkingDir == nil || other.WorkingDir != nil && *p.WorkingDir == *other.WorkingDir) && (reflect.DeepEqual(p.ReasoningSelection, config.AIReasoningSelection{}) || reflect.DeepEqual(p.ReasoningSelection, other.ReasoningSelection))
}
func pluginPermissionWithin(requested, ceiling string) bool {
	rank := map[string]int{"readonly": 1, "approval_required": 2, "full_access": 3}
	if ceiling == "" {
		ceiling = "approval_required"
	}
	return rank[requested] > 0 && rank[requested] <= rank[ceiling]
}

type pluginConversationOpenInput struct {
	Key         string                        `json:"key"`
	Title       string                        `json:"title,omitempty"`
	Preferences pluginConversationPreferences `json:"preferences"`
}

func openPluginClientConversation(ctx context.Context, c pluginClientScope, in pluginConversationOpenInput) (pluginConversationIdentity, error) {
	if in.Preferences.HostAgent {
		return pluginConversationIdentity{}, pluginflower.ErrInvalid
	}
	conversation, _, err := c.service.openPluginConversation(ctx, c.meta, c.owner, c.bindingID, in.Key, in.Title, &in.Preferences)
	return pluginConversationIdentity{ConversationID: conversation.ID, ThreadID: conversation.ThreadID, Revision: conversation.Revision}, err
}
