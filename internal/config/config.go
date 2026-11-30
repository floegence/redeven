package config

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/floegence/redeven/internal/gatewaymembership"
	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"

	termgo "github.com/floegence/floeterm/terminal-go"
	flowersec "github.com/floegence/flowersec/flowersec-go/v7"
)

const (
	ControlArtifactPoolContractVersion = "control_artifact_pool_v2"
	ControlArtifactPoolSchemaVersion   = 2
	ControlArtifactTargetWaterline     = 2
	ControlArtifactMaxPoolEntries      = 8
	ControlArtifactMaxOutstanding      = 4
	ControlArtifactMaxTopUpEntries     = 4
	ControlArtifactRefreshHorizonS     = 60
	ControlArtifactMaxJSONBytes        = 65_536
	ControlArtifactMaxResponseBytes    = 512 * 1024

	ControlArtifactTopUpPending  = "pending"
	ControlArtifactTopUpApplied  = "applied"
	ControlArtifactTopUpAcked    = "acked"
	ControlArtifactTopUpTerminal = "terminal"
	ControlArtifactTopUpExpired  = "top_up_request_expired"
	ControlArtifactTopUpRelink   = "control_pool_relink_required"

	ControlArtifactRecoveryReady     = "ready"
	ControlArtifactRecoveryDegraded  = "degraded"
	ControlArtifactRecoveryExhausted = "exhausted"
	ControlArtifactRecoveryRelink    = "relink_required"
)

// ControlArtifactEntry is one independently issued, one-shot control lease.
// ArtifactJSON remains opaque to Redeven and is never emitted in diagnostics.
type ControlArtifactEntry struct {
	Sequence       uint64          `json:"artifact_sequence"`
	ArtifactJSON   json.RawMessage `json:"artifact_json,omitempty"`
	ArtifactDigest string          `json:"artifact_digest_b64u"`
	ChannelID      string          `json:"artifact_channel_id"`
	ExpiresAtUnixS int64           `json:"expires_at_unix_s"`
	Spent          bool            `json:"spent"`
	Revoked        bool            `json:"revoked,omitempty"`
}

type ControlArtifactPendingTopUp struct {
	RequestIDB64u      string `json:"top_up_request_id_b64u"`
	BindingGeneration  int64  `json:"binding_generation"`
	State              string `json:"state"`
	ResponseDigestB64u string `json:"response_digest_b64u,omitempty"`
	HighestSequence    uint64 `json:"highest_artifact_sequence,omitempty"`
}

// ControlArtifactTerminalTopUp is the durable tombstone for a Portal outbox
// request that can no longer be replayed. PendingTopUp is cleared atomically
// with this record so the next maintenance tick can allocate a fresh request.
type ControlArtifactTerminalTopUp struct {
	RequestIDB64u     string `json:"top_up_request_id_b64u"`
	BindingGeneration int64  `json:"binding_generation"`
	Reason            string `json:"reason"`
	RecordedAtUnixS   int64  `json:"recorded_at_unix_s"`
}

type ControlArtifactPool struct {
	SchemaVersion         int                           `json:"schema_version"`
	LogicalBindingID      string                        `json:"logical_cloud_binding_id"`
	TargetWaterline       int                           `json:"target_waterline"`
	RefreshHorizonSeconds int64                         `json:"refresh_horizon_seconds"`
	BindingGeneration     int64                         `json:"binding_generation"`
	RecoveryState         string                        `json:"recovery_state"`
	PendingTopUp          *ControlArtifactPendingTopUp  `json:"pending_top_up,omitempty"`
	LastTerminalTopUp     *ControlArtifactTerminalTopUp `json:"last_terminal_top_up,omitempty"`
	Entries               []ControlArtifactEntry        `json:"entries"`
}

func NewControlArtifactPool(generation int64) *ControlArtifactPool {
	return &ControlArtifactPool{
		SchemaVersion:         ControlArtifactPoolSchemaVersion,
		TargetWaterline:       ControlArtifactTargetWaterline,
		RefreshHorizonSeconds: ControlArtifactRefreshHorizonS,
		BindingGeneration:     generation,
		RecoveryState:         ControlArtifactRecoveryDegraded,
		Entries:               []ControlArtifactEntry{},
	}
}

