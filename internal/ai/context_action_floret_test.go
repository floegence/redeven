package ai

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"testing"

	flruntime "github.com/floegence/floret/v7/runtime"
)

func TestContainerServiceContextAcceptsOnlyDescriptiveSnapshots(t *testing.T) {
	for _, item := range []ContextActionContextItem{
		{Kind: contextActionKindFilePath, Path: "/private/docker.sock"},
		{Kind: contextActionKindTerminal, WorkingDir: "/workspace", Selection: "sudo docker ps", SelectionChars: 14},
	} {
		action := &ContextActionEnvelope{
			SchemaVersion: ContextActionSchemaVersion, ActionID: contextActionAskFlowerID, Provider: contextActionFlowerProvider,
			Target: ContextActionTarget{TargetID: "current", Locality: contextActionLocalityAuto},
			Source: ContextActionSource{Surface: contextActionSurfaceContainers}, Context: []ContextActionContextItem{item},
			Presentation: ContextActionPresentation{Label: "Ask Flower", Priority: 100},
		}
		if _, err := normalizeAskFlowerContextActionEnvelope(action); !errors.Is(err, ErrInvalidContextAction) {
			t.Fatalf("accepted non-snapshot container context %s: %v", item.Kind, err)
		}
	}
}

func TestResolveFlowerCanonicalReferenceTargetAuthorityUsesOnlyServerState(t *testing.T) {
	t.Parallel()

	t.Run("local runtime uses endpoint identity", func(t *testing.T) {
		authority, err := resolveFlowerCanonicalReferenceTargetAuthority(
			"env_local",
			ToolTargetPolicy{Mode: ToolTargetModeLocalRuntime},
		)
		if err != nil {
			t.Fatal(err)
		}
		if authority.TargetID != "env_local" || authority.TargetLocality != contextActionLocalityCurrent || authority.SourceEnvPublicID != "env_local" {
			t.Fatalf("authority=%#v", authority)
		}
	})

	t.Run("explicit policy prefers default target", func(t *testing.T) {
		authority, err := resolveFlowerCanonicalReferenceTargetAuthority(
			"env_explicit",
			ToolTargetPolicy{
				Mode:             ToolTargetModeExplicitTarget,
				DefaultTargetID:  "target_policy",
				AllowedTargetIDs: []string{"target_policy"},
			},
		)
		if err != nil {
			t.Fatal(err)
		}
		if authority.TargetID != "target_policy" || authority.TargetLocality != contextActionLocalityRemote || authority.SourceEnvPublicID != "env_explicit" {
			t.Fatalf("authority=%#v", authority)
		}
	})

	for _, testCase := range []struct {
		name   string
		policy ToolTargetPolicy
	}{
		{name: "missing explicit target", policy: ToolTargetPolicy{Mode: ToolTargetModeExplicitTarget}},
		{name: "default target outside policy", policy: ToolTargetPolicy{Mode: ToolTargetModeExplicitTarget, DefaultTargetID: "target_denied", AllowedTargetIDs: []string{"target_allowed"}}},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			if _, err := resolveFlowerCanonicalReferenceTargetAuthority("env_invalid", testCase.policy); !errors.Is(err, ErrInvalidContextAction) {
				t.Fatalf("error=%v, want invalid context action", err)
			}
		})
	}
}

func TestAuthorizeFlowerContextActionTargetRejectsTargetAndHintForgedTogether(t *testing.T) {
	t.Parallel()

	authority := flowerCanonicalReferenceTargetAuthority{
		TargetID:          "target_authoritative",
		TargetLocality:    contextActionLocalityRemote,
		SourceEnvPublicID: "env_authoritative",
	}
	action := &ContextActionEnvelope{
		Target: ContextActionTarget{TargetID: "target_forged", Locality: contextActionLocalityAuto},
		ExecutionContext: &ContextActionExecutionHint{
			CurrentTargetID:   "target_forged",
			SourceEnvPublicID: "env_authoritative",
		},
	}
	if err := authorizeFlowerContextActionTarget(action, authority); !errors.Is(err, ErrInvalidContextAction) {
		t.Fatalf("error=%v, want invalid context action", err)
	}
}

