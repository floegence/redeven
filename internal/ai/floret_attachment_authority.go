package ai

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

type openedCanonicalAttachment struct {
	Membership CanonicalAttachmentMembership
	Upload     *OpenUploadResult
}

// Bind only the upload read path for the authorized thread. Both ordinary
// turns and tool-free samples use the same owner and shared workspace checks.
func (s *Service) runAttachmentReader(meta *session.Meta, settings *threadstore.ThreadSettings, bind runScopeBinder) func(context.Context, UploadOwner, string) (openedCanonicalAttachment, error) {
	endpointID, threadID, storageEndpoint := strings.TrimSpace(meta.EndpointID), strings.TrimSpace(settings.ThreadID), settings.EndpointID
	open := func(ctx context.Context, owner UploadOwner, attachmentID string) (openedCanonicalAttachment, error) {
		if owner.EndpointID != endpointID {
			return openedCanonicalAttachment{}, errors.New("attachment authority mismatch")
		}
		ctx, err := s.pluginExecutionContext(ctx, owner.UserPublicID, owner.EndpointID, threadID)
		if err != nil {
			return openedCanonicalAttachment{}, err
		}
		ctx, err = bind.apply(ctx)
		if err != nil {
			return openedCanonicalAttachment{}, err
		}
		if side, ok := sideSessionFromContext(ctx); ok && side.user != owner.UserPublicID {
			return openedCanonicalAttachment{}, errReadPermissionDenied
		}
		return s.openCanonicalLiveAttachment(ctx, owner, threadID, attachmentID)
	}
	if storageEndpoint != endpointID || meta.LocalAppSession && storageEndpoint == session.LocalEnvironmentEndpoint && settings.NamespacePublicID == session.LocalEnvironmentNamespace {
		return func(ctx context.Context, owner UploadOwner, id string) (openedCanonicalAttachment, error) {
			if owner.EndpointID != meta.EndpointID || owner.UserPublicID != meta.UserPublicID || owner.ChannelID != meta.ChannelID {
				return openedCanonicalAttachment{}, errReadPermissionDenied
			}
			if bind != nil && storageEndpoint != endpointID {
				bound, err := bind.apply(ctx)
				if err != nil {
					return openedCanonicalAttachment{}, err
				}
				return s.openSharedThreadAttachment(bound, meta, threadID, "", id)
			}
			root, err := s.ordinaryLocalRoot(ctx, threadID)
			if err != nil {
				return openedCanonicalAttachment{}, err
			}
			if root == nil {
				return open(ctx, owner, id)
			}
			if storageEndpoint != endpointID {
				// A Turn-only lease is private to this invocation and cannot be
				// acquired from a viewer or a persisted attachment reference.
				s.mu.Lock()
				t := s.interactiveTurns[threadID]
				s.mu.Unlock()
				if t != nil && t.meta.CloudSession != nil && t.meta.CloudSession == meta.CloudSession && t.matches(meta) && t.grant.Current() {
					ctx = context.WithValue(ctx, turnPreparationKey{}, t)
				}
				if _, err := s.currentSharedWorkspaceSession(ctx, meta); err != nil {
					return openedCanonicalAttachment{}, err
				}
			}
			return s.openSharedThreadAttachment(ctx, meta, threadID, "", id)
		}
	}
	return open
}

func canonicalViewAttachments(view flruntime.ThreadView) []flruntime.MessageAttachment {
	var attachments []flruntime.MessageAttachment
	for _, item := range view.Items {
		attachments = append(attachments, item.Attachments...)
	}
	for _, item := range view.Queue {
		attachments = append(attachments, item.Input.Attachments...)
	}
	for _, item := range view.RestoredInputs {
		attachments = append(attachments, item.Input.Attachments...)
	}
	return attachments
}

func (service *Service) retainCanonicalUploadDescriptors(ctx context.Context, endpointID, threadID string, attachments []flruntime.MessageAttachment) error {
	ids, err := service.canonicalUploadIDs(ctx, endpointID, threadID, attachments)
	if err != nil {
		return err
	}
	return service.threadsDB.RetainCanonicalUploads(ctx, endpointID, threadID, ids)
}

