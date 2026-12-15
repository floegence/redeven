package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

// ConversationPreferences are personal defaults and composer choices scoped to an environment.
type ConversationPreferences struct {
	ComposerPredictions bool                                   `json:"composer_predictions"`
	ModelID             string                                 `json:"model_id,omitempty"`
	WorkingDir          string                                 `json:"working_dir,omitempty"`
	ReasoningByModel    map[string]config.AIReasoningSelection `json:"reasoning_by_model"`
	Revision            int64                                  `json:"revision"`
}

type ConversationPreferencePatch struct {
	ComposerPredictions *bool                            `json:"composer_predictions,omitempty"`
	ExpectedRevision    *int64                           `json:"expected_revision"`
	ModelID             *string                          `json:"model_id,omitempty"`
	WorkingDir          *string                          `json:"working_dir,omitempty"`
	Reasoning           *ConversationReasoningPreference `json:"reasoning,omitempty"`
}

type ConversationReasoningPreference struct {
	ModelID   string                      `json:"model_id"`
	Selection config.AIReasoningSelection `json:"selection"`
}

func conversationPreferenceScope(meta *session.Meta) threadstore.ConversationPreferenceScope {
	owner := meta.PersonalOwner()
	return threadstore.ConversationPreferenceScope{NamespacePublicID: owner.Namespace, EndpointID: owner.Environment, UserPublicID: owner.User}
}

func conversationPreferencesView(stored threadstore.ConversationPreferences) (ConversationPreferences, error) {
	view := ConversationPreferences{ComposerPredictions: stored.ComposerPredictions, ModelID: stored.ModelID, WorkingDir: stored.WorkingDir, Revision: stored.Revision, ReasoningByModel: map[string]config.AIReasoningSelection{}}
	for modelID, body := range stored.ReasoningByModel {
		var selection config.AIReasoningSelection
		if err := json.Unmarshal([]byte(body), &selection); err != nil {
			return view, fmt.Errorf("decode reasoning preference: %w", err)
		}
		view.ReasoningByModel[modelID] = selection
	}
	return view, nil
}

func (s *Service) GetConversationPreferences(ctx context.Context, meta *session.Meta) (ConversationPreferences, error) {
	if err := requireRead(meta); err != nil {
		return ConversationPreferences{}, err
	}
	db := s.snapshotThreadStore()
	if db == nil {
		return ConversationPreferences{}, errors.New("threads store not ready")
	}
	stored, err := db.GetConversationPreferences(ctx, conversationPreferenceScope(meta))
	if err != nil {
		return ConversationPreferences{}, err
	}
	return s.effectiveConversationPreferences(stored)
}

func (s *Service) effectiveConversationPreferences(stored threadstore.ConversationPreferences) (ConversationPreferences, error) {
	view, err := conversationPreferencesView(stored)
	s.mu.Lock()
	cfg := s.cfg
	s.mu.Unlock()
	if err == nil && view.ModelID != "" && cfg.ConfiguredModelsOnly() && !s.modelCatalogs.resolve(cfg).IsAllowedModelID(view.ModelID) {
		view.ModelID = cfg.CurrentModelID
	}
	return view, err
}

func (s *Service) validateConversationPreferenceModel(ctx context.Context, meta *session.Meta, modelID string) error {
	if modelID == "" {
		return errors.New("missing model_id")
	}
	s.mu.Lock()
	cfg := s.cfg
	s.mu.Unlock()
	cfg, err := s.sessionConfigForModel(ctx, meta, cfg, modelID)
	if err != nil {
		return err
	}
	cfg = s.modelCatalogs.resolve(cfg)
	if cfg != nil && cfg.IsAllowedModelID(modelID) {
		return nil
	}
	allowed, err := s.desktopModelSourceModelAllowed(ctx, modelID)
	if err != nil {
		return err
	}
	if !allowed {
		return fmt.Errorf("model not allowed: %s", modelID)
	}
	return nil
}

