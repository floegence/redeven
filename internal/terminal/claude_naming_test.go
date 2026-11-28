package terminal

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestClaudeNamingProposesShortUserMessages(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "session")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv(namingHookEnv, dir)
	id := uuid.NewString()
	for _, prompt := range []string{" ", "/rename", "hi"} {
		body, err := json.Marshal(map[string]string{"hook_event_name": "UserPromptSubmit", "session_id": id, "prompt": prompt})
		if err != nil {
			t.Fatal(err)
		}
		RunClaudeTitleHook(bytes.NewReader(body))
		var proposal titleProposal
		if submitted := readAgentRecord(dir, "request.json", &proposal); submitted != (prompt == "hi") || (submitted && proposal.SessionID != id) {
			t.Fatalf("prompt %q submitted=%t, proposal=%+v", prompt, submitted, proposal)
		}
	}
}

func TestClaudeNamingCacheRetainsTopicAndOpeningState(t *testing.T) {
	store := t.TempDir()
	for _, entry := range []struct {
		value any
		want  claudeName
	}{
		{"Previous title", claudeName{"Previous title", "topic"}},
		{claudeName{"Friendly greeting", "opening"}, claudeName{"Friendly greeting", "opening"}},
		{claudeName{"Weather", "topic"}, claudeName{"Weather", "topic"}},
		{claudeName{"Invalid", "unknown"}, claudeName{}},
		{claudeName{"Two\nlines", "topic"}, claudeName{}},
	} {
		if !writeNamingJSON(filepath.Join(store, "test.json"), entry.value) {
			t.Fatal("failed to write title record")
		}
		if got := cachedClaudeName(store, "test"); got != entry.want {
			t.Errorf("record %+v: got %+v, want %+v", entry.value, got, entry.want)
		}
	}
}

func TestClaudeNamingGrantsOnlyObservedOptedInConversation(t *testing.T) {
	installTestGroupAgents(t, "claude")
	home := t.TempDir()
	profile := filepath.Join(home, "profile")
	t.Setenv("CLAUDE_CONFIG_DIR", profile)
	manager := NewManager("/bin/sh", home, filepath.Join(home, "shell-init"), nil)
	defer manager.Cleanup()
	_, group, err := manager.createGroup("Titles", home, "claude", true, false, true, true)
	if err != nil {
		t.Fatal(err)
	}
	manager.sessionGroupIDs["term"] = group.ID
	identity := uuid.NewString()
	foreign := uuid.NewString()
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "title-plugin"), 0700); err != nil {
		t.Fatal(err)
	}
	manager.agentSessions["term"] = &groupAgentSession{dir: dir}
	defer delete(manager.agentSessions, "term")
	blank := ""
	update := agentUpdate{Identity: identity, claudeProject: home, Title: &blank}
	proposal := titleProposal{foreign, uuid.NewString(), time.Now().Unix()}
	observe := func() { manager.observeClaudeNaming("term", dir, &claudeNamingObservation{}, &update) }
	grant := func() bool {
		var result titleGrant
		return readAgentRecord(dir, "grant.json", &result) && result.Nonce == proposal.Nonce
	}
	if !writeNamingJSON(filepath.Join(dir, "request.json"), proposal) {
		t.Fatal("write proposal")
	}
	observe()
	if grant() {
		t.Fatal("granted a different conversation")
	}
	proposal.SessionID = identity
	writeNamingJSON(filepath.Join(dir, "request.json"), proposal)
	observe()
	if !grant() {
		t.Fatal("missing verified grant")
	}
	no := false
	_, _, err = manager.updateGroup(group.ID, nil, nil, nil, nil, nil, true, &no)
	if err != nil {
		t.Fatal(err)
	}
	observe()
	if grant() {
		t.Fatal("revoked group still granted")
	}
	yes := true
	if _, _, err := manager.updateGroup(group.ID, nil, nil, nil, nil, nil, true, &yes); err != nil {
		t.Fatal(err)
	}
	var enabled bool
	if !readAgentRecord(filepath.Join(dir, "title-plugin"), "enabled", &enabled) || !enabled {
		t.Fatal("running terminal missed explicit enrollment")
	}
	observe()
	if grant() {
		t.Fatal("replayed a request after re-enrollment")
	}
	proposal.Nonce = uuid.NewString()
	writeNamingJSON(filepath.Join(dir, "request.json"), proposal)
	observe()
	if !grant() {
		t.Fatal("running terminal did not receive a grant")
	}
	if _, _, err := manager.updateGroup(group.ID, nil, nil, nil, nil, nil, true, &no); err != nil || grant() {
		t.Fatal("running terminal kept its grant after opt-out")
	}
	if _, err := os.Stat(filepath.Join(dir, "title-plugin", "enabled")); !os.IsNotExist(err) {
		t.Fatal("hook remained active after opt-out")
	}
}

func TestClaudeNamingReadsOnlyNativeTitleForExactSession(t *testing.T) {
	profile := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", profile)
	dir := filepath.Join(profile, "projects", "project")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	id := uuid.NewString()
	path := filepath.Join(dir, id+".jsonl")
	other := uuid.NewString()
	body := `{"type":"ai-title","sessionId":"` + id + `","aiTitle":"Native topic"}` + "\n" + `{"type":"custom-title","sessionId":"` + other + `","customTitle":"Other"}` + "\n"
	if err := os.WriteFile(path, []byte(body), 0600); err != nil {
		t.Fatal(err)
	}
	var sample transcriptTitleSample
	if sample.read(path, id) != "Native topic" || sample.read(path, other) != "" {
		t.Fatal("native title identity mismatch")
	}
	if err := os.WriteFile(path, append([]byte(body), bytes.Repeat([]byte{' '}, 40000)...), 0600); err != nil || sample.read(path, id) != "Native topic" {
		t.Fatal("lost native title as the conversation grew")
	}
	outside := filepath.Join(t.TempDir(), id+".jsonl")
	if err := os.Rename(path, outside); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, path); err != nil {
		t.Fatal(err)
	}
	if sample.read(path, id) != "" {
		t.Fatal("followed foreign transcript")
	}
}

func TestClaudeNamingBoundsOutput(t *testing.T) {
	var output boundedTitleOutput
	if _, err := io.Copy(&output, bytes.NewReader(make([]byte, 66000))); err == nil || output.data.Len() > 65536 {
		t.Fatal("unbounded output")
	}
}
