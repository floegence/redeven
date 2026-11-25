package terminal

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
)

func TestPiSessionIdentity(t *testing.T) {
	for id, want := range map[string]bool{"release.24-rc_1": true, "X": true, "": false, "-pi": false, "pi/../../other": false, "pi.": false} {
		if piSessionID.MatchString(id) != want {
			t.Errorf("unexpected session ID validation for %q", id)
		}
	}
}

func TestPiManagedLauncher(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{"bin", "install"} {
		if err := os.Mkdir(filepath.Join(root, dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	launcher := filepath.Join(root, "bin", "pi")
	if err := os.WriteFile(launcher, nil, 0700); err != nil {
		t.Fatal(err)
	}
	entry := filepath.Join(t.TempDir(), "pi")
	if err := os.Symlink(launcher, entry); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		schema     int
		kind, path string
		want       bool
	}{
		{1, "script", launcher, true},
		{1, "symlink", entry, true},
		{1, "symlink", filepath.Join(root, "other"), false},
		{1, "unknown", entry, false},
		{2, "symlink", entry, false},
	} {
		marker := fmt.Sprintf(`{"kind":"pi-managed-install","schemaVersion":%d,"layout":"releases-v1","entrypoint":{"type":%q,"path":%q}}`, test.schema, test.kind, test.path)
		if err := os.WriteFile(filepath.Join(root, "install", "managed-install.json"), []byte(marker), 0600); err != nil {
			t.Fatal(err)
		}
		if knownPiLauncher(entry) != test.want {
			t.Errorf("managed launcher recognition for %s", marker)
		}
	}
}

func TestPiShellMetadataFollowsOnlyItsLiveProcess(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "pi-42.json")
	started := time.Now().Add(-time.Second)
	for _, record := range []struct{ json, id, title string }{
		{`{"identity":"first","title":"One","observedAt":%d}`, "first", "One"},
		{`{"identity":"second","title":"","observedAt":%d}`, "second", ""},
		{`{"identity":"second","title":"Two","observedAt":%d}`, "second", "Two"},
	} {
		if err := os.WriteFile(path, []byte(fmt.Sprintf(record.json, time.Now().UnixMilli())), 0600); err != nil {
			t.Fatal(err)
		}
		got := piShellUpdate(dir, 42, started.UnixMilli())
		if got.Identity != record.id || got.Title == nil || *got.Title != record.title || got.Preview != nil {
			t.Fatalf("unexpected Pi metadata: %+v", got)
		}
		if got := piShellUpdate(dir, 43, started.UnixMilli()); got != (agentUpdate{}) {
			t.Fatalf("published another process's session: %+v", got)
		}
	}
	old := started.Add(-time.Minute)
	if err := os.Chtimes(path, old, old); err != nil {
		t.Fatal(err)
	}
	if got := piShellUpdate(dir, 42, started.UnixMilli()); got != (agentUpdate{}) {
		t.Fatalf("published a previous process generation: %+v", got)
	}
}

func TestAgentLaunchersFollowPackageEntrypoint(t *testing.T) {
	for _, test := range []struct {
		command, name, entry string
		known                func(string) bool
	}{
		{"pi", "@earendil-works/pi-coding-agent", "dist/bundle/cli.js", knownPiLauncher},
		{"pi", "@earendil-works/pi-coding-agent", "bin/cli.js", knownPiLauncher},
	} {
		t.Run(test.command+"/"+test.entry, func(t *testing.T) {
			root := t.TempDir()
			entry := filepath.Join(root, test.entry)
			if err := os.MkdirAll(filepath.Dir(entry), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(entry, nil, 0700); err != nil {
				t.Fatal(err)
			}
			for _, candidate := range []struct {
				name, entry string
				want        bool
			}{{test.name, test.entry, true}, {"other", test.entry, false}, {test.name, "other.js", false}} {
				manifest := fmt.Sprintf(`{"name":%q,"version":"99.0.0","bin":{%q:%q}}`, candidate.name, test.command, candidate.entry)
				if err := os.WriteFile(filepath.Join(root, "package.json"), []byte(manifest), 0600); err != nil {
					t.Fatal(err)
				}
				if test.known(entry) != candidate.want {
					t.Errorf("launcher recognition for %s", manifest)
				}
			}
		})
	}
}

func TestClaudeObservationRejectsStaleAndUnboundRecords(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "sessions"), 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "sessions", "123.json")
	record := fmt.Sprintf(`{"pid":123,"pidDomain":%q,"kind":"interactive","sessionId":"f04666c8-da18-4e22-a5ba-6fb0034ed1a9","startedAt":100,"nameSource":"user","name":"Review","status":"idle"}`, runtime.GOOS)
	if err := os.WriteFile(path, []byte(record), 0600); err != nil {
		t.Fatal(err)
	}
	got := claudeUpdate(dir, 123, 99, true)
	if got.Title == nil || *got.Title != "Review" || got.Phase != "idle" {
		t.Fatal(got)
	}
	if got := claudeUpdate(dir, 123, 99, false); got.Title != nil || got.Phase != "idle" {
		t.Fatal(got)
	}
	if got := claudeUpdate(dir, 123, 101, true); got != (agentUpdate{}) {
		t.Fatal(got)
	}
	for _, domain := range []string{localClaudePIDDomain(), "linux:foreign:pid:[123]"} {
		body := strings.Replace(record, strconv.Quote(runtime.GOOS), strconv.Quote(domain), 1)
		body = strings.Replace(body, `"pid":`, fmt.Sprintf(`"cwd":%q,"pid":`, dir), 1)
		if err := os.WriteFile(path, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
		if got := claudeUpdate(dir, 123, 99, true); (got.claudeProject == dir) != (domain != "" && domain == localClaudePIDDomain()) {
			t.Fatalf("wrong rename eligibility for PID domain %q", domain)
		}
	}
	for _, source := range []string{"auto", "derived", "collision"} {
		if err := os.WriteFile(path, []byte(strings.Replace(record, `"user"`, strconv.Quote(source), 1)), 0600); err != nil {
			t.Fatal(err)
		}
		got := claudeUpdate(dir, 123, 99, true)
		if got.Title == nil || (*got.Title == "Review") != (source == "auto") {
			t.Errorf("unexpected title for %s: %+v", source, got)
		}
		if got := claudeUpdate(dir, 123, 99, false); got.Title != nil {
			t.Errorf("disabled labels published %s name", source)
		}
	}
	if err := os.WriteFile(path, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if got := claudeUpdate(dir, 123, 99, true); got != (agentUpdate{}) {
		t.Fatal(got)
	}
}

func TestUnrecognizedLauncherReceivesNoMetadataArguments(t *testing.T) {
	for _, agent := range []string{"pi", "codex"} {
		for _, labels := range []bool{false, true} {
			program := termgo.Program{Executable: "/bin/sh"}
			observed := &groupAgentSession{}
			if read := configureAgentReader(agent, labels, false, t.TempDir(), t.TempDir(), observed, &program); read != nil || len(program.Args) > 0 || len(program.Env) > 0 {
				t.Fatalf("%s labels=%t: %+v", agent, labels, program)
			}
		}
	}
}

func TestDelayedAgentProbeFallsBackToPlainProgram(t *testing.T) {
	dir := t.TempDir()
	release := make(chan struct{})
	program, read, pendingDir := prepareAgentProgram("/bin/sh", func(program *termgo.Program, metadata *groupAgentSession) agentReader {
		<-release
		metadata.dir = dir
		program.Args = []string{"--unsupported"}
		return nil
	})
	close(release)
	if program.Executable != "/bin/sh" || len(program.Args) != 0 || len(program.Env) != 0 || read != nil || pendingDir != "" {
		t.Fatal("slow metadata preparation changed the native launch")
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		if _, err := os.Stat(dir); os.IsNotExist(err) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("abandoned probe did not release its directory")
		}
		time.Sleep(10 * time.Millisecond)
	}
}
