package pluginflower

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func fixture(t *testing.T) (*Store, Owner, Binding) {
	t.Helper()
	s, err := Open(filepath.Join(t.TempDir(), "plugin-flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	o := Owner{User: "alice", Environment: "env", Installation: "installation-1"}
	b, err := s.Bind(t.Context(), o, "object-1", "assistant", "fingerprint-1", json.RawMessage(`{"instructions":"Help","methods":["document.read"]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	return s, o, b
}

func TestBindingOwnerIsolationAndIdempotentOpening(t *testing.T) {
	s, o, b := fixture(t)
	replay, err := s.Bind(t.Context(), o, b.ObjectKey, b.ProfileID, b.Fingerprint, json.RawMessage(`{"methods":["document.read"],"instructions":"Help"}`), 0)
	if err != nil || replay.ID != b.ID || replay.Revision != b.Revision {
		t.Fatalf("rebind: %+v %v", replay, err)
	}
	for _, foreign := range []Owner{{"bob", o.Environment, o.Installation}, {o.User, "elsewhere", o.Installation}, {o.User, o.Environment, "reinstalled"}} {
		if _, err := s.Get(t.Context(), foreign, b.ID); !errors.Is(err, ErrUnavailable) {
			t.Fatalf("foreign owner read: %v", err)
		}
		other, err := s.Bind(t.Context(), foreign, b.ObjectKey, b.ProfileID, b.Fingerprint, b.Profile, 0)
		if err != nil || other.ID == b.ID {
			t.Fatalf("foreign binding: %+v %v", other, err)
		}
	}
	var wg sync.WaitGroup
	roots := make(chan Conversation, 16)
	failures := make(chan error, 16)
	for range 16 {
		wg.Go(func() { c, err := s.Open(t.Context(), o, b.ID, "main"); roots <- c; failures <- err })
	}
	wg.Wait()
	close(roots)
	close(failures)
	for err := range failures {
		if err != nil {
			t.Fatal(err)
		}
	}
	var first Conversation
	for c := range roots {
		if first.ID == "" {
			first = c
		}
		if c.ID != first.ID || c.RequestKey != first.RequestKey {
			t.Fatal("concurrent opens created multiple requests")
		}
	}
	c, err := s.AdmitThread(t.Context(), o, b.ID, first.ID, first.RequestKey, "canonical-1")
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.Open(t.Context(), o, b.ID, "other")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AdmitThread(t.Context(), o, b.ID, other.ID, other.RequestKey, c.ThreadID); !errors.Is(err, ErrConflict) {
		t.Fatalf("adopted canonical thread: %v", err)
	}
	if _, err := s.AdmitThread(t.Context(), o, b.ID, c.ID, "different-request", c.ThreadID); !errors.Is(err, ErrConflict) {
		t.Fatalf("replaced creation request: %v", err)
	}
}

func TestProfileChangesRequireRevisionAndRevokeGrants(t *testing.T) {
	s, o, b := fixture(t)
	b, err := s.SetGrants(t.Context(), o, b.ID, b.Revision, json.RawMessage(`{"host_tools":["terminal"],"mcp":["knowledge"]}`))
	if err != nil {
		t.Fatal(err)
	}
	changed := json.RawMessage(`{"instructions":"Changed","methods":["document.apply"]}`)
	if _, err := s.Bind(t.Context(), o, b.ObjectKey, b.ProfileID, b.Fingerprint, changed, 0); !errors.Is(err, ErrConflict) {
		t.Fatalf("unreviewed profile replacement: %v", err)
	}
	updated, err := s.Bind(t.Context(), o, b.ObjectKey, b.ProfileID, "fingerprint-2", changed, b.Revision)
	if err != nil {
		t.Fatal(err)
	}
	if string(updated.Grants) != "{}" || updated.ID != b.ID || updated.Revision <= b.Revision {
		t.Fatalf("profile retained stale grants: %+v", updated)
	}
	if _, err := s.SetContext(t.Context(), o, b.ID, b.Revision, json.RawMessage(`{}`)); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale context replaced current state: %v", err)
	}
}

func TestPackageUpdateReopensUnchangedProfileWithoutCachedRevision(t *testing.T) {
	s, owner, b := fixture(t)
	b, err := s.SetGrants(t.Context(), owner, b.ID, b.Revision, json.RawMessage(`{"host_tools":["terminal"]}`))
	if err != nil {
		t.Fatal(err)
	}
	c, err := s.Open(t.Context(), owner, b.ID, "game")
	if err != nil {
		t.Fatal(err)
	}
	updated, err := s.Bind(t.Context(), owner, b.ObjectKey, b.ProfileID, "updated-package", b.Profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	if updated.ID != b.ID || updated.Fingerprint != "updated-package" || updated.Revision != b.Revision+1 || string(updated.Grants) != "{}" {
		t.Fatalf("unexpected binding: %+v", updated)
	}
	reopened, err := s.Open(t.Context(), owner, updated.ID, "game")
	if err != nil || c.ID != reopened.ID {
		t.Fatalf("lost conversation: %+v %v", reopened, err)
	}
	if _, err = s.Bind(t.Context(), owner, b.ObjectKey, b.ProfileID, "next-package", b.Profile, b.Revision); !errors.Is(err, ErrConflict) {
		t.Fatalf("accepted stale explicit revision: %v", err)
	}
}

func TestDeclaredProfileRejectsRetiredSourceBeforeChangingBinding(t *testing.T) {
	s, owner, old := fixture(t)
	changed := json.RawMessage(`{"instructions":"new","methods":[]}`)
	updated, err := s.OpenProfile(t.Context(), owner, old.ObjectKey, old.ProfileID, "new", changed, nil, func() error { return nil })
	if err != nil || updated.ID != old.ID {
		t.Fatal(updated, err)
	}
	for _, rev := range []*int64{nil, &updated.Revision} {
		_, err := s.OpenProfile(t.Context(), owner, old.ObjectKey, old.ProfileID, old.Fingerprint, old.Profile, rev, func() error { return ErrUnavailable })
		if !errors.Is(err, ErrUnavailable) {
			t.Fatalf("stale source: %v", err)
		}
	}
	current, err := s.Get(t.Context(), owner, old.ID)
	if err != nil || current.Revision != updated.Revision || string(current.Profile) != string(updated.Profile) {
		t.Fatal(current, err)
	}
}

func TestProfileTextChangesPreserveReviewedCapabilities(t *testing.T) {
	s, o, b := fixture(t)
	profile := json.RawMessage(`{"id":"assistant","title":"Reader","instructions":"Help","methods":["document.read"],"skills":[{"name":"style","description":"Style","content":"Be concise"}],"mcp_slots":[{"id":"docs","description":"Documentation","required":false}]}`)
	b, err := s.Bind(t.Context(), o, b.ObjectKey, b.ProfileID, b.Fingerprint, profile, b.Revision)
	if err != nil {
		t.Fatal(err)
	}
	grants := json.RawMessage(`{"skills":["selected-user-skill"],"model_id":"chosen-model","mcp":[{"slot":"docs","id":"connection","revision":1,"resources":true,"access":{"resource_uris":["docs://manual"]}}]}`)
	b, err = s.SetGrants(t.Context(), o, b.ID, b.Revision, grants)
	if err != nil {
		t.Fatal(err)
	}
	changed := json.RawMessage(`{"id":"assistant","title":"Researcher","instructions":"Explain carefully","methods":["document.read"],"skills":[{"name":"other-style","description":"Another style","content":"Use examples"}],"mcp_slots":[{"id":"docs","description":"Reference material","required":true}]}`)
	if _, err := s.Bind(t.Context(), o, b.ObjectKey, b.ProfileID, b.Fingerprint, changed, b.Revision-1); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale text edit: %v", err)
	}
	updated, err := s.Bind(t.Context(), o, b.ObjectKey, b.ProfileID, b.Fingerprint, changed, b.Revision)
	if err != nil || normalizedGrants(updated.Grants) != normalizedGrants(b.Grants) || updated.Revision != b.Revision+1 {
		t.Fatalf("text edit lost reviewed choices: %+v, %v", updated, err)
	}
	var expanded map[string]any
	if err := json.Unmarshal(changed, &expanded); err != nil {
		t.Fatal(err)
	}
	expanded["methods"] = []string{"document.read", "document.apply"}
	raw, _ := json.Marshal(expanded)
	updated, err = s.Bind(t.Context(), o, b.ObjectKey, b.ProfileID, b.Fingerprint, raw, updated.Revision)
	if err != nil || normalizedGrants(updated.Grants) != normalizedGrants(b.Grants) {
		t.Fatalf("unrelated capability expansion changed existing grants: %+v, %v", updated, err)
	}
}

func TestDeletionRecoveryRetainsIsolationAndNeverReusesCreationIdentity(t *testing.T) {
	path := filepath.Join(t.TempDir(), "plugin-flower.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	o := Owner{"alice", "env", "installation"}
	b, err := s.Bind(t.Context(), o, "object", "assistant", "fingerprint", json.RawMessage(`{}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, err := s.Open(t.Context(), o, b.ID, "main")
	if err != nil {
		t.Fatal(err)
	}
	c, err = s.AdmitThread(t.Context(), o, b.ID, c.ID, c.RequestKey, "canonical")
	if err != nil {
		t.Fatal(err)
	}
	b, err = s.BeginDeleteBinding(t.Context(), o, b.ID, b.Revision)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Open(t.Context(), o, b.ID, "late"); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("new conversation during deletion: %v", err)
	}
	if err := s.FinishDeleteBinding(t.Context(), o, b.ID); !errors.Is(err, ErrConflict) {
		t.Fatalf("binding deleted before canonical cleanup: %v", err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	pending, err := s.PendingDeletion(t.Context())
	if err != nil || len(pending) != 1 || pending[0].ID != b.ID {
		t.Fatalf("restart recovery: %+v %v", pending, err)
	}
	if err := s.FinishDeleteConversation(t.Context(), o, b.ID, c.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.FinishDeleteBinding(t.Context(), o, b.ID); err != nil {
		t.Fatal(err)
	}
	owner, root, err := s.ThreadOwner(t.Context(), c.ThreadID)
	if err != nil || owner.Owner != o || root.Lifecycle != "deleted" {
		t.Fatalf("deletion lost ownership tombstone: %+v %+v %v", owner, root, err)
	}
	replacement, err := s.Bind(t.Context(), o, "object", "assistant", "fingerprint", json.RawMessage(`{}`), 0)
	if err != nil || replacement.ID == b.ID {
		t.Fatalf("business recreation reused deleted binding: %+v %v", replacement, err)
	}
	next, err := s.Open(t.Context(), o, replacement.ID, "main")
	if err != nil || next.RequestKey == c.RequestKey {
		t.Fatalf("business recreation reused canonical request: %+v %v", next, err)
	}
}

func TestArchiveAndDeletionCompeteOnOneRevision(t *testing.T) {
	s, o, b := fixture(t)
	for i := range 25 {
		c, err := s.Open(t.Context(), o, b.ID, string(rune('a'+i)))
		if err != nil {
			t.Fatal(err)
		}
		start := make(chan struct{})
		results := make(chan error, 2)
		go func() { <-start; _, err := s.SetArchived(t.Context(), o, b.ID, c.ID, c.Revision, true); results <- err }()
		go func() {
			<-start
			_, err := s.BeginDeleteConversation(t.Context(), o, b.ID, c.ID, c.Revision)
			results <- err
		}()
		close(start)
		a, z := <-results, <-results
		if (a == nil) == (z == nil) {
			t.Fatalf("competing lifecycle writes: %v %v", a, z)
		}
	}
}

func TestUnsupportedSchemaIsRejectedWithoutChangingDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "plugin-flower.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec(`CREATE TABLE foreign_data(value TEXT)`); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if opened, err := Open(path); err == nil {
		opened.Close()
		t.Fatal("unsupported schema admitted")
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(before) != string(after) {
		t.Fatal("schema rejection mutated existing user database")
	}
}

func TestParallelStoresKeepOneBindingAndConversationIdentity(t *testing.T) {
	path := filepath.Join(t.TempDir(), "flower.sqlite")
	first, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()
	second, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer second.Close()
	o := Owner{"alice", "environment", "plugin"}
	type result struct {
		binding      Binding
		conversation Conversation
		err          error
	}
	start, done := make(chan struct{}), make(chan result, 20)
	for i := 0; i < 20; i++ {
		store := []*Store{first, second}[i%2]
		go func() {
			<-start
			b, err := store.Bind(t.Context(), o, "object", "assistant", "fingerprint", json.RawMessage(`{}`), 0)
			if err != nil {
				done <- result{err: err}
				return
			}
			c, err := store.Open(t.Context(), o, b.ID, "main")
			done <- result{b, c, err}
		}()
	}
	close(start)
	var expected result
	for i := 0; i < 20; i++ {
		got := <-done
		if got.err != nil {
			t.Fatal(got.err)
		}
		if i == 0 {
			expected = got
		}
		if got.binding.ID != expected.binding.ID || got.conversation.ID != expected.conversation.ID || got.conversation.RequestKey != expected.conversation.RequestKey {
			t.Fatal("concurrent opens allocated different canonical reservations")
		}
	}
}

func normalizedGrants(raw json.RawMessage) string {
	var grants Grants
	if err := json.Unmarshal(raw, &grants); err != nil {
		return string(raw)
	}
	value, _ := json.Marshal(grants)
	return string(value)
}

func TestProfileGrantReconciliationNeverWidensAuthority(t *testing.T) {
	old := json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[],"host_tools":["file_read","terminal_exec"],"mcp_slots":[{"id":"docs","description":"","required":false}]}`)
	grants := json.RawMessage(`{"host_tools":["file_read","terminal_exec"],"skills":["user-guide"],"mcp":[{"slot":"docs","id":"connection","revision":1,"resources":true,"access":{"resource_uris":["docs://manual"]}}]}`)
	next := json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[],"host_tools":["terminal_exec","web_fetch"],"mcp_slots":[{"id":"new","description":"","required":false}]}`)
	retained := retainedProfileGrants(old, next, grants)
	profile, _ := DecodeProfile(next)
	result, err := DecodeGrants(retained, profile)
	if err != nil || len(result.HostTools) != 1 || result.HostTools[0] != "terminal_exec" || len(result.MCP) != 0 || len(result.Skills) != 1 {
		t.Fatalf("invalid retained authority: %+v %v", result, err)
	}
}
