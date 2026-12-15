package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math"
	"strconv"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

var ErrSideCreationDisabled = errors.New("new side conversations are disabled")
var ErrSideParentWorkspaceBusy = errors.New("the parent workspace is in use")
var ErrSideWorkingFilesNotPrepared = errors.New("side conversation not created: could not prepare working files")

func (s *Service) sideCreationEnabled() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.cfg.IsSideThreadCreationEnabled()
}

// Catalog projections have already excluded all managed conversations in a batch.
type ordinaryCatalogPageKey struct{}

func (s *Service) sideCapability(ctx context.Context, th *threadstore.ThreadSettings) (string, error) {
	if _, plugin := pluginScope(ctx); plugin || th.ParentThreadID != "" || th.SideOfThreadID != "" || s.threadRuntime == nil {
		return "", nil
	}
	if _, supported := s.threadRuntime.(flruntime.ThreadForkOriginReader); !supported {
		return "", nil
	}
	if known, _ := ctx.Value(ordinaryCatalogPageKey{}).(bool); !known && (s.pluginCreation != nil || s.pluginFlower != nil) {
		ordinary, err := s.ordinaryThreadSettings(ctx, []threadstore.ThreadSettings{*th})
		if err != nil || len(ordinary) == 0 {
			return "", err
		}
	}
	if s.sideCreationEnabled() {
		return "create", nil
	}
	return "existing_only", nil
}

func (s *Service) sideThreadParent(ctx context.Context, meta *session.Meta, parent string) (*threadstore.ThreadSettings, error) {
	if _, scoped := pluginScope(ctx); scoped || sideCreator(meta) == "" {
		return nil, sql.ErrNoRows
	}
	p, err := s.historySettingsForRead(ctx, meta, parent)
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
	if p.EndpointID != meta.EndpointID {
		live, err := s.currentSharedSession(ctx, meta)
		if err != nil || !s.readsSharedLocalRoots(ctx, live) || sideCreator(meta) != sideCreator(live) || s.writesSharedWorkspace(ctx, meta) && !s.writesSharedWorkspace(ctx, live) {
			return nil, sql.ErrNoRows
		}
	}
	return p, nil
}

func (s *Service) sideThreadParentForWrite(ctx context.Context, meta *session.Meta, parent string) (*threadstore.ThreadSettings, error) {
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	p, err := s.sideThreadParent(ctx, meta, parent)
	if err != nil {
		return nil, err
	}
	if p.EndpointID != meta.EndpointID {
		if _, err := s.currentSharedWorkspaceSession(ctx, meta); err != nil {
			return nil, err
		}
	}
	return p, nil
}

func (s *Service) sideThreadAccess(ctx context.Context, meta *session.Meta, parent, child string) (context.Context, error) {
	p, err := s.sideThreadParent(ctx, meta, parent)
	if err != nil {
		return nil, err
	}
	return s.bindSidePrincipal(ctx, meta, p, child)
}

func sideCreator(meta *session.Meta) string {
	owner := meta.PersonalOwner()
	if owner.Environment == "" || owner.Namespace == "" || strings.TrimSpace(owner.User) != owner.User {
		return ""
	}
	return owner.User
}

func sideUserHash(user string) string {
	digest := sha256.Sum256([]byte(user))
	return hex.EncodeToString(digest[:])
}

func (s *Service) bindSidePrincipal(ctx context.Context, meta *session.Meta, p *threadstore.ThreadSettings, child string) (context.Context, error) {
	parent := p.ThreadID
	bound, err := s.threadsDB.BindSideThread(ctx, p.EndpointID, p.NamespacePublicID, parent, child)
	if err != nil {
		return nil, err
	}
	settings, err := s.threadsDB.GetThreadSettings(bound, p.EndpointID, child)
	if err != nil {
		return nil, err
	}
	creator := sideCreator(meta)
	if settings == nil || creator == "" {
		return nil, sql.ErrNoRows
	}
	if settings.SideUserPublicID == "" {
		// Legacy authority records identify the transport user. A distinct
		// personal profile cannot use that identity to claim an older row.
		if creator != meta.UserPublicID || meta.EndpointID != p.EndpointID || meta.NamespacePublicID != p.NamespacePublicID {
			return nil, sql.ErrNoRows
		}
		if _, found, err := s.sideFirstInput(bound, parent, child); err != nil || !found {
			if err != nil {
				return nil, err
			}
			return nil, sql.ErrNoRows
		}
		key, err := s.sideFirstSendKey(bound, parent, child)
		if err != nil {
			return nil, err
		}
		ok, err := s.threadsDB.RecoverSidePrincipal(bound, meta.EndpointID, meta.NamespacePublicID, parent, child, meta.UserPublicID, string(key))
		if err != nil {
			return nil, err
		}
		if !ok {
			return nil, sql.ErrNoRows
		}
	} else if settings.SideUserPublicID != creator {
		return nil, sql.ErrNoRows
	}
	return context.WithValue(bound, sideSessionKey{}, sideSession{creator: creator, user: meta.UserPublicID, endpoint: meta.EndpointID, namespace: meta.NamespacePublicID, parent: parent, child: child, storageEndpoint: p.EndpointID, storageNamespace: p.NamespacePublicID, channel: meta.ChannelID}), nil
}

