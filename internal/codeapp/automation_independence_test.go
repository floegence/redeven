package codeapp

import (
	"context"
	"io"
	"log/slog"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/automation/schedule"
	"github.com/floegence/redeven/internal/codeapp/appserver"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func TestScheduledWorkflowRunsWhenPluginStartupFails(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "config.json")
	policy := &config.PermissionPolicy{SchemaVersion: 1, LocalMax: &config.PermissionSet{Read: true, Write: true, Execute: true}}
	if err := config.Save(path, &config.Config{LocalEnvironmentPublicID: "test-environment", PermissionPolicy: policy}); err != nil {
		t.Fatal(err)
	}
	opts := Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: root, StateRoot: root, ConfigPath: path, PermissionPolicy: policy, ReDevPluginRuntimePath: filepath.Join(root, "missing-runtime"), AgentHomeDir: root, Shell: "/bin/sh", ResolveSessionMeta: func(string) (*session.Meta, bool) { return nil, false }}
	svc, err := New(t.Context(), opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	if svc.pluginIntegration != nil {
		t.Fatal("expected plugin initialization failure")
	}
	meta := appserver.LocalEnvSessionMeta(path)
	owner := automation.Owner{User: "timer-owner", Environment: "test-environment"}
	cadence := schedule.Cadence{Kind: "interval", IntervalMS: 1000}
	trigger := &automation.Trigger{Mode: "schedule", Cadence: &cadence, Overlap: "skip", Capacity: 1, QueueLimit: 1}
	flow, err := svc.automationStore.Create(t.Context(), owner, "isolated", automation.Definition{Format: automation.FlowFormat, Title: "Timer", Goal: "Fire", MaxConcurrent: 1, TimeoutSeconds: 60, Nodes: []automation.Node{{ID: "tick", Kind: "trigger", Title: "Tick", Trigger: trigger}}})
	if err != nil {
		t.Fatal(err)
	}
	grant := automation.Grant{Enabled: true, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: meta.NamespacePublicID, App: meta.FloeApp, Read: true, Write: true, Execute: true}}
	pub, err := svc.automationStore.Publish(t.Context(), owner, flow.ID, flow.Revision, grant)
	if err != nil {
		t.Fatal(err)
	}
	authority := automationAuthority(svc.automationStore, path, opts.ResolveSessionMeta)
	s := automation.Schedules{Store: svc.automationStore, Plans: svc.automationSchedules, Authorize: func(ctx context.Context, o automation.Owner, r automation.Run) error {
		_, err := authority(ctx, o, r)
		return err
	}}
	if _, err = s.SetTrigger(t.Context(), owner, flow.ID, "tick", pub.Version, true); err != nil {
		t.Fatal(err)
	}
	deadline := time.NewTimer(6 * time.Second)
	defer deadline.Stop()
	poll := time.NewTicker(30 * time.Millisecond)
	defer poll.Stop()
	for {
		select {
		case <-deadline.C:
			t.Fatal("the service did not admit a scheduled run")
		case <-poll.C:
			runs, err := svc.automationStore.Runs(t.Context(), owner, flow.ID)
			if err != nil {
				t.Fatal(err)
			}
			for _, r := range runs {
				if r.Source == "schedule" && r.DefinitionVersion == pub.Version {
					return
				}
			}
		}
	}
}
