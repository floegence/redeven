package terminal

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"

	"github.com/pelletier/go-toml/v2"
	"github.com/tidwall/pretty"
)

func readTitleConfig(path string) ([]byte, error) {
	const limit = 1 << 20
	root, err := os.OpenRoot(filepath.Dir(path))
	if err != nil {
		return nil, err
	}
	defer root.Close()
	name := filepath.Base(path)
	info, err := root.Stat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > limit {
		return nil, errors.New("unsupported agent configuration file")
	}
	file, err := root.Open(name)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	opened, err := file.Stat()
	if err != nil || !os.SameFile(info, opened) {
		return nil, errors.New("agent configuration changed while opening")
	}
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if len(data) > limit {
		return nil, errors.New("agent configuration exceeds size limit")
	}
	return data, err
}

func codexUsesDefaultTitle(cwd string) bool {
	home := os.Getenv("CODEX_HOME")
	if home == "" {
		userHome, err := os.UserHomeDir()
		if err != nil {
			return false
		}
		home = filepath.Join(userHome, ".codex")
	}
	if !filepath.IsAbs(home) || !filepath.IsAbs(cwd) {
		return false
	}
	if _, err := os.Stat(filepath.Join(home, "cloud-config-bundle-cache.json")); !errors.Is(err, os.ErrNotExist) {
		return false
	}
	physical, err := filepath.EvalSymlinks(cwd)
	if err != nil {
		return false
	}
	paths := []string{"/etc/codex/config.toml", filepath.Join(home, "config.toml"), filepath.Join(home, "default.config.toml")}
	for dir := physical; ; dir = filepath.Dir(dir) {
		paths = append(paths, filepath.Join(dir, ".codex", "config.toml"))
		if dir == filepath.Dir(dir) {
			break
		}
	}
	for _, path := range paths {
		data, err := readTitleConfig(path)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		var config struct {
			TUI map[string]any
		}
		if err != nil || toml.Unmarshal(data, &config) != nil {
			return false
		}
		if _, configured := config.TUI["terminal_title"]; configured {
			return false
		}
	}
	return true
}

func openCodeGroupPlugin(dir string) (string, bool) {
	configRoot := os.Getenv("OPENCODE_CONFIG_DIR")
	if configRoot == "" {
		xdg := os.Getenv("XDG_CONFIG_HOME")
		if xdg == "" {
			home, err := os.UserHomeDir()
			if err != nil {
				return "", false
			}
			xdg = filepath.Join(home, ".config")
		}
		configRoot = filepath.Join(xdg, "opencode")
	}
	if !filepath.IsAbs(configRoot) {
		return "", false
	}
	inline := map[string]json.RawMessage{}
	if content := os.Getenv("OPENCODE_CLI_CONFIG_CONTENT"); content != "" {
		if json.Unmarshal(pretty.Spec([]byte(content)), &inline) != nil || inline == nil {
			return "", false
		}
	}
	plugins, declared := inline["plugins"]
	if !declared {
		data, err := readTitleConfig(filepath.Join(configRoot, "cli.json"))
		switch {
		case errors.Is(err, os.ErrNotExist):
			// Let OpenCode migrate legacy plugin directives on its own first launch.
			if _, err := os.Stat(filepath.Join(configRoot, "tui.json")); !errors.Is(err, os.ErrNotExist) {
				return "", false
			}
		case err != nil:
			return "", false
		default:
			var config map[string]json.RawMessage
			if json.Unmarshal(pretty.Spec(data), &config) != nil || config == nil {
				return "", false
			}
			plugins = config["plugins"]
		}
	}
	var entries []json.RawMessage
	if plugins != nil && (json.Unmarshal(plugins, &entries) != nil || entries == nil) {
		return "", false
	}
	manifest := []byte(`{"name":"redeven-terminal-observer","version":"1.0.0","type":"module","exports":{"./tui":"./observer.mjs"}}`)
	if os.WriteFile(filepath.Join(dir, "package.json"), manifest, 0600) != nil {
		return "", false
	}
	entry, _ := json.Marshal(dir)
	inline["plugins"], _ = json.Marshal(append(entries, entry))
	encoded, err := json.Marshal(inline)
	return string(encoded), err == nil
}
