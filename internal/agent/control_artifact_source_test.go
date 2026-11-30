package agent

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
	"github.com/floegence/redeven/internal/config"
)

const controlArtifactFixture = `{"correlation":{"tags":[],"v":5},"path":{"candidates":[{"carrier":"websocket","id":"issuer-ws","tls":{"mode":"ca"},"url":"wss://issuer.example/flowersec/v5/direct","wire_profile":"flowersec-direct/5"}],"kind":"direct","listener_audience":"issuer-audience","rendezvous_group_id":"issuer-group","routing_token":"QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI"},"profile":"flowersec/5","scoped":[],"session":{"allowed_suites":[1,2],"channel_id":"issuer-shared","contract_hash_b64u":"xp-mfuQwg2CBB0q3Sg4qbB_dSJTPETdhU7V1TdSNf7s","default_suite":1,"e2ee_psk_b64u":"QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI","establish_timeout_seconds":30,"idle_timeout_seconds":60,"init_expire_at_unix_s":2000000000,"max_inbound_streams":32,"rekey_completion_timeout_seconds":30,"rekey_prepare_timeout_seconds":10,"selected_features":0},"v":5}`

func TestCloudRecoveryPhasesOnlyTheFirstRetry(t *testing.T) {
	source := &controlArtifactSource{}
	cause := errors.New("pending approval")
	before := time.Now()
	first := source.retryRecovery(cause, 30*time.Second)
	firstAt := time.UnixMilli(first.RetryDisposition().RetryAtUnixMilliseconds)
	if !errors.Is(first, cause) || !firstAt.After(before.Add(-time.Millisecond)) || firstAt.After(time.Now().Add(30*time.Second)) {
		t.Fatal("first recovery retry did not keep a bounded phase")
	}
	before = time.Now()
	second := source.retryRecovery(cause, 30*time.Second)
	secondAt := time.UnixMilli(second.RetryDisposition().RetryAtUnixMilliseconds)
	if secondAt.Before(before.Add(30*time.Second-time.Millisecond)) || secondAt.After(time.Now().Add(30*time.Second)) {
		t.Fatal("later recovery retry did not preserve the server interval")
	}
}

