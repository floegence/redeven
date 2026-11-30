package agent

import (
	"context"
	"errors"
	"testing"

	"github.com/floegence/redeven/internal/config"
)

func flowerAccessFixture(t *testing.T) *Agent {
	t.Helper()
	agent := routeAgentFixture(t)
	cfg := agent.cfg
	association := cfg.CloudAssociation
	cfg.CloudID, cfg.CloudOrigin, cfg.AccessPointOrigin = association.CloudID, association.CloudOrigin, association.RegionOrigin
	cfg.BindingGeneration, cfg.EnvironmentID = association.Binding.Generation, association.Binding.EnvPublicID
	if err := config.Save(agent.configPath, cfg); err != nil {
		t.Fatal(err)
	}
	return agent
}

func TestFlowerWorkspaceAccessConcurrentOwnerAndSessionIsolation(t *testing.T) {
	agent := flowerAccessFixture(t)
	initial, err := agent.FlowerWorkspaceAccess()
	if err != nil || !initial.CanGrant || initial.Mode != config.FlowerAccessOff {
		t.Fatalf("initial access: %+v %v", initial, err)
	}
	for name, active := range map[string]*activeSession{
		"cloud": {cloudBindingPublicID: "binding", cloudBindingGeneration: 7},
		"next":  {cloudBindingPublicID: "binding", cloudBindingGeneration: 8},
		"local": {}, "gateway": {},
	} {
		ctx, cancel := context.WithCancel(context.Background())
		active.cancel = cancel
		agent.sessions[name] = active
		t.Cleanup(func() {
			if (ctx.Err() != nil) != (name == "cloud") {
				t.Errorf("unexpected session closure: %s", name)
			}
			cancel()
		})
	}
	results := make(chan error, 2)
	for _, mode := range []config.FlowerAccessMode{config.FlowerAccessRead, config.FlowerAccessCollaborate} {
		go func() {
			_, err := agent.UpdateFlowerWorkspaceAccess(config.FlowerAccessUpdate{ExpectedVersion: initial.Version, Mode: mode})
			results <- err
		}()
	}
	first, second := <-results, <-results
	if !(first == nil && errors.Is(second, config.ErrFlowerAccessConflict) || second == nil && errors.Is(first, config.ErrFlowerAccessConflict)) {
		t.Fatalf("concurrent updates: %v %v", first, second)
	}
	latest, err := agent.FlowerWorkspaceAccess()
	if err != nil || latest.Mode == config.FlowerAccessOff || latest.Version == initial.Version {
		t.Fatalf("saved access: %+v %v", latest, err)
	}
	if err := config.SaveConnection(agent.configPath, agent.cfg); err != nil {
		t.Fatal(err)
	}
	revoked, err := agent.UpdateFlowerWorkspaceAccess(config.FlowerAccessUpdate{ExpectedVersion: latest.Version, Mode: config.FlowerAccessOff})
	if err != nil || revoked.Mode != config.FlowerAccessOff || revoked.Version == initial.Version {
		t.Fatalf("revocation: %+v %v", revoked, err)
	}
	if _, err := agent.UpdateFlowerWorkspaceAccess(config.FlowerAccessUpdate{ExpectedVersion: initial.Version, Mode: config.FlowerAccessCollaborate}); !errors.Is(err, config.ErrFlowerAccessConflict) {
		t.Fatalf("obsolete first window: %v", err)
	}
}