func TestAuthorizeFlowerContextActionTargetAcceptsMatchingLocalRuntimeAlias(t *testing.T) {
	t.Parallel()

	authority := flowerCanonicalReferenceTargetAuthority{
		TargetID:          "env_authoritative",
		TargetLocality:    contextActionLocalityCurrent,
		SourceEnvPublicID: "env_authoritative",
	}
	action := &ContextActionEnvelope{
		Target: ContextActionTarget{TargetID: "local:local", Locality: contextActionLocalityAuto},
		ExecutionContext: &ContextActionExecutionHint{
			CurrentTargetID: "local:local",
		},
	}
	if err := authorizeFlowerContextActionTarget(action, authority); err != nil {
		t.Fatalf("authorizeFlowerContextActionTarget: %v", err)
	}
}

func TestFlowerContextActionRequiresCanonicalReferenceAuthorityOnlyForResources(t *testing.T) {
	t.Parallel()

	for _, testCase := range []struct {
		name string
		kind string
		want bool
	}{
		{name: "file", kind: contextActionKindFilePath, want: true},
		{name: "terminal", kind: contextActionKindTerminal},
		{name: "process", kind: contextActionKindProcess},
		{name: "text", kind: contextActionKindText},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			action := &ContextActionEnvelope{Context: []ContextActionContextItem{{Kind: testCase.kind}}}
			if got := flowerContextActionRequiresCanonicalReferenceAuthority(action); got != testCase.want {
				t.Fatalf("flowerContextActionRequiresCanonicalReferenceAuthority()=%t, want %t", got, testCase.want)
			}
		})
	}
	if flowerContextActionRequiresCanonicalReferenceAuthority(nil) {
		t.Fatal("nil action must not require canonical reference authority")
	}
}

func TestFloretContextProjectionKeepsEnvironmentRoutingMetadataWithoutResourceAuthority(t *testing.T) {
	t.Parallel()

	projection, err := floretContextProjectionForInput(RunInput{
		Text: "is this host reachable",
		ContextAction: &ContextActionEnvelope{
			SchemaVersion: ContextActionSchemaVersion,
			ActionID:      contextActionAskFlowerID,
			Provider:      contextActionFlowerProvider,
			Target: ContextActionTarget{
				TargetID: "ssh:orange",
				Locality: contextActionLocalityAuto,
			},
			Source: ContextActionSource{
				Surface:   contextActionSurfaceWelcomeEnv,
				SurfaceID: "saved:ssh:orange",
			},
			ExecutionContext: &ContextActionExecutionHint{
				CurrentTargetID:   "ssh:orange",
				SourceEnvPublicID: "env_orange",
				RuntimeHint:       contextActionRuntimeHintAuto,
				SessionSource:     contextActionSessionSSH,
			},
			Context: []ContextActionContextItem{{
				Kind:    contextActionKindText,
				Title:   "orange",
				Detail:  "SSH host · Unchecked",
				Content: "Environment: orange\nKind: ssh_environment",
			}},
			Presentation: ContextActionPresentation{Label: "Ask Flower", Priority: 100},
		},
	}, nil, nil)
	if err != nil {
		t.Fatalf("floretContextProjectionForInput: %v", err)
	}
	if len(projection.Context) != 1 || len(projection.References) != 1 {
		t.Fatalf("projection=%#v, want one item and one reference", projection)
	}
	metadata := contextSnapshotMetadata(t, projection.Context[0])
	for key, want := range map[string]string{
		"source_surface":       contextActionSurfaceWelcomeEnv,
		"source_surface_id":    "saved:ssh:orange",
		"target_id":            "ssh:orange",
		"target_locality":      contextActionLocalityAuto,
		"selected_target_id":   "ssh:orange",
		"source_env_public_id": "env_orange",
		"runtime_hint":         contextActionRuntimeHintAuto,
		"session_source":       contextActionSessionSSH,
	} {
		if got := metadata[key]; got != want {
			t.Fatalf("metadata[%q]=%q, want %q in %#v", key, got, want, metadata)
		}
	}
	if projection.References[0].ResourceRef != "" {
		t.Fatalf("reference=%#v, environment text must not carry resource authority", projection.References[0])
	}
}

