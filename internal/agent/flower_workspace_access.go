package agent

import "github.com/floegence/redeven/internal/config"

func (a *Agent) FlowerWorkspaceAccess() (config.FlowerWorkspaceAccess, error) {
	cfg, err := config.Load(a.configPath)
	if err != nil {
		return config.FlowerWorkspaceAccess{}, err
	}
	return cfg.FlowerAccess()
}

func (a *Agent) UpdateFlowerWorkspaceAccess(request config.FlowerAccessUpdate) (config.FlowerWorkspaceAccess, error) {
	changed := false
	cfg, err := config.Update(a.configPath, func(current *config.Config) error {
		previous := current.FlowerAudienceVersion
		err := current.ApplyFlowerAccess(request)
		changed = current.FlowerAudienceVersion != previous
		return err
	})
	if err != nil {
		return config.FlowerWorkspaceAccess{}, err
	}
	if changed {
		binding := cfg.CloudAssociation.Binding
		a.closeCloudSessions(binding.PublicID, binding.Generation)
	}
	return cfg.FlowerAccess()
}
