package agent

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"time"

	"github.com/floegence/redeven/internal/gatewaymembership"
	gp "github.com/floegence/redeven/internal/runtimegateway/protocol"
)

var ErrGatewayPreviewExpired = errors.New("GATEWAY_PREVIEW_EXPIRED")
var ErrGatewayPreviewChanged = errors.New("GATEWAY_PREVIEW_CHANGED")

type GatewayPreview struct {
	InvitationID    string `json:"invitation_id"`
	AttachmentID    string `json:"attachment_id,omitempty"`
	PreviewID       string `json:"preview_id"`
	Purpose         string `json:"purpose"`
	GatewayID       string `json:"gateway_id"`
	GatewayName     string `json:"gateway_name"`
	TargetRuntimeID string `json:"target_runtime_id"`
	ExpiresAtUnixMS int64  `json:"expires_at_unix_ms"`
}

type gatewayPreview struct {
	GatewayPreview
	descriptor        gp.EnrollmentDescriptor
	memberID          string
	revision          uint64
	previousGatewayID string
	confirmed         bool
}

// PreviewGateway leaves configuration, running transports and Cloud credentials
// untouched. The target Runtime, rather than Desktop, owns this network request.
func (a *Agent) PreviewGateway(ctx context.Context, address, code, purpose string) (GatewayPreview, error) {
	if purpose != "join" && purpose != "replace" && purpose != "update-endpoints" {
		return GatewayPreview{}, gatewaymembership.ErrState
	}
	a.mu.Lock()
	if a.cfg == nil {
		a.mu.Unlock()
		return GatewayPreview{}, gatewaymembership.ErrState
	}
	runtimeID := a.cfg.LocalEnvironmentPublicID
	current := a.cfg.RuntimeAttachment("").Clone()
	a.mu.Unlock()
	if runtimeID == "" || purpose == "replace" && current == nil {
		return GatewayPreview{}, gatewaymembership.ErrConflict
	}
	descriptor, err := gatewaymembership.PreviewInvitation(ctx, address, code)
	if err != nil {
		return GatewayPreview{}, err
	}
	if purpose != "replace" {
		current = a.GatewayAttachment(descriptor.GatewayID)
	}
	if purpose == "update-endpoints" && (current == nil || descriptor.GatewayID != current.GatewayID || descriptor.GatewayPublicKey != current.GatewayPublicKey || descriptor.GatewayTLSRootPEM != current.GatewayTLSRootPEM) {
		return GatewayPreview{}, gatewaymembership.ErrInvalidProof
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return GatewayPreview{}, err
	}
	expires := min(descriptor.ExpiresAtUnixMS, time.Now().Add(5*time.Minute).UnixMilli())
	preview := gatewayPreview{GatewayPreview: GatewayPreview{InvitationID: descriptor.InvitationID, PreviewID: base64.RawURLEncoding.EncodeToString(raw), Purpose: purpose, GatewayID: descriptor.GatewayID, GatewayName: descriptor.GatewayName, TargetRuntimeID: runtimeID, ExpiresAtUnixMS: expires}, descriptor: descriptor}
	if current != nil {
		if purpose == "update-endpoints" {
			preview.AttachmentID = current.AttachmentID
		}
		preview.memberID, preview.revision, preview.previousGatewayID = current.AttachmentID, current.Revision, current.GatewayID
	}
	a.gatewayMember.mu.Lock()
	defer a.gatewayMember.mu.Unlock()
	if a.gatewayMember.previews == nil {
		a.gatewayMember.previews = map[string]gatewayPreview{}
	}
	for id, value := range a.gatewayMember.previews {
		if value.ExpiresAtUnixMS <= time.Now().UnixMilli() {
			delete(a.gatewayMember.previews, id)
		}
	}
	if len(a.gatewayMember.previews) >= 32 {
		return GatewayPreview{}, gatewaymembership.ErrCapacity
	}
	a.gatewayMember.previews[preview.PreviewID] = preview
	return preview.GatewayPreview, nil
}

func (a *Agent) ConfirmGatewayPreview(previewID, purpose string) error {
	a.cloudLinkMu.Lock()
	defer a.cloudLinkMu.Unlock()
	a.gatewayMember.mu.Lock()
	defer a.gatewayMember.mu.Unlock()
	preview, ok := a.gatewayMember.previews[previewID]
	if !ok || preview.ExpiresAtUnixMS <= time.Now().UnixMilli() {
		return ErrGatewayPreviewExpired
	}
	if preview.Purpose != purpose {
		return ErrGatewayPreviewChanged
	}
	a.mu.Lock()
	if a.cfg == nil || a.cfg.LocalEnvironmentPublicID != preview.TargetRuntimeID {
		a.mu.Unlock()
		return ErrGatewayPreviewChanged
	}
	id := preview.GatewayID
	if purpose == "replace" {
		id = preview.previousGatewayID
		if len(a.cfg.Gateways) != 1 {
			a.mu.Unlock()
			return ErrGatewayPreviewChanged
		}
		if committed := a.cfg.RuntimeAttachment(preview.GatewayID); committed != nil && !committed.Leaving && committed.Delegation.InvitationID == preview.descriptor.InvitationID {
			a.mu.Unlock()
			return nil
		}
	}
	current := a.cfg.RuntimeAttachment(id).Clone()
	a.mu.Unlock()
	if purpose != "update-endpoints" && current != nil && !current.Leaving && current.Delegation.InvitationID == preview.descriptor.InvitationID {
		return nil
	}
	if purpose == "update-endpoints" && preview.confirmed {
		if current != nil && !current.Leaving && current.AttachmentID == preview.memberID && (current.ConfirmedEndpointInvitationID == preview.InvitationID || current.PendingEndpointUpdate != nil && current.PendingEndpointUpdate.InvitationID == preview.InvitationID) {
			return nil
		}
		return ErrGatewayPreviewChanged
	}
	if current == nil && preview.memberID != "" || current != nil && (current.AttachmentID != preview.memberID || current.Revision != preview.revision) {
		return ErrGatewayPreviewChanged
	}
	switch purpose {
	case "join":
		return a.changeGateway(preview.descriptor, false)
	case "replace":
		return a.changeGateway(preview.descriptor, true)
	case "update-endpoints":
		if err := a.updateGatewayEndpoints(preview.descriptor); err != nil {
			return err
		}
		preview.confirmed = true
		a.gatewayMember.previews[previewID] = preview
		return nil
	default:
		return gatewaymembership.ErrState
	}
}