func TestFloretContextProjectionKeepsFileReferencesBoundToServerAuthority(t *testing.T) {
	t.Parallel()

	authority := flowerCanonicalReferenceTargetAuthority{
		TargetID:          "env_authoritative",
		TargetLocality:    contextActionLocalityCurrent,
		SourceEnvPublicID: "env_authoritative",
	}
	newFileAction := func(targetID string) *ContextActionEnvelope {
		return &ContextActionEnvelope{
			SchemaVersion: ContextActionSchemaVersion,
			ActionID:      contextActionAskFlowerID,
			Provider:      contextActionFlowerProvider,
			Target:        ContextActionTarget{TargetID: targetID, Locality: contextActionLocalityAuto},
			Source:        ContextActionSource{Surface: contextActionSurfaceFile},
			ExecutionContext: &ContextActionExecutionHint{
				CurrentTargetID: targetID,
			},
			Context:      []ContextActionContextItem{{Kind: contextActionKindFilePath, Path: "/workspace/main.go"}},
			Presentation: ContextActionPresentation{Label: "Ask Flower", Priority: 100},
		}
	}

	if _, err := floretContextProjectionForInput(RunInput{ContextAction: newFileAction("target_forged")}, &authority, nil); !errors.Is(err, ErrInvalidContextAction) {
		t.Fatalf("forged file target error=%v, want invalid context action", err)
	}

	projection, err := floretContextProjectionForInput(RunInput{ContextAction: newFileAction("local:local")}, &authority, nil)
	if err != nil {
		t.Fatalf("local alias projection: %v", err)
	}
	if len(projection.References) != 1 || projection.References[0].ResourceRef == "" {
		t.Fatalf("projection=%#v, want one authorized resource reference", projection)
	}
	locator, err := decodeFlowerCanonicalReferenceLocator(projection.References[0].ResourceRef)
	if err != nil {
		t.Fatalf("decode resource locator: %v", err)
	}
	if !flowerCanonicalReferenceLocatorMatchesAuthority(locator, authority) {
		t.Fatalf("locator=%#v, want authority %#v", locator, authority)
	}
}

func TestFloretContextProjectionRejectsClientSuppliedResourceAuthority(t *testing.T) {
	t.Parallel()
	input := RunInput{ContextAction: &ContextActionEnvelope{
		SchemaVersion: ContextActionSchemaVersion, ActionID: contextActionAskFlowerID, Provider: contextActionFlowerProvider,
		Target:           ContextActionTarget{TargetID: "env_demo", Locality: contextActionLocalityCurrent},
		Source:           ContextActionSource{Surface: contextActionSurfaceFile},
		ExecutionContext: &ContextActionExecutionHint{CurrentTargetID: "env_demo", SourceEnvPublicID: "env_demo"},
		Context:          []ContextActionContextItem{{Kind: contextActionKindFilePath, Path: "/workspace/changsha.jpg"}},
		Presentation:     ContextActionPresentation{Label: "Ask Flower", Priority: 100},
	}}
	if projection, err := floretContextProjectionForInput(input, nil, nil); !errors.Is(err, ErrInvalidContextAction) || len(projection.References) != 0 {
		t.Fatalf("projection=%#v error=%v, want rejection without server authority", projection, err)
	}
}