func (s *Service) PatchConversationPreferences(ctx context.Context, meta *session.Meta, patch ConversationPreferencePatch) (ConversationPreferences, error) {
	if err := requireRWX(meta); err != nil {
		return ConversationPreferences{}, err
	}
	if patch.ExpectedRevision == nil {
		return ConversationPreferences{}, errors.New("missing expected_revision")
	}
	db := s.snapshotThreadStore()
	if db == nil {
		return ConversationPreferences{}, errors.New("threads store not ready")
	}
	update, err := s.validateConversationPreferencePatch(ctx, meta, patch)
	if err != nil {
		return ConversationPreferences{}, err
	}
	stored, err := db.PatchConversationPreferences(ctx, conversationPreferenceScope(meta), update)
	if err != nil {
		return ConversationPreferences{}, err
	}
	return s.effectiveConversationPreferences(stored)
}

// Both official and plugin surfaces validate the same model, reasoning and path contract.
func (s *Service) validateConversationPreferencePatch(ctx context.Context, meta *session.Meta, patch ConversationPreferencePatch) (threadstore.ConversationPreferencePatch, error) {
	if patch.ExpectedRevision == nil || *patch.ExpectedRevision < 0 {
		return threadstore.ConversationPreferencePatch{}, errors.New("missing expected_revision")
	}
	update := threadstore.ConversationPreferencePatch{ExpectedRevision: *patch.ExpectedRevision}
	if patch.ComposerPredictions != nil {
		if _, scoped := pluginScope(ctx); scoped {
			return update, errors.New("invalid plugin preference")
		}
		update.ComposerPredictions = patch.ComposerPredictions
	}
	if patch.ModelID != nil {
		modelID := strings.TrimSpace(*patch.ModelID)
		// An explicit empty preference restores inheritance. An omitted field
		// keeps the personal choice, and reasoning still requires a model ID.
		if *patch.ModelID != "" {
			if err := s.validateConversationPreferenceModel(ctx, meta, modelID); err != nil {
				return threadstore.ConversationPreferencePatch{}, err
			}
		}
		update.ModelID = &modelID
	}
	if patch.WorkingDir != nil {
		directory, err := s.ValidateWorkingDir(*patch.WorkingDir)
		if err != nil {
			return threadstore.ConversationPreferencePatch{}, err
		}
		update.WorkingDir = &directory
	}
	if patch.Reasoning != nil {
		modelID := strings.TrimSpace(patch.Reasoning.ModelID)
		if err := s.validateConversationPreferenceModel(ctx, meta, modelID); err != nil {
			return threadstore.ConversationPreferencePatch{}, err
		}
		capability, _, _, err := s.threadReasoningDefaults(ctx, meta, modelID)
		if err != nil {
			return threadstore.ConversationPreferencePatch{}, err
		}
		selection, err := config.CanonicalAIReasoningSelection(capability, patch.Reasoning.Selection)
		if err != nil {
			return threadstore.ConversationPreferencePatch{}, reasoningSelectionError(modelID, err)
		}
		if selection.IsZero() {
			selection.Level = config.AIReasoningLevelDefault
		}
		if err := config.ValidateAIReasoningSelection(capability, selection); err != nil {
			return threadstore.ConversationPreferencePatch{}, reasoningSelectionError(modelID, err)
		}
		body, err := json.Marshal(selection)
		if err != nil {
			return threadstore.ConversationPreferencePatch{}, err
		}
		update.Reasoning = &threadstore.ModelReasoningPreference{ModelID: modelID, SelectionJSON: string(body)}
	}
	return update, nil
}

// Only authenticated, stable scopes have personal defaults. Callers without a
// stable product identity cannot read another user's preferences.
func (s *Service) conversationPreferencesForCreate(ctx context.Context, meta *session.Meta) (ConversationPreferences, error) {
	// Plugin creation has already frozen its binding defaults. Global personal
	// preferences must never fill an omitted field across that ownership boundary.
	if _, scoped := pluginScope(ctx); scoped {
		return ConversationPreferences{}, nil
	}
	scope := conversationPreferenceScope(meta)
	if scope.NamespacePublicID == "" || scope.EndpointID == "" || scope.UserPublicID == "" {
		return ConversationPreferences{}, nil
	}
	return s.GetConversationPreferences(ctx, meta)
}
