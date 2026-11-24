package terminal

import (
	"strings"
	"testing"
)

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
