package codeapp

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/codeapp/appserver"
	"github.com/floegence/redeven/internal/config"
)

func TestAutomationFixedToolsReauthorizeAndDoNotRedirect(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "config.json")
	cfg := &config.Config{LocalEnvironmentPublicID: "env", PermissionPolicy: &config.PermissionPolicy{SchemaVersion: 1, LocalMax: &config.PermissionSet{Read: true, Write: true, Execute: true}}}
	if err := config.Save(path, cfg); err != nil {
		t.Fatal(err)
	}
	store, err := automation.Open(filepath.Join(root, "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := automation.Owner{User: "user", Environment: "env"}
	var reads atomic.Int32
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reads.Add(1)
		if r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" {
			t.Error("ambient credentials")
		}
		if r.URL.Path == "/redirect" {
			http.Redirect(w, r, "/secret", 302)
			return
		}
		if r.URL.Path == "/large" {
			w.Write([]byte(strings.Repeat("x", 49153)))
			return
		}
		w.Write([]byte("observed fact"))
	}))
	defer target.Close()
	params, _ := json.Marshal(map[string]string{"url": target.URL + "/redirect"})
	definition := automation.Definition{Title: "News fetch", Goal: "Read bounded source", MaxConcurrent: 1, TimeoutSeconds: 30, Nodes: []automation.Node{{ID: "fetch", Title: "Fetch", Kind: "tool", Tool: "http_get", Parameters: params}}}
	w, err := store.Create(t.Context(), owner, "source", definition)
	if err != nil {
		t.Fatal(err)
	}
	p, err := store.Publish(t.Context(), owner, w.ID, w.Revision, automation.Grant{Enabled: true, Authority: automation.GrantAuthority{Namespace: "namespace", App: "app", Read: true, Write: true, Execute: true}, ExpiresAt: time.Now().Add(time.Hour)})
	if err != nil {
		t.Fatal(err)
	}
	run, err := store.CreateRun(t.Context(), owner, w.ID, "read", p.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	principal, err := automationAuthority(store, path, nil)(t.Context(), owner, run)
	if err != nil || principal == nil || principal.ChannelID != "" || principal.SessionKind != "automation" || principal.CanAdmin || principal.UserPublicID != owner.User || principal.EndpointID != owner.Environment {
		t.Fatalf("invalid background delegation: %v", err)
	}
	executor := &automationExecutor{store: store, configPath: path}
	data, err := executor.Tool(t.Context(), owner, run, automation.Attempt{}, definition.Nodes[0])
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), `"status":302`) || reads.Load() != 1 {
		t.Fatal("redirect followed", string(data), reads.Load())
	}
	params, _ = json.Marshal(map[string]string{"url": target.URL + "/large"})
	node := definition.Nodes[0]
	node.Parameters = params
	if _, err := executor.Tool(t.Context(), owner, run, automation.Attempt{}, node); err == nil {
		t.Fatal("oversized result accepted")
	}
	cfg.PermissionPolicy.LocalMax.Execute = false
	if err := config.Save(path, cfg); err != nil {
		t.Fatal(err)
	}
	if _, err := executor.Tool(context.Background(), owner, run, automation.Attempt{}, node); !errors.Is(err, automation.ErrUnauthorized) {
		t.Fatal("changed policy ignored", err)
	}
	if reads.Load() != 2 {
		t.Fatal("revoked request reached source")
	}
}

func TestAutomationAuthorityAcceptsExactLocalUIGrantAndRechecksCaps(t *testing.T) {
	root := t.TempDir()
	configPath := filepath.Join(root, "config.json")
	cfg := &config.Config{LocalEnvironmentPublicID: "runtime_local_identity", PermissionPolicy: &config.PermissionPolicy{SchemaVersion: 1, LocalMax: &config.PermissionSet{Read: true, Write: true, Execute: true}}}
	if err := config.Save(configPath, cfg); err != nil {
		t.Fatal(err)
	}
	store, err := automation.Open(filepath.Join(root, "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	local := appserver.LocalEnvSessionMeta(configPath)
	for _, variant := range []string{"exact", "wrong_user", "wrong_namespace", "wrong_app", "wrong_environment"} {
		t.Run(variant, func(t *testing.T) {
			owner := automation.Owner{User: local.UserPublicID, Environment: local.EndpointID}
			authority := automation.GrantAuthority{Namespace: local.NamespacePublicID, App: local.FloeApp, Read: true, Write: true, Execute: true}
			switch variant {
			case "wrong_user":
				owner.User = "other"
			case "wrong_namespace":
				authority.Namespace = "other"
			case "wrong_app":
				authority.App = "other"
			case "wrong_environment":
				owner.Environment = "other"
			}
			d := automation.Definition{Format: 2, Title: "Local wait", Goal: "Run authorized local work", MaxConcurrent: 1, TimeoutSeconds: 30, Nodes: []automation.Node{{ID: "wait", Title: "Wait", Kind: "wait", Wait: &automation.Wait{Mode: "approval"}}}}
			w, e := store.Create(t.Context(), owner, variant, d)
			if e != nil {
				t.Fatal(e)
			}
			p, e := store.Publish(t.Context(), owner, w.ID, w.Revision, automation.Grant{Enabled: true, Authority: authority, ExpiresAt: time.Now().Add(time.Hour)})
			if e != nil {
				t.Fatal(e)
			}
			r, e := store.CreateRun(t.Context(), owner, w.ID, "run-"+variant, p.Version, "test", time.Now())
			if e != nil {
				t.Fatal(e)
			}
			principal, e := automationAuthority(store, configPath, nil)(t.Context(), owner, r)
			if variant != "exact" {
				if !errors.Is(e, automation.ErrUnauthorized) {
					t.Fatal("mismatched local identity admitted", principal, e)
				}
				return
			}
			if e != nil || principal == nil || principal.CanAdmin || principal.ChannelID != "" || principal.SessionKind != "automation" {
				t.Fatal("explicit local grant rejected or elevated", principal, e)
			}
			cfg.PermissionPolicy.LocalMax.Execute = false
			if e = config.Save(configPath, cfg); e != nil {
				t.Fatal(e)
			}
			if _, e = automationAuthority(store, configPath, nil)(t.Context(), owner, r); !errors.Is(e, automation.ErrUnauthorized) {
				t.Fatal("current cap ignored", e)
			}
			cfg.PermissionPolicy.LocalMax.Execute = true
			if e = config.Save(configPath, cfg); e != nil {
				t.Fatal(e)
			}
			if e = store.Revoke(t.Context(), owner, w.ID); e != nil {
				t.Fatal(e)
			}
			if _, e = automationAuthority(store, configPath, nil)(t.Context(), owner, r); !errors.Is(e, automation.ErrUnauthorized) {
				t.Fatal("revocation ignored", e)
			}
		})
	}
}
