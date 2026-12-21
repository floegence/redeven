package ai

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"sync"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/logsafe"
	"github.com/floegence/redeven/internal/session"
)

const (
	flowerLiveMaxSubscribersPerEndpoint = 256
	flowerLiveBaselinePageLimit         = 25
	flowerLiveSubscriberBatchLimit      = 16
	flowerLivePendingFrameByteLimit     = 1 << 20
	flowerLiveFragmentByteLimit         = 32 << 10
	flowerLiveFrameByteLimit            = 64 << 10
	flowerLiveEnvelopeByteLimit         = 32 << 20
	flowerLiveGlobalQueuedByteLimit     = 32 << 20
)

var (
	ErrFlowerLiveTooManySubscribers = errors.New("too many Redi live observers")
	ErrFlowerLiveSync               = errors.New("Redi live stream synchronization failed")
)

type flowerLiveSubscriberCloseReason string

const (
	flowerLiveSubscriberCloseClient            flowerLiveSubscriberCloseReason = "client_closed"
	flowerLiveSubscriberCloseService           flowerLiveSubscriberCloseReason = "service_closed"
	flowerLiveSubscriberCloseRuntime           flowerLiveSubscriberCloseReason = "runtime_subscription_invalidated"
	flowerLiveSubscriberCloseOversizedEnvelope flowerLiveSubscriberCloseReason = "oversized_envelope"
	flowerLiveSubscriberCloseEncoding          flowerLiveSubscriberCloseReason = "envelope_encoding_failed"
	flowerLiveSubscriberCloseInitQueueLimit    flowerLiveSubscriberCloseReason = "initialization_queue_limit"
	flowerLiveSubscriberCloseBatchQueueLimit   flowerLiveSubscriberCloseReason = "batch_queue_limit"
	flowerLiveSubscriberCloseByteQueueLimit    flowerLiveSubscriberCloseReason = "byte_queue_limit"
	flowerLiveSubscriberCloseGlobalQueueLimit  flowerLiveSubscriberCloseReason = "global_queue_limit"
	flowerLiveSubscriberCloseSummaryRefresh    flowerLiveSubscriberCloseReason = "summary_refresh_failed"
)

type FlowerLiveStreamKind string

const (
	FlowerLiveStreamReady                 FlowerLiveStreamKind = "ready"
	FlowerLiveStreamSummaryBatch          FlowerLiveStreamKind = "summary.batch"
	FlowerLiveStreamThreadBatch           FlowerLiveStreamKind = "thread.batch"
	FlowerLiveStreamViewerReadState       FlowerLiveStreamKind = "viewer.read_state"
	FlowerLiveStreamComputerFrame         FlowerLiveStreamKind = "computer.frame"
	FlowerLiveStreamComputerStatus        FlowerLiveStreamKind = "computer.status"
	FlowerLiveStreamModelDirectoryChanged FlowerLiveStreamKind = "model_directory.changed"
	FlowerLiveStreamSettingsChanged       FlowerLiveStreamKind = "settings.changed"
)

// Metadata invalidation carries no provider/account data. Each observer reads
// its own authorized projection over the existing workspace transport.
func (s *Service) publishModelDirectoryChanged() {
	s.publishWorkspaceInvalidation(FlowerLiveStreamModelDirectoryChanged)
}

func (s *Service) publishWorkspaceInvalidation(kind FlowerLiveStreamKind) {
	batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: kind})
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, subscriber := range s.flowerLiveSubscribers {
		enqueueFlowerLiveSubscriberLocked(s, subscriber, batch)
	}
}

type FlowerLiveStreamRequest struct{}

type FlowerLiveStreamEnvelope struct {
	WorkspaceReview        *workspaceReviewStatus     `json:"workspace_review,omitempty"`
	HistoryInvalidated     *FlowerHistoryInvalidation `json:"history_invalidated,omitempty"`
	BaselineComplete       *bool                      `json:"baseline_complete,omitempty"`
	ViewerBaselineComplete bool                       `json:"viewer_baseline_complete,omitempty"`
	ReadingRevision        uint64                     `json:"reading_revision,omitempty"`
	Window                 *FlowerHistoryWindow       `json:"window,omitempty"`
	FactsOnly              bool                       `json:"facts_only,omitempty"`
	ObserverID             string                     `json:"observer_id,omitempty"`
	SchemaVersion          int64                      `json:"schema_version"`
	Kind                   FlowerLiveStreamKind       `json:"kind"`
	ThreadID               string                     `json:"thread_id,omitempty"`
	Summaries              []ThreadView               `json:"summaries,omitempty"`
	Update                 *flruntime.ThreadUpdate    `json:"update,omitempty"`
	SubagentUpdate         *flruntime.ThreadUpdate    `json:"subagent_update,omitempty"`
	updateEvidence         *FlowerComputerEvidence
	canRetry               *bool
	Current                *flruntime.ThreadView         `json:"current,omitempty"`
	SubagentCurrent        *flruntime.ThreadView         `json:"subagent_current,omitempty"`
	ChildChange            *FlowerChildChange            `json:"child_change,omitempty"`
	StopScope              *FlowerStopScope              `json:"stop_scope,omitempty"`
	ModelContext           *flruntime.ThreadModelContext `json:"model_context,omitempty"`
	ContextUsage           *FlowerContextUsage           `json:"context_usage,omitempty"`
	ContextCompactions     []FlowerContextCompaction     `json:"context_compactions,omitempty"`
	TimelineDecorations    []FlowerTimelineDecoration    `json:"timeline_decorations,omitempty"`
	ReadStatus             *FlowerThreadReadView         `json:"read_status,omitempty"`
	ComputerFrame          *FlowerComputerFrame          `json:"computer_frame,omitempty"`
	ComputerStatus         *FlowerComputerStatus         `json:"computer_status,omitempty"`
}

type FlowerComputerFrame struct {
	ViewportKey    string           `json:"viewport_key,omitempty"`
	Pointer        *computerPointer `json:"pointer,omitempty"`
	Busy           bool             `json:"busy,omitempty"`
	Suspended      bool             `json:"suspended,omitempty"`
	AssistanceKind string           `json:"assistance_kind,omitempty"`
	ViewerRevision uint64           `json:"viewer_revision"`
	InteractionID  string           `json:"interaction_id,omitempty"`
	FrameID        string           `json:"frame_id,omitempty"`
	ErrorCode      string           `json:"error_code,omitempty"`
	ThreadID       string           `json:"thread_id"`
	SessionID      string           `json:"session_id"`
	TargetID       string           `json:"target_id"`
	ResourceRef    string           `json:"resource_ref,omitempty"`
	SHA256         string           `json:"sha256,omitempty"`
	MIMEType       string           `json:"mime_type"`
	Width          int              `json:"width,omitempty"`
	Height         int              `json:"height,omitempty"`
	Sequence       uint64           `json:"sequence"`
	CapturedAtMS   int64            `json:"captured_at_ms,omitempty"`
}

// FlowerComputerStatus is an ephemeral, target-scoped fact for the current
// workspace. It never becomes thread history or a recovery decision.
type FlowerComputerStatus struct {
	ThreadID      string `json:"thread_id"`
	InteractionID string `json:"interaction_id,omitempty"`
	TargetID      string `json:"target_id"`
	State         string `json:"state"`
	ReasonCode    string `json:"reason_code,omitempty"`
	AtMS          int64  `json:"at_unix_ms"`
}

// PublishFlowerComputerFrame sends only the latest target-scoped frame metadata
// to observers. The frame is ephemeral and never enters the durable timeline.
func (s *Service) PublishFlowerComputerFrame(meta *session.Meta, frame FlowerComputerFrame) error {
	if s == nil || meta == nil {
		return errors.New("invalid computer frame publisher")
	}
	if strings.TrimSpace(frame.ThreadID) == "" {
		return errors.New("computer frame thread is required")
	}
	if frame.InteractionID != "" || frame.FrameID != "" || frame.Pointer != nil || frame.ViewportKey != "" {
		return errors.New("private computer frames require an individual observer")
	}
	audience, ok := s.pluginEventAudience(frame.ThreadID)
	if !ok {
		return ErrFlowerLiveSync
	}
	batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamComputerFrame, ThreadID: frame.ThreadID, ComputerFrame: &frame})
	if batch.err != nil {
		return ErrFlowerLiveSync
	}
	if len(batch.data) > 4096 {
		return errors.New("computer frame metadata is too large")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, subscriber := range s.flowerLiveSubscribers {
		if subscriber.endpointID == meta.EndpointID && subscriber.userPublicID == meta.UserPublicID && subscriber.acceptsPluginAudience(audience) && !subscriber.closed {
			// Media is lossy: a slow viewer gets only the newest frame and
			// never consumes or disconnects the lifecycle queue.
			replaceFlowerLiveSubscriberMediaLocked(s, subscriber, batch)
		}
	}
	return nil
}

func (s *Service) publishFlowerComputerStatus(endpointID string, requested FlowerComputerStatus) {
	if s == nil || s.threadRuntime == nil || strings.TrimSpace(endpointID) == "" || strings.TrimSpace(requested.ThreadID) == "" || strings.TrimSpace(requested.TargetID) == "" {
		return
	}
	current, err := s.threadRuntime.View(context.Background(), identity.ThreadID(strings.TrimSpace(requested.ThreadID)))
	if err != nil {
		return
	}
	for _, status := range s.flowerComputerStatusesForCurrent(context.Background(), current, strings.TrimSpace(requested.TargetID)) {
		s.broadcastFlowerComputerStatus(endpointID, status)
	}
}

