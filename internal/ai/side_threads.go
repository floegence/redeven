package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"math"
	"strconv"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

func (s *Service) sideThreadParent(ctx context.Context, meta *session.Meta, parent string) (*threadstore.ThreadSettings, error) {
	if _, scoped := pluginScope(ctx); scoped || meta == nil || meta.UserPublicID == "" {
		return nil, sql.ErrNoRows
	}
	p, err := s.threadSettingsForRead(ctx, meta, parent)
	if err != nil {
		return nil, err
	}
	if p == nil || p.ParentThreadID != "" || p.SideOfThreadID != "" {
		return nil, sql.ErrNoRows
	}
	ordinary, err := s.ordinaryThreadSettings(ctx, []threadstore.ThreadSettings{*p})
	if err != nil {
		return nil, err
	}
	if len(ordinary) != 1 {
		return nil, sql.ErrNoRows
	}
	return p, nil
}

func (s *Service) sideThreadAccess(ctx context.Context, meta *session.Meta, parent, child string) (context.Context, error) {
	if _, err := s.sideThreadParent(ctx, meta, parent); err != nil {
		return nil, err
	}
	bound, err := s.threadsDB.BindSideThread(ctx, meta.EndpointID, meta.NamespacePublicID, parent, child)
	if err != nil {
		return nil, err
	}
	return context.WithValue(bound, sideSessionKey{}, sideSession{user: meta.UserPublicID, endpoint: meta.EndpointID, namespace: meta.NamespacePublicID, parent: parent, child: child}), nil
}

type sideSessionKey struct{}
type sideSession struct{ user, endpoint, namespace, parent, child string }

func sideSessionFromContext(ctx context.Context) (sideSession, bool) {
	if ctx == nil {
		return sideSession{}, false
	}
	side, ok := ctx.Value(sideSessionKey{}).(sideSession)
	return side, ok
}

type runScopeBinder func(context.Context) (context.Context, error)

func (bind runScopeBinder) apply(ctx context.Context) (context.Context, error) {
	if bind == nil {
		return ctx, nil
	}
	return bind(ctx)
}

func (s *Service) runScopeForThread(ctx context.Context, meta *session.Meta, settings *threadstore.ThreadSettings) (runScopeBinder, error) {
	side, scoped := sideSessionFromContext(ctx)
	if settings.SideOfThreadID == "" && !scoped {
		return nil, nil
	}
	if !scoped || side.child != settings.ThreadID || side.parent != settings.SideOfThreadID || side.user != meta.UserPublicID || side.endpoint != meta.EndpointID || side.namespace != meta.NamespacePublicID {
		return nil, errReadPermissionDenied
	}
	principal := *meta
	return func(ctx context.Context) (context.Context, error) {
		return s.sideThreadAccess(ctx, &principal, side.parent, side.child)
	}, nil
}

// Only engine bootstrap may recover the parent from a destination identity.
// A public handler must always supply and authorize the parent itself.
func (s *Service) bindSideExecution(ctx context.Context, meta *session.Meta, request flruntime.AgentRequest) (context.Context, error) {
	settings, err := s.threadsDB.GetThreadSettingsByCanonicalThreadID(ctx, request.ThreadID.String())
	if err != nil {
		return nil, err
	}
	if settings == nil || settings.SideOfThreadID == "" {
		return ctx, nil
	}
	a, err := s.executionAuthorityForRequest(ctx, request)
	if err != nil {
		return nil, err
	}
	if a == nil || a.ThreadID != settings.ThreadID || a.UserPublicID != meta.UserPublicID || a.EndpointID != meta.EndpointID || a.NamespacePublicID != meta.NamespacePublicID || a.EndpointID != settings.EndpointID || a.NamespacePublicID != settings.NamespacePublicID {
		return nil, threadstore.ErrExecutionAuthorityConflict
	}
	return s.sideThreadAccess(ctx, meta, settings.SideOfThreadID, settings.ThreadID)
}

func (s *Service) sideForkUploads(ctx context.Context, meta *session.Meta, parent, child string) ([]threadstore.ForkUpload, error) {
	reader, ok := s.threadRuntime.(flruntime.ThreadReferenceAttachmentReader)
	if !ok {
		return nil, flruntime.ErrUnsupportedStoreCapability
	}
	items, err := reader.ReadReferenceAttachments(ctx, identity.ThreadID(child))
	if err != nil {
		return nil, err
	}
	owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		return nil, err
	}
	for _, item := range items {
		if isToolMediaRef(item.ResourceRef) {
			continue
		}
		id, _, err := immutableUploadIdentityFromFloretResourceRef(item.ResourceRef)
		if err != nil {
			return nil, err
		}
		rec, err := s.threadsDB.GetCatalogThreadUpload(ctx, owner.EndpointID, parent, id)
		if err != nil {
			return nil, err
		}
		if rec == nil || rec.OwnerUserHash != owner.OwnerUserHash {
			return nil, sql.ErrNoRows
		}
	}
	return forkUploadDescriptors(items)
}

