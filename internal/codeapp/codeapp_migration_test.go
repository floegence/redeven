package codeapp

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/codeapp/appserver"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/terminal"
	"github.com/floegence/redeven/internal/testutil/legacydb"
	"github.com/floegence/redeven/internal/testutil/redevpluginruntime"
	"github.com/floegence/redeven/internal/threadreadstate"
	"github.com/floegence/redeven/internal/workbenchlayout"

	_ "modernc.org/sqlite"
)

func TestStandaloneNotesRetirement(t *testing.T) {
	for _, scenario := range []string{"fresh", "existing"} {
		t.Run(scenario, func(t *testing.T) {
			root := t.TempDir()
			directory := filepath.Join(root, "apps", "notes")
			database := filepath.Join(directory, "notes.sqlite")
			const previous = "existing user data"
			if scenario == "existing" {
				if err := os.MkdirAll(directory, 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(database, []byte(previous), 0600); err != nil {
					t.Fatal(err)
				}
			}
			svc, err := New(t.Context(), Options{
				Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: root, StateRoot: root,
				ConfigPath: testCodeappConfigPath(t, root), PermissionPolicy: testCodeappPermissionPolicy(t),
				ReDevPluginRuntimePath: testReDevPluginRuntimePath(t, root), AgentHomeDir: root, Shell: "/bin/sh",
				ResolveSessionMeta: func(string) (*session.Meta, bool) { return nil, false },
			})
			if err != nil {
				t.Fatal(err)
			}
			defer svc.Close()
			for _, route := range []struct{ method, path string }{{"GET", "snapshot"}, {"GET", "events"}, {"POST", "topics"}, {"DELETE", "items/old"}} {
				response := httptest.NewRecorder()
				request := httptest.NewRequest(route.method, "/_redeven_proxy/api/notes/"+route.path, nil)
				svc.appSrv.ServeHTTP(response, appserver.WithLocalUIEnvRoute(request))
				if response.Code != http.StatusNotFound {
					t.Fatalf("%s %s: got %d, want 404", route.method, route.path, response.Code)
				}
			}
			if scenario == "fresh" {
				if _, err := os.Stat(directory); !errors.Is(err, os.ErrNotExist) {
					t.Fatalf("retired directory stat: %v", err)
				}
			} else if data, err := os.ReadFile(database); err != nil || string(data) != previous {
				t.Fatalf("retired database changed: %q, %v", data, err)
			}
		})
	}
}

func TestAppServerThreadReadStatePathMigratesLegacyStore(t *testing.T) {
	t.Parallel()

	stateDir := t.TempDir()
	legacyPath := filepath.Join(stateDir, "gateway", "thread_read_state.sqlite")
	legacy, err := threadreadstate.Open(legacyPath)
	if err != nil {
		t.Fatalf("threadreadstate.Open legacy: %v", err)
	}
	if _, err := legacy.AdvanceFlower(
		context.Background(),
		"env_1",
		"user_1",
		"thread_1",
		threadreadstate.FlowerSnapshot{
			ActivityRevision: 42,
		},
	); err != nil {
		_ = legacy.Close()
		t.Fatalf("AdvanceFlower legacy: %v", err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatalf("legacy Close: %v", err)
	}

	currentPath, err := threadreadstate.PreparePath(t.Context(), stateDir)
	if err != nil {
		t.Fatalf("appServerThreadReadStatePath: %v", err)
	}
	wantPath := filepath.Join(stateDir, "apps", "appserver", "thread_read_state.sqlite")
	if currentPath != wantPath {
		t.Fatalf("currentPath=%q, want %q", currentPath, wantPath)
	}
	if _, err := os.Stat(legacyPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("legacy path stat err=%v, want not exist", err)
	}

	current, err := threadreadstate.Open(currentPath)
	if err != nil {
		t.Fatalf("threadreadstate.Open current: %v", err)
	}
	defer func() { _ = current.Close() }()
	records, err := current.EnsureFlower(context.Background(), "env_1", "user_1", map[string]threadreadstate.FlowerSnapshot{
		"thread_1": {
			ActivityRevision: 42,
		},
	})
	if err != nil {
		t.Fatalf("EnsureFlower current: %v", err)
	}
	record := records["thread_1"]
	if record.LastSeenActivityRevision != 42 {
		t.Fatalf("migrated record=%#v, want legacy read state", record)
	}
}

func TestNewKeepsProductAvailableWhenAIThreadstoreVersionIsUnsupported(t *testing.T) {
	t.Parallel()

	stateDir := t.TempDir()
	runtimePath := testReDevPluginRuntimePath(t, stateDir)
	dbPath := filepath.Join(stateDir, "ai", "threads.sqlite")
	if err := legacydb.SeedUnsupportedThreadstore(dbPath, "ai_threadstore_canonical", 15); err != nil {
		t.Fatalf("SeedUnsupportedThreadstore: %v", err)
	}

	svc, err := New(context.Background(), Options{
		Logger:                 slog.New(slog.NewTextHandler(io.Discard, &slog.HandlerOptions{Level: slog.LevelError})),
		StateDir:               stateDir,
		StateRoot:              stateDir,
		ConfigPath:             testCodeappConfigPath(t, stateDir),
		PermissionPolicy:       testCodeappPermissionPolicy(t),
		ReDevPluginRuntimePath: runtimePath,
		AgentHomeDir:           stateDir,
		Shell:                  "/bin/sh",
		ResolveSessionMeta: func(string) (*session.Meta, bool) {
			return nil, false
		},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	defer func() { _ = svc.Close() }()
	waitForAIReadinessState(t, svc.aiReady, appserver.AIReadinessBlocked)
	if got := svc.AIReadiness().ReasonCode; got != "unsupported_store" {
		t.Fatalf("AI readiness reason = %q, want typed unsupported-store error", got)
	}

	raw, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer func() { _ = raw.Close() }()

	var version int
	if err := raw.QueryRow(`PRAGMA user_version;`).Scan(&version); err != nil {
		t.Fatalf("read user_version: %v", err)
	}
	if version != 15 {
		t.Fatalf("user_version=%d, want unsupported version left unchanged", version)
	}
	var kind string
	if err := raw.QueryRow(`SELECT db_kind FROM __redeven_db_meta WHERE singleton = 1`).Scan(&kind); err != nil {
		t.Fatalf("read db kind: %v", err)
	}
	if kind != "ai_threadstore_canonical" {
		t.Fatalf("db kind=%q, want unsupported kind left unchanged", kind)
	}
	var sentinel string
	if err := raw.QueryRow(`SELECT payload FROM legacy_thread_data WHERE id = 'sentinel'`).Scan(&sentinel); err != nil {
		t.Fatalf("read sentinel: %v", err)
	}
	if sentinel != "preserve me" {
		t.Fatalf("sentinel=%q, want unsupported database left unchanged", sentinel)
	}
	var settingsTables int
	if err := raw.QueryRow(`SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND name = 'ai_thread_settings'`).Scan(&settingsTables); err != nil {
		t.Fatalf("check settings table: %v", err)
	}
	if settingsTables != 0 {
		t.Fatal("unsupported database was rewritten with current settings schema")
	}
}

func TestNewKeepsProductAvailableWhenFlowerReadStateIsCorrupt(t *testing.T) {
	stateDir := t.TempDir()
	path := filepath.Join(stateDir, "apps", "appserver", "thread_read_state.sqlite")
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	before := []byte("damaged Flower read state")
	if err := os.WriteFile(path, before, 0600); err != nil {
		t.Fatal(err)
	}
	svc, err := New(t.Context(), Options{
		Logger:   slog.New(slog.NewTextHandler(io.Discard, nil)),
		StateDir: stateDir, StateRoot: stateDir, ConfigPath: testCodeappConfigPath(t, stateDir),
		PermissionPolicy: testCodeappPermissionPolicy(t), ReDevPluginRuntimePath: testReDevPluginRuntimePath(t, stateDir),
		AgentHomeDir: stateDir, Shell: "/bin/sh", ResolveSessionMeta: func(string) (*session.Meta, bool) { return nil, false },
	})
	if err != nil {
		t.Fatalf("Flower read state stopped core runtime: %v", err)
	}
	defer svc.Close()
	waitForAIReadinessState(t, svc.aiReady, appserver.AIReadinessBlocked)
	after, err := os.ReadFile(path)
	if err != nil || string(after) != string(before) {
		t.Fatalf("source changed: %q %v", after, err)
	}
	if svc.appSrv == nil {
		t.Fatal("core app server is unavailable")
	}
}

func TestNewKeepsProductAvailableWhenAIThreadstoreSchemaDrifts(t *testing.T) {
	t.Parallel()

	stateDir := t.TempDir()
	runtimePath := testReDevPluginRuntimePath(t, stateDir)
	dbPath := filepath.Join(stateDir, "ai", "threads.sqlite")
	store, err := threadstore.Open(dbPath)
	if err != nil {
		t.Fatalf("threadstore.Open: %v", err)
	}
	if err := store.CreateThreadSettings(context.Background(), threadstore.ThreadSettings{ThreadID: "th_old", EndpointID: "env_1", PermissionType: "approval_required"}); err != nil {
		_ = store.Close()
		t.Fatalf("CreateThread: %v", err)
	}
	if err := store.Close(); err != nil {
		t.Fatalf("store Close: %v", err)
	}
	if err := legacydb.AddForbiddenAgentShadowTable(dbPath); err != nil {
		t.Fatalf("add forbidden Agent shadow table: %v", err)
	}

	svc, err := New(context.Background(), Options{
		Logger:                 slog.New(slog.NewTextHandler(io.Discard, &slog.HandlerOptions{Level: slog.LevelError})),
		StateDir:               stateDir,
		StateRoot:              stateDir,
		ConfigPath:             testCodeappConfigPath(t, stateDir),
		PermissionPolicy:       testCodeappPermissionPolicy(t),
		ReDevPluginRuntimePath: runtimePath,
		AgentHomeDir:           stateDir,
		Shell:                  "/bin/sh",
		ResolveSessionMeta: func(string) (*session.Meta, bool) {
			return nil, false
		},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	defer func() { _ = svc.Close() }()
	waitForAIReadinessState(t, svc.aiReady, appserver.AIReadinessBlocked)
	if got := svc.AIReadiness().ReasonCode; got != "store_integrity_error" {
		t.Fatalf("AI readiness reason = %q, want typed integrity error", got)
	}

	raw, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer func() { _ = raw.Close() }()

	var shadowTableCount int
	if err := raw.QueryRow(`SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND name = 'conversation_turns'`).Scan(&shadowTableCount); err != nil {
		t.Fatalf("check forbidden Agent shadow table: %v", err)
	}
	if shadowTableCount != 1 {
		t.Fatalf("conversation_turns table count=%d, want drift left untouched", shadowTableCount)
	}
	var threadCount int
	if err := raw.QueryRow(`SELECT COUNT(1) FROM ai_thread_settings`).Scan(&threadCount); err != nil {
		t.Fatalf("count ai_thread_settings: %v", err)
	}
	if threadCount != 1 {
		t.Fatalf("ai_thread_settings row count=%d, want existing data preserved", threadCount)
	}
}

func TestNewPrunesStaleWorkbenchTerminalSessions(t *testing.T) {
	t.Parallel()

	stateDir := t.TempDir()
	layouts, err := workbenchlayout.Open(filepath.Join(stateDir, "apps", "workbench", "layout.sqlite"))
	if err != nil {
		t.Fatalf("workbenchlayout.Open: %v", err)
	}
	if _, err := layouts.Replace(context.Background(), workbenchlayout.PutLayoutRequest{
		BaseRevision: 0,
		Widgets: []workbenchlayout.WidgetLayout{
			{
				WidgetID:        "widget-terminal-1",
				WidgetType:      workbenchlayout.WidgetTypeTerminal,
				X:               120,
				Y:               80,
				Width:           760,
				Height:          560,
				ZIndex:          1,
				CreatedAtUnixMs: 1_700_000_000_000,
			},
		},
	}); err != nil {
		t.Fatalf("Replace: %v", err)
	}
	if _, err := layouts.AppendTerminalSession(context.Background(), "widget-terminal-1", "stale-session"); err != nil {
		t.Fatalf("AppendTerminalSession: %v", err)
	}
	if err := layouts.Close(); err != nil {
		t.Fatalf("layout Close: %v", err)
	}

	term := terminal.NewManager("/bin/sh", stateDir, t.TempDir(), nil)
	t.Cleanup(term.Cleanup)
	runtimePath := testReDevPluginRuntimePath(t, stateDir)

	svc, err := New(context.Background(), Options{
		Logger:                 slog.New(slog.NewTextHandler(io.Discard, &slog.HandlerOptions{Level: slog.LevelError})),
		StateDir:               stateDir,
		StateRoot:              stateDir,
		ConfigPath:             testCodeappConfigPath(t, stateDir),
		PermissionPolicy:       testCodeappPermissionPolicy(t),
		ReDevPluginRuntimePath: runtimePath,
		AgentHomeDir:           stateDir,
		Shell:                  "/bin/sh",
		Terminal:               term,
		ResolveSessionMeta: func(string) (*session.Meta, bool) {
			return nil, false
		},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	defer func() { _ = svc.Close() }()

	snapshot, err := svc.layouts.Snapshot(context.Background())
	if err != nil {
		t.Fatalf("Snapshot: %v", err)
	}
	if len(snapshot.WidgetStates) != 1 {
		t.Fatalf("widget state count=%d, want 1", len(snapshot.WidgetStates))
	}
	state := snapshot.WidgetStates[0]
	if state.WidgetID != "widget-terminal-1" || state.State.Kind != workbenchlayout.WidgetStateKindTerminal {
		t.Fatalf("widget state=%#v, want terminal widget state", state)
	}
	if len(state.State.SessionIDs) != 0 {
		t.Fatalf("session_ids=%#v, want stale sessions pruned", state.State.SessionIDs)
	}
}

func testCodeappConfigPath(t *testing.T, root string) string {
	t.Helper()
	path := filepath.Join(root, "config.json")
	if err := config.Save(path, &config.Config{PermissionPolicy: testCodeappPermissionPolicy(t)}); err != nil {
		t.Fatal(err)
	}
	return path
}

func testCodeappPermissionPolicy(t *testing.T) *config.PermissionPolicy {
	t.Helper()
	policy, err := config.ParsePermissionPolicyPreset("execute_read")
	if err != nil {
		t.Fatal(err)
	}
	return policy
}

func testReDevPluginRuntimePath(t *testing.T, root string) string {
	t.Helper()
	cleanup, err := redevpluginruntime.InstallAt(root)
	if err != nil {
		t.Fatalf("install ReDevPlugin runtime fixture: %v", err)
	}
	t.Cleanup(func() {
		if err := cleanup(); err != nil {
			t.Errorf("cleanup ReDevPlugin runtime fixture: %v", err)
		}
	})
	return filepath.Join(root, "redevplugin-runtime")
}