func (s *Service) broadcastFlowerComputerStatus(endpointID string, status FlowerComputerStatus) {
	audience, ok := s.pluginEventAudience(status.ThreadID)
	if !ok {
		return
	}
	batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamComputerStatus, ThreadID: status.ThreadID, ComputerStatus: &status})
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, subscriber := range s.flowerLiveSubscribers {
		if subscriber.endpointID == endpointID && subscriber.acceptsPluginAudience(audience) && !subscriber.closed {
			enqueueFlowerLiveSubscriberLocked(s, subscriber, batch)
		}
	}
}

func (s *Service) flowerComputerStatusesForCurrent(ctx context.Context, current flruntime.ThreadView, onlyTarget string) []FlowerComputerStatus {
	return s.flowerComputerStatuses(ctx, &FlowerComputerEvidence{ThreadView: current}, onlyTarget)
}

func (s *Service) flowerComputerStatuses(ctx context.Context, current *FlowerComputerEvidence, onlyTarget string) []FlowerComputerStatus {
	if s == nil || current.ThreadID == "" || s.targetResolver == nil || !s.computerUseEnabled() {
		return nil
	}
	var statuses []FlowerComputerStatus
	for _, interaction := range current.Interactions {
		if interaction.Resolved || interaction.Kind != flruntime.ThreadInteractionInput {
			continue
		}
		call, computer, err := controlCallForEvidence(current.lookup(interaction))
		if err != nil || !computer || onlyTarget != "" && call.TargetID != onlyTarget {
			continue
		}
		target, resolveErr := s.targetResolver.ResolveTarget(ctx, call.TargetID)
		status := FlowerComputerStatus{ThreadID: current.ThreadID.String(), InteractionID: interaction.ID, TargetID: call.TargetID, AtMS: time.Now().UnixMilli()}
		if resolveErr != nil {
			status.State, status.ReasonCode = "unavailable", "target_closed"
		} else if !target.Ready {
			status.State, status.ReasonCode = "unavailable", computerStatusReason(target.State)
		} else {
			status.State = "available"
		}
		statuses = append(statuses, status)
	}
	return statuses
}

func computerStatusReason(state string) string {
	switch strings.TrimSpace(state) {
	case "connection_required":
		return "connection_required"
	case "target_closed", "stopped":
		return "target_closed"
	case "source_fault":
		return "source_fault"
	default:
		return "target_unavailable"
	}
}

type FlowerLiveStreamFrame struct {
	Kind FlowerLiveStreamKind
	Data []byte
}

// Large public envelopes use bounded fragments; small batches carry direct JSON.
// Fragmentation happens after the public projection has removed private fields.
type FlowerLiveStreamFragment struct {
	EnvelopeID    string `json:"envelope_id"`
	FragmentIndex int    `json:"fragment_index"`
	FragmentCount int    `json:"fragment_count"`
	TotalBytes    int    `json:"total_bytes"`
	DataBase64    string `json:"data_base64"`
}

type flowerLiveEncodedBatch struct {
	readingRevision     uint64
	kind                FlowerLiveStreamKind
	data                []byte
	id                  string
	err                 error
	route               flowerLiveRoute
	mailbox             string
	readStatus          *FlowerThreadReadView
	baseVersion         uint64
	version             uint64
	current             bool
	refresh             bool
	append              *flowerLiveAppend
	encodingDiagnostics *flowerLiveEncodingDiagnostics
}

type flowerLiveEncodingDiagnostics struct {
	threadID        string
	current         *flowerLiveCurrentEncodingDiagnostics
	subagentCurrent *flowerLiveCurrentEncodingDiagnostics
}

type flowerLiveCurrentEncodingDiagnostics struct {
	threadID    string
	turnID      string
	runID       string
	viewVersion uint64
}

type flowerLiveSubscriber struct {
	readMeta             session.Meta
	sharedHistoryMeta    *session.Meta
	sharedWorkspaceWrite bool
	channelID            string
	canStop              bool
	workspaceFacts       map[identity.ThreadID]flowerWorkspaceStreamStatus
	reader               *FlowerLiveStreamSubscription
	parkedEvents         *temporaryEventCursor // guarded by Service.mu
	namespacePublicID    string
	history              flowerHistoryInterest
	subagentHistory      flowerHistoryInterest
	observerID           string
	observerContext      context.Context
	observerCancel       context.CancelFunc
	observerStop         func() bool
	pluginValidate       func(context.Context) error
	baselineThreadIDs    []string
	baselineNext         *sidebarPageSnapshot
	baselineArrayBytes   int
	viewerMu             sync.Mutex
	viewerRevision       uint64
	viewerRequest        ComputerViewerRequest
	viewerCancel         context.CancelFunc
	viewerStop           func()
	id                   uint64
	endpointID           string
	userPublicID         string
	queue                []*flowerLiveEncodedBatch
	media                chan *flowerLiveEncodedBatch
	pointers             []*flowerLiveEncodedBatch
	lastPointerKind      string
	queuedBytes          int
	mediaBytes           int
	initializing         bool
	baselineReading      bool
	factsRefreshPending  bool
	refreshingFacts      bool
	initial              []*flowerLiveEncodedBatch
	covered              map[flowerLiveRoute]uint64
	pressureLoggedAt     time.Time
	active               *flowerLiveEncodedBatch
	activeIndex          int
	activeAccounted      bool
	wake                 chan struct{}
	closeErr             error
	closed               bool
}

// Only immutable public bytes and bounded routing metadata survive encoding.
// Runtime/private view graphs never belong to a subscriber queue.
type flowerLiveRoute struct {
	threadID string
	wireID   string
	subagent bool
}

type flowerLiveAppend struct {
	readingLeaf    string
	turnID         identity.TurnID
	runID          identity.RunID
	itemID         string
	offset         int
	text           string
	body           *flruntime.ThreadItemBody
	facts          json.RawMessage
	factsKey       [32]byte
	outputTokens   int64
	lastProgressAt time.Time
}

func (batch *flowerLiveEncodedBatch) bytes() int {
	if batch == nil {
		return 0
	}
	size := len(batch.data) + len(batch.route.threadID) + len(batch.route.wireID) + len(batch.mailbox)
	if batch.route.threadID != "" || batch.mailbox != "" {
		size += 256
	}
	if a := batch.append; a != nil {
		size += 256 + len(a.text) + len(a.facts) + len(a.itemID) + len(a.turnID) + len(a.runID) + len(a.readingLeaf)
	}
	return size
}

func (route flowerLiveRoute) bytes() int { return 128 + len(route.threadID) + len(route.wireID) }

type FlowerLiveStreamSubscription struct {
	service    *Service
	subscriber *flowerLiveSubscriber
	closeOnce  sync.Once
	nextMu     sync.Mutex
}