type sideSessionKey struct{}
type sideSession struct{ creator, user, endpoint, namespace, parent, child, storageEndpoint, storageNamespace, channel string }

func (side sideSession) matches(meta *session.Meta) bool {
	return meta != nil && side.creator == sideCreator(meta) && side.user == meta.UserPublicID && side.endpoint == meta.EndpointID && side.namespace == meta.NamespacePublicID && side.channel == meta.ChannelID
}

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
	if !scoped || side.child != settings.ThreadID || side.parent != settings.SideOfThreadID || !side.matches(meta) || side.storageEndpoint != settings.EndpointID || side.storageNamespace != settings.NamespacePublicID {
		return nil, errReadPermissionDenied
	}
	principal := *meta
	return func(ctx context.Context) (context.Context, error) {
		if _, err := s.sideThreadParentForWrite(ctx, &principal, side.parent); err != nil {
			return nil, err
		}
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
	if a == nil || a.ThreadID != settings.ThreadID || a.UserPublicID != meta.UserPublicID || a.EndpointID != meta.EndpointID || a.NamespacePublicID != meta.NamespacePublicID || a.ChannelID != meta.ChannelID {
		return nil, threadstore.ErrExecutionAuthorityConflict
	}
	p, err := s.sideThreadParentForWrite(ctx, meta, settings.SideOfThreadID)
	if err != nil || p.EndpointID != settings.EndpointID || p.NamespacePublicID != settings.NamespacePublicID {
		return nil, threadstore.ErrExecutionAuthorityConflict
	}
	return s.bindSidePrincipal(ctx, meta, p, settings.ThreadID)
}

func (s *Service) sideForkUploads(ctx context.Context, meta *session.Meta, source *threadstore.ThreadSettings, child string) ([]threadstore.ForkUpload, error) {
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
		rec, err := s.threadsDB.GetCatalogThreadUpload(ctx, source.EndpointID, source.ThreadID, id)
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
	// Omitted by existing clients, whose requests always include a file copy.
	ContextOnly       bool              `json:"context_only,omitempty"`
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
	ItemID        string `json:"item_id"`
	SourceSHA256  string `json:"source_sha256"`
	ReuseSnapshot bool   `json:"reuse_snapshot,omitempty"`
	Label         string `json:"label"`
	Text          string `json:"text"`
}

// SideTurnAdmission acknowledges one canonical acceptance, not its current presentation.
type SideTurnAdmission struct {
	ParentID     string      `json:"parent_id"`
	ChildID      string      `json:"child_id"`
	FirstTurnAck SideTurnAck `json:"first_turn_ack"`
}

type SideTurnAck struct {
	ClientRequestID string `json:"client_request_id"`
	Kind            string `json:"kind"`
	TurnID          string `json:"turn_id,omitempty"`
	RunID           string `json:"run_id,omitempty"`
}

func (r SendUserTurnResponse) SideAdmission(parent string) SideTurnAdmission {
	return SideTurnAdmission{ParentID: parent, ChildID: r.ThreadID, FirstTurnAck: r.sideAck()}
}

func (r SendUserTurnResponse) sideAck() SideTurnAck {
	return SideTurnAck{ClientRequestID: r.ClientRequestID, Kind: r.Kind, TurnID: r.TurnID, RunID: r.RunID}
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
	prefix := "side1-"
	if req.ContextOnly {
		prefix = "side2-"
		field("flower.side-turn.v2")
		field("context_only")
	} else {
		field("flower.side-turn.v1")
	}
	for _, v := range []string{req.Nonce, parent, req.StorageGeneration, req.Question, req.StagingScopeID, strconv.Itoa(len(req.Passages))} {
		field(v)
	}
	for _, p := range req.Passages {
		field(p.ItemID)
		field(p.SourceSHA256)
		field(strconv.FormatBool(p.ReuseSnapshot))
		field(p.Label)
		field(p.Text)
	}
	field(strconv.Itoa(len(req.AttachmentIDs)))
	for _, id := range req.AttachmentIDs {
		field(id)
	}
	return prefix + hex.EncodeToString(h.Sum(nil))
}