type StartSideTurnRequest struct {
	ClientRequestID   string            `json:"client_request_id"`
	Nonce             string            `json:"nonce"`
	StorageGeneration string            `json:"storage_generation,omitempty"`
	Question          string            `json:"question"`
	Passages          []SideTurnPassage `json:"passages,omitempty"`
	AttachmentIDs     []string          `json:"attachment_ids,omitempty"`
	StagingScopeID    string            `json:"staging_scope_id,omitempty"`
	StagingCapability string            `json:"-"`
}

type SideTurnPassage struct {
	ItemID string `json:"item_id"`
	Label  string `json:"label"`
	Text   string `json:"text"`
}

// The client freezes these fields and a fresh nonce once per submit. Length
// framing counts UTF-8 bytes. No JSON key order, whitespace normalization or
// product-side idempotency ledger is part of the protocol.
func (req StartSideTurnRequest) boundRequestID(parent string) string {
	h := sha256.New()
	field := func(v string) {
		var length [8]byte
		binary.BigEndian.PutUint64(length[:], uint64(len(v)))
		h.Write(length[:])
		h.Write([]byte(v))
	}
	for _, v := range []string{"flower.side-turn.v1", req.Nonce, parent, req.StorageGeneration, req.Question, req.StagingScopeID, strconv.Itoa(len(req.Passages))} {
		field(v)
	}
	for _, p := range req.Passages {
		field(p.ItemID)
		field(p.Label)
		field(p.Text)
	}
	field(strconv.Itoa(len(req.AttachmentIDs)))
	for _, id := range req.AttachmentIDs {
		field(id)
	}
	return "side1-" + hex.EncodeToString(h.Sum(nil))
}

func (req StartSideTurnRequest) frozenInput(parent string) (RunInput, error) {
	if !validClientRequestID(req.Nonce) || req.Nonce != strings.TrimSpace(req.Nonce) || req.ClientRequestID != req.boundRequestID(parent) {
		return RunInput{}, ErrTurnIdempotencyConflict
	}
	if strings.TrimSpace(req.Question) == "" {
		return RunInput{}, errors.New("a side question is required")
	}
	if err := validateInlineTurnText(req.Question); err != nil {
		return RunInput{}, err
	}
	input := RunInput{Text: req.Question}
	if len(req.Passages) > 0 {
		action := &ContextActionEnvelope{SchemaVersion: ContextActionSchemaVersion, ActionID: contextActionAskFlowerID, Provider: contextActionFlowerProvider, Target: ContextActionTarget{TargetID: "current", Locality: contextActionLocalityAuto}, Source: ContextActionSource{Surface: contextActionSurfaceComposer}, Presentation: ContextActionPresentation{Label: "Quoted passage", Priority: 100}}
		for _, p := range req.Passages {
			if p.ItemID == "" {
				return RunInput{}, ErrInvalidContextAction
			}
			action.Context = append(action.Context, ContextActionContextItem{Kind: contextActionKindReferenceSnapshot, ReferenceSnapshot: &ContextActionReferenceSnapshot{Kind: "text", Label: p.Label, Text: p.Text}})
		}
		var err error
		input.ContextAction, err = normalizeAskFlowerContextActionEnvelope(action)
		if err != nil {
			return RunInput{}, err
		}
	}
	for _, id := range req.AttachmentIDs {
		if !validUploadID(id) {
			return RunInput{}, errors.New("invalid attachment identity")
		}
		input.Attachments = append(input.Attachments, RunAttachmentIn{AttachmentID: id})
	}
	return input, nil
}

func sideRequestKey(kind, clientID string) string {
	h := sha256.Sum256([]byte(clientID))
	return "side-" + kind + "-" + hex.EncodeToString(h[:])
}

// startSideTurn assigns the same digest to disjoint fork/send namespaces.
// Neither the catalog row nor an upload claim proves that the first send ran.
func (s *Service) sideFirstInput(ctx context.Context, parent, child string) (flruntime.UserInput, bool, error) {
	id := identity.ThreadID(child)
	origins, ok := s.threadRuntime.(flruntime.ThreadForkOriginReader)
	if !ok {
		return flruntime.UserInput{}, false, flruntime.ErrUnsupportedStoreCapability
	}
	origin, found, err := origins.ReadForkOrigin(ctx, id)
	if err != nil {
		return flruntime.UserInput{}, false, err
	}
	digest, ok := strings.CutPrefix(string(origin.RequestKey), "side-fork-")
	if !found || !origin.ReferenceHistory || origin.SourceThreadID.String() != parent || !ok || len(digest) != 64 {
		return flruntime.UserInput{}, false, threadstore.ErrCanonicalThreadSettingsConflict
	}
	if _, err := hex.DecodeString(digest); err != nil {
		return flruntime.UserInput{}, false, threadstore.ErrCanonicalThreadSettingsConflict
	}
	sends, ok := s.threadRuntime.(flruntime.ThreadSendReader)
	if !ok {
		return flruntime.UserInput{}, false, flruntime.ErrUnsupportedStoreCapability
	}
	return sends.LookupSend(ctx, flruntime.LookupSendInput{ThreadID: id, RequestKey: flruntime.RequestKey("side-send-" + digest)})
}