func (s *Service) SubscribeFlowerLiveStream(ctx context.Context, meta *session.Meta, _ FlowerLiveStreamRequest) (*FlowerLiveStreamSubscription, error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	endpointID := strings.TrimSpace(meta.EndpointID)
	userPublicID := strings.TrimSpace(meta.UserPublicID)
	if endpointID == "" || userPublicID == "" {
		return nil, errors.New("invalid Redi live stream request")
	}
	if side, scoped := sideSessionFromContext(ctx); scoped {
		if !side.matches(meta) {
			return nil, errReadPermissionDenied
		}
		// Register before deletion can retire observers for this destination.
		unlock, err := s.lockSideThreadFamily(ctx, side.storageEndpoint, side.parent)
		if err != nil {
			return nil, err
		}
		defer unlock()
		ctx, err = s.OpenSideThread(ctx, meta, side.parent, side.child)
		if err != nil {
			return nil, err
		}
	}
	if scope, scoped := pluginScope(ctx); scoped {
		if _, _, err := s.pluginConversationContext(ctx, meta, scope.Owner, scope.BindingID); err != nil {
			return nil, err
		}
	}

	var sharedMeta *session.Meta
	if _, side := sideSessionFromContext(ctx); !side && s.readsSharedLocalRoots(ctx, meta) {
		copy := *meta
		sharedMeta = &copy
	}
	sharedWrite := sharedMeta != nil && s.writesSharedWorkspace(ctx, meta)
	var sideLease context.Context
	if side, scoped := sideSessionFromContext(ctx); scoped && side.storageEndpoint != endpointID {
		live, err := s.currentSharedSession(ctx, meta)
		if err != nil || !side.matches(live) || !s.readsSharedLocalRoots(ctx, live) {
			return nil, errReadPermissionDenied
		}
		sideLease = live.CloudSession.Lifetime
		sharedWrite = s.writesSharedWorkspace(ctx, meta) && s.writesSharedWorkspace(ctx, live)
	}
	s.mu.Lock()
	if s.flowerLiveSubscribersByEndpoint == nil {
		s.flowerLiveSubscribersByEndpoint = make(map[string]int)
	}
	if s.flowerLiveSubscribersByEndpoint[endpointID] >= flowerLiveMaxSubscribersPerEndpoint {
		s.mu.Unlock()
		return nil, ErrFlowerLiveTooManySubscribers
	}
	if s.flowerLiveSubscribers == nil {
		s.flowerLiveSubscribers = make(map[uint64]*flowerLiveSubscriber)
	}
	s.flowerLiveSubscriberSeq++
	observerContext, observerCancel := context.WithCancel(ctxOrBackground(ctx))
	if sideLease != nil {
		cancel := observerCancel
		stop := context.AfterFunc(sideLease, cancel)
		observerCancel = func() { stop(); cancel() }
	}
	subscriber := &flowerLiveSubscriber{
		readMeta:          *meta,
		sharedHistoryMeta: sharedMeta, sharedWorkspaceWrite: sharedWrite, channelID: meta.ChannelID,
		canStop:    requireRWX(meta) == nil,
		observerID: rand.Text(), observerContext: observerContext, observerCancel: observerCancel,
		id: s.flowerLiveSubscriberSeq, endpointID: endpointID, userPublicID: userPublicID, namespacePublicID: meta.NamespacePublicID,
		media: make(chan *flowerLiveEncodedBatch, 1), wake: make(chan struct{}, 1),
		initializing: true,
	}
	// Cancellation owns subscription lifetime even while the transport is not
	// awaiting Next (for example while a disconnected client is writing).
	subscriber.observerStop = context.AfterFunc(observerContext, func() { closeFlowerLiveSubscription(s, subscriber) })
	subscription := &FlowerLiveStreamSubscription{service: s, subscriber: subscriber}
	subscriber.reader = subscription
	s.flowerLiveSubscribers[subscriber.id] = subscriber
	s.flowerLiveSubscribersByEndpoint[endpointID]++
	s.flowerLiveMetrics.subscriberOpened()
	s.mu.Unlock()

	if s.threadsDB != nil {
		scope := subscriber.sidebarScope()
		var settings []threadstore.ThreadSettings
		var next *sidebarPageSnapshot
		var err error
		if side, scoped := sideSessionFromContext(observerContext); scoped {
			var row *threadstore.ThreadSettings
			row, err = s.threadSettingsForRead(observerContext, meta, side.child)
			if err == nil && (row == nil || row.SideOfThreadID != side.parent || !side.matches(meta)) {
				err = errReadPermissionDenied
			}
			if err == nil {
				settings = []threadstore.ThreadSettings{*row}
			}
		} else {
			settings, next, err = s.sidebarSettingsPage(observerContext, sidebarPageSnapshot{scope: scope}, flowerLiveBaselinePageLimit)
		}
		if err != nil {
			closeFlowerLiveSubscription(s, subscriber)
			return nil, err
		}
		ids := make([]string, len(settings))
		for index, row := range settings {
			ids[index] = row.ThreadID
		}
		s.mu.Lock()
		arrayBytes := cap(ids) * 16
		cost := arrayBytes
		for _, id := range ids {
			cost += len(id)
		}
		if subscriber.closed || subscriber.queuedBytes+cost > flowerLiveEnvelopeByteLimit || s.flowerLiveQueuedBytes+cost > flowerLiveGlobalQueuedByteLimit {
			closeFlowerLiveSubscriberLocked(s, subscriber, flowerLiveSubscriberCloseGlobalQueueLimit)
			s.mu.Unlock()
			return nil, ErrFlowerLiveSync
		}
		subscriber.queuedBytes += cost
		s.flowerLiveQueuedBytes += cost
		subscriber.baselineThreadIDs = ids
		subscriber.baselineNext = next
		subscriber.baselineArrayBytes = arrayBytes
		s.mu.Unlock()
	}
	// The observer is usable before sidebar summaries are read. Keep the frozen
	// inventory and ordered baseline pages, but never put historical work on
	// the transport handshake critical path.
	s.mu.Lock()
	complete := len(subscriber.baselineThreadIDs) == 0
	ready := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamReady, ObserverID: subscriber.observerID, BaselineComplete: &complete, ViewerBaselineComplete: complete})
	if !retainFlowerLiveBatchLocked(s, subscriber, ready) {
		s.mu.Unlock()
		return nil, ErrFlowerLiveSync
	}
	subscriber.initial = append(subscriber.initial, ready)
	if complete {
		finalizeFlowerLiveSubscriberInitializationLocked(s, subscriber)
	}
	s.mu.Unlock()
	return subscription, nil
}

func (subscriber *flowerLiveSubscriber) sidebarScope() sidebarPageScope {
	plugin, _ := pluginScope(subscriber.observerContext)
	project, _ := projectThreadScope(subscriber.observerContext)
	return sidebarPageScope{endpoint: subscriber.endpointID, namespace: subscriber.namespacePublicID, user: subscriber.userPublicID, channel: subscriber.channelID, plugin: plugin, project: project, sharedLocal: subscriber.sharedHistoryMeta != nil}
}

// Each page is read only after the previous page drains. Concurrent events stay
// behind the baseline, preserving the subscription-before-snapshot boundary
// without retaining or waiting for every historical summary before ready.
func (subscription *FlowerLiveStreamSubscription) loadBaselinePage(ctx context.Context) error {
	s, subscriber := subscription.service, subscription.subscriber
	var summaries []ThreadView
	ctx, cancel := context.WithCancel(ctx)
	if scope, scoped := pluginScope(subscriber.observerContext); scoped {
		ctx = context.WithValue(ctx, pluginConversationScopeKey{}, scope)
	}
	if side, scoped := sideSessionFromContext(subscriber.observerContext); scoped {
		bound, err := s.sideThreadAccess(ctx, &subscriber.readMeta, side.parent, side.child)
		if err != nil {
			cancel()
			return err
		}
		ctx = bound
	}
	stop := context.AfterFunc(subscriber.observerContext, cancel)
	defer func() { stop(); cancel() }()
	s.mu.Lock()
	if subscriber.closed {
		s.mu.Unlock()
		return ErrFlowerLiveSync
	}
	count := min(len(subscriber.baselineThreadIDs), flowerLiveBaselinePageLimit)
	ids := append([]string(nil), subscriber.baselineThreadIDs[:count]...)
	next := subscriber.baselineNext
	refresh := subscriber.refreshingFacts
	if refresh && next == nil {
		if side, scoped := sideSessionFromContext(ctx); scoped {
			ids = []string{side.child}
		} else {
			next = &sidebarPageSnapshot{scope: subscriber.sidebarScope()}
		}
	}
	complete := next == nil
	s.mu.Unlock()
	if s.threadsDB != nil {
		settings := make([]threadstore.ThreadSettings, 0, count)
		endpoint, namespace, viewer := subscriber.endpointID, subscriber.namespacePublicID, subscriber.sharedHistoryMeta
		if side, scoped := sideSessionFromContext(ctx); scoped {
			endpoint, namespace, viewer = side.storageEndpoint, side.storageNamespace, &subscriber.readMeta
		}
		for _, id := range ids {
			item, err := s.threadsDB.GetThreadSettings(ctx, endpoint, id)
			if err != nil {
				return err
			}
			expectedNamespace := namespace
			if item == nil && subscriber.sharedHistoryMeta != nil {
				item, err = s.sharedLocalRootForRead(ctx, subscriber.sharedHistoryMeta, id)
				if err != nil {
					return err
				}
				expectedNamespace = session.LocalEnvironmentNamespace
			}
			if item != nil && item.ParentThreadID == "" && item.NamespacePublicID == expectedNamespace {
				settings = append(settings, *item)
			}
		}
		settings, err := s.visibleThreadSettings(ctx, settings)
		if err != nil {
			return err
		}
		if len(ids) == 0 && next != nil {
			settings, next, err = s.sidebarSettingsPage(ctx, *next, flowerLiveBaselinePageLimit)
			if err != nil {
				return err
			}
			complete = next == nil
		}
		page, err := s.threadListFromSettings(ctx, settings, "", viewer)
		if err != nil {
			return err
		}
		summaries = page.Threads
	}
	readState := s.ThreadReadState()
	var boundary *bool
	if !refresh {
		boundary = &complete
	}
	batches := []*flowerLiveEncodedBatch{newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{
		SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamSummaryBatch, Summaries: summaries, ObserverID: subscriber.observerID, BaselineComplete: boundary, ViewerBaselineComplete: !refresh && complete && (len(summaries) == 0 || readState == nil),
	})}
	if readState != nil {
		records, err := readFlowerCatalogRecords(ctx, readState, summaries)
		if err != nil {
			return err
		}
		for index, summary := range summaries {
			seen := records[summary.ThreadID].LastSeenActivityRevision
			status := FlowerReadStatus(summary.FlowerActivity.ActivityRevision, seen)
			batches = append(batches, newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamViewerReadState, ThreadID: summary.ThreadID, ReadStatus: &status, ViewerBaselineComplete: !refresh && complete && index == len(summaries)-1}))
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if subscriber.closed {
		return ErrFlowerLiveSync
	}
	for _, batch := range batches {
		if !retainFlowerLiveBatchLocked(s, subscriber, batch) {
			return ErrFlowerLiveSync
		}
		subscriber.initial = append(subscriber.initial, batch)
	}
	for index, id := range subscriber.baselineThreadIDs[:count] {
		cost := len(id)
		subscriber.queuedBytes -= cost
		s.flowerLiveQueuedBytes -= cost
		subscriber.baselineThreadIDs[index] = ""
	}
	subscriber.queuedBytes -= subscriber.baselineArrayBytes
	s.flowerLiveQueuedBytes -= subscriber.baselineArrayBytes
	subscriber.baselineArrayBytes = 0
	subscriber.baselineThreadIDs = nil
	subscriber.baselineNext = next
	if complete {
		subscriber.refreshingFacts = false
		finalizeFlowerLiveSubscriberInitializationLocked(s, subscriber)
	}
	return nil
}

func (s *Service) refreshPendingComputerStatus(ctx context.Context, meta *session.Meta, targetID string) {
	if s == nil || meta == nil || s.threadRuntime == nil || targetID == "" {
		return
	}
	type reading struct {
		observer *flowerLiveSubscriber
		thread   string
	}
	reads := make(map[reading]bool)
	s.mu.Lock()
	for _, observer := range s.flowerLiveSubscribers {
		if observer.closed || observer.endpointID != meta.EndpointID || observer.namespacePublicID != meta.NamespacePublicID {
			continue
		}
		for _, interest := range []*flowerHistoryInterest{&observer.history, &observer.subagentHistory} {
			if interest.subscription != nil && interest.threadID != "" {
				reads[reading{observer, interest.threadID}] = true
			}
		}
		if viewer := observer.viewerRequest; viewer.ThreadID != "" && viewer.TargetID == targetID && viewer.InteractionID != "" {
			reads[reading{observer, viewer.ThreadID}] = true
		}
	}
	s.mu.Unlock()
	ctx = ctxOrBackground(ctx)
	for request := range reads {
		if ctx.Err() != nil {
			return
		}
		readContext, cancel := context.WithCancel(request.observer.observerContext)
		stop := context.AfterFunc(ctx, cancel)
		s.refreshObservedComputerStatus(readContext, request.observer, request.thread, targetID)
		stop()
		cancel()
	}
}