func TestFloretDurableContextFormatsProcessSnapshot(t *testing.T) {
	t.Parallel()

	projection, err := floretContextProjectionForInput(RunInput{
		Text: "what is this process",
		ContextAction: &ContextActionEnvelope{
			SchemaVersion: ContextActionSchemaVersion,
			ActionID:      "assistant.ask.flower",
			Provider:      "flower",
			Target:        ContextActionTarget{TargetID: "current", Locality: "auto"},
			Source:        ContextActionSource{Surface: "monitoring", SurfaceID: "runtime-monitor"},
			Context: []ContextActionContextItem{{
				Kind:         "process_snapshot",
				PID:          12264,
				Name:         "Remote Agent (Service)",
				Username:     "example-user",
				CPUPercent:   0.24,
				MemoryBytes:  575668224,
				Platform:     "darwin",
				CapturedAtMs: 1783677600000,
			}},
			Presentation: ContextActionPresentation{Label: "Ask Flower", Priority: 100},
		},
	}, nil, nil)
	if err != nil {
		t.Fatalf("floretContextProjectionForInput: %v", err)
	}
	if len(projection.Context) != 1 {
		t.Fatalf("items=%#v, want one process context item", projection.Context)
	}
	item := projection.Context[0]
	if item.Kind != "process_snapshot" || item.Text == "" {
		t.Fatalf("process item=%#v, want metadata-only process snapshot", item)
	}
	for key, want := range map[string]string{
		"pid":            "12264",
		"name":           "Remote Agent (Service)",
		"username":       "example-user",
		"cpu_percent":    "0.24",
		"memory_bytes":   "575668224",
		"platform":       "darwin",
		"captured_at":    "2026-07-10T10:00:00Z",
		"source_surface": "monitoring",
	} {
		if got := contextSnapshotMetadata(t, item)[key]; got != want {
			t.Fatalf("metadata[%q]=%q, want %q in %#v", key, got, want, contextSnapshotMetadata(t, item))
		}
	}
	if err := item.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestFloretDurableContextKeepsFileContextOnly(t *testing.T) {
	t.Parallel()
	authority, err := resolveFlowerCanonicalReferenceTargetAuthority("env_demo", ToolTargetPolicy{})
	if err != nil {
		t.Fatal(err)
	}

	projection, err := floretContextProjectionForInput(RunInput{
		Text:        "review this",
		Attachments: []RunAttachmentIn{{AttachmentID: "upl_aaaaaaaaaaaaaaaaaaaaaaaa"}},
		ContextAction: &ContextActionEnvelope{
			SchemaVersion:       ContextActionSchemaVersion,
			ActionID:            "assistant.ask.flower",
			Provider:            "flower",
			Target:              ContextActionTarget{TargetID: "current", Locality: "auto"},
			Source:              ContextActionSource{Surface: "file_preview"},
			ExecutionContext:    &ContextActionExecutionHint{CurrentTargetID: "env_demo", SourceEnvPublicID: "env_demo"},
			Context:             []ContextActionContextItem{{Kind: "file_path", Path: "/workspace/secret.txt", RootLabel: "Workspace"}},
			Presentation:        ContextActionPresentation{Label: "Ask Flower", Priority: 100},
			SuggestedWorkingDir: "/workspace",
		},
	}, &authority, nil)
	if err != nil {
		t.Fatalf("floretContextProjectionForInput: %v", err)
	}
	if len(projection.Context) != 1 {
		t.Fatalf("items=%#v, want file path context only", projection.Context)
	}
	for _, item := range projection.Context {
		if item.Title != "User-selected file" || !strings.Contains(item.Text, "explicitly selected") || !strings.Contains(item.Text, "secret.txt") {
			t.Fatalf("file item=%#v, want explicit selected-file instruction", item)
		}
		if contextSnapshotMetadata(t, item)["label"] != "secret.txt" || contextSnapshotMetadata(t, item)["path"] != "" || contextSnapshotMetadata(t, item)["suggested_working_dir_abs"] != "" {
			t.Fatalf("file metadata=%#v, want safe label without path", contextSnapshotMetadata(t, item))
		}
		if strings.Contains(contextSnapshotMetadata(t, item)["name"], "upl_secret") || strings.Contains(contextSnapshotMetadata(t, item)["path"], "package main") {
			t.Fatalf("metadata leaked forbidden content: %#v", contextSnapshotMetadata(t, item))
		}
	}
}

func TestFloretDurableContextTruncatesLargeTerminalSelection(t *testing.T) {
	t.Parallel()

	projection, err := floretContextProjectionForInput(RunInput{
		ContextAction: &ContextActionEnvelope{
			SchemaVersion: ContextActionSchemaVersion,
			ActionID:      "assistant.ask.flower",
			Provider:      "flower",
			Target:        ContextActionTarget{TargetID: "current", Locality: "auto"},
			Source:        ContextActionSource{Surface: "terminal"},
			Context:       []ContextActionContextItem{{Kind: "terminal_selection", WorkingDir: "/workspace", SelectionChars: floretTerminalSelectionInlineChars + 1}},
			Presentation:  ContextActionPresentation{Label: "Ask Flower", Priority: 100},
		},
	}, nil, nil)
	if err != nil {
		t.Fatalf("floretContextProjectionForInput: %v", err)
	}
	if len(projection.Context) != 1 {
		t.Fatalf("items=%#v, want one terminal item", projection.Context)
	}
	item := projection.Context[0]
	if !projection.References[0].Truncated || item.Text == "" || contextSnapshotMetadata(t, item)["selection_truncated"] != "true" || contextSnapshotMetadata(t, item)["selection_chars"] == "" {
		t.Fatalf("terminal item=%#v, want metadata-only truncated selection", item)
	}
}

func TestFloretContextProjectionOmitsUnverifiedTerminalWorkingDirectory(t *testing.T) {
	t.Parallel()

	projection, err := floretContextProjectionForInput(RunInput{
		ContextAction: &ContextActionEnvelope{
			SchemaVersion: ContextActionSchemaVersion,
			ActionID:      "assistant.ask.flower",
			Provider:      "flower",
			Target:        ContextActionTarget{TargetID: "current", Locality: "auto"},
			Source:        ContextActionSource{Surface: "terminal"},
			Context:       []ContextActionContextItem{{Kind: "terminal_selection", SelectionChars: 0}},
			Presentation:  ContextActionPresentation{Label: "Ask Flower", Priority: 100},
		},
	}, nil, nil)
	if err != nil {
		t.Fatalf("floretContextProjectionForInput: %v", err)
	}
	if len(projection.References) != 0 || len(projection.Context) != 1 {
		t.Fatalf("projection=%#v, want no empty reference and one context snapshot item", projection)
	}
	item := projection.Context[0]
	if contextSnapshotMetadata(t, item)["working_dir"] != "" || contextSnapshotMetadata(t, item)["suggested_working_dir_abs"] != "" {
		t.Fatalf("terminal context snapshot item=%#v, want no unverified working-directory context", item)
	}
}

func TestFloretContextProjectionBuildsCanonicalReferencesAndDurableContextTogether(t *testing.T) {
	t.Parallel()

	newAction := func(surface string, item ContextActionContextItem) *ContextActionEnvelope {
		return &ContextActionEnvelope{
			SchemaVersion: ContextActionSchemaVersion,
			ActionID:      "assistant.ask.flower",
			Provider:      "flower",
			Target:        ContextActionTarget{TargetID: "current", Locality: "auto"},
			Source:        ContextActionSource{Surface: surface},
			ExecutionContext: &ContextActionExecutionHint{
				CurrentTargetID:   "env_demo",
				SourceEnvPublicID: "env_demo",
				RuntimeHint:       "auto",
				SessionSource:     "provider_environment",
			},
			Context:      []ContextActionContextItem{item},
			Presentation: ContextActionPresentation{Label: "Ask Flower", Priority: 100},
		}
	}
	tests := []struct {
		name        string
		surface     string
		item        ContextActionContextItem
		wantKind    flruntime.MessageReferenceKind
		wantText    string
		wantLocator bool
	}{
		{name: "container engine", surface: "container_services", item: ContextActionContextItem{Kind: "text_snapshot", Title: "Docker Engine", Content: `{"environment":{"id":"env-26","name":"udesk26"},"diagnostic":{"phase":"health","code":"permission_denied"}}`}, wantKind: flruntime.MessageReferenceText, wantText: "permission_denied"},
		{name: "text", surface: "git_browser", item: ContextActionContextItem{Kind: "text_snapshot", Title: "Quoted text", Content: "selected lines"}, wantKind: flruntime.MessageReferenceText, wantText: "selected lines"},
		{name: "file", surface: "file_browser", item: ContextActionContextItem{Kind: "file_path", Path: "/workspace/src/main.ts"}, wantKind: flruntime.MessageReferenceFile, wantLocator: true},
		{name: "image", surface: "file_browser", item: ContextActionContextItem{Kind: "file_path", Path: "/workspace/changsha.jpg"}, wantKind: flruntime.MessageReferenceFile, wantLocator: true},
		{name: "directory", surface: "file_browser", item: ContextActionContextItem{Kind: "file_path", Path: "/workspace/src", IsDirectory: true}, wantKind: flruntime.MessageReferenceDirectory, wantLocator: true},
		{name: "composer page", surface: "flower_composer", item: ContextActionContextItem{Kind: "text_snapshot", Title: "Monitor", Content: "Page: Monitor"}, wantKind: flruntime.MessageReferenceText, wantText: "Page: Monitor"},
		{name: "composer file", surface: "flower_composer", item: ContextActionContextItem{Kind: "file_path", Path: "/workspace/src/main.ts"}, wantKind: flruntime.MessageReferenceFile, wantLocator: true},
		{name: "composer directory", surface: "flower_composer", item: ContextActionContextItem{Kind: "file_path", Path: "/workspace/src", IsDirectory: true}, wantKind: flruntime.MessageReferenceDirectory, wantLocator: true},
		{name: "terminal", surface: "terminal", item: ContextActionContextItem{Kind: "terminal_selection", WorkingDir: "/workspace", Selection: "pnpm test\nPASS", SelectionChars: 14}, wantKind: flruntime.MessageReferenceTerminal, wantText: "pnpm test\nPASS"},
		{name: "process", surface: "monitoring", item: ContextActionContextItem{Kind: "process_snapshot", PID: 4242, Name: "vite", Username: "dev", Platform: "darwin", CapturedAtMs: 1783677600000}, wantKind: flruntime.MessageReferenceProcess, wantText: "vite"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var authority *flowerCanonicalReferenceTargetAuthority
			if test.wantLocator {
				resolved, err := resolveFlowerCanonicalReferenceTargetAuthority("env_demo", ToolTargetPolicy{})
				if err != nil {
					t.Fatal(err)
				}
				authority = &resolved
			}
			projection, err := floretContextProjectionForInput(RunInput{
				Text:          "review this reference",
				ContextAction: newAction(test.surface, test.item),
			}, authority, nil)
			if err != nil {
				t.Fatalf("floretContextProjectionForInput: %v", err)
			}
			if len(projection.References) != 1 || len(projection.Context) != 1 {
				t.Fatalf("projection=%#v, want one durable reference and one context snapshot item", projection)
			}
			ref := projection.References[0]
			if ref.Kind != test.wantKind || ref.ReferenceID != "context:"+strconv.Itoa(0) || strings.TrimSpace(ref.Label) == "" {
				t.Fatalf("reference=%#v, want canonical %q reference", ref, test.wantKind)
			}
			if projection.Context[0].Kind != strings.TrimSpace(projection.Context[0].Kind) {
				t.Fatalf("context snapshot=%#v, want normalized kind", projection.Context[0])
			}
			if test.wantText != "" && !strings.Contains(ref.Text, test.wantText) {
				t.Fatalf("reference=%#v, want display text containing %q", ref, test.wantText)
			}
			if test.wantLocator && ref.ResourceRef == "" {
				t.Fatalf("reference=%#v, want self-contained host locator", ref)
			}
			if test.wantLocator {
				locator, err := decodeFlowerCanonicalReferenceLocator(ref.ResourceRef)
				if err != nil || !flowerCanonicalReferenceLocatorMatchesAuthority(locator, *authority) || locator.Path != test.item.Path || locator.Directory != test.item.IsDirectory {
					t.Fatalf("locator=%#v error=%v, want server-bound resource", locator, err)
				}
			}
		})
	}
}