// NormalizeControlArtifactJSON returns the stable compact representation used
// by artifact digests and the durable spend ledger.
func NormalizeControlArtifactJSON(raw json.RawMessage) (json.RawMessage, error) {
	normalized, err := json.Marshal(raw)
	if err != nil || len(normalized) == 0 || bytes.Equal(normalized, []byte("null")) {
		return nil, errors.New("invalid control artifact JSON")
	}
	return json.RawMessage(normalized), nil
}

func (pool *ControlArtifactPool) Validate(nowUnixS int64) error {
	if pool == nil {
		return errors.New("missing control_artifact_pool")
	}
	if pool.SchemaVersion != ControlArtifactPoolSchemaVersion {
		return fmt.Errorf("unsupported control_artifact_pool schema_version %d", pool.SchemaVersion)
	}
	if strings.TrimSpace(pool.LogicalBindingID) == "" || strings.TrimSpace(pool.LogicalBindingID) == "legacy-untrusted" || strings.TrimSpace(pool.LogicalBindingID) == "legacy-test-migration" {
		return errors.New("missing control_artifact_pool logical_cloud_binding_id")
	}
	if pool.TargetWaterline != ControlArtifactTargetWaterline {
		return errors.New("invalid control_artifact_pool target_waterline")
	}
	if pool.RefreshHorizonSeconds != ControlArtifactRefreshHorizonS {
		return errors.New("invalid control_artifact_pool refresh_horizon_seconds")
	}
	if pool.BindingGeneration <= 0 {
		return errors.New("invalid control_artifact_pool binding_generation")
	}
	if len(pool.Entries) > ControlArtifactMaxPoolEntries {
		return errors.New("control_artifact_pool exceeds entry limit")
	}
	if !validControlArtifactRecoveryState(pool.RecoveryState) {
		return errors.New("invalid control_artifact_pool recovery_state")
	}
	if err := validatePendingControlArtifactTopUp(pool.PendingTopUp, pool.BindingGeneration); err != nil {
		return err
	}
	if err := validateTerminalControlArtifactTopUp(pool.LastTerminalTopUp, pool.BindingGeneration); err != nil {
		return err
	}
	var previous uint64
	outstanding := 0
	digests := make(map[string]struct{}, len(pool.Entries))
	channels := make(map[string]struct{}, len(pool.Entries))
	for index := range pool.Entries {
		entry := &pool.Entries[index]
		if entry.Sequence == 0 || entry.Sequence > math.MaxInt64 || (previous != 0 && entry.Sequence <= previous) {
			return errors.New("control_artifact_pool sequences must increase")
		}
		previous = entry.Sequence
		if len(entry.ArtifactJSON) > ControlArtifactMaxJSONBytes {
			return errors.New("control artifact exceeds Flowersec JSON limit")
		}
		if entry.ExpiresAtUnixS <= 0 {
			return errors.New("invalid control_artifact_pool entry")
		}
		digestBytes, digestErr := base64.RawURLEncoding.DecodeString(strings.TrimSpace(entry.ArtifactDigest))
		if digestErr != nil || len(digestBytes) != sha256.Size {
			return errors.New("invalid control_artifact_pool artifact digest")
		}
		if base64.RawURLEncoding.EncodeToString(digestBytes) != entry.ArtifactDigest {
			return errors.New("non-canonical control_artifact_pool artifact digest")
		}
		if _, exists := digests[entry.ArtifactDigest]; exists {
			return errors.New("control_artifact_pool repeats an artifact digest")
		}
		digests[entry.ArtifactDigest] = struct{}{}
		channelID := strings.TrimSpace(entry.ChannelID)
		if channelID != "" {
			if _, exists := channels[channelID]; exists {
				return errors.New("control_artifact_pool repeats an artifact channel")
			}
			channels[channelID] = struct{}{}
		}
		if entry.Spent || entry.Revoked {
			if len(entry.ArtifactJSON) != 0 {
				return errors.New("terminal control artifact retains opaque bytes")
			}
			continue
		}
		if entry.ExpiresAtUnixS <= nowUnixS {
			continue
		}
		outstanding++
		if strings.TrimSpace(entry.ChannelID) == "" || len(entry.ArtifactJSON) == 0 {
			return errors.New("invalid control_artifact_pool entry")
		}
		normalizedArtifact, err := NormalizeControlArtifactJSON(entry.ArtifactJSON)
		if err != nil {
			return err
		}
		digest := sha256.Sum256(normalizedArtifact)
		if entry.ArtifactDigest != base64.RawURLEncoding.EncodeToString(digest[:]) {
			return errors.New("control artifact digest mismatch")
		}
		if _, err := flowersec.ParseArtifact(normalizedArtifact); err != nil {
			return fmt.Errorf("invalid control artifact: %w", err)
		}
	}
	if outstanding > ControlArtifactMaxOutstanding {
		return errors.New("control_artifact_pool exceeds outstanding entry limit")
	}
	return nil
}

