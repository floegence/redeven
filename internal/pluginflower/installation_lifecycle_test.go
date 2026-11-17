package pluginflower

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"testing"
)

func TestInstallationLifecycleKeepsPrivateHistoryAndProjectsVerifiedRecoveryOnce(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	owner := Owner{User: "owner", Environment: "environment", Installation: "source"}
	profile := json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[]}`)
	old, err := s.Bind(t.Context(), owner, "same-object", "assistant", "fingerprint", profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	apply := func(e InstallationLifecycle) {
		t.Helper()
		if err := s.ApplyInstallationLifecycle(t.Context(), e); err != nil {
			t.Fatal(err)
		}
	}
	apply(InstallationLifecycle{EventID: "uninstall", Installation: "source", Operation: "uninstalled", Outcome: "committed"})
	sealed, _ := s.Get(t.Context(), owner, old.ID)
	if sealed.Lifecycle != "suspended" {
		t.Fatal("retained conversation was not sealed")
	}
	if _, err := s.Bind(t.Context(), owner, "same-object", "assistant", "fingerprint", profile, sealed.Revision); err == nil {
		t.Fatal("plugin revived retained history")
	}
	target := owner
	target.Installation = "target"
	fresh, err := s.Bind(t.Context(), target, "same-object", "assistant", "fingerprint", profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	restore := InstallationLifecycle{EventID: "restore", Installation: "target", SourceInstallation: "source", Operation: "retained_recovered", Outcome: "committed"}
	apply(restore)
	apply(restore)
	restored, err := s.Get(t.Context(), target, old.ID)
	if err != nil || restored.Lifecycle != "active" || string(restored.Grants) != "{}" {
		t.Fatalf("verified restore: %+v %v", restored, err)
	}
	retained, err := s.Get(t.Context(), owner, fresh.ID)
	if err != nil || retained.Lifecycle != "suspended" {
		t.Fatal("restore lost previous target data")
	}
	if _, err := s.Get(t.Context(), owner, old.ID); err == nil {
		t.Fatal("previous installation retained ownership after recovery")
	}
	apply(InstallationLifecycle{EventID: "purge-old-target", Installation: "source", Operation: "retained_deleted", Outcome: "committed"})
	retained, _ = s.Get(t.Context(), owner, fresh.ID)
	if retained.Lifecycle != "deleting" {
		t.Fatal("retained purge did not record cleanup intent")
	}
	restored, _ = s.Get(t.Context(), target, old.ID)
	if restored.Lifecycle != "active" {
		t.Fatal("retained purge affected recovered target")
	}
}

func TestInstallationLifecycleUncertainEffectsFenceWithoutDeleting(t *testing.T) {
	for _, outcome := range []string{"not_committed", "unknown", "committed"} {
		t.Run(outcome, func(t *testing.T) {
			s, err := Open(filepath.Join(t.TempDir(), "flower.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			owner := Owner{User: "owner", Environment: "env", Installation: "plugin"}
			b, err := s.Bind(t.Context(), owner, "object", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[]}`), 0)
			if err != nil {
				t.Fatal(err)
			}
			e := InstallationLifecycle{EventID: "uninstall", Installation: "plugin", Operation: "uninstalled", Outcome: outcome, DeleteData: true}
			if err := s.ApplyInstallationLifecycle(t.Context(), e); err != nil {
				t.Fatal(err)
			}
			b, err = s.Get(t.Context(), owner, b.ID)
			if err != nil {
				t.Fatal(err)
			}
			expected := map[string]string{"not_committed": "active", "unknown": "suspended", "committed": "deleting"}[outcome]
			if b.Lifecycle != expected {
				t.Fatalf("state=%s", b.Lifecycle)
			}
		})
	}
}

func TestInstallationLifecycleUnknownRecoveryCannotBeClearedByReinstall(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	var bindings []Binding
	for _, installation := range []string{"source", "target"} {
		b, err := s.Bind(t.Context(), Owner{User: "owner", Environment: "env", Installation: installation}, "object", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[]}`), 0)
		if err != nil {
			t.Fatal(err)
		}
		bindings = append(bindings, b)
	}
	if err := s.ApplyInstallationLifecycle(t.Context(), InstallationLifecycle{EventID: "uncertain-swap", Installation: "target", SourceInstallation: "source", Operation: "retained_recovered", Outcome: "unknown"}); err != nil {
		t.Fatal(err)
	}
	for _, b := range bindings {
		if err := s.ApplyInstallationLifecycle(t.Context(), InstallationLifecycle{EventID: "install-" + b.Owner.Installation, Installation: b.Owner.Installation, Operation: "installed", Outcome: "committed"}); err != nil {
			t.Fatal(err)
		}
		current, err := s.Get(t.Context(), b.Owner, b.ID)
		if err != nil {
			t.Fatal(err)
		}
		if current.Lifecycle != "suspended" {
			t.Fatal("installation readiness guessed the outcome of an uncertain data exchange")
		}
	}
}

func TestInstallationRecoveryReadbackAndAuditExchangeExactlyOnce(t *testing.T) {
	for _, order := range [][]string{{"unknown", "readback", "committed", "unknown"}, {"committed", "readback", "unknown"}, {"readback", "unknown", "committed"}} {
		t.Run(fmt.Sprint(order), func(t *testing.T) {
			s, err := Open(filepath.Join(t.TempDir(), "flower.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			source := Owner{User: "owner", Environment: "env", Installation: "source"}
			target := source
			target.Installation = "target"
			profile := json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[]}`)
			old, err := s.Bind(t.Context(), source, "object", "assistant", "fingerprint", profile, 0)
			if err != nil {
				t.Fatal(err)
			}
			fresh, err := s.Bind(t.Context(), target, "object", "assistant", "fingerprint", profile, 0)
			if err != nil {
				t.Fatal(err)
			}
			for index, step := range order {
				event := InstallationLifecycle{EventID: fmt.Sprint(index), Installation: "target", SourceInstallation: "source", PlanHash: "exact-plan", Operation: "retained_recovered", Outcome: step}
				if step == "readback" {
					event.Outcome = "committed"
					event.RecoveryState = "applied"
				}
				if err := s.ApplyInstallationLifecycle(t.Context(), event); err != nil {
					t.Fatal(err)
				}
			}
			got, err := s.Get(t.Context(), target, old.ID)
			if err != nil || got.Lifecycle != "active" || string(got.Grants) != "{}" {
				t.Fatalf("restored: %+v %v", got, err)
			}
			got, err = s.Get(t.Context(), source, fresh.ID)
			if err != nil || got.Lifecycle != "suspended" {
				t.Fatalf("retained target: %+v %v", got, err)
			}
		})
	}
}
