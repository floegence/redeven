package ai

import (
	"cmp"
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/documents"
	"github.com/floegence/redeven/internal/session"
)

type FlowerNodePageInput struct {
	Parent     flruntime.ThreadReadingKey      `json:"parent"`
	Direction  flruntime.ThreadWindowDirection `json:"direction"`
	Limit      int                             `json:"limit"`
	Generation int64                           `json:"generation,omitempty"`
	Cursor     *flruntime.ThreadReadingCursor  `json:"cursor,omitempty"`
	StartAt    *flruntime.ThreadReadingKey     `json:"start_at,omitempty"`
}

type FlowerChildPageInput struct {
	Cursor            *flruntime.ThreadReadingChildCursor `json:"cursor,omitempty"`
	IncludeHighlights bool                                `json:"include_highlights,omitempty"`
}

type flowerControlPage struct {
	flruntime.ThreadReadingControlVersion
	Next           *flruntime.ThreadReadingControlCursor `json:"next,omitempty"`
	Interactions   []flowerPublicInteraction             `json:"interactions,omitempty"`
	Queue          []flowerPublicQueuedInput             `json:"queue,omitempty"`
	RestoredInputs []flowerPublicRestoredInput           `json:"restored_inputs,omitempty"`
}

func (s *Service) GetFlowerControlPage(ctx context.Context, meta *session.Meta, thread string, cursor flruntime.ThreadReadingControlCursor) (flowerControlPage, error) {
	if _, scoped := sideSessionFromContext(ctx); scoped {
		if _, err := s.writableThreadStorage(ctx, meta, thread); err != nil {
			return flowerControlPage{}, err
		}
	}
	scope, err := s.ownedFlowerReadingScope(ctx, meta, thread)
	if err != nil {
		return flowerControlPage{}, err
	}
	if cursor.ThreadID.String() != thread {
		return flowerControlPage{}, threadquery.ErrInvalidQuery
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadReadingControlPageReader)
	if !ok {
		return flowerControlPage{}, flruntime.ErrUnsupportedStoreCapability
	}
	page, err := reader.ReadPublishedControlPage(ctx, scope, flruntime.ThreadReadingControlPageInput{ThreadReadingControlVersion: cursor.ThreadReadingControlVersion, Cursor: &cursor, Limit: 16})
	if err != nil {
		return flowerControlPage{}, err
	}
	result := flowerControlPage{ThreadReadingControlVersion: page.ThreadReadingControlVersion, Next: page.Next, Queue: projectFlowerQueue(page.Queued, thread), RestoredInputs: projectFlowerRestored(page.Restored)}
	for _, interaction := range page.Interactions {
		if interaction.Kind == flruntime.ThreadInteractionApproval {
			result.Interactions = append(result.Interactions, projectFlowerInteraction(interaction, nil))
		}
	}
	return result, nil
}

type flowerChildPage struct {
	Children   []FlowerSubagentSummary             `json:"children"`
	Next       *flruntime.ThreadReadingChildCursor `json:"next,omitempty"`
	Highlights []FlowerSubagentSummary             `json:"highlights,omitempty"`
}

func (s *Service) GetFlowerChildPage(ctx context.Context, meta *session.Meta, id string, input FlowerChildPageInput) (flowerChildPage, error) {
	scope, err := s.ownedFlowerReadingScope(ctx, meta, id)
	if err != nil {
		return flowerChildPage{}, err
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadReadingChildrenReader)
	if !ok {
		return flowerChildPage{}, flruntime.ErrUnsupportedStoreCapability
	}
	page, err := reader.ReadPublishedChildren(ctx, scope, identity.ThreadID(id), input.Cursor, 24)
	if err != nil {
		return flowerChildPage{}, err
	}
	children := make([]FlowerSubagentSummary, 0, len(page.Children))
	for _, child := range page.Children {
		settings, err := s.threadSettingsForRead(ctx, meta, child.ID.String())
		if err != nil {
			return flowerChildPage{}, err
		}
		if settings == nil || settings.ParentThreadID != id || child.ParentThreadID.String() != id {
			return flowerChildPage{}, flruntime.ErrThreadNotFound
		}
		children = append(children, flowerSubagentSummaryFromSnapshot(subagentSnapshotFromSummary(child)))
	}
	result := flowerChildPage{Children: children, Next: page.Next}
	if input.IncludeHighlights && input.Cursor == nil && page.Next != nil {
		result.Highlights, err = flowerChildHighlights(ctx, reader, scope, identity.ThreadID(id), page.Next)
		if err != nil {
			return flowerChildPage{}, err
		}
		for _, child := range result.Highlights {
			settings, err := s.threadSettingsForRead(ctx, meta, child.ThreadID)
			if err != nil {
				return flowerChildPage{}, err
			}
			if settings == nil || settings.ParentThreadID != id {
				return flowerChildPage{}, flruntime.ErrThreadNotFound
			}
		}
	}
	return result, nil
}

