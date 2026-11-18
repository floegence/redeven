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

func TestDefaultRootNormalizesRelativeDeviceAndDedicatedRoots(t *testing.T) {
	t.Chdir(t.TempDir())
	t.Setenv("REDEVEN_STATE_ROOT", "device")
	t.Setenv("REDEVEN_GATEWAY_STATE_ROOT", "")
	want, _ := filepath.Abs("device/gateways/default/state")
	if got := DefaultRoot(); got != want {
		t.Fatalf("root=%s, want %s", got, want)
	}
	t.Setenv("REDEVEN_GATEWAY_STATE_ROOT", "dedicated")
	want, _ = filepath.Abs("dedicated")
	if got := DefaultRoot(); got != want {
		t.Fatalf("root=%s, want %s", got, want)
	}
}