func (s *Service) refreshObservedComputerStatus(ctx context.Context, observer *flowerLiveSubscriber, threadID, targetID string) {
	scope, err := s.ownedThreadQueryScope(ctx, &observer.readMeta, threadID)
	if err != nil {
		return
	}
	current, window, err := readFlowerHistorySelection(ctx, s.threadRuntime, scope, flruntime.ThreadWindowInput{ThreadID: identity.ThreadID(threadID), Limit: 1, PreviewBytes: 128, ActivityFields: true}, false)
	if err != nil {
		return
	}
	evidence, err := s.flowerHistoryComputerEvidence(ctx, scope, current, window)
	if err != nil || evidence == nil {
		return
	}
	statuses := s.flowerComputerStatuses(ctx, evidence, targetID)
	if len(statuses) == 0 {
		return
	}
	if _, err := s.ownedThreadQueryScope(ctx, &observer.readMeta, threadID); err != nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if observer.closed || ctx.Err() != nil {
		return
	}
	for _, status := range statuses {
		viewer := observer.viewerRequest
		if !(observer.history.subscription != nil && observer.history.threadID == threadID || observer.subagentHistory.subscription != nil && observer.subagentHistory.threadID == threadID || viewer.ThreadID == threadID && viewer.TargetID == targetID && viewer.InteractionID == status.InteractionID) {
			continue
		}
		enqueueFlowerLiveSubscriberLocked(s, observer, newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamComputerStatus, ThreadID: threadID, ComputerStatus: &status}))
	}
}

func finalizeFlowerLiveSubscriberInitializationLocked(service *Service, subscriber *flowerLiveSubscriber) {
	if service == nil || subscriber == nil || subscriber.closed {
		return
	}
	// The paged, byte-budgeted baseline remains a prefix. Concurrent live
	// work uses the same bounded FIFO during and after initialization.
	subscriber.initializing = false
	wakeFlowerLiveSubscriberLocked(subscriber)
}

func (subscriber *flowerLiveSubscriber) readsFlowerParent(endpointID, parentThreadID string) bool {
	return parentThreadID != "" && subscriber.endpointID == endpointID && !subscriber.closed && subscriber.history.threadID == parentThreadID
}

type FlowerChildChange struct {
	ThreadID string                 `json:"thread_id"`
	Count    uint64                 `json:"count"`
	Summary  *FlowerSubagentSummary `json:"summary"`
}

func (s *Service) broadcastFlowerChildChange(endpointID, parentThreadID string, audience flowerEventAudience, change FlowerChildChange) {
	batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{
		SchemaVersion: FlowerLiveSchemaVersion,
		Kind:          FlowerLiveStreamThreadBatch,
		ThreadID:      parentThreadID,
		ChildChange:   &change,
	})
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, subscriber := range s.flowerLiveSubscribers {
		if !subscriber.readsFlowerParent(endpointID, parentThreadID) || !subscriber.acceptsPluginAudience(audience) {
			continue
		}
		enqueueFlowerLiveSubscriberLocked(s, subscriber, batch)
	}
}

func (s *Service) publishFlowerLiveSummary(endpointID string, summary ThreadView) {
	endpointID = strings.TrimSpace(endpointID)
	if s == nil || endpointID == "" || strings.TrimSpace(summary.ThreadID) == "" {
		return
	}
	audience, ok := s.pluginEventAudience(summary.ThreadID)
	if !ok {
		return
	}
	encodeStartedAt := time.Now()
	batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{
		SchemaVersion: FlowerLiveSchemaVersion,
		Kind:          FlowerLiveStreamSummaryBatch,
		Summaries:     []ThreadView{summary},
	})
	s.flowerLiveMetrics.encodeNanoseconds.Add(uint64(time.Since(encodeStartedAt)))
	s.flowerLiveMetrics.batchEncoded(1, len(batch.data))
	fanoutStartedAt := time.Now()
	sharedRoot := s.sharedHistoryEvent(endpointID, summary.ThreadID, audience)
	var sharedReadBatch, sharedWriteBatch *flowerLiveEncodedBatch
	if sharedRoot || audience.sideChild != "" && endpointID == session.LocalEnvironmentEndpoint {
		limitSharedThreadMetadata(&summary, true)
		sharedWriteBatch = newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamSummaryBatch, Summaries: []ThreadView{summary}})
		limitSharedThreadMetadata(&summary, false)
		sharedReadBatch = newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamSummaryBatch, Summaries: []ThreadView{summary}})
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, subscriber := range s.flowerLiveSubscribers {
		if !subscriber.receivesThreadEvent(endpointID, audience, sharedRoot) {
			continue
		}
		selected := batch
		if subscriber.endpointID != endpointID {
			selected = sharedReadBatch
			if subscriber.sharedWorkspaceWrite {
				selected = sharedWriteBatch
			}
		}
		enqueueFlowerLiveSubscriberLocked(s, subscriber, selected)
	}
	s.flowerLiveMetrics.fanoutNanoseconds.Add(uint64(time.Since(fanoutStartedAt)))
}

func (s *Service) publishFlowerReadState(endpointID, threadID string, readStatus FlowerThreadReadView) error {
	if s == nil {
		return errors.New("nil service")
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	if endpointID == "" || threadID == "" {
		return errors.New("invalid Redi viewer read state identity")
	}
	audience, ok := s.pluginEventAudience(threadID)
	if !ok {
		return ErrFlowerLiveSync
	}
	batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{
		SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamViewerReadState,
		ThreadID: threadID, ReadStatus: &readStatus,
	})
	sharedRoot := s.sharedHistoryEvent(endpointID, threadID, audience)
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, subscriber := range s.flowerLiveSubscribers {
		if !subscriber.receivesThreadEvent(endpointID, audience, sharedRoot) {
			continue
		}
		enqueueFlowerLiveSubscriberLocked(s, subscriber, batch)
	}
	return nil
}

func newFlowerLiveEncodedBatch(envelope FlowerLiveStreamEnvelope) *flowerLiveEncodedBatch {
	sampledAt := time.Now()
	data, err := marshalFlowerLiveEnvelopeAt(envelope, sampledAt)
	batch := &flowerLiveEncodedBatch{kind: envelope.Kind, data: data, id: rand.Text(), readingRevision: envelope.ReadingRevision}
	if err != nil {
		batch.err = errors.Join(ErrFlowerLiveSync, err)
		batch.encodingDiagnostics = &flowerLiveEncodingDiagnostics{
			threadID: flowerLiveDiagnosticIdentity(identity.ThreadID(envelope.ThreadID)),
			current:  flowerLiveCurrentEncodingContext(envelope.Current), subagentCurrent: flowerLiveCurrentEncodingContext(envelope.SubagentCurrent),
		}
		return batch
	}
	if envelope.FactsOnly {
		batch.mailbox = "facts:" + envelope.ThreadID
		return batch
	}
	switch envelope.Kind {
	case FlowerLiveStreamSummaryBatch:
		if len(envelope.Summaries) == 1 {
			batch.mailbox = "summary:" + envelope.Summaries[0].ThreadID
		}
	case FlowerLiveStreamViewerReadState:
		batch.mailbox = "read:" + envelope.ThreadID
		if envelope.ReadStatus != nil {
			status := *envelope.ReadStatus
			batch.readStatus = &status
		}
	case FlowerLiveStreamModelDirectoryChanged:
		batch.mailbox = "models"
	case FlowerLiveStreamSettingsChanged:
		batch.mailbox = "settings"
	case FlowerLiveStreamComputerStatus:
		if status := envelope.ComputerStatus; status != nil {
			batch.mailbox = "computer:" + status.ThreadID + ":" + status.InteractionID + ":" + status.TargetID
		}
	case FlowerLiveStreamThreadBatch:
		if envelope.WorkspaceReview != nil {
			batch.mailbox = "workspace_review:" + envelope.ThreadID
		}
		if envelope.StopScope != nil {
			batch.mailbox = "stop_scope:" + envelope.ThreadID
		}
		if envelope.ChildChange != nil {
			batch.mailbox = "child:" + envelope.ThreadID + "\x00" + envelope.ChildChange.ThreadID
		}
		update, current := envelope.Update, envelope.Current
		subagent := envelope.SubagentUpdate != nil || envelope.SubagentCurrent != nil
		if subagent {
			update, current = envelope.SubagentUpdate, envelope.SubagentCurrent
		}
		if update != nil {
			batch.route = flowerLiveRoute{update.ThreadID.String(), envelope.ThreadID, subagent}
			batch.baseVersion, batch.version = update.BaseVersion, update.ViewVersion
			if flowerLiveGrowthOnlyUpdate(update) {
				change := update.Items[0]
				projection := projectFlowerFacts(update.Facts, update.ThreadID.String(), update.TurnID.String(), update.RunID.String(), sampledAt)
				projection.CanRetry = envelope.canRetry
				if envelope.updateEvidence != nil {
					projection.ComputerView = envelope.updateEvidence.view
				}
				facts, _ := json.Marshal(projection)
				append := &flowerLiveAppend{readingLeaf: update.ReadingLeaf, turnID: update.TurnID, runID: update.RunID, itemID: change.ItemID, body: change.Body, facts: facts}
				if change.Append != nil {
					append.offset, append.text = change.Append.OffsetBytes, change.Append.Text
				}
				stableFacts := update.Facts
				if progress := update.Facts.RunProgress; progress != nil && progress.Request != nil {
					progressCopy, requestCopy := *progress, *progress.Request
					append.outputTokens = requestCopy.EstimatedOutputTokens
					if requestCopy.LastProgressAt != nil {
						append.lastProgressAt = *requestCopy.LastProgressAt
					}
					requestCopy.EstimatedOutputTokens, requestCopy.LastProgressAt = 0, nil
					progressCopy.Request, stableFacts.RunProgress = &requestCopy, &progressCopy
				}
				nativeFacts, _ := json.Marshal(struct {
					Facts flruntime.ThreadRuntimeFacts
					View  *computerView
				}{stableFacts, projection.ComputerView})
				append.factsKey = sha256.Sum256(nativeFacts)
				batch.append = append
			}
		} else if current != nil {
			batch.route = flowerLiveRoute{current.ThreadID.String(), envelope.ThreadID, subagent}
			batch.version, batch.current = current.ViewVersion, true
		}
	}
	return batch
}