func forkUploadDescriptors(attachments []flruntime.MessageAttachment) ([]threadstore.ForkUpload, error) {
	var result []threadstore.ForkUpload
	for _, attachment := range attachments {
		if isToolMediaRef(attachment.ResourceRef) {
			continue
		}
		id, digest, err := immutableUploadIdentityFromFloretResourceRef(attachment.ResourceRef)
		if err != nil {
			return nil, err
		}
		result = append(result, threadstore.ForkUpload{ID: id, Digest: strings.ToLower(digest), Name: attachment.Name, MediaType: normalizeMediaType(attachment.MIMEType), SizeBytes: attachment.SizeBytes})
	}
	return result, nil
}

func (service *Service) canonicalUploadIDs(ctx context.Context, endpointID, threadID string, attachments []flruntime.MessageAttachment) ([]string, error) {
	var ids []string
	for _, attachment := range attachments {
		if isToolMediaRef(attachment.ResourceRef) {
			continue
		}
		id, digest, err := immutableUploadIdentityFromFloretResourceRef(attachment.ResourceRef)
		if err != nil {
			return nil, err
		}
		record, err := service.threadsDB.GetCatalogThreadUpload(ctx, endpointID, threadID, id)
		retained := err == nil
		if errors.Is(err, sql.ErrNoRows) {
			record, err = service.threadsDB.GetUpload(ctx, endpointID, id)
		}
		if err != nil {
			return nil, err
		}
		if record == nil || record.State != threadstore.UploadStateLive || record.Name != attachment.Name || normalizeMediaType(record.DetectedMediaType) != normalizeMediaType(attachment.MIMEType) || record.SizeBytes != attachment.SizeBytes || !strings.EqualFold(record.ContentSHA256, digest) {
			return nil, errors.New("canonical attachment does not match the retained upload")
		}
		if !retained {
			ids = appendUniqueString(ids, id)
		}
	}
	return ids, nil
}

func (service *Service) retainCanonicalUploadForOwner(ctx context.Context, owner UploadOwner, threadID string, membership CanonicalAttachmentMembership) error {
	if service == nil || service.threadsDB == nil {
		return errors.New("attachment store is unavailable")
	}
	record, err := service.threadsDB.GetUpload(ctx, owner.EndpointID, membership.AttachmentID)
	if err != nil {
		return err
	}
	if record == nil || record.OwnerUserHash != owner.OwnerUserHash {
		return sql.ErrNoRows
	}
	return service.retainCanonicalUploadDescriptors(ctx, owner.EndpointID, threadID, []flruntime.MessageAttachment{{
		ResourceRef: membership.ResourceRef,
		Name:        membership.Name,
		MIMEType:    membership.DetectedMediaType,
		SizeBytes:   membership.SizeBytes,
	}})
}

// Authorization reads bounded canonical pages. The first leaf remains an
// ancestor while tools append results; branch replacement still fails closed.
// Queue, restored inputs and retention inventories never establish membership.
func (s *Service) findCanonicalAttachment(ctx context.Context, scope threadquery.Scope, threadID, exactTurnID string, matches func(flruntime.MessageAttachment) bool) (flruntime.MessageAttachment, string, error) {
	source, ok := s.threadRuntime.(flruntime.ThreadItemPageReader)
	if !ok {
		return flruntime.MessageAttachment{}, "", errors.New("published Floret canonical page contract is unavailable")
	}
	before, leaf := "", ""
	for {
		page, err := source.ItemPage(ctx, scope, flruntime.ThreadItemPageInput{ThreadID: identity.ThreadID(threadID), AncestorLeafID: leaf, AnchorID: before, Direction: flruntime.ThreadWindowBefore, Limit: 50, PreviewBytes: 128})
		if err != nil {
			return flruntime.MessageAttachment{}, "", err
		}
		if leaf == "" {
			leaf = page.LeafID
		}
		attachment, turn, err := findCanonicalThreadAttachment(flruntime.ThreadView{Items: page.Items}, exactTurnID, matches)
		if err == nil {
			return attachment, turn, nil
		}
		if !page.HasBefore {
			return flruntime.MessageAttachment{}, "", sql.ErrNoRows
		}
		if page.FirstItemID == "" || page.FirstItemID == before {
			return flruntime.MessageAttachment{}, "", errors.New("attachment history page did not advance")
		}
		before = page.FirstItemID
	}
}