func TestFloretContextProjectionRequiresEndpointBoundTargetIdentity(t *testing.T) {
	t.Parallel()

	authority := flowerCanonicalReferenceTargetAuthority{
		TargetID: "env_demo", TargetLocality: contextActionLocalityCurrent, SourceEnvPublicID: "env_demo",
	}
	base := ContextActionEnvelope{
		SchemaVersion: ContextActionSchemaVersion, ActionID: contextActionAskFlowerID, Provider: contextActionFlowerProvider,
		Target:           ContextActionTarget{TargetID: "current", Locality: contextActionLocalityAuto},
		Source:           ContextActionSource{Surface: contextActionSurfaceFile},
		ExecutionContext: &ContextActionExecutionHint{CurrentTargetID: "env_demo", SourceEnvPublicID: "env_demo"},
		Context:          []ContextActionContextItem{{Kind: contextActionKindFilePath, Path: "/workspace/main.go"}},
		Presentation:     ContextActionPresentation{Label: "Ask Flower", Priority: 100},
	}
	for _, test := range []struct {
		name       string
		mutate     func(*ContextActionEnvelope)
		wantReject bool
	}{
		{name: "matching hints", mutate: func(*ContextActionEnvelope) {}},
		{name: "no hints", mutate: func(action *ContextActionEnvelope) { action.ExecutionContext = nil }},
		{name: "no source hint", mutate: func(action *ContextActionEnvelope) { action.ExecutionContext.SourceEnvPublicID = "" }},
		{name: "forged source", mutate: func(action *ContextActionEnvelope) { action.ExecutionContext.SourceEnvPublicID = "env_cloud" }, wantReject: true},
		{name: "forged current target", mutate: func(action *ContextActionEnvelope) { action.ExecutionContext.CurrentTargetID = "runtime-other" }, wantReject: true},
		{name: "forged target and hint", mutate: func(action *ContextActionEnvelope) {
			action.Target.TargetID = "runtime-other"
			action.ExecutionContext.CurrentTargetID = "runtime-other"
		}, wantReject: true},
		{name: "incompatible locality", mutate: func(action *ContextActionEnvelope) { action.Target.Locality = contextActionLocalityRemote }, wantReject: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			action := base
			hint := *base.ExecutionContext
			action.ExecutionContext = &hint
			test.mutate(&action)
			projection, err := floretContextProjectionForInput(RunInput{ContextAction: &action}, &authority, nil)
			if test.wantReject {
				if !errors.Is(err, ErrInvalidContextAction) || len(projection.References) != 0 {
					t.Fatalf("projection=%#v error=%v, want rejected resource", projection, err)
				}
				return
			}
			if err != nil || len(projection.References) != 1 {
				t.Fatalf("projection=%#v error=%v, want authorized resource", projection, err)
			}
			locator, err := decodeFlowerCanonicalReferenceLocator(projection.References[0].ResourceRef)
			if err != nil || !flowerCanonicalReferenceLocatorMatchesAuthority(locator, authority) {
				t.Fatalf("locator=%#v error=%v, want server authority", locator, err)
			}
		})
	}
}

