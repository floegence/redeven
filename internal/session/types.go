package session

import (
	"context"
	"encoding/json"

	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
)

// LocalEntryLease is process-local and has no wire or durable representation.
type LocalEntryLease struct{ Current func() bool }

// TurnExecutionGrant belongs to one admitted turn. It is never serialized,
// attached to a new client or used as proof of access to another turn.
type TurnExecutionGrant struct {
	Lifetime context.Context
	Release  context.CancelFunc
	Current  func() bool
}

type CloudSessionLease struct {
	RetainTurn       func(context.Context) *TurnExecutionGrant
	Lifetime         context.Context
	Issuer           string
	BindingPublicKey string
}

// Meta is the authoritative session metadata delivered by the Redeven control plane over the direct control channel.
//
// Agents must NOT trust any permissions or app identifiers claimed by the browser on the data plane.
type Meta struct {
	LocalAppSession       bool               `json:"-"`
	NativePersonalProfile bool               `json:"-"`
	LocalLoginID          string             `json:"-"`
	RestoredPersonalOwner *PersonalDataOwner `json:"-"`
	CloudBinding          rc.BindingFence    `json:"-"`
	CloudSession          *CloudSessionLease `json:"-"`
	// DesktopSource is server-confirmed, ephemeral private-channel attribution.
	// It is never accepted from a session DTO or persisted as execution authority.
	DesktopSource string `json:"-"`
	// LocalHostAccess is set only by the authenticated native host boundary.
	LocalHostAccess string           `json:"-"`
	LocalEntry      *LocalEntryLease `json:"-"`
	ChannelID       string           `json:"channel_id"`
	EndpointID      string           `json:"endpoint_id"`
	FloeApp         string           `json:"floe_app"`
	CodeSpaceID     string           `json:"code_space_id,omitempty"`
	SessionKind     string           `json:"session_kind,omitempty"`
	// AppOrigin is the control-plane-confirmed browser-visible origin of the app
	// window served over this session. Isolated runtimes front the same agent
	// upstream from a minted app-* host that the agent cannot derive locally, so
	// the data plane admits it as an additional allowed origin. Empty for direct
	// deployments, where the app origin is the external origin itself.
	AppOrigin         string `json:"app_origin,omitempty"`
	UserPublicID      string `json:"user_public_id"`
	UserEmail         string `json:"user_email"`
	NamespacePublicID string `json:"namespace_public_id"`
	// PlatformAIGrant is a short-lived capability for the global AI Gateway.
	// It never contains a Provider API key or rate card data.
	PlatformAIGrant              string `json:"platform_ai_grant,omitempty"`
	PlatformAIGatewayURL         string `json:"platform_ai_gateway_url,omitempty"`
	PlatformAIEntitlementVersion int64  `json:"platform_ai_entitlement_version,omitempty"`
	CanRead                      bool   `json:"can_read"`
	CanWrite                     bool   `json:"can_write"`
	CanExecute                   bool   `json:"can_execute"`
	// CanAdmin gates management actions on the data plane (e.g. codespace create/delete/rename).
	//
	// NOTE: this is the namespace-level "admin" bit computed service-side and delivered by the control plane.
	// It is NOT part of the local permission_policy RWX clamp.
	CanAdmin        bool  `json:"can_admin"`
	CreatedAtUnixMs int64 `json:"created_at_unix_ms"`
}

// AllowsProcessLaunch reports whether the session may open a general-purpose
// shell or launch an arbitrary process. Execute without write remains available
// to explicitly modeled, non-mutating runtime capabilities.
func AllowsProcessLaunch(meta *Meta) bool {
	return meta != nil && meta.CanWrite && meta.CanExecute
}

// GrantServerNotify is a control-channel notification:
// - grant_server: tunnel server grant for the agent
// - session_meta: immutable permissions and routing info
type GrantServerNotify struct {
	GrantServer *ChannelInitGrant `json:"grant_server"`
	SessionMeta *Meta             `json:"session_meta"`
}

// ChannelInitGrant is the Redeven control-plane notification DTO. It is
// intentionally limited to the published Flowersec artifact grant fields;
// transport/session implementation details stay inside Flowersec.
type ChannelInitGrant struct {
	ArtifactJSON           json.RawMessage `json:"artifact_json"`
	ChannelID              string          `json:"channel_id"`
	ArtifactExpiresAtUnixS int64           `json:"artifact_expires_at_unix_s"`
}