func flowerChildHighlights(ctx context.Context, reader flruntime.ThreadReadingChildrenReader, scope threadquery.Scope, parent identity.ThreadID, next *flruntime.ThreadReadingChildCursor) ([]FlowerSubagentSummary, error) {
	var highlights []FlowerSubagentSummary
	for next != nil {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		page, err := reader.ReadPublishedChildren(ctx, scope, parent, next, 40)
		if err != nil {
			return nil, err
		}
		if page.Next != nil && page.Next.After <= next.After {
			return nil, threadquery.ErrCursorInvalid
		}
		for _, child := range page.Children {
			if child.ParentThreadID != parent {
				return nil, flruntime.ErrAuthorityCorrupt
			}
			candidate := flowerSubagentSummaryFromSnapshot(subagentSnapshotFromSummary(child))
			highlights = retainFlowerChildHighlight(highlights, candidate)
		}
		next = page.Next
	}
	return highlights, nil
}

func flowerChildRank(status string) int {
	switch status {
	case subagentStatusRunning:
		return 0
	case subagentStatusWaiting:
		return 1
	case subagentStatusCompleted, subagentStatusFailed, subagentStatusCanceled, subagentStatusTimedOut:
		return 2
	default:
		return 3
	}
}

func retainFlowerChildHighlight(items []FlowerSubagentSummary, candidate FlowerSubagentSummary) []FlowerSubagentSummary {
	const limit = 4
	position, _ := slices.BinarySearchFunc(items, candidate, func(left, right FlowerSubagentSummary) int {
		return cmp.Or(
			cmp.Compare(flowerChildRank(left.Status), flowerChildRank(right.Status)),
			cmp.Compare(right.UpdatedAtUnixMs, left.UpdatedAtUnixMs),
			cmp.Compare(left.ThreadID, right.ThreadID),
		)
	})
	if position >= limit {
		return items
	}
	return slices.Insert(items[:min(len(items), limit-1)], position, candidate)
}

type FlowerNodeDetailsInput struct {
	Parent     flruntime.ThreadReadingKey `json:"parent"`
	ItemID     string                     `json:"item_id"`
	Generation int64                      `json:"generation"`
	Revision   int64                      `json:"revision"`
	SHA256     string                     `json:"sha256"`
}

type flowerNodeDetails struct {
	Goal        *flruntime.ThreadGoalChange    `json:"goal,omitempty"`
	Steering    *flruntime.ThreadSteering      `json:"steering,omitempty"`
	Sources     []provider.Source              `json:"sources,omitempty"`
	Attachments []flowerPublicAttachment       `json:"attachments,omitempty"`
	References  []flruntime.MessageReference   `json:"references,omitempty"`
	Context     []flruntime.MessageContextItem `json:"context,omitempty"`
	RuleSources []ruleDocument                 `json:"rule_sources,omitempty"`
	Interaction *flowerPublicInteraction       `json:"interaction,omitempty"`
}

