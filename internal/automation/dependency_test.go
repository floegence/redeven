package automation_test

import (
	"os/exec"
	"strings"
	"testing"
)

func TestAutomationCoreIsIndependentOfPluginPlatform(t *testing.T) {
	deps, err := exec.CommandContext(t.Context(), "go", "list", "-deps", ".").Output()
	if err != nil {
		t.Fatal(err)
	}
	for _, pkg := range strings.Fields(string(deps)) {
		if strings.HasPrefix(pkg, "github.com/floegence/redevplugin/") || strings.HasPrefix(pkg, "github.com/floegence/redeven/internal/redevpluginintegration") {
			t.Fatalf("automation imports plugin platform package %s", pkg)
		}
	}
}
