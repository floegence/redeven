package terminal

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
)

func TestCodexWindowObservation(t *testing.T) {
	for _, test := range []struct{ window, title, phase string }{{"Ready | f04666c8-da18-4e22-a5ba-6fb0034ed1a9", "", "idle"}, {"Thinking | topic | part two", "topic | part two", "working"}, {"Ready", "", "idle"}, {"project title", "", ""}} {
		got := codexUpdate(test.window)
		if got.Phase != test.phase || (got.Title != nil && *got.Title != test.title) || (got.Title == nil) != (test.phase == "") {
			t.Errorf("%q: %+v", test.window, got)
		}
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
			if read := configureAgentReader(agent, labels, t.TempDir(), observed, &program); read != nil || len(program.Args) > 0 || len(program.Env) > 0 {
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
