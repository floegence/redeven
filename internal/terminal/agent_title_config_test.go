package terminal

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"

	termgo "github.com/floegence/floeterm/terminal-go"
)

func TestGroupCodexTitlePreference(t *testing.T) {
	home, project := t.TempDir(), t.TempDir()
	t.Setenv("CODEX_HOME", home)
	cwd := filepath.Join(project, "nested")
	if err := os.Mkdir(cwd, 0700); err != nil {
		t.Fatal(err)
	}
	check := func(labels, want bool) {
		t.Helper()
		program := termgo.Program{Executable: "/bin/codex"}
		configureAgentReader("codex", labels, false, t.TempDir(), cwd, &groupAgentSession{}, &program)
		if want && !slices.Equal(program.Args, []string{"-c", `tui.terminal_title=["thread-name"]`}) || !want && len(program.Args) != 0 {
			t.Fatal(program.Args)
		}
	}
	check(false, false)
	check(true, true)
	for _, test := range []struct{ file, body string }{
		{filepath.Join(home, "config.toml"), `tui.terminal_title=[]`},
		{filepath.Join(home, "default.config.toml"), "[tui]\nterminal_title=['project']"},
		{filepath.Join(project, ".codex", "config.toml"), `tui = {terminal_title = ["project"]}`},
		{filepath.Join(home, "config.toml"), `invalid!`},
	} {
		if err := os.MkdirAll(filepath.Dir(test.file), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(test.file, []byte(test.body), 0600); err != nil {
			t.Fatal(err)
		}
		check(true, false)
		if err := os.Remove(test.file); err != nil {
			t.Fatal(err)
		}
	}
}

func TestGroupOpenCodeKeepsEffectivePlugins(t *testing.T) {
	root := t.TempDir()
	t.Setenv("OPENCODE_CONFIG_DIR", root)
	settings := []byte(`{"plugins":["*", /* user directive */ "-quiet", {"package":"./first","options":{"token":1234567890123456789}},],}`)
	file := filepath.Join(root, "cli.json")
	if err := os.WriteFile(file, settings, 0600); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct{ inline, want string }{
		{`{"terminal":{"title":false}}`, `["*","-quiet",{"package":"./first","options":{"token":1234567890123456789}}`},
		{`{"plugins":["./only"],"terminal":{"title":false}}`, `["./only"`},
	} {
		t.Setenv("OPENCODE_CLI_CONFIG_CONTENT", test.inline)
		dir := t.TempDir()
		content, ok := openCodeGroupPlugin(dir)
		var config map[string]json.RawMessage
		if !ok || json.Unmarshal([]byte(content), &config) != nil {
			t.Fatal("missing launch settings")
		}
		encoded, _ := json.Marshal(dir)
		if string(config["plugins"]) != test.want+","+string(encoded)+"]" || string(config["terminal"]) != `{"title":false}` {
			t.Fatal(config)
		}
	}
	got, err := os.ReadFile(file)
	if err != nil || string(got) != string(settings) {
		t.Fatal("user configuration was changed")
	}
	for _, invalid := range []string{`broken`, `null`, `{"plugins":false}`} {
		t.Setenv("OPENCODE_CLI_CONFIG_CONTENT", invalid)
		if _, ok := openCodeGroupPlugin(t.TempDir()); ok {
			t.Fatal("overrode unreadable configuration")
		}
	}
}
