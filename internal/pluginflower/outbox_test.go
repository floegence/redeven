package pluginflower

import (
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
)

func TestOutboxRestoresUncertainIntentWithoutCrossingOwnersOrReplayingStaleWrites(t *testing.T) {
	path := filepath.Join(t.TempDir(), "outbox.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := Owner{"user", "env", "installation"}
	b, err := s.Bind(t.Context(), owner, "object", "profile", "fingerprint", json.RawMessage(`{"instructions":"Help"}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	value := json.RawMessage(`{"requestId":"request","threadId":"__new_thread__","input":{"client_request_id":"request","prompt":"Do this once"},"delivery":"unknown"}`)
	record := OutboxRecord{"request", 0, value}
	saved, err := s.UpdateOutbox(t.Context(), owner, b.ID, []OutboxRecord{record})
	if err != nil || saved[0].Revision != 1 {
		t.Fatalf("save %v %v", saved, err)
	}
	if replay, err := s.UpdateOutbox(t.Context(), owner, b.ID, []OutboxRecord{record}); err != nil || replay[0].Revision != 1 {
		t.Fatalf("lost acknowledgement replay: %v %v", replay, err)
	}
	record.Value = json.RawMessage(`{"requestId":"request","threadId":"__new_thread__","input":{"client_request_id":"request","prompt":"Changed"}}`)
	if _, err = s.UpdateOutbox(t.Context(), owner, b.ID, []OutboxRecord{record}); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale writer: %v", err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	restored, err := s.Outbox(t.Context(), owner, b.ID)
	if err != nil || len(restored) != 1 || string(restored[0].Value) != string(saved[0].Value) {
		t.Fatalf("restored %v %v", restored, err)
	}
	if _, err = s.Outbox(t.Context(), Owner{"other", "env", "installation"}, b.ID); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("cross-owner: %v", err)
	}
	if _, err = s.UpdateOutbox(t.Context(), owner, b.ID, []OutboxRecord{{"request", 1, json.RawMessage(`{}`)}}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UpdateOutbox(t.Context(), owner, b.ID, saved); !errors.Is(err, ErrConflict) {
		t.Fatalf("late resurrection: %v", err)
	}
	if current, err := s.Outbox(t.Context(), owner, b.ID); err != nil || len(current) != 0 {
		t.Fatalf("tombstone exposed %v %v", current, err)
	}
}

func TestOutboxDeletionPurgesIntentAndRejectsLateOrForeignThread(t *testing.T) {
	s, owner, b := fixture(t)
	c, err := s.Open(t.Context(), owner, b.ID, "create-request")
	if err != nil {
		t.Fatal(err)
	}
	c, err = s.AdmitThread(t.Context(), owner, b.ID, c.ID, c.RequestKey, "thread-own")
	if err != nil {
		t.Fatal(err)
	}
	value := func(thread string) json.RawMessage {
		return json.RawMessage(fmt.Sprintf(`{"requestId":"send","threadId":%q,"input":{"client_request_id":"send","thread_id":%q}}`, thread, thread))
	}
	if _, err = s.UpdateOutbox(t.Context(), owner, b.ID, []OutboxRecord{{"send", 0, value("thread-foreign")}}); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("foreign %v", err)
	}
	saved, err := s.UpdateOutbox(t.Context(), owner, b.ID, []OutboxRecord{{"send", 0, value(c.ThreadID)}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.BeginDeleteConversation(t.Context(), owner, b.ID, c.ID, c.Revision); err != nil {
		t.Fatal(err)
	}
	if err = s.FinishDeleteConversation(t.Context(), owner, b.ID, c.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UpdateOutbox(t.Context(), owner, b.ID, saved); !errors.Is(err, ErrConflict) {
		t.Fatalf("late write %v", err)
	}
	if current, err := s.Outbox(t.Context(), owner, b.ID); err != nil || len(current) != 0 {
		t.Fatalf("deleted intent %v %v", current, err)
	}
}