func validateTerminalControlArtifactTopUp(terminal *ControlArtifactTerminalTopUp, generation int64) error {
	if terminal == nil {
		return nil
	}
	requestID, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(terminal.RequestIDB64u))
	if err != nil || len(requestID) != sha256.Size || base64.RawURLEncoding.EncodeToString(requestID) != terminal.RequestIDB64u ||
		terminal.BindingGeneration != generation || terminal.Reason != ControlArtifactTopUpExpired || terminal.RecordedAtUnixS <= 0 {
		return errors.New("invalid control_artifact_pool terminal top-up tombstone")
	}
	return nil
}

func validControlArtifactRecoveryState(state string) bool {
	switch strings.TrimSpace(state) {
	case ControlArtifactRecoveryReady, ControlArtifactRecoveryDegraded, ControlArtifactRecoveryExhausted, ControlArtifactRecoveryRelink:
		return true
	default:
		return false
	}
}

func validatePendingControlArtifactTopUp(pending *ControlArtifactPendingTopUp, generation int64) error {
	if pending == nil {
		return nil
	}
	requestID, err := base64.RawURLEncoding.DecodeString(pending.RequestIDB64u)
	if err != nil || len(requestID) != 32 || base64.RawURLEncoding.EncodeToString(requestID) != pending.RequestIDB64u || pending.BindingGeneration != generation {
		return errors.New("invalid control_artifact_pool pending_top_up binding")
	}
	switch pending.State {
	case ControlArtifactTopUpPending:
		if pending.ResponseDigestB64u != "" || pending.HighestSequence != 0 {
			return errors.New("pending control top-up contains applied response state")
		}
	case ControlArtifactTopUpApplied, ControlArtifactTopUpAcked:
		digest, decodeErr := base64.RawURLEncoding.DecodeString(pending.ResponseDigestB64u)
		if decodeErr != nil || len(digest) != sha256.Size || base64.RawURLEncoding.EncodeToString(digest) != pending.ResponseDigestB64u {
			return errors.New("invalid applied control top-up digest")
		}
		if pending.HighestSequence == 0 || pending.HighestSequence > math.MaxInt64 {
			return errors.New("invalid applied control top-up server waterline")
		}
	case ControlArtifactTopUpTerminal:
	default:
		return errors.New("invalid control_artifact_pool pending_top_up state")
	}
	return nil
}

// RemoteDesktopConfig enables reuse of an existing OS desktop grant.
// Missing legacy preferences adopt persistent sharing; an explicit choice wins.
type RemoteDesktopConfig struct {
	ApprovalPreferenceSet bool   `json:"approval_preference_set,omitempty"`
	Unattended            bool   `json:"unattended"`
	LastDisplayID         string `json:"last_display_id,omitempty"`
}

// HostAccessConfig records product intent independently of OS authorization.
// Empty legacy values preserve existing access; explicit unconfigured values
// require setup without revoking shared system grants or removing components.
type HostAccessConfig struct {
	Applications string `json:"applications,omitempty"`
	Desktop      string `json:"desktop,omitempty"`
}

func HostAccessAllowed(state string) bool { return state == "" || state == "enabled" }

// RememberApproval resolves legacy defaults without mutating configuration on read.
func (c *RemoteDesktopConfig) RememberApproval() bool {
	return c == nil || !c.ApprovalPreferenceSet || c.Unattended
}