func TestFloretTurnInputAdmitsReferencesWithoutPersistingContextAction(t *testing.T) {
	t.Parallel()

	r := newRun(runOptions{})
	input := RunInput{
		ContextAction: &ContextActionEnvelope{
			SchemaVersion: ContextActionSchemaVersion,
			ActionID:      "assistant.ask.flower",
			Provider:      "flower",
			Target:        ContextActionTarget{TargetID: "current", Locality: "auto"},
			Source:        ContextActionSource{Surface: "terminal"},
			Context:       []ContextActionContextItem{{Kind: "terminal_selection", WorkingDir: "/workspace", Selection: "go test ./...", SelectionChars: 13}},
			Presentation:  ContextActionPresentation{Label: "Ask Flower", Priority: 100},
		},
	}
	projection, err := floretContextProjectionForInput(input, nil, nil)
	if err != nil {
		t.Fatalf("floretContextProjectionForInput: %v", err)
	}
	turnInput, err := r.floretTurnInput(context.Background(), input, projection.References)
	if err != nil {
		t.Fatalf("floretTurnInput: %v", err)
	}
	if len(turnInput.References) != 1 || turnInput.References[0].Kind != flruntime.MessageReferenceTerminal {
		t.Fatalf("turn input references=%#v, want canonical terminal reference", turnInput.References)
	}
	encoded, err := json.Marshal(turnInput)
	if err != nil {
		t.Fatalf("json.Marshal(turnInput): %v", err)
	}
	if strings.Contains(string(encoded), "context_action") || strings.Contains(string(encoded), "assistant.ask.flower") {
		t.Fatalf("canonical turn input retained host ContextAction envelope: %s", encoded)
	}
}

