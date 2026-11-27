package ai

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestManagedPageJournalNeverReplaysOrEvictsUncertainty(t *testing.T) {
	dir := t.TempDir()
	j, err := openPageJournal(dir)
	if err != nil {
		t.Fatal(err)
	}
	call := &TargetToolCall{ThreadID: "conversation", RunID: "run", ToolCallID: "one"}
	id, err := j.begin(call)
	if err != nil {
		t.Fatal(err)
	}
	if err = j.record(id, "native-first", "pending"); err != nil {
		t.Fatal(err)
	}
	restarted, err := openPageJournal(dir)
	if err != nil {
		t.Fatal(err)
	}
	if restarted.uncertain() != 1 || restarted.records[0].NativeID != "native-first" || restarted.generation == j.generation {
		t.Fatal("restart lost uncertain creation identity")
	}
	if _, err = restarted.begin(call); err == nil {
		t.Fatal("replayed prior creation")
	}
	if err = restarted.record(id, "native-first", "closed"); err == nil {
		t.Fatal("new generation acquired old close authority")
	}
	for i := range 31 {
		call.ToolCallID = fmt.Sprint(i)
		op, err := restarted.begin(call)
		if err != nil {
			t.Fatal(err)
		}
		if err = restarted.record(op, "", "unknown"); err != nil {
			t.Fatal(err)
		}
	}
	call.ToolCallID = "later"
	if _, err = restarted.begin(call); err == nil {
		t.Fatal("evicted unresolved records to admit new work")
	}
	if err = restarted.retainUnknown(); err != nil {
		t.Fatal(err)
	}
	if restarted.uncertain() != 0 {
		t.Fatal("explicit retention did not settle uncertainty")
	}
	for i := range 140 {
		call.ToolCallID = fmt.Sprintf("later-%d", i)
		op, err := restarted.begin(call)
		if err != nil {
			t.Fatal(err)
		}
		if err = restarted.record(op, "", "closed"); err != nil {
			t.Fatal(err)
		}
	}
	if len(restarted.records) != 128 {
		t.Fatal("terminal receipts not bounded")
	}
}

func TestManagedPageJournalRejectsInvalidStorage(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "flower-page-operations.json"), []byte("["), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := openPageJournal(dir); err == nil {
		t.Fatal("malformed journal accepted")
	}
}