func flowerLiveCurrentEncodingContext(current *flruntime.ThreadView) *flowerLiveCurrentEncodingDiagnostics {
	if current == nil {
		return nil
	}
	return &flowerLiveCurrentEncodingDiagnostics{
		threadID: flowerLiveDiagnosticIdentity(current.ThreadID), turnID: flowerLiveDiagnosticIdentity(current.TurnID),
		runID: flowerLiveDiagnosticIdentity(current.RunID), viewVersion: current.ViewVersion,
	}
}

// Malformed identities may contain private data; diagnostics retain only valid
// identifiers rather than echoing arbitrary runtime values into logs.
func flowerLiveDiagnosticIdentity(value interface {
	String() string
	MarshalText() ([]byte, error)
}) string {
	if value.String() == "" {
		return ""
	}
	if _, err := value.MarshalText(); err != nil {
		return "[invalid]"
	}
	return logsafe.Text(value.String(), 256)
}

func wakeFlowerLiveSubscriberLocked(subscriber *flowerLiveSubscriber) {
	if subscriber.wake == nil {
		subscriber.wake = make(chan struct{}, 1)
	}
	select {
	case subscriber.wake <- struct{}{}:
	default:
	}
}

func validateFlowerLiveBatchLocked(service *Service, subscriber *flowerLiveSubscriber, batch *flowerLiveEncodedBatch) bool {
	if service == nil || subscriber == nil || subscriber.closed || batch == nil {
		return false
	}
	if batch.err != nil || len(batch.data) == 0 && !batch.refresh {
		subscriber.closeErr = ErrFlowerLiveSync
		closeFlowerLiveSubscriberLocked(service, subscriber, flowerLiveSubscriberCloseEncoding, batch)
		return false
	}
	if len(batch.data) > flowerLiveEnvelopeByteLimit {
		subscriber.closeErr = ErrFlowerLiveSync
		closeFlowerLiveSubscriberLocked(service, subscriber, flowerLiveSubscriberCloseOversizedEnvelope)
		return false
	}
	return true
}

func retainFlowerLiveBatchLocked(service *Service, subscriber *flowerLiveSubscriber, batch *flowerLiveEncodedBatch) bool {
	if !validateFlowerLiveBatchLocked(service, subscriber, batch) {
		return false
	}
	if subscriber.queuedBytes+subscriber.mediaBytes+batch.bytes() > flowerLiveEnvelopeByteLimit {
		closeFlowerLiveSubscriberLocked(service, subscriber, flowerLiveSubscriberCloseByteQueueLimit, batch)
		return false
	}
	if service.flowerLiveQueuedBytes+batch.bytes() > flowerLiveGlobalQueuedByteLimit {
		closeFlowerLiveSubscriberLocked(service, subscriber, flowerLiveSubscriberCloseGlobalQueueLimit, batch)
		return false
	}
	subscriber.queuedBytes += batch.bytes()
	service.flowerLiveQueuedBytes += batch.bytes()
	return true
}

// Media stays lossy and separate from the lifecycle queue, but its retained
// bytes still count against the connection and global memory limits.
func clearComputerPointersLocked(s *Service, sub *flowerLiveSubscriber) {
	for _, batch := range sub.pointers {
		sub.mediaBytes -= batch.bytes()
		s.flowerLiveQueuedBytes -= batch.bytes()
	}
	sub.pointers = nil
	sub.lastPointerKind = ""
}

// Pointer telemetry must never evict the PNG notification awaiting a read.
func enqueueComputerPointerLocked(s *Service, sub *flowerLiveSubscriber, kind string, batch *flowerLiveEncodedBatch) {
	if batch.err != nil || len(batch.data) == 0 {
		return
	}
	if len(sub.pointers) >= 32 || kind == "hide" {
		clearComputerPointersLocked(s, sub)
	}
	if n := len(sub.pointers); n > 0 && (kind == "move" || kind == "drag") && sub.lastPointerKind == kind {
		cost := sub.pointers[n-1].bytes()
		sub.mediaBytes -= cost
		s.flowerLiveQueuedBytes -= cost
		sub.pointers = sub.pointers[:n-1]
	}
	if sub.queuedBytes+sub.mediaBytes+batch.bytes() > flowerLiveEnvelopeByteLimit || s.flowerLiveQueuedBytes+batch.bytes() > flowerLiveGlobalQueuedByteLimit {
		return
	}
	sub.lastPointerKind = kind
	sub.pointers = append(sub.pointers, batch)
	sub.mediaBytes += batch.bytes()
	s.flowerLiveQueuedBytes += batch.bytes()
	wakeFlowerLiveSubscriberLocked(sub)
}

func replaceFlowerLiveSubscriberMediaLocked(service *Service, subscriber *flowerLiveSubscriber, batch *flowerLiveEncodedBatch) bool {
	if service == nil || subscriber == nil || subscriber.closed || batch == nil {
		return false
	}
	select {
	case previous := <-subscriber.media:
		subscriber.mediaBytes -= previous.bytes()
		service.flowerLiveQueuedBytes -= previous.bytes()
	default:
	}
	if batch.err != nil || len(batch.data) == 0 || len(batch.data) > flowerLiveEnvelopeByteLimit ||
		subscriber.queuedBytes+subscriber.mediaBytes+batch.bytes() > flowerLiveEnvelopeByteLimit ||
		service.flowerLiveQueuedBytes+batch.bytes() > flowerLiveGlobalQueuedByteLimit {
		return false
	}
	subscriber.mediaBytes += batch.bytes()
	service.flowerLiveQueuedBytes += batch.bytes()
	subscriber.media <- batch
	wakeFlowerLiveSubscriberLocked(subscriber)
	return true
}

func releaseFlowerLiveBatchLocked(service *Service, subscriber *flowerLiveSubscriber, batch *flowerLiveEncodedBatch) {
	subscriber.queuedBytes -= batch.bytes()
	service.flowerLiveQueuedBytes -= batch.bytes()
}

func enqueueFlowerLiveSubscriberLocked(service *Service, subscriber *flowerLiveSubscriber, batch *flowerLiveEncodedBatch) bool {
	if !validateFlowerLiveBatchLocked(service, subscriber, batch) {
		return false
	}
	if route := batch.route; route.threadID != "" {
		if version := subscriber.covered[route]; version != 0 && batch.readingRevision == 0 {
			if batch.version >= version {
				delete(subscriber.covered, route)
				subscriber.queuedBytes -= route.bytes()
				service.flowerLiveQueuedBytes -= route.bytes()
			}
			if batch.version <= version {
				return true
			}
			// A delta spanning a frozen snapshot cannot be applied partially.
			if !batch.current && batch.baseVersion < version {
				batch = flowerLiveRefreshBatch(batch)
			}
		}
		if subscriber.initializing && batch.readingRevision == 0 {
			batch = flowerLiveRefreshBatch(batch)
		}
		for index := len(subscriber.queue) - 1; index >= 0; index-- {
			previous := subscriber.queue[index]
			// A new reading selection can have the same canonical version. Its
			// baseline is an independent ordering boundary, not duplicate output.
			if previous.route != route || previous.readingRevision != batch.readingRevision {
				continue
			}
			if batch.version <= previous.version {
				return true
			}
			if batch.current {
				return convergeFlowerLiveRouteLocked(service, subscriber, batch)
			}
			if previous.refresh || batch.refresh {
				return convergeFlowerLiveRouteLocked(service, subscriber, flowerLiveRefreshBatch(batch))
			}
			if index == len(subscriber.queue)-1 {
				if merged := mergeFlowerLiveGrowthBatches(previous, batch); merged != nil {
					return replaceFlowerLiveQueuedBatchLocked(service, subscriber, index, merged)
				}
			}
			// A semantic boundary or a full append fragment is not backpressure.
			// Keep ordered deltas while the existing queue has capacity; turning
			// every item switch into a historical view amplifies a small backlog.
			continuous := previous.version == batch.baseVersion
			if a, b := previous.append, batch.append; a != nil && b != nil &&
				a.body == nil && b.body == nil && a.turnID == b.turnID && a.runID == b.runID && a.itemID == b.itemID {
				continuous = continuous && a.offset+len(a.text) == b.offset
			}
			if continuous && len(subscriber.queue) < flowerLiveSubscriberBatchLimit &&
				subscriber.queuedBytes+subscriber.mediaBytes+batch.bytes() <= flowerLiveEnvelopeByteLimit &&
				service.flowerLiveQueuedBytes+batch.bytes() <= flowerLiveGlobalQueuedByteLimit {
				return appendFlowerLiveQueuedBatchLocked(service, subscriber, batch)
			}
			// A real capacity boundary or sequence gap converges from authority.
			// Retire all queued deltas covered by the replacement, not just the last.
			return convergeFlowerLiveRouteLocked(service, subscriber, flowerLiveRefreshBatch(batch))
		}
	}
	if batch.mailbox != "" {
		for index, previous := range subscriber.queue {
			if previous.mailbox == batch.mailbox {
				if newer, queued := batch.readStatus, previous.readStatus; newer != nil && queued != nil {
					status := FlowerReadStatus(max(newer.Snapshot.ActivityRevision, queued.Snapshot.ActivityRevision), max(newer.ReadState.LastSeenActivityRevision, queued.ReadState.LastSeenActivityRevision))
					if status == *queued {
						return true
					}
					if status != *newer {
						batch = newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamViewerReadState, ThreadID: strings.TrimPrefix(batch.mailbox, "read:"), ReadStatus: &status})
					}
				}
				if !replaceFlowerLiveQueuedBatchLocked(service, subscriber, index, batch) {
					return false
				}
				if strings.HasPrefix(batch.mailbox, "child:") {
					copy(subscriber.queue[index:], subscriber.queue[index+1:])
					subscriber.queue[len(subscriber.queue)-1] = batch
				}
				return true
			}
		}
	}
	return appendFlowerLiveQueuedBatchLocked(service, subscriber, batch)
}