type flowerNodeMessage struct {
	ThinkingDetailBytes int `json:"thinking_detail_bytes,omitempty"`
	flowerNodeDetails
	SourceToolItemID string                             `json:"source_tool_item_id,omitempty"`
	Kind             flruntime.ThreadItemKind           `json:"kind"`
	CanonicalOrdinal uint64                             `json:"canonical_ordinal"`
	Final            bool                               `json:"final,omitempty"`
	Text             string                             `json:"text,omitempty"`
	Body             *flruntime.ThreadItemBody          `json:"body,omitempty"`
	Deferred         *flruntime.ThreadReadingDetailsRef `json:"deferred,omitempty"`
	OutputStartedAt  *time.Time                         `json:"output_started_at,omitempty"`
	OutputEndedAt    *time.Time                         `json:"output_ended_at,omitempty"`
}

type flowerNode struct {
	Documents        []documents.Link                        `json:"documents,omitempty"`
	ApprovalState    FlowerApprovalState                     `json:"approval_state,omitempty"`
	SequencePreviews []flruntime.ThreadReadingToolPreview    `json:"sequence_previews,omitempty"`
	Key              flruntime.ThreadReadingKey              `json:"key"`
	Revision         int64                                   `json:"revision"`
	CreatedAt        time.Time                               `json:"created_at"`
	TurnID           identity.TurnID                         `json:"turn_id,omitempty"`
	RunID            identity.RunID                          `json:"run_id,omitempty"`
	ToolCount        int                                     `json:"tool_count,omitempty"`
	FailureCount     int                                     `json:"failure_count,omitempty"`
	Item             *flowerNodeMessage                      `json:"item,omitempty"`
	Tool             *flruntime.ThreadReadingTool            `json:"tool,omitempty"`
	Receipt          *flruntime.ParentEvent                  `json:"receipt,omitempty"`
	Compaction       *flruntime.ThreadReadingCompactionFacts `json:"compaction,omitempty"`
}

type flowerNodePage struct {
	ThreadID   identity.ThreadID                                `json:"thread_id"`
	LeafID     string                                           `json:"leaf_id"`
	Generation int64                                            `json:"generation"`
	Parent     flruntime.ThreadReadingKey                       `json:"parent"`
	Nodes      []flowerNode                                     `json:"nodes"`
	Turns      map[identity.TurnID]*flruntime.ThreadReadingTurn `json:"turns,omitempty"`
	Next       *flruntime.ThreadReadingCursor                   `json:"next,omitempty"`
}

func projectFlowerNodeDetails(value flruntime.ThreadReadingMessageDetails, threadID identity.ThreadID, turnID identity.TurnID) flowerNodeDetails {
	contextItems, rules := publicTurnRuleSources(value.Context)
	out := flowerNodeDetails{Goal: value.Goal, Steering: value.Steering, Sources: value.Sources, Attachments: projectFlowerAttachments(value.Attachments, threadID.String(), turnID.String(), ""), References: publicRuntimeReferences(value.References), Context: contextItems, RuleSources: rules}
	if value.Interaction != nil {
		interaction := projectFlowerInteraction(*value.Interaction, nil)
		out.Interaction = &interaction
	}
	return out
}

func projectFlowerNodePage(source flruntime.ThreadReadingPage) flowerNodePage {
	out := flowerNodePage{ThreadID: source.ThreadID, LeafID: source.LeafID, Generation: source.Generation, Parent: source.Parent, Turns: source.Turns, Next: source.Next, Nodes: make([]flowerNode, len(source.Nodes))}
	for index, row := range source.Nodes {
		node := flowerNode{Key: row.Key, Revision: row.Revision, CreatedAt: row.CreatedAt, TurnID: row.TurnID, RunID: row.RunID, ToolCount: row.ToolCount, FailureCount: row.FailureCount, Tool: row.Tool, SequencePreviews: row.SequencePreviews, Receipt: row.Receipt, Compaction: row.Compaction}
		if message := row.Item; message != nil {
			node.Item = &flowerNodeMessage{flowerNodeDetails: projectFlowerNodeDetails(message.ThreadReadingMessageDetails, source.ThreadID, row.TurnID), SourceToolItemID: message.SourceToolItemID, Kind: message.Kind, CanonicalOrdinal: message.CanonicalOrdinal, Final: message.Final, Text: message.Text, Body: message.Body, Deferred: message.Deferred, OutputStartedAt: message.OutputStartedAt, OutputEndedAt: message.OutputEndedAt}
		}
		if item := node.Item; item != nil && item.Kind == flruntime.ThreadItemThinking && item.CanonicalOrdinal > 0 {
			item.ThinkingDetailBytes = thinkingDetailBytes(row.Key.ID, item.Text, item.Body)
			item.Text, item.Body = "", nil
		}
		out.Nodes[index] = node
	}
	return out
}

