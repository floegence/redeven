package ai

import (
	"context"
	"github.com/floegence/redeven/internal/config"
	"reflect"
)

type pluginConversationPreferences struct {
	ModelID            string                      `json:"model_id,omitempty"`
	PermissionType     string                      `json:"permission_type,omitempty"`
	WorkingDir         string                      `json:"working_dir,omitempty"`
	ReasoningSelection config.AIReasoningSelection `json:"reasoning_selection,omitempty"`
}

func (p pluginConversationPreferences) matches(other pluginConversationPreferences) bool {
	return (p.ModelID == "" || p.ModelID == other.ModelID) && (p.PermissionType == "" || p.PermissionType == other.PermissionType) && (p.WorkingDir == "" || p.WorkingDir == other.WorkingDir) && (reflect.DeepEqual(p.ReasoningSelection, config.AIReasoningSelection{}) || reflect.DeepEqual(p.ReasoningSelection, other.ReasoningSelection))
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
	conversation, _, err := c.service.openPluginConversation(ctx, c.meta, c.owner, c.bindingID, in.Key, in.Title, &in.Preferences)
	return pluginConversationIdentity{ConversationID: conversation.ID, ThreadID: conversation.ThreadID, Revision: conversation.Revision}, err
}