func flowerLiveRefreshBatch(batch *flowerLiveEncodedBatch) *flowerLiveEncodedBatch {
	return &flowerLiveEncodedBatch{kind: FlowerLiveStreamThreadBatch, route: batch.route, version: batch.version, refresh: true, readingRevision: batch.readingRevision}
}

// One canonical replacement covers every queued delta for this exact route.
// Other threads, viewer metadata, and an already-started envelope keep their order.
func convergeFlowerLiveRouteLocked(service *Service, subscriber *flowerLiveSubscriber, batch *flowerLiveEncodedBatch) bool {
	first, kept := -1, 0
	for _, queued := range subscriber.queue {
		if queued.route == batch.route && queued.readingRevision == batch.readingRevision {
			if first >= 0 {
				releaseFlowerLiveBatchLocked(service, subscriber, queued)
				continue
			}
			first = kept
		}
		subscriber.queue[kept] = queued
		kept++
	}
	clear(subscriber.queue[kept:])
	subscriber.queue = subscriber.queue[:kept]
	if first < 0 {
		return appendFlowerLiveQueuedBatchLocked(service, subscriber, batch)
	}
	return replaceFlowerLiveQueuedBatchLocked(service, subscriber, first, batch)
}

func appendFlowerLiveQueuedBatchLocked(service *Service, subscriber *flowerLiveSubscriber, batch *flowerLiveEncodedBatch) bool {
	if !validateFlowerLiveBatchLocked(service, subscriber, batch) {
		return false
	}
	if len(subscriber.queue) >= flowerLiveSubscriberBatchLimit {
		reason := flowerLiveSubscriberCloseBatchQueueLimit
		if subscriber.initializing {
			reason = flowerLiveSubscriberCloseInitQueueLimit
		}
		closeFlowerLiveSubscriberLocked(service, subscriber, reason, batch)
		return false
	}
	if !retainFlowerLiveBatchLocked(service, subscriber, batch) {
		return false
	}
	subscriber.queue = append(subscriber.queue, batch)
	wakeFlowerLiveSubscriberLocked(subscriber)
	return true
}

// Re-encoding is bounded to one fragment, independent of total streamed text.
// Larger growth remains in separate ordered chunks while queue capacity allows.
func mergeFlowerLiveGrowthBatches(before, after *flowerLiveEncodedBatch) *flowerLiveEncodedBatch {
	if before.readingRevision != after.readingRevision {
		return nil
	}
	a, b := before.append, after.append
	if a == nil || b == nil || before.route != after.route || a.readingLeaf != b.readingLeaf || a.turnID != b.turnID || a.runID != b.runID || a.itemID != b.itemID ||
		before.version != after.baseVersion || a.factsKey != b.factsKey ||
		b.outputTokens < a.outputTokens || b.lastProgressAt.Before(a.lastProgressAt) ||
		len(before.data)+len(after.data) > flowerLiveFragmentByteLimit {
		return nil
	}
	merged := *b
	var change flruntime.ThreadItemChange
	if a.body != nil || b.body != nil {
		if a.body == nil || b.body == nil || a.body.RunID != b.body.RunID || a.body.SourceID != b.body.SourceID || a.body.EntryID != b.body.EntryID || a.body.Field != b.body.Field || a.body.PreviewBytes != b.body.PreviewBytes || b.body.Bytes < a.body.Bytes {
			return nil
		}
		change = flruntime.ThreadItemChange{Kind: flruntime.ThreadItemBodyUpdated, ItemID: b.itemID, Body: b.body}
	} else {
		if a.offset+len(a.text) != b.offset {
			return nil
		}
		merged.offset, merged.text = a.offset, a.text+b.text
		change = flruntime.ThreadItemChange{Kind: flruntime.ThreadItemAppended, ItemID: b.itemID, Append: &flruntime.ThreadTextAppend{OffsetBytes: merged.offset, Text: merged.text}}
	}
	update := struct {
		ReadingLeaf string                       `json:"reading_leaf,omitempty"`
		ThreadID    string                       `json:"thread_id"`
		TurnID      identity.TurnID              `json:"turn_id,omitempty"`
		RunID       identity.RunID               `json:"run_id,omitempty"`
		BaseVersion uint64                       `json:"base_version"`
		ViewVersion uint64                       `json:"view_version"`
		Facts       json.RawMessage              `json:"facts"`
		Items       []flruntime.ThreadItemChange `json:"items"`
	}{b.readingLeaf, after.route.threadID, b.turnID, b.runID, before.baseVersion, after.version, b.facts,
		[]flruntime.ThreadItemChange{change}}
	raw, err := json.Marshal(update)
	envelope := struct {
		ReadingRevision uint64               `json:"reading_revision,omitempty"`
		SchemaVersion   int64                `json:"schema_version"`
		Kind            FlowerLiveStreamKind `json:"kind"`
		ThreadID        string               `json:"thread_id,omitempty"`
		Update          json.RawMessage      `json:"update,omitempty"`
		SubagentUpdate  json.RawMessage      `json:"subagent_update,omitempty"`
	}{SchemaVersion: FlowerLiveSchemaVersion, Kind: after.kind, ThreadID: after.route.wireID, ReadingRevision: after.readingRevision}
	if after.route.subagent {
		envelope.SubagentUpdate = raw
	} else {
		envelope.Update = raw
	}
	data, encodeErr := json.Marshal(envelope)
	return &flowerLiveEncodedBatch{kind: after.kind, route: after.route, baseVersion: before.baseVersion, version: after.version, readingRevision: after.readingRevision,
		data: data, id: rand.Text(), append: &merged, err: errors.Join(err, encodeErr)}
}

func flowerLiveGrowthOnlyUpdate(update *flruntime.ThreadUpdate) bool {
	return update != nil && !update.ReadingChanged && len(update.Items) == 1 && update.Items[0].Item == nil &&
		(update.Items[0].Kind == flruntime.ThreadItemAppended && update.Items[0].Append != nil && update.Items[0].Body == nil ||
			update.Items[0].Kind == flruntime.ThreadItemBodyUpdated && update.Items[0].Body != nil && update.Items[0].Append == nil) &&
		update.Facts.Activity == flruntime.ThreadActivityActive && update.Facts.Failure == nil && update.Facts.Cancellation == nil && update.Facts.LastOutcome == nil &&
		update.Facts.Attention.ApprovalCount == 0 && update.Facts.Attention.InputCount == 0 &&
		update.ItemOrder == nil && update.Context == nil && update.Goal == nil && update.ParentEvents == nil && update.Turns == nil &&
		update.Queue == nil && update.Interactions == nil && update.ToolCallPreviews == nil && update.RestoredInputs == nil && update.Window == nil
}

func replaceFlowerLiveQueuedBatchLocked(service *Service, subscriber *flowerLiveSubscriber, index int, batch *flowerLiveEncodedBatch) bool {
	if !validateFlowerLiveBatchLocked(service, subscriber, batch) {
		return false
	}
	old := subscriber.queue[index]
	if batch.refresh && service.log != nil && time.Since(subscriber.pressureLoggedAt) >= 5*time.Second {
		subscriber.pressureLoggedAt = time.Now()
		service.log.Info("ai: Redi live subscriber converging", "subscriber_id", subscriber.id,
			"initializing", subscriber.initializing, "queued_batches", len(subscriber.queue),
			"queued_bytes", subscriber.queuedBytes, "global_queued_bytes", service.flowerLiveQueuedBytes,
			"batch_kind", old.kind, "batch_bytes", old.bytes(),
			"thread_id", flowerLiveDiagnosticIdentity(identity.ThreadID(batch.route.threadID)),
			"wire_thread_id", flowerLiveDiagnosticIdentity(identity.ThreadID(batch.route.wireID)),
			"subagent", batch.route.subagent, "base_version", old.baseVersion, "view_version", batch.version)
	}
	// Release before retention so the replacement never needs two queue budgets.
	releaseFlowerLiveBatchLocked(service, subscriber, old)
	subscriber.queue[index] = nil
	if !retainFlowerLiveBatchLocked(service, subscriber, batch) {
		return false
	}
	subscriber.queue[index] = batch
	wakeFlowerLiveSubscriberLocked(subscriber)
	return true
}

