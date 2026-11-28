package terminal

import (
	"errors"
	"fmt"
	"os/exec"
	"path/filepath"
	"strings"
	"unicode"

	termgo "github.com/floegence/floeterm/terminal-go"
)

type shellInventory struct {
	InstalledAgents []string             `json:"installed_agents,omitzero"`
	Default         string               `json:"default"`
	Choices         []termgo.ShellChoice `json:"choices"`
}

var errAgentUnavailable = errors.New("CLI not found on the Environment PATH")

func resolveGroupAgent(agent string) (string, error) {
	executable, err := exec.LookPath(agent)
	if err != nil || !filepath.IsAbs(executable) {
		return "", fmt.Errorf("%s %w", agent, errAgentUnavailable)
	}
	return executable, nil
}

func installedGroupAgents() []string {
	installed := make([]string, 0, len(groupAgents))
	for _, agent := range groupAgents {
		if _, err := resolveGroupAgent(agent); err == nil {
			installed = append(installed, agent)
		}
	}
	return installed
}

func (m *Manager) defaultShell() string {
	return m.shellResolver.ResolveShell(slogTerminalLogger{log: m.log})
}

func (m *Manager) shellInventory() *shellInventory {
	path := m.defaultShell()
	return &shellInventory{Default: filepath.Base(path), Choices: termgo.InstalledShells(path)}
}

func validShellName(name string) bool {
	return name != "" && name != "." && name != ".." && len(name) <= 255 && filepath.Base(name) == name && strings.IndexFunc(name, unicode.IsControl) < 0
}

func (m *Manager) resolveGroupShell(name string) (string, error) {
	for _, choice := range m.shellInventory().Choices {
		if choice.Name == name {
			return choice.Path, nil
		}
	}
	return "", fmt.Errorf("%w: shell %q is unavailable in this Environment", errUnknownLauncher, name)
}

func splitGroupChoice(choice string) (string, string) {
	if shell, ok := strings.CutPrefix(choice, "shell:"); ok {
		return "", shell
	}
	return choice, ""
}

func groupChoice(launcher, shell string, aware bool) (string, error) {
	if !validGroupLauncher(launcher) {
		return "", errUnknownLauncher
	}
	if shell == "" {
		return launcher, nil
	}
	if !aware || launcher != "" || !validShellName(shell) {
		return "", errUnknownLauncher
	}
	return "shell:" + shell, nil
}