func TestFlowerWorkspaceAccessReplacementAndInactiveBinding(t *testing.T) {
	agent := flowerAccessFixture(t)
	preview, err := agent.FlowerWorkspaceAccess()
	if err != nil {
		t.Fatal(err)
	}
	set := func(view config.FlowerWorkspaceAccess, mode config.FlowerAccessMode) (config.FlowerWorkspaceAccess, error) {
		return agent.UpdateFlowerWorkspaceAccess(config.FlowerAccessUpdate{ExpectedVersion: view.Version, Mode: mode})
	}
	granted, err := set(preview, config.FlowerAccessCollaborate)
	if err != nil {
		t.Fatal(err)
	}
	mutate := func(change func(*config.Config)) {
		t.Helper()
		if _, err := config.Update(agent.configPath, func(cfg *config.Config) error { change(cfg); return nil }); err != nil {
			t.Fatal(err)
		}
	}
	mutate(func(cfg *config.Config) { cfg.CloudAssociation.Enabled = false })
	inactive, err := agent.FlowerWorkspaceAccess()
	if err != nil || inactive.CanGrant || inactive.Mode != config.FlowerAccessCollaborate || inactive.Version == granted.Version {
		t.Fatalf("inactive binding: %+v %v", inactive, err)
	}
	if _, err := set(inactive, config.FlowerAccessRead); !errors.Is(err, config.ErrFlowerBindingUnavailable) {
		t.Fatalf("grant while disabled: %v", err)
	}
	if _, err := set(inactive, config.FlowerAccessOff); err != nil {
		t.Fatalf("revoke while disabled: %v", err)
	}
	mutate(func(cfg *config.Config) { cfg.CloudAssociation.Enabled = true })
	preview, err = agent.FlowerWorkspaceAccess()
	if err != nil {
		t.Fatal(err)
	}
	granted, err = set(preview, config.FlowerAccessRead)
	if err != nil {
		t.Fatal(err)
	}
	mutate(func(cfg *config.Config) {
		cfg.CloudOrigin = "https://other.example"
		cfg.CloudAssociation.CloudOrigin = cfg.CloudOrigin
	})
	current, err := agent.FlowerWorkspaceAccess()
	if err != nil || current.Mode != config.FlowerAccessOff || current.Version == granted.Version {
		t.Fatalf("new issuer inherited an old grant: %+v %v", current, err)
	}
	if _, err := set(granted, config.FlowerAccessCollaborate); !errors.Is(err, config.ErrFlowerAccessConflict) {
		t.Fatalf("stale issuer: %v", err)
	}
}

func TestPluginAudienceUpdateUsesOwnerPreviewAndIndependentRevocation(t *testing.T) {
	agent := flowerAccessFixture(t)
	preview, err := agent.FlowerWorkspaceAccess()
	if err != nil || preview.Plugins {
		t.Fatalf("initial plugin access: %+v %v", preview, err)
	}
	enabled := true
	request := config.FlowerAccessUpdate{Mode: config.FlowerAccessRead, Plugins: &enabled, ExpectedVersion: preview.Version}
	granted, err := agent.UpdateFlowerWorkspaceAccess(request)
	if err != nil || !granted.Plugins || granted.Mode != config.FlowerAccessRead {
		t.Fatalf("grant: %+v %v", granted, err)
	}
	if _, err := agent.UpdateFlowerWorkspaceAccess(request); !errors.Is(err, config.ErrFlowerAccessConflict) {
		t.Fatalf("stale writer: %v", err)
	}
	if _, err := config.Update(agent.configPath, func(cfg *config.Config) error { cfg.CloudAssociation.Enabled = false; return nil }); err != nil {
		t.Fatal(err)
	}
	inactive, err := agent.FlowerWorkspaceAccess()
	if err != nil || inactive.CanGrant || !inactive.Plugins {
		t.Fatalf("inactive: %+v %v", inactive, err)
	}
	enabled = false
	request.ExpectedVersion = inactive.Version
	revoked, err := agent.UpdateFlowerWorkspaceAccess(request)
	if err != nil || revoked.Plugins || revoked.Mode != config.FlowerAccessRead || revoked.Version == inactive.Version {
		t.Fatalf("revoke: %+v %v", revoked, err)
	}
	enabled = true
	request.ExpectedVersion = revoked.Version
	if _, err := agent.UpdateFlowerWorkspaceAccess(request); !errors.Is(err, config.ErrFlowerBindingUnavailable) {
		t.Fatalf("inactive grant: %v", err)
	}
}