// IMPORTANT: Config is one atomic identity/recovery transaction, not a portable
// preferences document. Do not split cloud binding, outbox or one-shot artifacts
// across independently written files. Export only sanitized settings, never this
// envelope. Directory reorganization cannot change these security semantics.
// Config is the runtime configuration for Redeven. Runtime-managed one-shot
// artifacts remain opaque but are intentionally persisted here for recovery;
// user-provided provider keys are loaded separately from secrets.json.
const RuntimeConfigVersion = 1

type Config struct {
	HostApplicationPictures  map[string]HostApplicationPicture   `json:"host_application_picture,omitempty"`
	ConfigVersion            int                                 `json:"runtime_config_version"`
	CloudRouteOperations     []rc.RouteOperation                 `json:"cloud_route_operations,omitempty"`
	CloudAssociation         *CloudAssociation                   `json:"cloud_association,omitempty"`
	FlowerHistoryAudience    *rc.BindingFence                    `json:"flower_history_audience,omitempty"`
	PluginAudience           *PluginAccessGrant                  `json:"plugin_audience,omitempty"`
	ProfileLinks             map[string]ProfileLink              `json:"preference_profile_links,omitempty"`
	FlowerWorkspaceAudience  *rc.BindingFence                    `json:"flower_workspace_audience,omitempty"`
	FlowerAudienceOrigin     string                              `json:"flower_audience_origin,omitempty"`
	FlowerAudienceKey        string                              `json:"flower_audience_public_key,omitempty"`
	FlowerAudienceVersion    string                              `json:"flower_audience_version,omitempty"`
	CloudRoute               *CloudRoute                         `json:"cloud_route,omitempty"`
	GatewayRemovalOutbox     []gatewaymembership.RemovalDelivery `json:"gateway_removal_outbox,omitempty"`
	Gateways                 []*gatewaymembership.RuntimeConfig  `json:"gateways,omitempty"`
	RemoteDesktop            *RemoteDesktopConfig                `json:"remote_desktop,omitempty"`
	HostAccess               *HostAccessConfig                   `json:"host_access,omitempty"`
	CloudOrigin              string                              `json:"cloud_origin"`
	AccessPointOrigin        string                              `json:"access_point_origin"`
	CloudID                  string                              `json:"cloud_id,omitempty"`
	EnvironmentID            string                              `json:"environment_id"`
	LocalEnvironmentPublicID string                              `json:"local_environment_public_id"`
	BindingGeneration        int64                               `json:"binding_generation,omitempty"`
	AgentInstanceID          string                              `json:"agent_instance_id"`
	ControlArtifactPool      *ControlArtifactPool                `json:"control_artifact_pool,omitempty"`

	// AI config controls optional Flower AI assistant features.
	AI *AIConfig `json:"ai,omitempty"`

	// PermissionPolicy is the local permission cap applied on the endpoint.
	// It is designed to limit the effective permissions even if the control-plane grants more.
	PermissionPolicy *PermissionPolicy `json:"permission_policy,omitempty"`

	// AgentHomeDir is the default home/working directory and the target of "~".
	// If empty, the runtime picks a safe default (the current user home dir).
	// Filesystem access boundaries are defined by FilesystemScope.
	AgentHomeDir string `json:"agent_home_dir,omitempty"`

	// FilesystemScope defines the endpoint-local filesystem roots exposed to
	// runtime capabilities. When omitted, the runtime derives a Home root from
	// AgentHomeDir and a read/write Computer root at the OS filesystem root.
	FilesystemScope *FilesystemScope `json:"filesystem_scope,omitempty"`

	// Shell is the shell command used for terminal sessions.
	// If empty, the runtime picks a default (SHELL or /bin/bash).
	Shell string `json:"shell,omitempty"`

	TerminalHistoryRetention termgo.HistoryRetentionLimits `json:"terminal_history_retention"`

	// LogFormat is "json" or "text".
	LogFormat string `json:"log_format,omitempty"`
	// LogLevel is "debug|info|warn|error".
	LogLevel string `json:"log_level,omitempty"`

	// CodeServerPortMin/Max configures the dynamic port range used for code-server processes.
	// If unset/invalid, the runtime uses a safe default range.
	CodeServerPortMin int `json:"code_server_port_min,omitempty"`
	CodeServerPortMax int `json:"code_server_port_max,omitempty"`

	cloudEnrollmentExpectedAssociationRevision int64
	cloudEnrollmentExpectedRouteRevision       int64
	bootstrapDeliveryAttemptPath               string
	bootstrapDeliveryRequestIDB64u             string
}