func TestControlArtifactSourceUsesPublishedFlowersecLeaseAndPersistsSpend(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	digest := sha256.Sum256([]byte(controlArtifactFixture))
	cfg := &config.Config{
		BindingGeneration: 7,
		ControlArtifactPool: &config.ControlArtifactPool{
			SchemaVersion:         config.ControlArtifactPoolSchemaVersion,
			LogicalBindingID:      "provider-binding-1",
			TargetWaterline:       config.ControlArtifactTargetWaterline,
			RefreshHorizonSeconds: config.ControlArtifactRefreshHorizonS,
			BindingGeneration:     7,
			RecoveryState:         config.ControlArtifactRecoveryReady,
			Entries: []config.ControlArtifactEntry{{
				Sequence:       1,
				ArtifactJSON:   []byte(controlArtifactFixture),
				ArtifactDigest: base64.RawURLEncoding.EncodeToString(digest[:]),
				ChannelID:      "control-channel-1",
				ExpiresAtUnixS: time.Now().Add(5 * time.Minute).Unix(),
			}},
		},
	}
	cfg.CloudOrigin = "https://redeven.test"
	cfg.AccessPointOrigin = "https://dev.redeven.test"
	cfg.EnvironmentID = "env"
	cfg.LocalEnvironmentPublicID = "local"
	attachTestCloudAssociation(cfg)
	if err := config.Save(path, cfg); err != nil {
		t.Fatalf("Save() error = %v", err)
	}
	// Exercise the real save/restart boundary before the published SDK parses
	// the reserve; JSON indentation must not invalidate the opaque artifact.
	reloaded, loadErr := config.Load(path)
	if loadErr != nil {
		t.Fatal(loadErr)
	}
	a := &Agent{cfg: reloaded, configPath: path}
	savedAI := &config.AIConfig{Providers: []config.AIProvider{{
		ID: "openai", Type: "openai", AuthMethod: config.AIAuthChatGPT, AccountID: "saved-account",
		ModelSelection: &config.AIModelSelection{SelectedModels: []string{"gpt-6.1-sol"}},
	}}}
	if _, err := config.Update(path, func(current *config.Config) error {
		current.AI = savedAI
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	source := &controlArtifactSource{agent: a}
	var _ flowersec.ArtifactSource = source
	if _, sourceErr := source.Acquire(context.Background()); sourceErr != nil {
		t.Fatalf("Acquire() error = %v", sourceErr)
	}
	if err := a.commitControlArtifactPoolSpend(context.Background(), 7, 1, base64.RawURLEncoding.EncodeToString(digest[:]), []byte(controlArtifactFixture), cfg.ControlArtifactPool.Entries[0].ExpiresAtUnixS); err != nil {
		t.Fatalf("commitControlArtifactSpend() error = %v", err)
	}
	restarted, err := config.Load(path)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if restarted.ControlArtifactPool == nil || len(restarted.ControlArtifactPool.Entries) != 1 ||
		!restarted.ControlArtifactPool.Entries[0].Spent || len(restarted.ControlArtifactPool.Entries[0].ArtifactJSON) != 0 {
		t.Fatalf("control artifact spend was not persisted: %#v", restarted.ControlArtifactPool)
	}
	if !reflect.DeepEqual(restarted.AI, savedAI) {
		t.Fatal("control artifact spend overwrote the saved ChatGPT binding")
	}
	if _, _, err := a.acquireControlArtifactEntry(); err != errControlArtifactPoolEmpty {
		t.Fatalf("spent reserve was reused: %v", err)
	}
}

func TestControlArtifactSpendRejectsStaleBinding(t *testing.T) {
	a := &Agent{cfg: &config.Config{
		BindingGeneration: 8,
	}, configPath: filepath.Join(t.TempDir(), "config.json")}
	if err := a.commitControlArtifactPoolSpend(context.Background(), 7, 1, "digest", []byte(controlArtifactFixture), time.Now().Add(time.Minute).Unix()); err == nil {
		t.Fatal("commitControlArtifactSpend() error = nil, want stale binding rejection")
	}
}

func TestArtifactSpendLedgerUsesOneCredentialAcrossDataAndControl(t *testing.T) {
	artifact, err := flowersec.ParseArtifact([]byte(controlArtifactFixture))
	if err != nil {
		t.Fatal(err)
	}
	raw := []byte(strings.Replace(controlArtifactFixture, `"tags":[]`, `"tags":[{"key":"delivery","value":"control"}]`, 1))
	digest := sha256.Sum256(raw)
	expiresAt := time.Now().Add(5 * time.Minute).Unix()
	first := &Agent{stateDir: t.TempDir()}
	if err := first.commitArtifactSpend(artifact, expiresAt); err != nil {
		t.Fatal(err)
	}
	if err := first.commitSpendLedger(base64.RawURLEncoding.EncodeToString(digest[:]), raw, expiresAt); err == nil {
		t.Fatal("control wrapper reused a data-plane credential")
	}

	second := &Agent{stateDir: t.TempDir()}
	if err := second.commitSpendLedger(base64.RawURLEncoding.EncodeToString(digest[:]), raw, expiresAt); err != nil {
		t.Fatal(err)
	}
	if err := second.commitArtifactSpend(artifact, expiresAt); err == nil {
		t.Fatal("data wrapper reused a control-plane credential")
	}
}

func TestArtifactSpendCallbacksBurnAfterContextCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	artifact := []byte(controlArtifactFixture)
	digest := sha256.Sum256(artifact)
	expiresAt := time.Now().Add(5 * time.Minute).Unix()

	t.Run("data", func(t *testing.T) {
		a := &Agent{stateDir: t.TempDir()}
		parsed, err := flowersec.ParseArtifact(artifact)
		if err != nil {
			t.Fatal(err)
		}
		if err := a.commitArtifactSpend(parsed, expiresAt); err != nil {
			t.Fatal(err)
		}
		if err := a.commitArtifactSpend(parsed, expiresAt); err == nil {
			t.Fatal("canceled callback did not leave a durable data spend tombstone")
		}
	})

	t.Run("control", func(t *testing.T) {
		root := t.TempDir()
		path := filepath.Join(root, "config.json")
		encodedDigest := base64.RawURLEncoding.EncodeToString(digest[:])
		cfg := poolTestConfig(path, []config.ControlArtifactEntry{{
			Sequence:       1,
			ArtifactJSON:   artifact,
			ArtifactDigest: encodedDigest,
			ChannelID:      "canceled-control-channel",
			ExpiresAtUnixS: expiresAt,
		}})
		if err := config.Save(path, cfg); err != nil {
			t.Fatal(err)
		}
		a := &Agent{cfg: cfg, configPath: path, stateDir: root}
		if err := a.commitControlArtifactPoolSpend(ctx, cfg.BindingGeneration, 1, encodedDigest, artifact, expiresAt); err != nil {
			t.Fatalf("commitControlArtifactPoolSpend() error = %v", err)
		}
		persisted, err := config.Load(path)
		if err != nil {
			t.Fatal(err)
		}
		if persisted.ControlArtifactPool == nil || len(persisted.ControlArtifactPool.Entries) != 1 ||
			!persisted.ControlArtifactPool.Entries[0].Spent || len(persisted.ControlArtifactPool.Entries[0].ArtifactJSON) != 0 {
			t.Fatalf("canceled callback did not persist control spend: %#v", persisted.ControlArtifactPool)
		}
	})
}

func TestControlArtifactSourceReconcilesLedgerAfterConfigSaveFailure(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "config.json")
	blockedPath := filepath.Join(root, "blocked-config-path")
	if err := os.Mkdir(blockedPath, 0o700); err != nil {
		t.Fatal(err)
	}
	firstRaw, firstChannel := issuePoolTestArtifact(t, "restart-first")
	secondRaw, secondChannel := issuePoolTestArtifact(t, "restart-second")
	expiresAt := time.Now().Add(4 * time.Minute).Unix()
	cfg := poolTestConfig(path, []config.ControlArtifactEntry{
		{Sequence: 1, ArtifactJSON: firstRaw, ArtifactDigest: digestB64uForTest(firstRaw), ChannelID: firstChannel, ExpiresAtUnixS: expiresAt},
		{Sequence: 2, ArtifactJSON: secondRaw, ArtifactDigest: digestB64uForTest(secondRaw), ChannelID: secondChannel, ExpiresAtUnixS: expiresAt},
	})
	if err := config.Save(path, cfg); err != nil {
		t.Fatal(err)
	}
	first := &Agent{cfg: cfg, configPath: blockedPath, stateDir: root}
	if err := first.commitControlArtifactPoolSpend(context.Background(), 7, 1, digestB64uForTest(firstRaw), firstRaw, expiresAt); err == nil {
		t.Fatal("commit succeeded despite injected config rename failure")
	}

	stale, err := config.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if stale.ControlArtifactPool.Entries[0].Spent {
		t.Fatal("stale config unexpectedly recorded the first spend")
	}
	restarted := &Agent{cfg: stale, configPath: path, stateDir: root}
	entry, generation, err := restarted.acquireControlArtifactEntry()
	if err != nil {
		t.Fatal(err)
	}
	if generation != 7 || entry.Sequence != 2 {
		t.Fatalf("restarted Acquire() = generation %d sequence %d, want 7/2", generation, entry.Sequence)
	}
	persisted, err := config.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if !persisted.ControlArtifactPool.Entries[0].Spent || len(persisted.ControlArtifactPool.Entries[0].ArtifactJSON) != 0 {
		t.Fatalf("ledger reconciliation did not persist a tombstone: %#v", persisted.ControlArtifactPool.Entries[0])
	}
}