func canonicalUploadMembership(threadID, turnID string, attachment flruntime.MessageAttachment) (CanonicalAttachmentMembership, error) {
	id, digest, err := immutableUploadIdentityFromFloretResourceRef(attachment.ResourceRef)
	if err != nil {
		return CanonicalAttachmentMembership{}, err
	}
	return CanonicalAttachmentMembership{ThreadID: threadID, TurnID: turnID, AttachmentID: id,
		ResourceRef: attachment.ResourceRef, ContentSHA256: digest, Name: attachment.Name,
		DetectedMediaType: attachment.MIMEType, SizeBytes: attachment.SizeBytes}, nil
}

func (s *Service) findCanonicalUpload(ctx context.Context, owner UploadOwner, threadID, exactTurnID, attachmentID string) (CanonicalAttachmentMembership, error) {
	if s == nil || s.threadRuntime == nil || s.threadsDB == nil || threadID == "" || !validUploadID(attachmentID) || owner.EndpointID == "" || len(owner.OwnerUserHash) != 64 {
		return CanonicalAttachmentMembership{}, sql.ErrNoRows
	}
	if err := s.requirePluginUploadScope(ctx, owner, threadID); err != nil {
		return CanonicalAttachmentMembership{}, err
	}
	settings, err := s.threadsDB.GetThreadSettings(ctx, owner.EndpointID, threadID)
	if err != nil {
		return CanonicalAttachmentMembership{}, err
	}
	if settings == nil {
		return CanonicalAttachmentMembership{}, sql.ErrNoRows
	}
	scope := threadquery.Scope{Authority: "attachment:" + owner.EndpointID + ":" + owner.OwnerUserHash, ThreadIDs: []identity.ThreadID{identity.ThreadID(threadID)}}
	return s.findCanonicalUploadInScope(ctx, scope, threadID, exactTurnID, attachmentID)
}

func (s *Service) findCanonicalUploadInScope(ctx context.Context, scope threadquery.Scope, threadID, exactTurnID, attachmentID string) (CanonicalAttachmentMembership, error) {
	attachment, turn, err := s.findCanonicalAttachment(ctx, scope, threadID, exactTurnID, func(a flruntime.MessageAttachment) bool {
		id, _, err := immutableUploadIdentityFromFloretResourceRef(a.ResourceRef)
		return err == nil && id == attachmentID
	})
	if err != nil {
		return CanonicalAttachmentMembership{}, err
	}
	return canonicalUploadMembership(threadID, turn, attachment)
}

func (s *Service) OpenHistoryAttachment(ctx context.Context, meta *session.Meta, threadID, turnID, uploadID string) (*OpenUploadResult, error) {
	notFound := NewUploadError(UploadErrorNotFound, false, errors.New("attachment not found"))
	if requireRead(meta) != nil || threadID == "" || turnID == "" || !validUploadID(uploadID) {
		return nil, notFound
	}
	settings, err := s.historySettingsForRead(ctx, meta, threadID)
	if err != nil || settings == nil {
		return nil, notFound
	}
	shared := settings.EndpointID != meta.EndpointID
	if !shared && meta.LocalAppSession && meta.EndpointID == session.LocalEnvironmentEndpoint && meta.NamespacePublicID == session.LocalEnvironmentNamespace {
		root, err := s.ordinaryLocalRoot(ctx, threadID)
		if err != nil {
			return nil, NewUploadError(UploadErrorStoreUnavailable, true, err)
		}
		shared = root != nil
	}
	if !shared {
		owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
		if err != nil {
			return nil, notFound
		}
		return s.OpenCanonicalLiveAttachmentForTurn(ctx, owner, threadID, turnID, uploadID)
	}
	opened, err := s.openSharedThreadAttachment(ctx, meta, threadID, turnID, uploadID)
	if err != nil {
		return nil, err
	}
	return verifyOpenedLiveUpload(ctx, opened.Upload)
}