func contextSnapshotMetadata(t *testing.T, item flruntime.MessageContextItem) map[string]string {
	t.Helper()
	_, raw, found := strings.Cut(item.Text, "\n")
	if !found {
		t.Fatalf("snapshot metadata missing: %#v", item)
	}
	var metadata map[string]string
	if err := json.Unmarshal([]byte(raw), &metadata); err != nil {
		t.Fatal(err)
	}
	return metadata
}

func TestComposerPageContextWireShape(t *testing.T) {
	page := ContextActionContextItem{Kind: "text_snapshot", Title: "Monitor", Content: "Page: Monitor"}
	if !contextActionSurfaceAllowsKind("flower_composer", page.Kind) || !contextActionItemPayloadAllowed(page) {
		t.Fatal("composer page snapshot must be accepted")
	}
	for _, field := range []string{"detail", "path", "root_label", "unknown"} {
		forged := page
		forged.wireFields = map[string]json.RawMessage{"kind": json.RawMessage(`"text_snapshot"`), "title": json.RawMessage(`"Monitor"`), "content": json.RawMessage(`"Page: Monitor"`), field: json.RawMessage(`"forged"`)}
		if contextActionComposerItemWireShapeAllowed(forged) {
			t.Fatalf("accepted forged field %s", field)
		}
	}
}