// ValidateLocalMinimal validates config fields required to start the runtime in local-only mode.
//
// Local-only mode is enabled by `redeven run --mode local` and must work even when the
// controlplane credentials are missing (no bootstrap yet).
func (c *Config) ValidateLocalMinimal() error {
	if c == nil {
		return errors.New("nil config")
	}
	for owner, picture := range c.HostApplicationPictures {
		if strings.TrimSpace(owner) == "" {
			return errors.New("invalid host application picture owner")
		}
		if err := picture.Validate(); err != nil {
			return err
		}
	}
	if c.HostAccess != nil {
		for _, state := range []string{c.HostAccess.Applications, c.HostAccess.Desktop} {
			if state != "" && state != "unconfigured" && state != "enabled" && state != "paused" {
				return errors.New("invalid host_access state")
			}
		}
	}
	if err := c.TerminalHistoryRetention.Validate(); err != nil {
		return fmt.Errorf("invalid terminal_history_retention: %w", err)
	}
	seenGateways := map[string]bool{}
	seenMembers := map[string]bool{}
	if len(c.Gateways) > 16 {
		return errors.New("too many Gateway memberships")
	}
	for _, member := range c.Gateways {
		if member == nil || seenGateways[member.GatewayID] || seenMembers[member.AttachmentID] {
			return errors.New("duplicate or missing Gateway membership")
		}
		seenGateways[member.GatewayID], seenMembers[member.AttachmentID] = true, true
		if err := member.Validate(c.LocalEnvironmentPublicID); err != nil {
			return fmt.Errorf("invalid Gateway membership: %w", err)
		}
	}
	if c.PermissionPolicy != nil {
		if err := c.PermissionPolicy.Validate(); err != nil {
			return fmt.Errorf("invalid permission_policy: %w", err)
		}
	}
	if c.FilesystemScope != nil {
		if err := c.FilesystemScope.Validate(); err != nil {
			return fmt.Errorf("invalid filesystem_scope: %w", err)
		}
	}
	if c.AI != nil {
		if err := c.AI.Validate(); err != nil {
			return fmt.Errorf("invalid ai: %w", err)
		}
	}
	return nil
}

// ValidateRemoteStrict validates the fields required to connect to the remote control channel.
//
// This is the standard mode requirements: the runtime must be fully bootstrapped.
func (c *Config) ValidateRemoteStrict() error {
	if c != nil && c.CloudAssociation != nil {
		if err := c.ValidateLocalMinimal(); err != nil {
			return err
		}
		if err := c.ValidateCloudAssociation(); err != nil {
			return err
		}
		if !c.CloudAssociation.Enabled {
			return errors.New("cloud connection intent is disabled")
		}
		return c.ValidateCloudRoute()
	}
	return errors.New("cloud identity is not registered; create a new configuration and enroll this Runtime")
}

// ValidateRemoteBinding checks only the persisted Cloud identity and binding.
// Selected route availability is a separate connection fact.
func (c *Config) ValidateRemoteBinding() error {
	if c == nil || c.CloudAssociation == nil || c.CloudAssociation.Binding == nil {
		return errors.New("cloud identity is not registered")
	}
	if err := c.ValidateLocalMinimal(); err != nil {
		return err
	}
	if err := c.ValidateCloudAssociation(); err != nil {
		return err
	}
	b := c.CloudAssociation.Binding
	if c.EnvironmentID != b.EnvPublicID || c.CloudID != b.CloudID || c.LocalEnvironmentPublicID != b.RuntimePublicID || c.BindingGeneration != b.Generation || c.AccessPointOrigin != c.CloudAssociation.RegionOrigin || c.CloudOrigin != c.CloudAssociation.CloudOrigin {
		return errors.New("cloud binding projection does not match its association")
	}
	return nil
}

func Load(path string) (*Config, error) {
	unlock := lockConfig(path)
	defer unlock()
	return loadConfig(path, defaultConfigPersistence())
}

func Save(path string, cfg *Config) error {
	unlock := lockConfig(path)
	defer unlock()
	return saveConfig(path, cfg, defaultConfigPersistence())
}
