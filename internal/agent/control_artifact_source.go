package agent

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/periodic"
	"github.com/floegence/redeven/internal/runtimecloud"
	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
	"github.com/floegence/redeven/internal/config"
)

type controlArtifactSource struct {
	agent          *Agent
	expectedConfig *config.Config
	cloudClient    *runtimecloud.Client
	recoveryPhased bool
}

func sameControlBinding(expected, current *config.Config) bool {
	if expected == nil || current == nil {
		return false
	}
	if expected.CloudAssociation == nil && current.CloudAssociation == nil {
		return true
	}
	return sameCloudRouteOwner(expected, current) && cloudBinding(expected) == cloudBinding(current)
}

type controlArtifactSessionBinding struct {
	BindingGeneration int64
	Sequence          uint64
	ChannelID         string
}

const (
	artifactSpendLedgerVersion    = 1
	artifactSpendLedgerDirectory  = "flowersec-spend"
	artifactSpendLedgerMaxEntries = 65_536
	artifactSpendLedgerRetention  = time.Hour
	cloudCredentialWindow         = 5 * time.Minute
	spendPrunedThroughFile        = "pruned-through.json"
)

type artifactSpendLedgerRecord struct {
	Version          int   `json:"version"`
	ExpiresAtUnixS   int64 `json:"expires_at_unix_s"`
	RetainUntilUnixS int64 `json:"retain_until_unix_s"`
}

func (source *controlArtifactSource) Acquire(ctx context.Context) (flowersec.ArtifactLease, *flowersec.ArtifactSourceError) {
	if source == nil || source.agent == nil {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(errors.New("missing control artifact source"))
	}
	if err := ctx.Err(); err != nil {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(err)
	}
	if source.expectedConfig != nil && !source.sameOwner(source.agent.remoteConfigSnapshot()) {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(errors.New("control binding changed"))
	}
	entry, generation, err := source.agent.acquireControlArtifactEntry()
	if errors.Is(err, errControlArtifactPoolEmpty) || errors.Is(err, errControlArtifactPoolRelinkRequired) {
		cfg := source.agent.remoteConfigSnapshot()
		if cfg != nil && cfg.CloudAssociation != nil {
			if source.cloudClient == nil {
				client, clientErr := runtimeCloudHTTPClient(cfg, source.agent.controlTrustRoots)
				if clientErr != nil {
					return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(clientErr)
				}
				source.cloudClient = client
			}
			result, recoveryErr := source.agent.recoverRuntimeCloud(ctx, source.expectedConfig, source.cloudClient)
			if recoveryErr != nil {
				if runtimecloud.Terminal(recoveryErr) || ctx.Err() != nil {
					if ctx.Err() == nil {
						source.agent.recordCloudTerminal(source.expectedConfig, recoveryErr)
					}
					return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(recoveryErr)
				}
				return flowersec.ArtifactLease{}, source.retryRecovery(recoveryErr, 30*time.Second)
			}
			if !source.sameOwner(source.agent.remoteConfigSnapshot()) {
				return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(errors.New("cloud connection owner changed during recovery"))
			}
			if result.State != rc.ApprovalApproved {
				if result.RetryAfterMS == 0 {
					return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(errors.New(result.ReasonCode))
				}
				return flowersec.ArtifactLease{}, source.retryRecovery(errors.New(result.ReasonCode), time.Duration(result.RetryAfterMS)*time.Millisecond)
			}
			entry, generation, err = source.agent.acquireControlArtifactEntry()
		}

	}
	if err != nil {
		source.agent.mu.Lock()
		source.agent.controlCredentialsUnavailable = errors.Is(err, errControlArtifactPoolEmpty) || errors.Is(err, errControlArtifactPoolRelinkRequired)
		source.agent.mu.Unlock()
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(err)
	}
	artifact, err := flowersec.ParseArtifact(entry.ArtifactJSON)
	if err != nil {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(err)
	}
	after, err := source.agent.artifactSpendCutover()
	if err != nil {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(err)
	}
	if after > time.Now().Unix() {
		failure, err := flowersec.NewRetryAfterArtifactSourceError(errors.New("waiting for retired credentials to expire"), time.Unix(after, 0).UnixMilli())
		if err != nil {
			return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(err)
		}
		return flowersec.ArtifactLease{}, failure
	}
	lease, err := flowersec.NewArtifactLease(artifact, func(spendCtx context.Context) error {
		return source.agent.commitControlArtifactPoolSpend(spendCtx, generation, entry.Sequence, entry.ArtifactDigest, entry.ArtifactJSON, entry.ExpiresAtUnixS)
	})
	if err != nil {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(err)
	}
	return lease, nil
}