func (s *Service) openSharedThreadAttachment(ctx context.Context, meta *session.Meta, threadID, turnID, uploadID string) (openedCanonicalAttachment, error) {
	notFound := NewUploadError(UploadErrorNotFound, false, errors.New("attachment not found"))
	scope, err := s.flowerHistoryScope(ctx, meta, threadID)
	if err != nil {
		return openedCanonicalAttachment{}, notFound
	}
	membership, err := s.findCanonicalUploadInScope(ctx, scope, threadID, turnID, uploadID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) || errors.Is(err, flruntime.ErrThreadNotFound) || errors.Is(err, flruntime.ErrThreadDeleted) {
			return openedCanonicalAttachment{}, notFound
		}
		return openedCanonicalAttachment{}, NewUploadError(UploadErrorStoreUnavailable, true, err)
	}
	var row *threadstore.ThreadSettings
	uploader := ""
	if side, scoped := sideSessionFromContext(ctx); scoped {
		if side.child != threadID || !side.matches(meta) {
			return openedCanonicalAttachment{}, notFound
		}
		row, err = s.threadSettingsForRead(ctx, meta, threadID)
		owner, ownerErr := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
		if ownerErr != nil {
			return openedCanonicalAttachment{}, notFound
		}
		uploader = owner.OwnerUserHash
	} else {
		row, err = s.ordinaryLocalRoot(ctx, threadID)
	}
	if err != nil || row == nil {
		return openedCanonicalAttachment{}, notFound
	}
	upload, err := s.resolveCatalogAttachment(ctx, row.EndpointID, uploader, threadID, membership.TurnID, uploadID, membership)
	if err != nil {
		return openedCanonicalAttachment{}, err
	}
	return openedCanonicalAttachment{Membership: membership, Upload: upload}, nil
}

// This internal handle authenticates metadata only. Each bytes consumer verifies
// the digest while reading its own snapshot or publishing a working copy.
func (service *Service) openCanonicalLiveAttachment(ctx context.Context, owner UploadOwner, threadID, attachmentID string) (openedCanonicalAttachment, error) {
	membership, err := service.findCanonicalUpload(ctxOrBackground(ctx), owner, strings.TrimSpace(threadID), "", strings.TrimSpace(attachmentID))
	if err != nil {
		return openedCanonicalAttachment{}, err
	}
	if err := service.retainCanonicalUploadForOwner(ctxOrBackground(ctx), owner, membership.ThreadID, membership); err != nil {
		return openedCanonicalAttachment{}, err
	}
	upload, err := service.resolveLiveUpload(ctx, owner, membership.ThreadID, membership.TurnID, membership.AttachmentID, membership)
	if err != nil {
		return openedCanonicalAttachment{}, err
	}
	return openedCanonicalAttachment{Membership: membership, Upload: upload}, nil
}

func (service *Service) OpenCanonicalLiveAttachmentForTurn(ctx context.Context, owner UploadOwner, threadID, turnID, attachmentID string) (*OpenUploadResult, error) {
	threadID, turnID, attachmentID = strings.TrimSpace(threadID), strings.TrimSpace(turnID), strings.TrimSpace(attachmentID)
	if service == nil || service.threadRuntime == nil || threadID == "" || turnID == "" || !validUploadID(attachmentID) {
		return nil, NewUploadError(UploadErrorNotFound, false, errors.New("attachment not found"))
	}
	membership, err := service.findCanonicalUpload(ctxOrBackground(ctx), owner, threadID, turnID, attachmentID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) || errors.Is(err, flruntime.ErrThreadNotFound) || errors.Is(err, flruntime.ErrThreadDeleted) {
			return nil, NewUploadError(UploadErrorNotFound, false, errors.New("attachment not found"))
		}
		return nil, NewUploadError(UploadErrorStoreUnavailable, true, fmt.Errorf("open canonical attachment authority: %w", err))
	}
	if err := service.retainCanonicalUploadForOwner(ctxOrBackground(ctx), owner, threadID, membership); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, NewUploadError(UploadErrorNotFound, false, errors.New("attachment not found"))
		}
		return nil, NewUploadError(UploadErrorStoreUnavailable, true, fmt.Errorf("retain canonical attachment: %w", err))
	}
	upload, err := service.resolveLiveUpload(ctx, owner, threadID, turnID, attachmentID, membership)
	if err != nil {
		return nil, err
	}
	return verifyOpenedLiveUpload(ctx, upload)
}

// Only canonical admitted items establish attachment membership. Queue, drafts
// and Activity targets are not admitted image ownership.
func findCanonicalThreadAttachment(view flruntime.ThreadView, exactTurnID string, matches func(flruntime.MessageAttachment) bool) (flruntime.MessageAttachment, string, error) {
	for _, item := range view.Items {
		if exactTurnID != "" && item.TurnID.String() != exactTurnID {
			continue
		}
		for _, attachment := range item.Attachments {
			if matches(attachment) {
				return attachment, item.TurnID.String(), nil
			}
		}
	}
	return flruntime.MessageAttachment{}, "", sql.ErrNoRows
}