func TestArtifactSpendLedgerPrunesOnlyPastRetention(t *testing.T) {
	root := t.TempDir()
	a := &Agent{stateDir: root}
	oldDigest := sha256.Sum256([]byte("expired-artifact"))
	old := time.Now().Add(-2 * artifactSpendLedgerRetention)
	if err := a.createSpendLedgerEntryAt(oldDigest, old.Add(time.Minute).Unix(), old); err != nil {
		t.Fatal(err)
	}
	liveDigest := sha256.Sum256([]byte("live-artifact"))
	if err := a.createSpendLedgerEntry(liveDigest, time.Now().Add(time.Minute).Unix()); err != nil {
		t.Fatal(err)
	}
	entries, err := os.ReadDir(filepath.Join(root, artifactSpendLedgerDirectory))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 2 || entries[0].Name() != fmt.Sprintf("%x.credential", liveDigest) || entries[1].Name() != spendPrunedThroughFile {
		t.Fatalf("spend ledger entries = %#v, want only live digest", entries)
	}
}

func TestUnexpiredRetiredCloudMarkFencesCredentialSpend(t *testing.T) {
	agent := &Agent{stateDir: t.TempDir()}
	dir, err := agent.artifactSpendLedgerDir()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	expires := time.Now().Add(time.Minute).Unix()
	raw, err := json.Marshal(artifactSpendLedgerRecord{Version: 1, ExpiresAtUnixS: expires, RetainUntilUnixS: expires + 3600})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "retired.spent"), raw, 0600); err != nil {
		t.Fatal(err)
	}
	if deadline, err := agent.artifactSpendCutover(); err != nil || deadline < expires {
		t.Fatalf("retirement deadline = %d, %v", deadline, err)
	}
	artifact, err := flowersec.ParseArtifact([]byte(controlArtifactFixture))
	if err != nil {
		t.Fatal(err)
	}
	if err := agent.commitArtifactSpend(artifact, expires); err == nil {
		t.Fatal("pre-upgrade credential uncertainty did not block spend")
	}
}