func (req StartSideTurnRequest) frozenInput(parent string) (RunInput, error) {
	if !validClientRequestID(req.Nonce) || req.Nonce != strings.TrimSpace(req.Nonce) || req.ClientRequestID != req.boundRequestID(parent) {
		return RunInput{}, ErrTurnIdempotencyConflict
	}
	if !hasVisibleFlowerText(req.Question) && len(req.AttachmentIDs)+len(req.Passages) == 0 {
		return RunInput{}, errors.New("a side question is required")
	}
	if err := validateInlineTurnText(req.Question); err != nil {
		return RunInput{}, err
	}
	input := RunInput{Text: req.Question}
	if len(req.Passages) > 0 {
		action := &ContextActionEnvelope{SchemaVersion: ContextActionSchemaVersion, ActionID: contextActionAskFlowerID, Provider: contextActionFlowerProvider, Target: ContextActionTarget{TargetID: "current", Locality: contextActionLocalityAuto}, Source: ContextActionSource{Surface: contextActionSurfaceComposer}, Presentation: ContextActionPresentation{Label: "Quoted passage", Priority: 100}}
		for _, p := range req.Passages {
			if p.ItemID == "" || len(p.SourceSHA256) != 64 {
				return RunInput{}, ErrInvalidContextAction
			}
			if _, err := hex.DecodeString(p.SourceSHA256); err != nil {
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

var ErrSidePassageChanged = errors.New("the selected message changed; confirm the saved passage or select again")

// Index identifies the passage in the submitted command, not a current history position.
type SidePassageChangedError struct{ Index int }

func (*SidePassageChangedError) Error() string { return ErrSidePassageChanged.Error() }
func (*SidePassageChangedError) Unwrap() error { return ErrSidePassageChanged }

func (s *Service) checkSidePassages(ctx context.Context, meta *session.Meta, parent string, passages []SideTurnPassage) error {
	for i, p := range passages {
		if p.ReuseSnapshot {
			continue
		}
		scope, err := s.flowerHistoryScope(ctx, meta, parent)
		if err != nil {
			return err
		}
		reader, ok := s.threadRuntime.(flruntime.ThreadItemPageReader)
		if !ok {
			return flruntime.ErrUnsupportedStoreCapability
		}
		page, err := reader.ItemPage(ctx, scope, flruntime.ThreadItemPageInput{ThreadID: identity.ThreadID(parent), AnchorID: p.ItemID, Direction: flruntime.ThreadWindowAround, Limit: 1})
		if errors.Is(err, threadquery.ErrRecordUnavailable) {
			return &SidePassageChangedError{Index: i}
		}
		if err != nil {
			return err
		}
		if len(page.Items) != 1 || page.Items[0].ID != p.ItemID {
			return &SidePassageChangedError{Index: i}
		}
		item := page.Items[0]
		if item.Live || item.Kind != flruntime.ThreadItemUser && item.Kind != flruntime.ThreadItemAssistant {
			return ErrInvalidContextAction
		}
		text := item.Text
		if item.Body != nil {
			raw, err := s.GetFlowerHistoryItem(ctx, meta, parent, p.ItemID)
			if err != nil {
				return err
			}
			var public struct {
				Text string `json:"text"`
			}
			if err := json.Unmarshal(raw, &public); err != nil {
				return err
			}
			text = public.Text
		}
		sum := sha256.Sum256([]byte(text))
		if hex.EncodeToString(sum[:]) != p.SourceSHA256 {
			return &SidePassageChangedError{Index: i}
		}
	}
	return nil
}

// startSideTurn assigns the same digest to disjoint fork/send namespaces.
// Neither the catalog row nor an upload claim proves that the first send ran.
func (s *Service) sideFirstSendKey(ctx context.Context, parent, child string) (flruntime.RequestKey, error) {
	id := identity.ThreadID(child)
	origins, ok := s.threadRuntime.(flruntime.ThreadForkOriginReader)
	if !ok {
		return "", flruntime.ErrUnsupportedStoreCapability
	}
	origin, found, err := origins.ReadForkOrigin(ctx, id)
	if err != nil {
		return "", err
	}
	digest, ok := strings.CutPrefix(string(origin.RequestKey), "side-fork-")
	if !found || !origin.ReferenceHistory || origin.SourceThreadID.String() != parent || !ok || len(digest) != 64 {
		return "", threadstore.ErrCanonicalThreadSettingsConflict
	}
	if _, err := hex.DecodeString(digest); err != nil {
		return "", threadstore.ErrCanonicalThreadSettingsConflict
	}
	return flruntime.RequestKey("side-send-" + digest), nil
}

func (s *Service) sideFirstInput(ctx context.Context, parent, child string) (flruntime.UserInput, bool, error) {
	key, err := s.sideFirstSendKey(ctx, parent, child)
	if err != nil {
		return flruntime.UserInput{}, false, err
	}
	sends, ok := s.threadRuntime.(flruntime.ThreadSendReader)
	if !ok {
		return flruntime.UserInput{}, false, flruntime.ErrUnsupportedStoreCapability
	}
	return sends.LookupSend(ctx, flruntime.LookupSendInput{ThreadID: identity.ThreadID(child), RequestKey: key})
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
	p, err := s.sideThreadParent(ctx, meta, parent)
	if err != nil {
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
		anchor, err := s.threadsDB.GetThreadSettings(bound, p.EndpointID, after)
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
		page, err := s.threadsDB.SideSettingsPage(ctx, p.EndpointID, p.NamespacePublicID, parent, sideCreator(meta), position, after, limit+1)
		if err != nil {
			return nil, err
		}
		for _, settings := range page {
			after, position = settings.ThreadID, max(settings.SettingsCreatedAtUnixMs, settings.InteractionAtUnixMs)
			bound, err := s.bindSidePrincipal(ctx, meta, p, after)
			if errors.Is(err, sql.ErrNoRows) || errors.Is(err, flruntime.ErrThreadDeleted) {
				continue
			}
			if err != nil {
				return nil, err
			}
			first, found, err := s.sideFirstInput(bound, parent, after)
			if errors.Is(err, flruntime.ErrThreadDeleted) {
				continue
			}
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
			if settings.EndpointID != meta.EndpointID {
				limitSharedThreadMetadata(&view, s.writesSharedWorkspace(ctx, meta))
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
	p, err := s.sideThreadParentForWrite(ctx, meta, parent)
	if err != nil {
		return empty, err
	}
	input, err := req.frozenInput(parent)
	if err != nil {
		return empty, err
	}
	unlock, err := s.lockSideThreadFamily(ctx, p.EndpointID, parent)
	if err != nil {
		return empty, err
	}
	defer unlock()
	fork := ForkThreadRequest{
		sideThread: true, sideContextOnly: req.ContextOnly, sidePassages: req.Passages,
		ClientRequestID: sideRequestKey("fork", req.ClientRequestID),
	}
	draftTarget := "side-draft:" + parent + ":" + req.Nonce
	if len(req.AttachmentIDs) != 0 || req.StagingScopeID != "" || req.StagingCapability != "" {
		if len(req.AttachmentIDs) == 0 || req.StagingScopeID == "" || req.StagingCapability == "" || !validUploadStagingTargetID(draftTarget) {
			return empty, errors.New("side attachments require their draft staging scope")
		}
		// A new fork must not capture the parent for an invalid draft. An
		// accepted replay no longer needs a live staging capability.
		fork.validateSideDraft = func() error {
			_, _, err := s.prepareUserTurnForTarget(ctx, meta, meta.EndpointID, draftTarget, "", input, req.StagingScopeID, req.StagingCapability)
			return err
		}
	}
	dest, err := s.ForkThreadWithOptions(ctx, meta, parent, fork)
	if err != nil {
		return empty, err
	}
	bound, err := s.sideThreadAccess(ctx, meta, parent, dest.ThreadID)
	if err != nil {
		return empty, err
	}
	ack, err := s.admitScopedUserTurn(bound, meta, SendUserTurnRequest{ThreadID: dest.ThreadID, ClientRequestID: sideRequestKey("send", req.ClientRequestID), StorageGeneration: req.StorageGeneration, Input: input, StagingScopeID: req.StagingScopeID, StagingCapability: req.StagingCapability}, draftTarget)
	if err != nil {
		return empty, err
	}
	ack.ClientRequestID = req.ClientRequestID
	return ack, nil
}
