package ai

import (
	"errors"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/session"
)

func TestGlobalRulesPersonalFile(t *testing.T) {
	svc := &Service{stateDir: t.TempDir()}
	owner := &session.Meta{NamespacePublicID: "one", EndpointID: "env", UserPublicID: "person", CanRead: true, CanWrite: true, CanExecute: true}
	initial, err := svc.GlobalRules(owner)
	if err != nil || initial.Text != "" {
		t.Fatalf("initial: %+v %v", initial, err)
	}
	saved, err := svc.SaveGlobalRules(owner, initial.Revision, "Read first.\n")
	if err != nil || saved.Text != "Read first.\n" {
		t.Fatalf("save: %+v %v", saved, err)
	}
	if _, err := svc.SaveGlobalRules(owner, initial.Revision, "stale"); !errors.Is(err, ErrGlobalRulesConflict) {
		t.Fatalf("stale: %v", err)
	}
	other := *owner
	other.UserPublicID = "another"
	if got, err := svc.GlobalRules(&other); err != nil || got.Text != "" {
		t.Fatalf("scope: %+v %v", got, err)
	}
	if _, err := svc.SaveGlobalRules(owner, saved.Revision, strings.Repeat("x", maxGlobalRulesBytes+1)); err == nil {
		t.Fatal("oversize accepted")
	}
	reopened := &Service{stateDir: svc.stateDir}
	if got, err := reopened.GlobalRules(owner); err != nil || got != saved {
		t.Fatalf("restart: %+v %v", got, err)
	}
	if got, err := svc.SaveGlobalRules(owner, saved.Revision, ""); err != nil || got != initial {
		t.Fatalf("clear: %+v %v", got, err)
	}
}
