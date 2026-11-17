package gatewaystate

import (
	"path/filepath"
	"testing"
)

func TestDefaultRootHonorsDedicatedThenDeviceRoot(t *testing.T) {
	home, device, dedicated := t.TempDir(), t.TempDir(), t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("REDEVEN_STATE_ROOT", "")
	t.Setenv("REDEVEN_GATEWAY_STATE_ROOT", "")
	if DefaultRoot() != filepath.Join(home, ".redeven", "gateways", "default", "state") {
		t.Fatal(DefaultRoot())
	}
	t.Setenv("REDEVEN_STATE_ROOT", device)
	if DefaultRoot() != filepath.Join(device, "gateways", "default", "state") {
		t.Fatal(DefaultRoot())
	}
	t.Setenv("REDEVEN_GATEWAY_STATE_ROOT", dedicated)
	if DefaultRoot() != dedicated {
		t.Fatal(DefaultRoot())
	}
}
