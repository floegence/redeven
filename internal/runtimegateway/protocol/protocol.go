package protocol

import (
	"errors"
	"strings"
)

const Version = "redeven-gateway-v6"

// CompatibilityEpoch identifies the independent device-attachment and private-host contract.
// It is independent of Runtime Service releases and changes only with Gateway authority.
const CompatibilityEpoch = 70

type IdentityRequest struct {
	ProtocolVersion string `json:"protocol_version"`
	Nonce           string `json:"nonce"`
}
type IdentityResponse struct {
	BindingAudience    string `json:"binding_audience"`
	ExpiresAtUnixMS    int64  `json:"expires_at_unix_ms"`
	GatewayID          string `json:"gateway_id"`
	Nonce              string `json:"nonce"`
	CompatibilityEpoch int    `json:"compatibility_epoch"`
	ProtocolVersion    string `json:"protocol_version"`
	Signature          string `json:"signature"`
}

// Permissions are read-only request capabilities computed by the Gateway;
// retired profile-write grants never become member or Cloud management grants.
type GatewayPermissions struct {
	Access            bool `json:"access"`
	ManageAttachments bool `json:"manage_attachments"`
	ManageNetwork     bool `json:"manage_network"`
}

type GatewayNetworkSettings struct {
	ForwardedOrigins map[string]string `json:"forwarded_origins,omitempty"`
	ListenAddresses  []string          `json:"listen_addresses"`
	AllowedHosts     []string          `json:"allowed_hosts"`
	Endpoints        []GatewayEndpoint `json:"endpoints"`
}
type NetworkSettingsRequest struct {
	ExpectedNetworkVersion string                 `json:"expected_network_version"`
	ProtocolVersion        string                 `json:"protocol_version"`
	Settings               GatewayNetworkSettings `json:"settings"`
}
type NetworkSettingsResponse struct {
	NetworkVersion  string                 `json:"network_version"`
	ProtocolVersion string                 `json:"protocol_version"`
	Settings        GatewayNetworkSettings `json:"settings"`
	RestartRequired bool                   `json:"restart_required"`
}

type GatewayMetadata struct {
	NetworkVersion              string             `json:"network_version,omitempty"`
	ForwardedOrigins            map[string]string  `json:"forwarded_origins,omitempty"`
	GatewayID                   string             `json:"gateway_id"`
	DisplayName                 string             `json:"display_name"`
	GatewayPublicKeyFingerprint string             `json:"gateway_public_key_fingerprint"`
	ListenerAddress             string             `json:"listener_address"`
	ListenerAddresses           []string           `json:"listener_addresses"`
	ActiveListenerAddresses     []string           `json:"active_listener_addresses"`
	AllowedHosts                []string           `json:"allowed_hosts"`
	ListenerRestartRequired     bool               `json:"listener_restart_required"`
	ListenerRunning             bool               `json:"listener_running"`
	EndpointLastUsedAt          map[string]int64   `json:"endpoint_last_used_at"`
	Endpoints                   []GatewayEndpoint  `json:"endpoints"`
	TLSRootPEM                  string             `json:"tls_root_pem"`
	Permissions                 GatewayPermissions `json:"permissions"`
}

type CatalogRequest struct {
	ProtocolVersion string `json:"protocol_version"`
}
type CatalogResponse struct {
	ProtocolVersion string                    `json:"protocol_version"`
	Gateway         GatewayMetadata           `json:"gateway"`
	Attachments     []RuntimeAttachment       `json:"attachments"`
	Policy          GatewayPolicy             `json:"policy"`
	Revision        int64                     `json:"revision"`
	HookStatus      map[HookAction]HookStatus `json:"hook_status"`
}

type OpenSessionRequest struct {
	ProtocolVersion string `json:"protocol_version"`
	AttachmentID    string `json:"attachment_id"`
}

// MemberServiceRequest refreshes signed TLS identity without issuing an access
// ticket or changing the lifetime of established application streams.
type MemberServiceRequest struct {
	ProtocolVersion           string `json:"protocol_version"`
	AttachmentID              string `json:"attachment_id"`
	ExpectedAttachmentVersion int64  `json:"expected_attachment_version"`
}
type MemberServiceResponse struct {
	ProtocolVersion   string           `json:"protocol_version"`
	AttachmentID      string           `json:"attachment_id"`
	AttachmentVersion int64            `json:"attachment_version"`
	Service           MemberService    `json:"service"`
	Delegation        MemberDelegation `json:"delegation"`
}

type InvitationRequest struct {
	ProtocolVersion string `json:"protocol_version"`
}

type EndpointUpdateRequest struct {
	ExpectedNetworkVersion string            `json:"expected_network_version"`
	ProtocolVersion        string            `json:"protocol_version"`
	Endpoints              []GatewayEndpoint `json:"endpoints"`
}

