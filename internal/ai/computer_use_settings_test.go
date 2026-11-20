package ai

import (
	"errors"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/config"
)

func TestComputerUseRevocationDrainsOnlyAdmittedWork(t *testing.T) {
	service := &Service{}
	child := &Service{temporaryParent: service}
	active, finish, err := child.beginComputerOperation(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	persist := func(*config.AIConfig) error { return nil }
	if err := service.SetComputerUseEnabled(false, func(*config.AIConfig) error { return errors.New("write failed") }); err == nil || active.Err() != nil {
		t.Fatal("failed persistence revoked work")
	}
	result := make(chan error, 1)
	go func() { result <- service.SetComputerUseEnabled(false, persist) }()
	select {
	case <-active.Done():
	case err := <-result:
		t.Fatalf("disable returned before drain: %v", err)
	case <-t.Context().Done():
		t.Fatal(t.Context().Err())
	}
	if _, _, err := child.beginComputerOperation(t.Context()); !errors.Is(err, errComputerUseDisabled) {
		t.Fatalf("admitted stale operation: %v", err)
	}
	finish()
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	if err := service.SetComputerUseEnabled(true, persist); err != nil {
		t.Fatal(err)
	}
	next, finish, err := child.beginComputerOperation(t.Context())
	if err != nil || next.Err() != nil || active.Err() == nil {
		t.Fatalf("re-enabled operation reused a revoked context: %v", err)
	}
	finish()
}

func TestRegisterBuiltInToolsRespectsComputerUseSetting(t *testing.T) {
	t.Parallel()

	for _, test := range []struct {
		name    string
		config  *config.AIConfig
		present bool
	}{
		{name: "default enabled", config: &config.AIConfig{}, present: true},
		{name: "explicitly enabled", config: func() *config.AIConfig { value := true; return &config.AIConfig{ComputerUseEnabled: &value} }(), present: true},
		{name: "explicitly disabled", config: func() *config.AIConfig { value := false; return &config.AIConfig{ComputerUseEnabled: &value} }(), present: false},
	} {
		t.Run(test.name, func(t *testing.T) {
			registry := NewInMemoryToolRegistry()
			r := &run{cfg: test.config}
			if err := registerBuiltInTools(registry, r); err != nil {
				t.Fatal(err)
			}
			if !test.present {
				for _, def := range registry.Snapshot() {
					if strings.Contains(def.Description, "computer_exec") || isComputerUseToolName(def.Name) {
						t.Errorf("disabled surface exposes computer use through %s", def.Name)
					}
				}
				for _, skill := range embeddedSystemSkills() {
					if strings.Contains(skill.Content, "Computer Use Runtime") {
						t.Errorf("disabled surface exposes computer guidance in %s", skill.Path)
					}
				}
			}
			for _, name := range []string{"computer_capture_screenshot", "browser_navigate"} {
				found := false
				for _, def := range registry.Snapshot() {
					found = found || def.Name == name
				}
				if found != test.present {
					t.Fatalf("tool %q presence=%t, want %t", name, found, test.present)
				}
			}
		})
	}
}

func TestComputerUseRechecksLivePolicyForExistingRun(t *testing.T) {
	service := &Service{}
	existing := &run{cfg: &config.AIConfig{}, host: runHostCapabilities{computerUseEnabled: service.computerUseEnabled, beginComputerOperation: service.beginComputerOperation}}
	if err := service.SetComputerUseEnabled(false, func(*config.AIConfig) error { return nil }); err != nil {
		t.Fatal(err)
	}
	registry := NewInMemoryToolRegistry()
	if err := registerBuiltInTools(registry, existing); err != nil {
		t.Fatal(err)
	}
	for _, def := range registry.Snapshot() {
		if isComputerUseToolName(def.Name) {
			t.Fatal(def.Name)
		}
	}
	if _, err := existing.execTargetTool(t.Context(), "stale-call", "computer_exec", nil); !errors.Is(err, errComputerUseDisabled) {
		t.Fatalf("stale dispatch: %v", err)
	}
}