func (source *controlArtifactSource) sameOwner(current *config.Config) bool {
	return sameCloudOwner(source.expectedConfig, current)
}
func (source *controlArtifactSource) Close() {
	if source.cloudClient != nil {
		source.cloudClient.Close()
	}
}

func (source *controlArtifactSource) retryRecovery(err error, interval time.Duration) *flowersec.ArtifactSourceError {
	// The startup check is immediate. Spread its first retry across the normal
	// period; subsequent checks keep the server's interval under the SDK owner.
	if !source.recoveryPhased {
		source.recoveryPhased = true
		interval = max(time.Millisecond, periodic.InitialDelay(interval))
	}
	failure, _ := flowersec.NewRetryAfterArtifactSourceError(err, time.Now().Add(interval).UnixMilli())
	return failure
}

var (
	errInvalidArtifactSpendRecord        = errors.New("invalid artifact spend record")
	errControlArtifactPoolDegraded       = errors.New("control artifact pool is degraded")
	errControlArtifactPoolEmpty          = errors.New("control artifact pool is exhausted")
	errControlArtifactPoolRelinkRequired = errors.New("control artifact pool requires relink")
)

func (a *Agent) acquireControlArtifactEntry() (config.ControlArtifactEntry, int64, error) {
	if a == nil {
		return config.ControlArtifactEntry{}, 0, errors.New("missing agent")
	}
	now := time.Now().Unix()
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.cfg == nil {
		return config.ControlArtifactEntry{}, 0, errors.New("missing config")
	}
	if a.controlBusinessRejected {
		return config.ControlArtifactEntry{}, 0, errControlArtifactPoolRelinkRequired
	}
	if a.cfg.ControlArtifactPool == nil {
		return config.ControlArtifactEntry{}, 0, errControlArtifactPoolEmpty
	}

	pool := a.cfg.ControlArtifactPool
	if pool.BindingGeneration != a.cfg.BindingGeneration {
		return config.ControlArtifactEntry{}, 0, errors.New("control artifact pool binding generation mismatch")
	}
	poolCopy := cloneControlArtifactPool(pool)
	changed, err := a.reconcileControlArtifactPoolSpendLedger(poolCopy)
	if err != nil {
		return config.ControlArtifactEntry{}, 0, fmt.Errorf("reconcile control artifact spend ledger: %w", err)
	}
	changed = normalizeControlArtifactPool(poolCopy, now) || changed
	if usableControlArtifactCount(poolCopy, now) < poolCopy.TargetWaterline && poolCopy.RecoveryState == config.ControlArtifactRecoveryReady {
		poolCopy.RecoveryState = config.ControlArtifactRecoveryDegraded
		changed = true
	}
	if changed {
		next := *a.cfg
		next.ControlArtifactPool = poolCopy
		if err := config.SaveConnection(a.configPath, &next); err != nil {
			return config.ControlArtifactEntry{}, 0, fmt.Errorf("persist normalized control artifact pool: %w", err)
		}
		a.setRemoteConfigLocked(&next)
		pool = poolCopy
	}
	if pool.RecoveryState == config.ControlArtifactRecoveryRelink ||
		(pool.PendingTopUp != nil && pool.PendingTopUp.State == config.ControlArtifactTopUpTerminal) {
		return config.ControlArtifactEntry{}, pool.BindingGeneration, errControlArtifactPoolRelinkRequired
	}
	for _, entry := range pool.Entries {
		if entry.Spent || entry.Revoked || entry.ExpiresAtUnixS <= now+pool.RefreshHorizonSeconds {
			continue
		}
		if len(entry.ArtifactJSON) == 0 || len(entry.ArtifactJSON) > config.ControlArtifactMaxJSONBytes {
			continue
		}
		return cloneControlArtifactEntry(entry), pool.BindingGeneration, nil
	}
	if pool.RecoveryState != config.ControlArtifactRecoveryRelink && pool.RecoveryState != config.ControlArtifactRecoveryExhausted {
		next := *a.cfg
		nextPool := cloneControlArtifactPool(pool)
		nextPool.RecoveryState = config.ControlArtifactRecoveryExhausted
		next.ControlArtifactPool = nextPool
		if err := config.SaveConnection(a.configPath, &next); err != nil {
			return config.ControlArtifactEntry{}, pool.BindingGeneration, fmt.Errorf("persist exhausted control artifact pool: %w", err)
		}
		a.setRemoteConfigLocked(&next)
	}
	return config.ControlArtifactEntry{}, pool.BindingGeneration, errControlArtifactPoolEmpty
}