// OpenSideThread binds a single published destination. Transports reuse
// ordinary history/send/stop operations only under this returned context.
func (s *Service) OpenSideThread(ctx context.Context, meta *session.Meta, parent, child string) (context.Context, error) {
	bound, err := s.sideThreadAccess(ctx, meta, parent, child)
	if err != nil {
		return nil, err
	}
	_, found, err := s.sideFirstInput(bound, parent, child)
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, sql.ErrNoRows
	}
	return bound, nil
}

func (s *Service) ListSideThreads(ctx context.Context, meta *session.Meta, parent string, limit int, after string) (*ListThreadsResponse, error) {
	if _, err := s.sideThreadParent(ctx, meta, parent); err != nil {
		return nil, err
	}
	if limit <= 0 {
		limit = 20
	}
	limit = min(limit, 100)
	position := int64(math.MaxInt64)
	if after != "" {
		bound, err := s.OpenSideThread(ctx, meta, parent, after)
		if err != nil {
			return nil, err
		}
		anchor, err := s.threadsDB.GetThreadSettings(bound, meta.EndpointID, after)
		if err != nil {
			return nil, err
		}
		if anchor == nil {
			return nil, sql.ErrNoRows
		}
		position = max(anchor.SettingsCreatedAtUnixMs, anchor.InteractionAtUnixMs)
	}
	out := &ListThreadsResponse{Threads: []ThreadView{}}
	for {
		page, err := s.threadsDB.SideSettingsPage(ctx, meta.EndpointID, meta.NamespacePublicID, parent, position, after, limit+1)
		if err != nil {
			return nil, err
		}
		for _, settings := range page {
			after, position = settings.ThreadID, max(settings.SettingsCreatedAtUnixMs, settings.InteractionAtUnixMs)
			bound, err := s.threadsDB.BindSideThread(ctx, meta.EndpointID, meta.NamespacePublicID, parent, after)
			if err != nil {
				return nil, err
			}
			first, found, err := s.sideFirstInput(bound, parent, after)
			if err != nil {
				return nil, err
			}
			if !found {
				continue
			}
			if len(out.Threads) == limit {
				out.NextCursor = out.Threads[limit-1].ThreadID
				return out, nil
			}
			summary, err := threadSummaryFromRuntime(bound, s.threadRuntime, identity.ThreadID(after))
			if err != nil {
				return nil, err
			}
			view, err := s.threadViewFromSummary(bound, &settings, summary)
			if err != nil {
				return nil, err
			}
			if strings.TrimSpace(view.Title) == "" {
				title := []rune(strings.TrimSpace(first.Text))
				view.Title = string(title[:min(len(title), 80)])
			}
			out.Threads = append(out.Threads, view)
		}
		if len(page) < limit+1 {
			return out, nil
		}
	}
}

func (s *Service) StartSideTurn(ctx context.Context, meta *session.Meta, parent string, req StartSideTurnRequest) (SendUserTurnResponse, error) {
	var empty SendUserTurnResponse
	if err := requireRWX(meta); err != nil {
		return empty, err
	}
	if req.StorageGeneration != s.storageGeneration {
		return empty, ErrFlowerStorageRestored
	}
	if _, err := s.sideThreadParent(ctx, meta, parent); err != nil {
		return empty, err
	}
	input, err := req.frozenInput(parent)
	if err != nil {
		return empty, err
	}
	unlock, err := s.lockSideThreadFamily(ctx, meta.EndpointID, parent)
	if err != nil {
		return empty, err
	}
	defer unlock()
	dest, err := s.ForkThreadWithOptions(ctx, meta, parent, ForkThreadRequest{sideThread: true, ClientRequestID: sideRequestKey("fork", req.ClientRequestID)})
	if err != nil {
		return empty, err
	}
	bound, err := s.sideThreadAccess(ctx, meta, parent, dest.ThreadID)
	if err != nil {
		return empty, err
	}
	ack, err := s.SendUserTurn(bound, meta, SendUserTurnRequest{ThreadID: dest.ThreadID, ClientRequestID: sideRequestKey("send", req.ClientRequestID), StorageGeneration: req.StorageGeneration, Input: input, StagingScopeID: req.StagingScopeID, StagingCapability: req.StagingCapability})
	if err != nil {
		return empty, err
	}
	ack.ClientRequestID = req.ClientRequestID
	return ack, nil
}
