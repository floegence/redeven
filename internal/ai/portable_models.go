package ai

import "github.com/floegence/redeven/internal/config"

func (s *Service) ChangeModelFile(change config.ModelChange, persist func(*config.AIConfig) error) (config.ModelPreview, error) {
	s.mu.Lock()
	next, result, err := change.Plan(s.cfg)
	if err == nil && persist != nil && result.Changed {
		if change.Revision == "" {
			err = config.ErrModelRevision
		} else if err = persist(&next); err == nil {
			s.cfg = &next
		}
	}
	s.mu.Unlock()
	if err == nil && persist != nil && result.Changed {
		s.modelCatalogs.configure(&next)
		s.publishWorkspaceInvalidation(FlowerLiveStreamSettingsChanged)
	}
	return result, err
}