type EndpointUpdateResponse struct {
	NetworkVersion  string            `json:"network_version"`
	ProtocolVersion string            `json:"protocol_version"`
	Endpoints       []GatewayEndpoint `json:"endpoints"`
}
type RemoveMemberRequest struct {
	ProtocolVersion           string `json:"protocol_version"`
	AttachmentID              string `json:"attachment_id"`
	ExpectedAttachmentVersion int64  `json:"expected_attachment_version"`
}

type UpdatePolicyRequest struct {
	ProtocolVersion  string        `json:"protocol_version"`
	ExpectedRevision int64         `json:"expected_revision"`
	Policy           GatewayPolicy `json:"policy"`
}

type UpdateMembersRequest struct {
	ProtocolVersion string               `json:"protocol_version"`
	Items           []MemberPolicyUpdate `json:"items"`
}

type PairingChallengeRequest struct {
	ProtocolVersion string `json:"protocol_version"`
	ClientNonce     string `json:"client_nonce"`
	ClientPublicKey string `json:"client_public_key"`
	BindingAudience string `json:"binding_audience"`
	AccessCode      string `json:"access_code,omitempty"`
	ClientName      string `json:"client_name,omitempty"`
}

type PairingChallengeResponse struct {
	ProtocolVersion             string `json:"protocol_version"`
	GatewayID                   string `json:"gateway_id"`
	GatewayPublicKey            string `json:"gateway_public_key"`
	GatewayPublicKeyFingerprint string `json:"gateway_public_key_fingerprint"`
	GatewayNonce                string `json:"gateway_nonce"`
	CompatibilityEpoch          int    `json:"compatibility_epoch"`
	ExpiresAtUnixMS             int64  `json:"expires_at_unix_ms"`
	Signature                   string `json:"signature"`
}

type PairingCompleteRequest struct {
	ProtocolVersion string `json:"protocol_version"`
	ClientNonce     string `json:"client_nonce"`
	GatewayNonce    string `json:"gateway_nonce"`
	GatewayID       string `json:"gateway_id"`
	BindingAudience string `json:"binding_audience"`
	ClientKeyID     string `json:"client_key_id"`
	Proof           string `json:"proof"`
}

type PairingCompleteResponse struct {
	ProtocolVersion string             `json:"protocol_version"`
	GatewayID       string             `json:"gateway_id"`
	ClientKeyID     string             `json:"client_key_id"`
	PairedAtUnixMS  int64              `json:"paired_at_unix_ms"`
	Permissions     GatewayPermissions `json:"permissions"`
	Proof           string             `json:"proof"`
}

var (
	ErrUnsupportedProtocolVersion = errors.New("unsupported protocol_version")
)

func ValidateProtocolVersion(version string) error {
	if version != Version {
		return ErrUnsupportedProtocolVersion
	}
	return nil
}
func NormalizePairingCompleteRequest(req PairingCompleteRequest) PairingCompleteRequest {
	req.ProtocolVersion = strings.TrimSpace(req.ProtocolVersion)
	req.ClientNonce = strings.TrimSpace(req.ClientNonce)
	req.GatewayNonce = strings.TrimSpace(req.GatewayNonce)
	req.GatewayID = strings.TrimSpace(req.GatewayID)
	req.BindingAudience = strings.TrimSpace(req.BindingAudience)
	req.ClientKeyID = strings.TrimSpace(req.ClientKeyID)
	req.Proof = strings.TrimSpace(req.Proof)
	return req
}
func ValidatePairingCompleteRequest(req PairingCompleteRequest) error {
	if err := ValidateProtocolVersion(req.ProtocolVersion); err != nil {
		return err
	}
	return nil
}

type ClientAccessCodeRequest struct {
	ProtocolVersion string `json:"protocol_version"`
}
type ClientAccessCodeResponse struct {
	AccessCode      string `json:"access_code"`
	ExpiresAtUnixMS int64  `json:"expires_at_unix_ms"`
}
type ClientListRequest struct {
	ProtocolVersion string `json:"protocol_version"`
}
type GatewayClientRecord struct {
	ClientKeyID        string `json:"client_key_id"`
	ClientName         string `json:"client_name"`
	PairedAtUnixMS     int64  `json:"paired_at_unix_ms"`
	LastVerifiedUnixMS int64  `json:"last_verified_at_unix_ms"`
	RevokedAtUnixMS    int64  `json:"revoked_at_unix_ms"`
}
type ClientListResponse struct {
	Clients []GatewayClientRecord `json:"clients"`
}
type ClientRevokeRequest struct {
	ProtocolVersion string `json:"protocol_version"`
	ClientKeyID     string `json:"client_key_id"`
}
