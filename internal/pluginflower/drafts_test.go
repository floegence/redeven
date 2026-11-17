package pluginflower

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
)

func TestPluginFlowerDraftsRetainIntentAndFilesInExactBinding(t *testing.T) {
	path := filepath.Join(t.TempDir(), "drafts.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := Owner{"user", "env", "installation"}
	b, err := s.Bind(t.Context(), owner, "document", "profile", "fingerprint", json.RawMessage(`{"instructions":"Help"}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.Bind(t.Context(), owner, "other", "profile", "fingerprint", json.RawMessage(`{"instructions":"Help"}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	request := Draft{ScopeID: "__new_thread__", Value: json.RawMessage(`{"text":"retained input"}`)}
	draft, err := s.SaveDraft(t.Context(), owner, b.ID, request)
	if err != nil || draft.Revision != 1 {
		t.Fatalf("save: %+v %v", draft, err)
	}
	if replay, err := s.SaveDraft(t.Context(), owner, b.ID, request); err != nil || replay.Revision != 1 {
		t.Fatalf("replay: %+v %v", replay, err)
	}
	request.Value = json.RawMessage(`{"text":"stale writer"}`)
	if _, err = s.SaveDraft(t.Context(), owner, b.ID, request); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale overwrite: %v", err)
	}
	content := []byte("unsent attachment")
	hash := sha256.Sum256(content)
	file := DraftFile{ScopeID: draft.ScopeID, FileID: "local-file", Digest: hex.EncodeToString(hash[:]), Size: int64(len(content)), Bytes: content[:4]}
	if offset, err := s.WriteDraftFile(t.Context(), owner, b.ID, file); err != nil || offset != 4 {
		t.Fatalf("chunk: %d %v", offset, err)
	}
	if _, err = s.ReadDraftFile(t.Context(), owner, b.ID, file.ScopeID, file.FileID, 0); err == nil {
		t.Fatal("partial file exposed")
	}
	file.Offset = 4
	file.Bytes = content[4:]
	if _, err = s.WriteDraftFile(t.Context(), owner, b.ID, file); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	list, err := s.Drafts(t.Context(), owner, b.ID)
	if err != nil || len(list) != 1 || string(list[0].Value) != `{"text":"retained input"}` {
		t.Fatalf("restored: %+v %v", list, err)
	}
	read, err := s.ReadDraftFile(t.Context(), owner, b.ID, file.ScopeID, file.FileID, 0)
	if err != nil || string(read.Bytes) != string(content) {
		t.Fatalf("restored file: %+v %v", read, err)
	}
	if _, err = s.ReadDraftFile(t.Context(), owner, other.ID, file.ScopeID, file.FileID, 0); err == nil {
		t.Fatal("sibling file disclosed")
	}
	if _, err = s.Drafts(t.Context(), Owner{"other-user", "env", "installation"}, b.ID); err == nil {
		t.Fatal("foreign draft disclosed")
	}
	if _, err = s.BeginDeleteBinding(t.Context(), owner, b.ID, b.Revision); err != nil {
		t.Fatal(err)
	}
	if err = s.FinishDeleteBinding(t.Context(), owner, b.ID); err != nil {
		t.Fatal(err)
	}
	var count int
	for _, table := range []string{"composer_drafts", "composer_files"} {
		if err = s.db.QueryRow(`SELECT COUNT(*) FROM `+table+` WHERE binding_id=?`, b.ID).Scan(&count); err != nil || count != 0 {
			t.Fatalf("%s not purged: %d %v", table, count, err)
		}
	}
	if _, err = s.SaveDraft(t.Context(), owner, b.ID, request); err == nil {
		t.Fatal("late request revived draft")
	}
}

func TestPluginFlowerDraftQuotaAllowsClearedDrafts(t *testing.T) {
	s, owner, b := fixture(t)
	for i := 0; i < 32; i++ {
		if _, err := s.SaveDraft(t.Context(), owner, b.ID, Draft{ScopeID: fmt.Sprint(i), Value: json.RawMessage(`{"text":"draft"}`)}); err != nil {
			t.Fatal(err)
		}
	}
	request := Draft{ScopeID: "new", Value: json.RawMessage(`{"text":"draft"}`)}
	if _, err := s.SaveDraft(t.Context(), owner, b.ID, request); err == nil {
		t.Fatal("quota exceeded")
	}
	if _, err := s.SaveDraft(t.Context(), owner, b.ID, Draft{ScopeID: "0", Revision: 1, Value: json.RawMessage(`{}`)}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveDraft(t.Context(), owner, b.ID, request); err != nil {
		t.Fatal("clearing failed to release capacity", err)
	}
}
