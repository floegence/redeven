package installer

import (
	"path/filepath"
	"testing"
)

func TestInstallRootFollowsDeviceRootUnlessExplicit(t *testing.T) {
	root := t.TempDir()
	t.Setenv("REDEVEN_STATE_ROOT", root)
	cfg, err := (Config{Home: t.TempDir()}).normalized()
	if err != nil || cfg.InstallDir != filepath.Join(root, "bin") {
		t.Fatalf("config=%+v err=%v", cfg, err)
	}
	explicit := t.TempDir()
	cfg, err = (Config{Home: t.TempDir(), InstallDir: explicit}).normalized()
	if err != nil || cfg.InstallDir != explicit {
		t.Fatalf("explicit config=%+v err=%v", cfg, err)
	}
}