// resolveFlowerLiveRefresh keeps the marker in the queue while reading. New
// publications update that same slot. The snapshot covers old deltas; any newer
// publication leaves one marker behind, without waiting for a quiet producer.
func (s *FlowerLiveStreamSubscription) resolveFlowerLiveRefresh(ctx context.Context, marker *flowerLiveEncodedBatch) error {
	if marker.readingRevision != 0 {
		s.service.mu.Lock()
		defer s.service.mu.Unlock()
		subscriber := s.subscriber
		interest := &subscriber.history
		parentID := ""
		if marker.route.subagent {
			interest, parentID = &subscriber.subagentHistory, marker.route.wireID
		}
		if !subscriber.closed && interest.revision == marker.readingRevision {
			invalidateFlowerHistoryInterestLocked(s.service, subscriber, interest, marker.route.threadID, parentID)
		} else {
			// A newer baseline supersedes this refresh. Retire only the obsolete
			// marker so Next cannot spin on it or invalidate the current interest.
			for index, queued := range subscriber.queue {
				if queued != marker {
					continue
				}
				releaseFlowerLiveBatchLocked(s.service, subscriber, queued)
				copy(subscriber.queue[index:], subscriber.queue[index+1:])
				subscriber.queue[len(subscriber.queue)-1] = nil
				subscriber.queue = subscriber.queue[:len(subscriber.queue)-1]
				break
			}
		}
		return nil
	}
	if s.service.threadRuntime == nil {
		return ErrFlowerLiveSync
	}
	current, err := s.service.threadRuntime.View(ctx, identity.ThreadID(marker.route.threadID))
	if err != nil {
		return errors.Join(ErrFlowerLiveSync, err)
	}
	owned := !marker.route.subagent
	if meta := s.subscriber.sharedHistoryMeta; meta != nil {
		settings, err := s.service.historySettingsForRead(s.subscriber.observerContext, meta, marker.route.threadID)
		if err != nil || settings == nil {
			return ErrFlowerLiveSync
		}
		if settings.EndpointID != meta.EndpointID {
			owned = false
			s.service.limitSharedHistoryView(s.subscriber.observerContext, meta, &current)
		}
	}
	envelope := FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, ThreadID: marker.route.wireID}
	if marker.route.subagent {
		envelope.SubagentCurrent = &current
	} else {
		envelope.Current = &current
	}
	envelope.updateEvidence = &FlowerComputerEvidence{ThreadView: current}
	if owned {
		envelope.updateEvidence = s.service.withComputerView(envelope.updateEvidence, current)
	}
	batch := newFlowerLiveEncodedBatch(envelope)
	s.service.mu.Lock()
	defer s.service.mu.Unlock()
	subscriber := s.subscriber
	if subscriber.closed {
		return ErrFlowerLiveSync
	}
	if current.ThreadID.String() != marker.route.threadID || current.ViewVersion < marker.version || !validateFlowerLiveBatchLocked(s.service, subscriber, batch) {
		return ErrFlowerLiveSync
	}
	// A page switch can retire this marker while its canonical read runs.
	if len(subscriber.queue) == 0 || subscriber.queue[0].route != marker.route || subscriber.queue[0].readingRevision != marker.readingRevision || (marker.readingRevision != 0 && subscriber.history.revision != marker.readingRevision) {
		return nil
	}
	latest := subscriber.queue[0]
	if latest.version <= current.ViewVersion {
		releaseFlowerLiveBatchLocked(s.service, subscriber, latest)
		subscriber.queue[0] = nil
		subscriber.queue = subscriber.queue[1:]
	} // Otherwise leave the updated marker for the next read after this snapshot.
	// Only a view ahead of the ordered publication pump needs a watermark.
	// If the marker already reached this version, all covered deltas arrived.
	if current.ViewVersion > latest.version && subscriber.covered[marker.route] == 0 {
		cost := marker.route.bytes()
		if subscriber.queuedBytes+subscriber.mediaBytes+cost > flowerLiveEnvelopeByteLimit ||
			s.service.flowerLiveQueuedBytes+cost > flowerLiveGlobalQueuedByteLimit {
			closeFlowerLiveSubscriberLocked(s.service, subscriber, flowerLiveSubscriberCloseGlobalQueueLimit, marker)
			return ErrFlowerLiveSync
		}
		subscriber.queuedBytes += cost
		s.service.flowerLiveQueuedBytes += cost
	}
	if current.ViewVersion > latest.version {
		if subscriber.covered == nil {
			subscriber.covered = make(map[flowerLiveRoute]uint64)
		}
		subscriber.covered[marker.route] = current.ViewVersion
	}
	if !retainFlowerLiveBatchLocked(s.service, subscriber, batch) {
		return ErrFlowerLiveSync
	}
	subscriber.active, subscriber.activeIndex, subscriber.activeAccounted = batch, 0, true
	return nil
}

func closeFlowerLiveSubscriberLocked(service *Service, subscriber *flowerLiveSubscriber, reason flowerLiveSubscriberCloseReason, failedBatch ...*flowerLiveEncodedBatch) {
	if subscriber == nil || subscriber.closed {
		return
	}
	queuedBatches := len(subscriber.queue) + len(subscriber.initial)
	queuedBytes := subscriber.queuedBytes + subscriber.mediaBytes
	globalBytes := service.flowerLiveQueuedBytes
	subscriber.closed = true
	subscriber.workspaceFacts = nil
	if p := subscriber.parkedEvents; p != nil {
		p.idle.Stop()
		subscriber.parkedEvents = nil
	}
	if subscriber.observerStop != nil {
		subscriber.observerStop()
		subscriber.observerStop = nil
	}
	if subscriber.observerCancel != nil {
		subscriber.observerCancel()
	}
	subscriber.baselineThreadIDs = nil
	subscriber.baselineArrayBytes = 0
	subscriber.baselineNext = nil
	if subscriber.history.cancel != nil {
		subscriber.history.cancel()
	}
	if subscriber.subagentHistory.cancel != nil {
		subscriber.subagentHistory.cancel()
	}
	if subscriber.viewerCancel != nil {
		subscriber.viewerCancel()
	}
	if subscriber.viewerStop != nil {
		go subscriber.viewerStop()
		subscriber.viewerStop = nil
		subscriber.viewerCancel = nil
	}
	service.flowerLiveQueuedBytes -= subscriber.queuedBytes + subscriber.mediaBytes
	subscriber.queuedBytes = 0
	subscriber.mediaBytes = 0
	subscriber.pointers = nil
	subscriber.initial = nil
	subscriber.active = nil
	subscriber.queue = nil
	subscriber.covered = nil
	delete(service.flowerLiveSubscribers, subscriber.id)
	if service.flowerLiveSubscribersByEndpoint[subscriber.endpointID] > 0 {
		service.flowerLiveSubscribersByEndpoint[subscriber.endpointID]--
	}
	service.flowerLiveMetrics.subscriberClosed()
	service.flowerLiveMetrics.subscriberDropped(reason)
	if service.log != nil && reason != flowerLiveSubscriberCloseClient && reason != flowerLiveSubscriberCloseService {
		attrs := []any{
			"endpoint_id", logsafe.Text(subscriber.endpointID, 256),
			"subscriber_id", subscriber.id,
			"reason", reason,
			"queued_batches", queuedBatches,
			"queued_bytes", queuedBytes,
			"initializing", subscriber.initializing,
			"queue_limit", flowerLiveSubscriberBatchLimit,
			"global_queued_bytes", globalBytes,
		}
		if len(failedBatch) > 0 && failedBatch[0] != nil {
			batch := failedBatch[0]
			attrs = append(attrs, "batch_kind", batch.kind, "batch_bytes", batch.bytes(),
				"thread_id", flowerLiveDiagnosticIdentity(identity.ThreadID(batch.route.threadID)),
				"wire_thread_id", flowerLiveDiagnosticIdentity(identity.ThreadID(batch.route.wireID)),
				"subagent", batch.route.subagent, "refresh", batch.refresh, "base_version", batch.baseVersion, "view_version", batch.version)
		}
		if reason == flowerLiveSubscriberCloseEncoding && len(failedBatch) > 0 && failedBatch[0] != nil {
			batch := failedBatch[0]
			attrs = append(attrs, "kind", batch.kind, "error", logsafe.Error(batch.err))
			if diagnostics := batch.encodingDiagnostics; diagnostics != nil {
				attrs = append(attrs, "thread_id", diagnostics.threadID)
				if current := diagnostics.current; current != nil {
					attrs = append(attrs, "current_thread_id", current.threadID, "turn_id", current.turnID, "run_id", current.runID, "view_version", current.viewVersion)
				}
				if current := diagnostics.subagentCurrent; current != nil {
					attrs = append(attrs, "subagent_thread_id", current.threadID, "subagent_turn_id", current.turnID, "subagent_run_id", current.runID, "subagent_view_version", current.viewVersion)
				}
			}
		}
		service.log.Warn("ai: Redi live subscriber closed", attrs...)
	}
	select {
	case <-subscriber.media:
	default:
	}
	wakeFlowerLiveSubscriberLocked(subscriber)
}

func (service *Service) refreshFlowerFacts(endpointID string) {
	service.mu.Lock()
	defer service.mu.Unlock()
	service.refreshFlowerFactsLocked(endpointID)
}

func (service *Service) refreshFlowerFactsLocked(endpointID string) {
	for _, subscriber := range service.flowerLiveSubscribers {
		side, scoped := sideSessionFromContext(subscriber.observerContext)
		if endpointID == "" || subscriber.endpointID == endpointID || endpointID == session.LocalEnvironmentEndpoint && subscriber.sharedHistoryMeta != nil || scoped && side.storageEndpoint == endpointID {
			subscriber.requestFactsRefreshLocked(service)
		}
	}
}