func TestCloudSpendHoldsShortEnvelopeUntilIssuerWindow(t *testing.T) {
	agent := &Agent{stateDir: t.TempDir()}
	now := time.Now().Truncate(time.Second)
	digest := sha256.Sum256([]byte("one credential"))
	if err := agent.createSpendLedgerEntryAt(digest, now.Add(time.Second).Unix(), now); err != nil {
		t.Fatal(err)
	}
	dir, err := agent.artifactSpendLedgerDir()
	if err != nil {
		t.Fatal(err)
	}
	record, err := readArtifactSpendRecord(filepath.Join(dir, fmt.Sprintf("%x.credential", digest)))
	if err != nil || record.RetainUntilUnixS < now.Add(cloudCredentialWindow+artifactSpendLedgerRetention).Unix() {
		t.Fatal("envelope shortened local credential retention", err)
	}
}

func TestPartialRetiredCloudMarkExpiresWithoutDiscardingCurrentCredential(t *testing.T) {
	agent := &Agent{stateDir: t.TempDir()}
	dir, err := agent.artifactSpendLedgerDir()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "retired.spent")
	if err := os.WriteFile(path, []byte(`{"version":`), 0o600); err != nil {
		t.Fatal(err)
	}
	written := time.Now().Truncate(time.Second)
	if err := os.Chtimes(path, written, written); err != nil {
		t.Fatal(err)
	}
	deadline := written.Add(cloudCredentialWindow)
	if got, err := agent.artifactSpendCutover(); err != nil || got != deadline.Unix() {
		t.Fatalf("partial marker cutover = %d, %v", got, err)
	}
	digest := sha256.Sum256([]byte("another-credential"))
	if err := agent.createSpendLedgerEntryAt(digest, deadline.Add(time.Minute).Unix(), deadline); err != nil {
		t.Fatal(err)
	}
	if err := agent.createSpendLedgerEntryAt(digest, deadline.Add(time.Minute).Unix(), deadline); err == nil {
		t.Fatal("a current credential was reused after legacy cutover")
	}
	if _, removed, err := pruneArtifactSpendLedger(dir, deadline.Add(artifactSpendLedgerRetention).Unix()); err != nil || removed != 1 {
		t.Fatalf("retired marker cleanup = %d, %v", removed, err)
	}
	restarted := &Agent{stateDir: agent.stateDir}
	if err := restarted.createSpendLedgerEntryAt(sha256.Sum256([]byte("fresh")), written.Add(time.Minute).Unix(), written); err == nil {
		t.Fatal("clock rollback reopened the retired issuance window after restart")
	}
}