func TestComposerPageAndFileAdmissionRetainsResourceAuthority(t *testing.T) {
	const prefix = `{"schema_version":2,"action_id":"assistant.ask.flower","provider":"flower","target":{"target_id":"current","locality":"auto"},"source":{"surface":"flower_composer"},"presentation":{"label":"Flower","priority":100},"context":[`
	const page = `{"kind":"text_snapshot","title":"Monitor","content":"Frozen page facts"}`
	const file = `{"kind":"file_path","path":"/workspace/main.ts","is_directory":false}`
	for _, test := range []struct {
		name, items string
		wantError   bool
	}{
		{"page", page, false},
		{"page and file", page + "," + file, false},
		{"extra detail", `{"kind":"text_snapshot","title":"Monitor","content":"facts","detail":""}`, true},
		{"extra path", `{"kind":"text_snapshot","title":"Monitor","content":"facts","path":"/forged"}`, true},
		{"missing title", `{"kind":"text_snapshot","content":"facts"}`, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			var action ContextActionEnvelope
			if err := json.Unmarshal([]byte(prefix+test.items+`]}`), &action); err != nil {
				t.Fatal(err)
			}
			_, err := normalizeAskFlowerContextActionEnvelope(&action)
			if test.wantError {
				if !errors.Is(err, ErrInvalidContextAction) {
					t.Fatalf("accepted malformed composer context: %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			input := RunInput{Text: "Explain", ContextAction: &action}
			if test.name == "page" {
				projection, err := floretContextProjectionForInput(input, nil, nil)
				if err != nil || len(projection.References) != 1 || projection.References[0].Text != "Frozen page facts" {
					t.Fatalf("page projection: %#v, %v", projection, err)
				}
				return
			}
			if _, err := floretContextProjectionForInput(input, nil, nil); !errors.Is(err, ErrInvalidContextAction) {
				t.Fatalf("mixed references bypassed resource authority: %v", err)
			}
			authority, err := resolveFlowerCanonicalReferenceTargetAuthority("env_demo", ToolTargetPolicy{})
			if err != nil {
				t.Fatal(err)
			}
			projection, err := floretContextProjectionForInput(input, &authority, nil)
			if err != nil || len(projection.References) != 2 {
				t.Fatalf("mixed projection: %#v, %v", projection, err)
			}
			if projection.References[0].Text != "Frozen page facts" || projection.References[1].Kind != flruntime.MessageReferenceFile {
				t.Fatalf("reference order changed: %#v", projection.References)
			}
		})
	}
}

func TestTextSnapshotReferencePreservesSelectionWhitespace(t *testing.T) {
	for _, text := range []string{"  const value = 1;\n\treturn value;\n", strings.Repeat(" 界", flruntime.MaxMessageReferenceTextRunes)} {
		ref := floretTextSnapshotReference(ContextActionContextItem{Kind: contextActionKindText, Title: "Selected code", Content: text}, 0)
		runes := []rune(text)
		want := string(runes[:min(len(runes), flruntime.MaxMessageReferenceTextRunes)])
		if ref.Text != want || ref.Truncated != (len(runes) > flruntime.MaxMessageReferenceTextRunes) {
			t.Fatalf("selection changed: got %q truncated=%v", ref.Text, ref.Truncated)
		}
	}
}

func TestPreviewContextAdmitsSelectedTextThroughWireValidation(t *testing.T) {
	for _, surface := range []string{contextActionSurfacePreview, contextActionSurfaceEditor} {
		t.Run(surface, func(t *testing.T) {
			selection := "  selected 中文\n\tsecond line\n"
			action := ContextActionEnvelope{
				SchemaVersion: ContextActionSchemaVersion, ActionID: contextActionAskFlowerID, Provider: contextActionFlowerProvider,
				Target: ContextActionTarget{TargetID: "current", Locality: contextActionLocalityAuto},
				Source: ContextActionSource{Surface: surface}, Presentation: ContextActionPresentation{Label: "Ask Flower", Priority: 100},
				Context: []ContextActionContextItem{
					{Kind: contextActionKindFilePath, Path: "/workspace/code.ts"},
					{Kind: contextActionKindText, Title: "code.ts", Detail: "/workspace/code.ts", Content: selection},
				},
			}
			raw, err := json.Marshal(action)
			if err != nil {
				t.Fatal(err)
			}
			var decoded ContextActionEnvelope
			if err := json.Unmarshal(raw, &decoded); err != nil {
				t.Fatal(err)
			}
			normalized, err := normalizeAskFlowerContextActionEnvelope(&decoded)
			if err != nil {
				t.Fatal(err)
			}
			if got := floretTextSnapshotReference(normalized.Context[1], 1); got.Text != selection || got.Truncated {
				t.Fatalf("selection changed: %#v", got)
			}
			decoded.Source.Surface = contextActionSurfaceFile
			if _, err := normalizeAskFlowerContextActionEnvelope(&decoded); !errors.Is(err, ErrInvalidContextAction) {
				t.Fatalf("file browser unexpectedly accepts selection: %v", err)
			}
		})
	}
}