func closeFlowerLiveSubscribersLocked(service *Service) {
	if service == nil {
		return
	}
	for _, subscriber := range service.flowerLiveSubscribers {
		closeFlowerLiveSubscriberLocked(service, subscriber, flowerLiveSubscriberCloseService)
	}
	service.flowerLiveSubscribers = make(map[uint64]*flowerLiveSubscriber)
	service.flowerLiveSubscribersByEndpoint = make(map[string]int)
}

func closeFlowerLiveSubscription(service *Service, subscriber *flowerLiveSubscriber) {
	if service == nil || subscriber == nil {
		return
	}
	service.mu.Lock()
	closeFlowerLiveSubscriberLocked(service, subscriber, flowerLiveSubscriberCloseClient)
	service.mu.Unlock()
}

func (s *FlowerLiveStreamSubscription) Next(ctx context.Context) (*FlowerLiveStreamFrame, error) {
	if s == nil || s.subscriber == nil || s.service == nil {
		return nil, io.EOF
	}
	if ctx == nil {
		ctx = context.Background()
	}
	s.nextMu.Lock()
	defer s.nextMu.Unlock()
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if meta := s.subscriber.sharedHistoryMeta; meta != nil && (!s.service.readsSharedLocalRoots(s.subscriber.observerContext, meta) || s.subscriber.sharedWorkspaceWrite != s.service.writesSharedWorkspace(s.subscriber.observerContext, meta)) {
			s.Close()
			return nil, errReadPermissionDenied
		}
		if side, scoped := sideSessionFromContext(s.subscriber.observerContext); scoped && side.storageEndpoint != side.endpoint {
			meta := &s.subscriber.readMeta
			live, err := s.service.currentSharedSession(ctx, meta)
			if err != nil || !side.matches(live) || !s.service.readsSharedLocalRoots(ctx, live) || s.subscriber.sharedWorkspaceWrite && !s.service.writesSharedWorkspace(ctx, live) {
				s.Close()
				return nil, errReadPermissionDenied
			}
		}
		s.service.mu.Lock()
		subscriber := s.subscriber
		if subscriber.closed {
			err := subscriber.closeErr
			s.service.mu.Unlock()
			if err != nil {
				return nil, err
			}
			return nil, io.EOF
		}
		if subscriber.active == nil {
			if subscriber.factsRefreshPending && !subscriber.initializing && !subscriber.baselineReading && len(subscriber.initial) == 0 {
				subscriber.factsRefreshPending = false
				subscriber.refreshingFacts = true
				subscriber.initializing = true
			}
			// Lifecycle work always wins over optional lossy media.
			if len(subscriber.initial) > 0 {
				subscriber.active = subscriber.initial[0]
				subscriber.initial[0] = nil
				subscriber.initial = subscriber.initial[1:]
				subscriber.activeAccounted = true
			} else if subscriber.initializing && (subscriber.refreshingFacts || len(subscriber.baselineThreadIDs) > 0 || subscriber.baselineNext != nil) {
				// Detail baselines are delivered over their request. Their matching live
				// updates must not wait for unrelated sidebar histories to finish.
				for index, candidate := range subscriber.queue {
					if candidate.readingRevision == 0 {
						continue
					}
					if candidate.refresh {
						s.service.mu.Unlock()
						if err := s.resolveFlowerLiveRefresh(ctx, candidate); err != nil {
							return nil, err
						}
						s.service.mu.Lock()
						break
					}
					subscriber.active = candidate
					copy(subscriber.queue[index:], subscriber.queue[index+1:])
					subscriber.queue[len(subscriber.queue)-1] = nil
					subscriber.queue = subscriber.queue[:len(subscriber.queue)-1]
					subscriber.activeAccounted = true
					break
				}
				if !subscriber.baselineReading {
					subscriber.baselineReading = true
					s.service.serviceWorkers.Add(1)
					go s.readBaselinePage()
				}
			} else if len(subscriber.queue) > 0 {
				if marker := subscriber.queue[0]; marker.refresh {
					s.service.mu.Unlock()
					if err := s.resolveFlowerLiveRefresh(ctx, marker); err != nil {
						if ctx.Err() != nil {
							return nil, ctx.Err()
						}
						s.service.mu.Lock()
						subscriber.closeErr = ErrFlowerLiveSync
						closeFlowerLiveSubscriberLocked(s.service, subscriber, flowerLiveSubscriberCloseSummaryRefresh, marker)
						s.service.mu.Unlock()
						return nil, err
					}
					continue
				}
				subscriber.active = subscriber.queue[0]
				subscriber.queue[0] = nil
				subscriber.queue = subscriber.queue[1:]
				subscriber.activeAccounted = true
			} else {
				select {
				case subscriber.active = <-subscriber.media:
					subscriber.activeAccounted = false
				default:
					if len(subscriber.pointers) > 0 {
						subscriber.active, subscriber.pointers = subscriber.pointers[0], subscriber.pointers[1:]
						subscriber.activeAccounted = false
					}
				}
			}
			subscriber.activeIndex = 0
		}
		if batch := subscriber.active; batch != nil {
			if batch.err != nil || len(batch.data) == 0 || len(batch.data) > flowerLiveEnvelopeByteLimit {
				subscriber.closeErr = ErrFlowerLiveSync
				closeFlowerLiveSubscriberLocked(s.service, subscriber, flowerLiveSubscriberCloseEncoding, batch)
				s.service.mu.Unlock()
				return nil, ErrFlowerLiveSync
			}
			if batch.id == "" {
				batch.id = rand.Text()
			}
			if len(batch.data) <= flowerLiveFragmentByteLimit {
				if subscriber.activeAccounted {
					releaseFlowerLiveBatchLocked(s.service, subscriber, batch)
				} else {
					subscriber.mediaBytes -= batch.bytes()
					s.service.flowerLiveQueuedBytes -= batch.bytes()
				}
				subscriber.active = nil
				s.service.mu.Unlock()
				return &FlowerLiveStreamFrame{Kind: batch.kind, Data: batch.data}, nil
			}
			count := (len(batch.data) + flowerLiveFragmentByteLimit - 1) / flowerLiveFragmentByteLimit
			offset := subscriber.activeIndex * flowerLiveFragmentByteLimit
			end := min(offset+flowerLiveFragmentByteLimit, len(batch.data))
			fragment := FlowerLiveStreamFragment{
				EnvelopeID: batch.id, FragmentIndex: subscriber.activeIndex, FragmentCount: count,
				TotalBytes: len(batch.data), DataBase64: base64.StdEncoding.EncodeToString(batch.data[offset:end]),
			}
			data, err := json.Marshal(fragment)
			// Next retains at most one encoded wire frame. No list of fragments
			// is ever queued, so the pending-frame budget stays independent of
			// the complete envelope's retained-byte budget.
			if err != nil || len(data) > flowerLiveFrameByteLimit || len(data) > flowerLivePendingFrameByteLimit {
				subscriber.closeErr = ErrFlowerLiveSync
				closeFlowerLiveSubscriberLocked(s.service, subscriber, flowerLiveSubscriberCloseEncoding)
				s.service.mu.Unlock()
				return nil, ErrFlowerLiveSync
			}
			subscriber.activeIndex++
			if subscriber.activeIndex == count {
				if subscriber.activeAccounted {
					releaseFlowerLiveBatchLocked(s.service, subscriber, batch)
				} else {
					subscriber.mediaBytes -= batch.bytes()
					s.service.flowerLiveQueuedBytes -= batch.bytes()
				}
				subscriber.active = nil
			}
			s.service.mu.Unlock()
			return &FlowerLiveStreamFrame{Kind: batch.kind, Data: data}, nil
		}
		wake := subscriber.wake
		s.service.mu.Unlock()
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-wake:
		}
	}
}

func (s *FlowerLiveStreamSubscription) Close() {
	if s == nil || s.subscriber == nil || s.service == nil {
		return
	}
	s.closeOnce.Do(func() {
		closeFlowerLiveSubscription(s.service, s.subscriber)
	})
}

func (s *Service) flowerLiveSubscriberCount(endpointID string) int {
	if s == nil {
		return 0
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.flowerLiveSubscribersByEndpoint[strings.TrimSpace(endpointID)]
}

// At most one page reader per workspace; the next page starts only after the
// prior page drains. Closing the observer cancels storage and releases its slot.
func (s *FlowerLiveStreamSubscription) readBaselinePage() {
	defer s.service.serviceWorkers.Done()
	var err error
	for delay := 100 * time.Millisecond; ; delay = min(delay*2, 5*time.Second) {
		err = s.loadBaselinePage(s.subscriber.observerContext)
		s.service.mu.Lock()
		retry := s.subscriber.refreshingFacts && !s.subscriber.closed && err != nil && !errors.Is(err, errReadPermissionDenied) && !errors.Is(err, ErrFlowerLiveSync) && !errors.Is(err, sql.ErrNoRows) && !errors.Is(err, context.Canceled)
		s.service.mu.Unlock()
		if !retry {
			break
		}
		select {
		case <-s.subscriber.observerContext.Done():
			return
		case <-time.After(delay):
		}
	}
	s.service.mu.Lock()
	defer s.service.mu.Unlock()
	subscriber := s.subscriber
	subscriber.baselineReading = false
	if err != nil && !subscriber.closed {
		subscriber.closeErr = ErrFlowerLiveSync
		closeFlowerLiveSubscriberLocked(s.service, subscriber, flowerLiveSubscriberCloseSummaryRefresh)
	}
	wakeFlowerLiveSubscriberLocked(subscriber)
}
