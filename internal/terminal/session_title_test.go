package terminal

import (
	"context"
	"strings"
	"testing"
)

func TestClaudeTitleRequiresMatchingEditorAndFreshObservation(t *testing.T) {
	home := t.TempDir()
	manager := newQuietTestManager(t, home)
	defer manager.Cleanup()
	created, err := manager.CreateSession("Original", home)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	close(done)
	observed := &groupAgentSession{ctx: ctx, cancel: cancel, done: done, identity: "first", conversation: agentConversation{Agent: "claude", Revision: 7, ContextRevision: 2}}
	manager.closeGroupAgent(created.ID)
	manager.agentSessions[created.ID] = observed
	set := func(title string, revision uint64) {
		t.Helper()
		if _, err := manager.setSessionTitle(&sessionTitleRequest{SessionID: created.ID, Title: &title, ConversationRevision: revision}); err != nil {
			t.Fatal(err)
		}
		record, _ := manager.lifecycleRecord(created.ID)
		if record.customTitle != title {
			t.Fatal("local rename was lost")
		}
	}
	for _, revision := range []uint64{0, 6} {
		set("Local only", revision)
		if observed.pendingRename != nil {
			t.Fatal("unverified editor targeted a saved conversation")
		}
	}
	set("Native", 7)
	if observed.pendingRename == nil || observed.pendingRename.identity != "first" {
		t.Fatal("did not capture the observed conversation")
	}
	manager.applyAgentUpdate(created.ID, observed, agentUpdate{Identity: "second", claudeProject: home})
	if observed.pendingRename != nil || observed.renameRunning || observed.conversation.Revision == 7 {
		t.Fatal("rename followed a switch between identically labeled conversations")
	}
	set("Native", observed.conversation.Revision)
	set("", observed.conversation.Revision)
	if observed.pendingRename != nil {
		t.Fatal("clearing the display override must not clear the saved name")
	}
}

func TestSessionTitleIsIndependentOfProgramAndLifetimeScoped(t *testing.T) {
	home := t.TempDir()
	manager := newQuietTestManager(t, home)
	defer manager.Cleanup()
	created, err := manager.CreateSession("Original", home)
	if err != nil {
		t.Fatal(err)
	}
	set := func(title string) error {
		_, err := manager.setSessionTitle(&sessionTitleRequest{SessionID: created.ID, Title: &title})
		return err
	}
	for _, title := range []string{"  Manual  ", "", "Final"} {
		if err := set(title); err != nil {
			t.Fatal(err)
		}
		record, _ := manager.lifecycleRecord(created.ID)
		if record.customTitle != strings.TrimSpace(title) || manager.visibleSessionInfos()[0].Name != "Original" {
			t.Fatalf("custom title %q changed the underlying session", record.customTitle)
		}
	}
	for _, invalid := range []string{"line\nbreak", strings.Repeat("a", 121), "unsafe\u202etext"} {
		if set(invalid) == nil {
			t.Fatal("accepted invalid title")
		}
	}
	if err := manager.DeleteSession(created.ID); err != nil {
		t.Fatal(err)
	}
	if set("Late") == nil {
		t.Fatal("closed session accepted a title")
	}
}