func cloneControlArtifactEntry(entry config.ControlArtifactEntry) config.ControlArtifactEntry {
	entry.ArtifactJSON = append([]byte(nil), entry.ArtifactJSON...)
	return entry
}

func (a *Agent) commitControlArtifactPoolSpend(_ context.Context, bindingGeneration int64, sequence uint64, digest string, artifactJSON []byte, expiresAtUnixS int64) error {
	if a == nil {
		return errors.New("missing agent")
	}
	if err := a.commitSpendLedger(digest, artifactJSON, expiresAtUnixS); err != nil {
		return err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.cfg == nil || a.cfg.ControlArtifactPool == nil || a.cfg.BindingGeneration != bindingGeneration {
		return errors.New("control artifact binding changed before spend commit")
	}
	next := *a.cfg
	pool := *a.cfg.ControlArtifactPool
	pool.Entries = make([]config.ControlArtifactEntry, len(a.cfg.ControlArtifactPool.Entries))
	copy(pool.Entries, a.cfg.ControlArtifactPool.Entries)
	found := false
	channelID := ""
	for index := range pool.Entries {
		entry := &pool.Entries[index]
		if entry.Sequence != sequence || entry.ArtifactDigest != digest || entry.ExpiresAtUnixS != expiresAtUnixS || !bytesEqual(entry.ArtifactJSON, artifactJSON) {
			continue
		}
		if entry.Spent {
			return errors.New("control artifact already spent")
		}
		entry.Spent = true
		entry.ArtifactJSON = nil
		channelID = entry.ChannelID
		found = true
		break
	}
	if !found {
		return errors.New("control artifact entry changed before spend commit")
	}
	next.ControlArtifactPool = &pool
	if err := config.SaveConnection(a.configPath, &next); err != nil {
		// The durable spend ledger already burned this artifact. Keep the
		// process-local pool from selecting it again even though config save failed.
		for index := range a.cfg.ControlArtifactPool.Entries {
			entry := &a.cfg.ControlArtifactPool.Entries[index]
			if entry.Sequence == sequence && entry.ArtifactDigest == digest {
				entry.Spent = true
				entry.ArtifactJSON = nil
			}
		}
		return err
	}
	a.setRemoteConfigLocked(&next)
	a.controlArtifact = controlArtifactSessionBinding{
		BindingGeneration: bindingGeneration,
		Sequence:          sequence,
		ChannelID:         channelID,
	}
	return nil
}

func bytesEqual(left, right []byte) bool {
	if len(left) != len(right) {
		return false
	}
	for index := range left {
		if left[index] != right[index] {
			return false
		}
	}
	return true
}

func (a *Agent) commitSpendLedger(digest string, artifactJSON []byte, expiresAtUnixS int64) error {
	if len(artifactJSON) == 0 || len(artifactJSON) > config.ControlArtifactMaxJSONBytes {
		return errors.New("invalid artifact spend ledger input")
	}
	computed := sha256.Sum256(artifactJSON)
	if digest == "" || digest != base64.RawURLEncoding.EncodeToString(computed[:]) {
		return errors.New("artifact spend digest mismatch")
	}
	artifact, err := flowersec.ParseArtifact(artifactJSON)
	if err != nil {
		return err
	}
	return a.commitArtifactSpend(artifact, expiresAtUnixS)
}

func (a *Agent) commitArtifactSpend(artifact flowersec.Artifact, expiresAtUnixS int64) error {
	lookupKey := artifact.LookupKey()
	if lookupKey == "" {
		return flowersec.ErrInvalidArtifact
	}
	return a.createSpendLedgerEntry(sha256.Sum256([]byte(lookupKey)), expiresAtUnixS)
}

func (a *Agent) artifactSpendCutover() (int64, error) {
	a.spendLedgerMu.Lock()
	defer a.spendLedgerMu.Unlock()
	return a.artifactSpendCutoverLocked()
}

func (a *Agent) artifactSpendCutoverLocked() (int64, error) {
	if a.spendCutoverChecked {
		return a.spendCutoverUnixS, nil
	}
	dir, err := a.artifactSpendLedgerDir()
	if err != nil {
		return 0, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return 0, err
	}
	var deadline int64
	for _, entry := range entries {
		if !strings.HasSuffix(entry.Name(), ".spent") {
			continue
		}
		until, err := retiredSpendDeadline(dir, entry)
		if err != nil {
			return 0, err
		}
		deadline = max(deadline, until)
	}
	a.spendCutoverChecked, a.spendCutoverUnixS = true, deadline
	return deadline, nil
}

func (a *Agent) createSpendLedgerEntry(digest [sha256.Size]byte, expiresAtUnixS int64) error {
	return a.createSpendLedgerEntryAt(digest, expiresAtUnixS, time.Now())
}

func (a *Agent) createSpendLedgerEntryAt(digest [sha256.Size]byte, expiresAtUnixS int64, now time.Time) error {
	if a == nil {
		return errors.New("missing agent")
	}
	if expiresAtUnixS <= now.Unix() || expiresAtUnixS > now.Add(cloudCredentialWindow).Unix() {
		return errors.New("invalid Cloud credential expiry")
	}
	a.spendLedgerMu.Lock()
	defer a.spendLedgerMu.Unlock()
	deadline, err := a.artifactSpendCutoverLocked()
	if err != nil {
		return err
	}
	if now.Unix() < deadline {
		return errors.New("waiting for retired credentials to expire")
	}
	dir, err := a.artifactSpendLedgerDir()
	if err != nil {
		return err
	}
	if err := os.Mkdir(dir, 0o700); err == nil {
		if err := syncSpendDirectory(filepath.Dir(dir)); err != nil {
			return err
		}
	} else if !errors.Is(err, os.ErrExist) {
		return err
	}
	remaining, removed, err := pruneArtifactSpendLedger(dir, now.Unix())
	if err != nil {
		return err
	}
	if removed > 0 && a.log != nil {
		a.log.Info("pruned expired Flowersec spend ledger tombstones", "count", removed)
	}
	path := filepath.Join(dir, hex.EncodeToString(digest[:])+".credential")
	if _, err := os.Lstat(path); err == nil {
		return errors.New("artifact spend already committed")
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if remaining >= artifactSpendLedgerMaxEntries {
		return errors.New("artifact spend ledger reached its fail-closed entry limit")
	}
	record := artifactSpendLedgerRecord{
		Version:          artifactSpendLedgerVersion,
		ExpiresAtUnixS:   expiresAtUnixS,
		RetainUntilUnixS: now.Add(cloudCredentialWindow + artifactSpendLedgerRetention).Unix(),
	}
	if err := publishSpendValue(dir, path, record, os.Link); err != nil {
		if errors.Is(err, os.ErrExist) {
			return errors.New("artifact spend already committed")
		}
		return err
	}
	return nil
}

func publishSpendValue(dir, path string, value any, publish func(string, string) error) error {
	file, err := os.CreateTemp(dir, ".spend-pending-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	defer file.Close()
	if err := json.NewEncoder(file).Encode(value); err != nil {
		return err
	}
	if err := file.Sync(); err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	if err := publish(file.Name(), path); err != nil {
		return err
	}
	return syncSpendDirectory(dir)
}

func syncSpendDirectory(dir string) error {
	directory, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer func() { _ = directory.Close() }()
	return directory.Sync()
}

func (a *Agent) artifactSpendLedgerDir() (string, error) {
	root := strings.TrimSpace(a.stateDir)
	if root == "" {
		root = filepath.Dir(strings.TrimSpace(a.configPath))
	}
	if root == "" || root == "." {
		return "", errors.New("missing durable state directory")
	}
	return filepath.Join(root, artifactSpendLedgerDirectory), nil
}

func (a *Agent) hasArtifactSpendLedgerEntry(raw []byte) (bool, error) {
	artifact, err := flowersec.ParseArtifact(raw)
	if err != nil {
		return false, err
	}
	digest := sha256.Sum256([]byte(artifact.LookupKey()))
	dir, err := a.artifactSpendLedgerDir()
	if err != nil {
		return false, err
	}
	path := filepath.Join(dir, hex.EncodeToString(digest[:])+".credential")
	if _, err := os.Lstat(path); err == nil {
		return true, nil
	} else if errors.Is(err, os.ErrNotExist) {
		return false, nil
	} else {
		return false, err
	}
}

func (a *Agent) reconcileControlArtifactPoolSpendLedger(pool *config.ControlArtifactPool) (bool, error) {
	if pool == nil {
		return false, nil
	}
	changed := false
	now := time.Now().Unix()
	for index := range pool.Entries {
		entry := &pool.Entries[index]
		if entry.Spent || entry.Revoked || entry.ExpiresAtUnixS <= now {
			continue
		}
		spent, err := a.hasArtifactSpendLedgerEntry(entry.ArtifactJSON)
		if err != nil {
			return false, err
		}
		if spent {
			entry.Spent = true
			entry.ArtifactJSON = nil
			changed = true
		}
	}
	return changed, nil
}

func readArtifactSpendRecord(path string) (artifactSpendLedgerRecord, error) {
	var record artifactSpendLedgerRecord
	raw, err := os.ReadFile(path)
	if err != nil {
		return record, err
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&record) != nil || record.Version != artifactSpendLedgerVersion || record.ExpiresAtUnixS <= 0 || record.RetainUntilUnixS <= record.ExpiresAtUnixS || !errors.Is(decoder.Decode(new(any)), io.EOF) {
		return record, errInvalidArtifactSpendRecord
	}
	return record, nil
}

func retiredSpendDeadline(dir string, entry os.DirEntry) (int64, error) {
	info, err := entry.Info()
	if err != nil {
		return 0, err
	}
	if !info.Mode().IsRegular() {
		return 0, errors.New("unexpected non-regular retired credential marker")
	}
	deadline := info.ModTime().Add(cloudCredentialWindow).Unix()
	record, err := readArtifactSpendRecord(filepath.Join(dir, entry.Name()))
	if err != nil {
		if errors.Is(err, errInvalidArtifactSpendRecord) {
			return deadline, nil
		}
		return 0, err
	}
	return max(deadline, record.ExpiresAtUnixS), nil
}

func pruneArtifactSpendLedger(dir string, nowUnixS int64) (remaining, removed int, err error) {
	clock := filepath.Join(dir, spendPrunedThroughFile)
	raw, err := os.ReadFile(clock)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return 0, 0, err
	}
	if err == nil {
		var prunedThrough int64
		if json.Unmarshal(raw, &prunedThrough) != nil || prunedThrough <= 0 || nowUnixS < prunedThrough {
			return 0, 0, errors.New("invalid credential ledger pruning clock")
		}
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0, 0, err
	}
	for _, entry := range entries {
		path := filepath.Join(dir, entry.Name())
		var retainUntil int64
		switch {
		case entry.Name() == spendPrunedThroughFile:
			continue
		case strings.HasSuffix(entry.Name(), ".spent"):
			deadline, err := retiredSpendDeadline(dir, entry)
			if err != nil {
				return 0, 0, err
			}
			retainUntil = deadline + int64(artifactSpendLedgerRetention/time.Second)
		case entry.Type().IsRegular() && strings.HasPrefix(entry.Name(), ".spend-pending-"):
			info, err := entry.Info()
			if err != nil {
				return 0, 0, err
			}
			retainUntil = info.ModTime().Add(artifactSpendLedgerRetention).Unix()
		case entry.Type().IsRegular() && strings.HasSuffix(entry.Name(), ".credential"):
			record, err := readArtifactSpendRecord(path)
			if err != nil {
				return 0, 0, err
			}
			retainUntil = record.RetainUntilUnixS
		default:
			remaining++
			continue
		}
		if nowUnixS < retainUntil {
			remaining++
			continue
		}
		if removed == 0 {
			if err := publishSpendValue(dir, clock, nowUnixS, os.Rename); err != nil {
				return 0, 0, err
			}
		}
		if removeErr := os.Remove(path); removeErr != nil {
			return 0, 0, removeErr
		}
		removed++
	}
	if removed == 0 {
		return remaining, 0, nil
	}
	if err := syncSpendDirectory(dir); err != nil {
		return 0, 0, err
	}
	return remaining, removed, nil
}
