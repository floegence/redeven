package ai

import (
	"context"

	"github.com/floegence/redeven/internal/sandbox"
)

func (s *Service) SandboxNetwork() (sandbox.NetworkView, error) {
	return s.workspaceGrants.network.View()
}
func (s *Service) SaveSandboxNetwork(ctx context.Context, change sandbox.NetworkChange) (sandbox.NetworkView, error) {
	return s.workspaceGrants.network.Save(ctx, change)
}
func (s *Service) TestSandboxNetwork(ctx context.Context, change sandbox.NetworkChange) (sandbox.Diagnostic, error) {
	return s.workspaceGrants.network.Diagnose(ctx, s.stateDir, change)
}