func (s *Service) flowerNodeReader(ctx context.Context, meta *session.Meta, threadID string) (flruntime.ThreadReadingPageReader, threadquery.Scope, error) {
	scope, err := s.flowerHistoryScope(ctx, meta, threadID)
	if err != nil {
		return nil, scope, err
	}
	scope, err = flowerReadingScope(ctx, scope, threadID)
	if err != nil {
		return nil, scope, err
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadReadingPageReader)
	if !ok {
		return nil, scope, flruntime.ErrUnsupportedStoreCapability
	}
	return reader, scope, nil
}

func flowerReadingScope(ctx context.Context, scope threadquery.Scope, threadID string) (threadquery.Scope, error) {
	if plugin, scoped := pluginScope(ctx); scoped {
		encoded, err := json.Marshal(plugin)
		if err != nil {
			return scope, err
		}
		scope.Authority = pluginFlowerRequestKey(plugin.BindingID, threadID, string(encoded), scope.Authority)
	}
	return scope, nil
}

func (s *Service) ownedFlowerReadingScope(ctx context.Context, meta *session.Meta, threadID string) (threadquery.Scope, error) {
	scope, err := s.ownedThreadQueryScope(ctx, meta, threadID)
	if err != nil {
		return scope, err
	}
	return flowerReadingScope(ctx, scope, threadID)
}

func (s *Service) GetFlowerNodePage(ctx context.Context, meta *session.Meta, threadID string, request FlowerNodePageInput) (flowerNodePage, error) {
	var empty flowerNodePage
	reader, scope, err := s.flowerNodeReader(ctx, meta, threadID)
	if err != nil {
		return empty, err
	}
	input := flruntime.ThreadReadingPageInput{ThreadID: identity.ThreadID(threadID), Parent: request.Parent, Direction: request.Direction, Limit: request.Limit, Generation: request.Generation, Cursor: request.Cursor, StartAt: request.StartAt}
	source, err := reader.ReadPage(ctx, scope, input)
	if err != nil {
		return empty, err
	}
	var approvals map[string]FlowerApprovalState
	var ids []string
	for _, node := range source.Nodes {
		if node.Tool != nil && node.Tool.Facts&flruntime.ThreadItemRangeApproval != 0 {
			ids = append(ids, node.Key.ID)
		}
	}
	if len(ids) != 0 {
		current, window, err := readFlowerHistorySelection(ctx, s.threadRuntime, scope, flruntime.ThreadWindowInput{ThreadID: source.ThreadID, ItemIDs: ids, ActivityFields: true, PreviewBytes: 128}, false)
		if err != nil {
			return empty, err
		}
		if window.LeafID == source.LeafID && current.ThreadID == source.ThreadID {
			approvals = flowerReadingApprovals(source, current.Items)
		}
	}
	return s.projectReadingPage(ctx, meta, source, approvals)
}

func flowerReadingApprovals(source flruntime.ThreadReadingPage, items []flruntime.ThreadItem) map[string]FlowerApprovalState {
	byID := make(map[string]flruntime.ThreadItem, len(items))
	for _, item := range items {
		byID[item.ID] = item
	}
	states := make(map[string]FlowerApprovalState)
	for _, node := range source.Nodes {
		item := byID[node.Key.ID]
		interaction := item.Interaction
		if node.Tool == nil || node.Tool.Facts&flruntime.ThreadItemRangeApproval == 0 || item.Kind != flruntime.ThreadItemTool || item.TurnID != node.TurnID || item.RunID != node.RunID || interaction == nil || interaction.Kind != flruntime.ThreadInteractionApproval || interaction.TurnID != node.TurnID || interaction.RunID != node.RunID {
			continue
		}
		switch {
		case !interaction.Resolved:
			states[item.ID] = FlowerApprovalStateRequested
		case interaction.Approved != nil && *interaction.Approved:
			states[item.ID] = FlowerApprovalStateApproved
		case interaction.Approved != nil:
			states[item.ID] = FlowerApprovalStateRejected
		case interaction.Resolution != nil && interaction.Resolution.Outcome == "cancelled":
			states[item.ID] = FlowerApprovalStateCanceled
		}
	}
	return states
}

func (s *Service) projectReadingPage(ctx context.Context, meta *session.Meta, source flruntime.ThreadReadingPage, approvals map[string]FlowerApprovalState) (flowerNodePage, error) {
	var links map[string][]documents.Link
	if _, plugin := pluginScope(ctx); !plugin && s.documents != nil && liveInteractivePrincipal(meta) {
		var runs []string
		for _, node := range source.Nodes {
			if node.Key.Kind == flruntime.ThreadReadingProcess && node.ToolCount > 0 {
				runs = append(runs, node.RunID.String())
			}
		}
		var err error
		links, err = s.documents.Links(ctx, meta.PersonalOwner(), source.ThreadID.String(), runs)
		if err != nil {
			return flowerNodePage{}, err
		}
	}
	var accepted flowerNodePage
	minimum, maximum := 1, len(source.Nodes)
	count := maximum
	for {
		retained, err := source.Retain(count)
		if err != nil {
			return flowerNodePage{}, err
		}
		page := projectFlowerNodePage(retained)
		for index := range page.Nodes {
			page.Nodes[index].ApprovalState = approvals[page.Nodes[index].Key.ID]
			if page.Nodes[index].Key.Kind == flruntime.ThreadReadingProcess {
				page.Nodes[index].Documents = links[page.Nodes[index].RunID.String()]
			}
		}
		raw, err := json.Marshal(page)
		if err != nil {
			return flowerNodePage{}, err
		}
		if len(raw) <= 64<<10 {
			accepted = page
			minimum = count + 1
		} else {
			maximum = count - 1
		}
		if minimum > maximum {
			break
		}
		count = minimum + (maximum-minimum)/2
	}
	if accepted.ThreadID == "" {
		return flowerNodePage{}, threadquery.ErrSnapshotLimit
	}
	return accepted, nil
}

func (s *Service) LocateFlowerNode(ctx context.Context, meta *session.Meta, threadID string, key flruntime.ThreadReadingKey) (flruntime.ThreadReadingLocation, error) {
	reader, scope, err := s.flowerNodeReader(ctx, meta, threadID)
	if err != nil {
		return flruntime.ThreadReadingLocation{}, err
	}
	return reader.LocateReadingNode(ctx, scope, identity.ThreadID(threadID), key)
}

func (s *Service) GetFlowerNodeDetails(ctx context.Context, meta *session.Meta, threadID string, input FlowerNodeDetailsInput) (flowerNodeDetails, error) {
	reader, scope, err := s.flowerNodeReader(ctx, meta, threadID)
	if err != nil {
		return flowerNodeDetails{}, err
	}
	return readFlowerNodeDetails(ctx, reader, scope, flruntime.ThreadReadingDetailsInput{ThreadID: identity.ThreadID(threadID), Parent: input.Parent, ItemID: input.ItemID, Generation: input.Generation, Revision: input.Revision, SHA256: input.SHA256})
}

func readFlowerNodeDetails(ctx context.Context, reader flruntime.ThreadReadingPageReader, scope threadquery.Scope, input flruntime.ThreadReadingDetailsInput) (flowerNodeDetails, error) {
	value, err := reader.ReadMessageDetails(ctx, scope, input)
	if err != nil {
		return flowerNodeDetails{}, err
	}
	if len(value.Attachments) > 0 && value.TurnID == "" {
		return flowerNodeDetails{}, threadquery.ErrRecordUnavailable
	}
	return projectFlowerNodeDetails(value, input.ThreadID, value.TurnID), nil
}
