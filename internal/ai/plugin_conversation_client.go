package ai

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"slices"
	"sync"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/floegence/redevplugin/v3/pkg/mutation"
	"github.com/google/jsonschema-go/jsonschema"
)

const PluginFlowerClientProtocol = "redeven.flower.client/1"

var ErrPluginFlowerProtocol = errors.New("unsupported plugin Redi client operation")

type pluginClientScope struct {
	service   *Service
	meta      *session.Meta
	owner     pluginflower.Owner
	bindingID string
}
type pluginClientOperation struct {
	effect       string
	inputSchema  func() (*jsonschema.Schema, error)
	outputSchema func() (*jsonschema.Schema, error)
	invoke       func(context.Context, pluginClientScope, json.RawMessage) (any, error)
}
type PluginFlowerOperation struct {
	Name         string             `json:"name"`
	Effect       string             `json:"effect"`
	InputSchema  *jsonschema.Schema `json:"input_schema"`
	OutputSchema *jsonschema.Schema `json:"output_schema"`
}
type pluginThreadInput[T any] struct {
	ThreadID string `json:"thread_id"`
	Input    T      `json:"input"`
}
type pluginEmpty struct{}
type pluginIDInput struct {
	ID string `json:"id"`
}
type pluginPageInput struct {
	Cursor string `json:"cursor,omitempty"`
	Limit  int    `json:"limit,omitempty"`
}
type pluginSendInput struct {
	SendUserTurnRequest
	StagingCapability string `json:"staging_capability,omitempty"`
}

func pluginInputSchema[I any]() (*jsonschema.Schema, error) {
	// RawMessage is an already encoded JSON value, never a JSON byte array.
	// Its owning operation validates the bounded domain-specific payload.
	return jsonschema.For[I](&jsonschema.ForOptions{TypeSchemas: map[reflect.Type]*jsonschema.Schema{reflect.TypeFor[json.RawMessage](): {}, reflect.TypeFor[[]byte](): {Types: []string{"string", "null"}, ContentEncoding: "base64"}}})
}

func pluginOperation[I, O any](effect string, fn func(context.Context, pluginClientScope, I) (O, error)) pluginClientOperation {
	var once sync.Once
	var schema *jsonschema.Resolved
	var schemaErr error
	return pluginClientOperation{effect: effect, inputSchema: func() (*jsonschema.Schema, error) { return pluginInputSchema[I]() }, outputSchema: func() (*jsonschema.Schema, error) {
		public, err := jsonschema.For[flowerPublicCurrent](nil)
		if err != nil {
			return nil, err
		}
		return jsonschema.For[O](&jsonschema.ForOptions{TypeSchemas: map[reflect.Type]*jsonschema.Schema{reflect.TypeFor[flruntime.ThreadView](): public, reflect.TypeFor[json.RawMessage](): {}, reflect.TypeFor[[]byte](): {Types: []string{"string", "null"}, ContentEncoding: "base64"}}})
	}, invoke: func(ctx context.Context, scope pluginClientScope, raw json.RawMessage) (any, error) {
		once.Do(func() {
			var inferred *jsonschema.Schema
			inferred, schemaErr = pluginInputSchema[I]()
			if schemaErr == nil {
				schema, schemaErr = inferred.Resolve(nil)
			}
		})
		if schemaErr != nil {
			return nil, schemaErr
		}
		var candidate any
		if json.Unmarshal(raw, &candidate) != nil || schema.Validate(candidate) != nil {
			return nil, pluginflower.ErrInvalid
		}
		var input I
		d := json.NewDecoder(bytes.NewReader(raw))
		d.DisallowUnknownFields()
		if err := d.Decode(&input); err != nil {
			return nil, pluginflower.ErrInvalid
		}
		if err := d.Decode(new(any)); err != io.EOF {
			return nil, pluginflower.ErrInvalid
		}
		value, err := fn(ctx, scope, input)
		if err != nil {
			return nil, err
		}
		if current, ok := any(value).(flruntime.ThreadView); ok {
			return flowerCurrentJSONView(current), nil
		}
		return value, nil
	}}
}
func pluginThreadOperation[I, O any](effect string, fn func(*Service, context.Context, *session.Meta, string, I) (O, error)) pluginClientOperation {
	return pluginOperation(effect, func(ctx context.Context, scope pluginClientScope, in pluginThreadInput[I]) (O, error) {
		var zero O
		if in.ThreadID == "" {
			return zero, pluginflower.ErrInvalid
		}
		if err := scope.service.requirePluginThreadScope(ctx, in.ThreadID); err != nil {
			return zero, err
		}
		if effect != "read" {
			if err := scope.service.requirePluginThreadWritable(ctx, in.ThreadID); err != nil {
				return zero, err
			}
		}
		return fn(scope.service, ctx, scope.meta, in.ThreadID, in.Input)
	})
}
func pluginThreadAction[I any](effect string, fn func(*Service, context.Context, *session.Meta, string, I) error) pluginClientOperation {
	return pluginThreadOperation(effect, func(s *Service, ctx context.Context, m *session.Meta, id string, in I) (pluginEmpty, error) {
		return pluginEmpty{}, fn(s, ctx, m, id, in)
	})
}

// This closed catalog is the sole plugin UI dispatch path. An effect mismatch
// is rejected before decoding, and no operation dispatches a path or Go method
// selected by a plugin. Schemas are derived from the actual typed contracts.
var pluginFlowerClientOperations = map[string]pluginClientOperation{
	"computer.target": pluginComputerRead(func(s *Service, ctx context.Context, m *session.Meta, id string, _ pluginEmpty) (TargetDescriptor, error) {
		target, err := s.ComputerTarget(ctx, m, id)
		if err != nil {
			return TargetDescriptor{}, err
		}
		runtime, ok := s.targetToolExecutor.(*ComputerUseRuntime)
		if !ok {
			return TargetDescriptor{}, pluginflower.ErrUnavailable
		}
		return runtime.ResolveTarget(ctx, target)
	}),
	"computer.access": pluginComputerRead(func(s *Service, ctx context.Context, m *session.Meta, id string, _ pluginEmpty) (ComputerAccess, error) {
		return s.ComputerAccess(ctx, m, id)
	}),
	"computer.candidates": pluginComputerRead(func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		BrowserSource string `json:"browser_source"`
	}) (ComputerTargetInventory, error) {
		return s.ComputerCandidates(ctx, m, id, in.BrowserSource)
	}),
	"computer.environment": pluginComputerRead(func(s *Service, ctx context.Context, m *session.Meta, _ string, _ pluginEmpty) (ComputerEnvironment, error) {
		return s.ComputerEnvironment(ctx, m)
	}),
	"conversation.open":  pluginOperation("write", openPluginClientConversation),
	"conversation.reply": pluginOperation("read", readPluginConversationReply),
	"temporary.reply":    pluginOperation("execute", temporaryReply),
	"mcp.connections":    pluginOperation("read", pluginMCPConnections),
	"mcp.content":        pluginOperation("execute", pluginMCPContent),
	"mcp.call":           pluginOperation("execute", pluginMCPCall),
	"outbox.list": pluginOperation("read", func(ctx context.Context, c pluginClientScope, _ pluginEmpty) ([]pluginflower.OutboxRecord, error) {
		return c.service.pluginFlower.Outbox(ctx, c.owner, c.bindingID)
	}),
	"outbox.update": pluginOperation("write", func(ctx context.Context, c pluginClientScope, in struct {
		Records []pluginflower.OutboxRecord `json:"records"`
	}) ([]pluginflower.OutboxRecord, error) {
		for _, record := range in.Records {
			var envelope struct {
				ParentThreadID string `json:"parentThreadId"`
				Input          struct {
					ThreadID string `json:"thread_id"`
				} `json:"input"`
			}
			if err := json.Unmarshal(record.Value, &envelope); err != nil {
				return nil, pluginflower.ErrInvalid
			}
			for _, id := range []string{envelope.ParentThreadID, envelope.Input.ThreadID} {
				if id != "" {
					if err := c.service.requirePluginThreadScope(ctx, id); err != nil {
						return nil, err
					}
				}
			}
		}
		return c.service.pluginFlower.UpdateOutbox(ctx, c.owner, c.bindingID, in.Records)
	}),
	"conversation.lookup": pluginOperation("read", func(ctx context.Context, c pluginClientScope, in struct {
		Key string `json:"key"`
	}) (*pluginConversationIdentity, error) {
		conversation, err := c.service.pluginFlower.ConversationByKey(ctx, c.owner, c.bindingID, in.Key)
		if err != nil || conversation == nil || conversation.ThreadID == "" || conversation.Lifecycle == "deleting" || conversation.Lifecycle == "deleted" {
			return nil, err
		}
		return &pluginConversationIdentity{ConversationID: conversation.ID, ThreadID: conversation.ThreadID, Revision: conversation.Revision}, nil
	}),
	"drafts.list": pluginOperation("read", func(ctx context.Context, c pluginClientScope, _ pluginEmpty) ([]pluginflower.Draft, error) {
		return c.service.pluginFlower.Drafts(ctx, c.owner, c.bindingID)
	}),
	"draft.save": pluginOperation("write", func(ctx context.Context, c pluginClientScope, in pluginflower.Draft) (pluginflower.Draft, error) {
		return c.service.pluginFlower.SaveDraft(ctx, c.owner, c.bindingID, in)
	}),
	"draft.file.write": pluginOperation("write", func(ctx context.Context, c pluginClientScope, in pluginflower.DraftFile) (struct {
		Offset int64 `json:"offset"`
	}, error) {
		offset, err := c.service.pluginFlower.WriteDraftFile(ctx, c.owner, c.bindingID, in)
		return struct {
			Offset int64 `json:"offset"`
		}{offset}, err
	}),
	"draft.file.read": pluginOperation("read", func(ctx context.Context, c pluginClientScope, in struct {
		ScopeID string `json:"scope_id"`
		FileID  string `json:"file_id"`
		Offset  int64  `json:"offset"`
	}) (pluginflower.DraftFile, error) {
		return c.service.pluginFlower.ReadDraftFile(ctx, c.owner, c.bindingID, in.ScopeID, in.FileID, in.Offset)
	}),
	"draft.files.prune": pluginOperation("delete", func(ctx context.Context, c pluginClientScope, in struct {
		ScopeID string   `json:"scope_id"`
		Keep    []string `json:"keep"`
	}) (pluginEmpty, error) {
		return pluginEmpty{}, c.service.pluginFlower.PruneDraftFiles(ctx, c.owner, c.bindingID, in.ScopeID, in.Keep)
	}),
	"binding.describe": pluginOperation("read", describePluginBinding),
	"conversation.resolve": pluginOperation("read", func(ctx context.Context, c pluginClientScope, in pluginIDInput) (pluginConversationIdentity, error) {
		conversation, err := c.service.pluginFlower.Conversation(ctx, c.owner, c.bindingID, in.ID)
		if err != nil {
			return pluginConversationIdentity{}, err
		}
		if err := c.service.requirePluginThreadScope(ctx, conversation.ThreadID); err != nil {
			return pluginConversationIdentity{}, err
		}
		return pluginConversationIdentity{ConversationID: conversation.ID, ThreadID: conversation.ThreadID, Revision: conversation.Revision}, nil
	}),
	"thread.conversation": pluginThreadOperation("read", func(s *Service, ctx context.Context, _ *session.Meta, id string, _ pluginEmpty) (pluginConversationIdentity, error) {
		conversation, err := s.pluginConversationForThread(ctx, id)
		if err != nil {
			return pluginConversationIdentity{}, err
		}
		return pluginConversationIdentity{ConversationID: conversation.ID, ThreadID: conversation.ThreadID, Revision: conversation.Revision}, nil
	}),
	"thread.pin": pluginThreadOperation("write", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		Pinned bool `json:"pinned"`
	}) (*threadstore.ThreadPinUpdate, error) {
		return s.SetThreadPinned(ctx, m, id, in.Pinned)
	}),
	"thread.move_pin": pluginThreadOperation("write", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		AnchorID  string `json:"anchor_id"`
		Placement string `json:"placement"`
	}) ([]threadstore.ThreadPinMetadata, error) {
		return s.MovePinnedThread(ctx, m, id, in.AnchorID, in.Placement)
	}),
	"thread.read": pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in FlowerMarkReadRequest) (FlowerMarkReadResponse, error) {
		return s.MarkFlowerRead(ctx, m, id, in)
	}),
	"threads.list": pluginOperation("read", func(ctx context.Context, c pluginClientScope, in pluginPageInput) (*ListThreadsResponse, error) {
		return c.service.ListThreads(ctx, c.meta, in.Limit, in.Cursor)
	}),
	"thread.get": pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, _ pluginEmpty) (*FlowerThreadDetail, error) {
		return s.GetFlowerThreadHistory(ctx, m, id, FlowerHistoryRequest{ReadingTail: true})
	}),
	"history.window":     pluginThreadOperation("read", (*Service).GetFlowerThreadHistory),
	"reading.page":       pluginThreadOperation("read", (*Service).GetFlowerNodePage),
	"reading.controls":   pluginThreadOperation("read", (*Service).GetFlowerControlPage),
	"reading.children":   pluginThreadOperation("read", (*Service).GetFlowerChildPage),
	"reading.stop_scope": pluginThreadOperation("read", (*Service).ReviewFlowerStop),
	"reading.locate":     pluginThreadOperation("read", (*Service).LocateFlowerNode),
	"reading.details":    pluginThreadOperation("read", (*Service).GetFlowerNodeDetails),
	"history.page":       pluginThreadOperation("read", (*Service).GetFlowerReadingPage),
	"history.body":       pluginThreadOperation("read", (*Service).GetFlowerHistoryBody),
	"history.item": pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in pluginIDInput) (json.RawMessage, error) {
		return s.GetFlowerHistoryItem(ctx, m, id, in.ID)
	}),
	"history.release":    pluginThreadAction("read", (*Service).ReleaseFlowerHistory),
	"activity.value":     pluginThreadOperation("read", (*Service).GetFlowerActivityValue),
	"activity.structure": pluginThreadOperation("read", (*Service).GetFlowerActivityStructure),
	"activity.field":     pluginThreadOperation("read", (*Service).GetFlowerActivityField),
	"turn.error":         pluginThreadOperation("read", (*Service).GetFlowerTurnError),
	"parent.events":      pluginThreadOperation("read", (*Service).GetFlowerParentEvents),
	"thread.rename": pluginThreadAction("write", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		Title string `json:"title"`
	}) error {
		return s.RenameThread(ctx, m, id, in.Title)
	}),
	"thread.model": pluginThreadAction("write", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		ModelID string `json:"model_id"`
	}) error {
		return s.SetThreadModel(ctx, m, id, in.ModelID)
	}),
	"thread.reasoning": pluginThreadAction("write", (*Service).SetThreadReasoningSelection),
	"turn.send": pluginOperation("execute", func(ctx context.Context, c pluginClientScope, in pluginSendInput) (SendUserTurnResponse, error) {
		if in.Create != nil || in.ThreadID == "" || !validClientRequestID(in.ClientRequestID) {
			return SendUserTurnResponse{}, pluginflower.ErrInvalid
		}
		request := in.SendUserTurnRequest
		request.StagingCapability = in.StagingCapability
		request.ClientRequestID = pluginFlowerRequestKey(c.bindingID, in.ThreadID, "client.send", in.ClientRequestID)
		out, err := c.service.SendUserTurn(ctx, c.meta, request)
		out.ClientRequestID = in.ClientRequestID
		return out, err
	}),
	"turn.stop": pluginThreadOperation("execute", func(s *Service, ctx context.Context, m *session.Meta, id string, in StopThreadRequest) (StopThreadResponse, error) {
		if !validClientRequestID(in.ClientRequestID) || (in.Subtree == nil && (in.ExpectedTurnID == "" || in.ExpectedRunID == "")) {
			return StopThreadResponse{}, pluginflower.ErrInvalid
		}
		scope, _ := pluginScope(ctx)
		in.ClientRequestID = pluginFlowerRequestKey(scope.BindingID, id, "client.stop", in.ClientRequestID)
		return s.StopThread(ctx, m, id, in)
	}),
	"turn.resume": pluginThreadOperation("execute", func(s *Service, ctx context.Context, m *session.Meta, id string, target ResumeThreadRequest) (RetryThreadContinuationResponse, error) {
		return s.ResumeThread(ctx, m, id, target)
	}),
	"turn.retry": pluginThreadOperation("execute", func(s *Service, ctx context.Context, m *session.Meta, id string, _ pluginEmpty) (RetryThreadContinuationResponse, error) {
		return s.RetryThreadContinuation(ctx, m, id)
	}),
	"turn.input": pluginOperation("execute", func(ctx context.Context, c pluginClientScope, in SubmitRequestUserInputResponseRequest) (SubmitRequestUserInputResponseResponse, error) {
		return c.service.SubmitRequestUserInputResponse(ctx, c.meta, in)
	}),
	"context.compact": pluginThreadOperation("execute", (*Service).CompactThreadContext),
	"queue.reorder":   pluginThreadAction("write", (*Service).ReorderQueue),
	"queue.delete": pluginThreadAction("delete", func(s *Service, ctx context.Context, m *session.Meta, id string, in pluginIDInput) error {
		return s.DeleteQueuedInput(ctx, m, id, in.ID)
	}),
	"queue.send": pluginThreadOperation("execute", func(s *Service, ctx context.Context, m *session.Meta, id string, in pluginIDInput) (flruntime.ThreadView, error) {
		return s.SendQueuedInputNow(ctx, m, id, in.ID)
	}),
	"queue.prepare": pluginThreadOperation("write", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		QueueID string             `json:"queue_id"`
		Request QueuedDraftRequest `json:"request"`
	}) (QueuedDraftResponse, error) {
		return s.PrepareQueuedDraft(ctx, m, id, in.QueueID, in.Request)
	}),
	"queue.take_back": pluginThreadOperation("write", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		QueueID     string `json:"queue_id"`
		Fingerprint string `json:"fingerprint"`
	}) (flruntime.ThreadView, error) {
		return s.TakeBackQueuedInput(ctx, m, id, in.QueueID, in.Fingerprint)
	}),
	"queue.edit": pluginThreadOperation("write", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		QueueID string                 `json:"queue_id"`
		Request EditQueuedInputRequest `json:"request"`
	}) (flruntime.ThreadView, error) {
		return s.EditQueuedInput(ctx, m, id, in.QueueID, in.Request)
	}),
	"message.prepare": pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, _ pluginEmpty) (MessageEditDraft, error) {
		return s.GetMessageEditDraft(ctx, m, id)
	}),
	"message.history": pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in pluginIDInput) (MessageEditHistory, error) {
		return s.GetMessageEditHistory(ctx, m, id, in.ID)
	}),
	"message.edit": pluginThreadOperation("execute", (*Service).EditLastUserMessage),
	"files.list": pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in pluginPageInput) (FlowerTaskFiles, error) {
		return s.GetTaskFiles(ctx, m, id, in.Cursor)
	}),
	"materials.list": pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in pluginPageInput) (FlowerTaskMaterials, error) {
		return s.GetTaskMaterials(ctx, m, id, in.Cursor)
	}),
	"files.clean": pluginThreadAction("delete", func(s *Service, ctx context.Context, m *session.Meta, id string, _ pluginEmpty) error {
		return s.CleanTaskFiles(ctx, m, id)
	}),
	"subagent.history": pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		ChildID string               `json:"child_id"`
		Request FlowerHistoryRequest `json:"request"`
	}) (*FlowerSubagentDetailResponse, error) {
		return s.GetFlowerSubagentHistory(ctx, m, id, in.ChildID, in.Request)
	}),
	"subagent.input": pluginThreadOperation("execute", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		ChildID string                 `json:"child_id"`
		Request SubagentInputOperation `json:"request"`
	}) (*FlowerSubagentDetailResponse, error) {
		return s.OperateFlowerSubagentInput(ctx, m, id, in.ChildID, in.Request)
	}),
	"tool.preview": pluginThreadOperation("read", func(s *Service, ctx context.Context, meta *session.Meta, id string, in FlowerToolPreviewRequest) (FlowerToolPreview, error) {
		in.ThreadID = id
		return s.ReadFlowerToolPreview(ctx, meta, in)
	}),
	"terminal.read": pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		RunID     string `json:"run_id"`
		ProcessID string `json:"process_id"`
		AfterSeq  int64  `json:"after_seq"`
	}) (*terminalProcessSnapshot, error) {
		return s.ReadTerminalProcess(ctx, m, in.RunID, in.ProcessID, in.AfterSeq, id)
	}),
	"goal.manage": pluginOperation("execute", func(ctx context.Context, c pluginClientScope, in ThreadGoalRequest) (pluginGoalResult, error) {
		if in.NewThread != nil || in.ThreadID == "" || !validClientRequestID(in.ClientRequestID) {
			return pluginGoalResult{}, pluginflower.ErrInvalid
		}
		in.ClientRequestID = pluginFlowerRequestKey(c.bindingID, in.ThreadID, "client.goal", in.ClientRequestID)
		result, current, err := c.service.ManageThreadGoal(ctx, c.meta, in)
		return pluginGoalResult{result, current}, err
	}),
}

type pluginBindingDescription struct {
	ComputerUseEnabled bool                                 `json:"computer_use_enabled"`
	DefaultModelID     string                               `json:"default_model_id"`
	Preferences        pluginflower.ConversationPreferences `json:"conversation_preferences"`
	Title              string                               `json:"title"`
	Revision           int64                                `json:"revision"`
	Models             *ModelsResponse                      `json:"models"`
	HostTools          []string                             `json:"host_tools"`
	PermissionType     string                               `json:"permission_type"`
	StorageGeneration  string                               `json:"storage_generation"`
}
type pluginConversationIdentity struct {
	ConversationID string `json:"conversation_id"`
	ThreadID       string `json:"thread_id"`
	Revision       int64  `json:"revision"`
}

type pluginGoalResult struct {
	Result  flruntime.GoalMutationResult `json:"result"`
	Current flruntime.ThreadView         `json:"current"`
}

func (r pluginGoalResult) MarshalJSON() ([]byte, error) {
	return json.Marshal(struct {
		Result  flruntime.GoalMutationResult `json:"result"`
		Current flowerCurrentJSONView        `json:"current"`
	}{r.Result, flowerCurrentJSONView(r.Current)})
}

func PluginFlowerOperationCatalog() ([]PluginFlowerOperation, error) {
	out := make([]PluginFlowerOperation, 0, len(pluginFlowerClientOperations))
	for name, operation := range pluginFlowerClientOperations {
		input, err := operation.inputSchema()
		if err != nil {
			return nil, err
		}
		output, err := operation.outputSchema()
		if err != nil {
			return nil, err
		}
		out = append(out, PluginFlowerOperation{Name: name, Effect: operation.effect, InputSchema: input, OutputSchema: output})
	}
	slices.SortFunc(out, func(a, b PluginFlowerOperation) int { return cmp.Compare(a.Name, b.Name) })
	return out, nil
}

func (s *Service) PluginFlowerClient(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID string, source capability.ExecutionBinding, protocol, effect, operation string, input json.RawMessage) (json.RawMessage, error) {
	if protocol != PluginFlowerClientProtocol || len(input) > 1500000 {
		return nil, ErrPluginFlowerProtocol
	}
	op, ok := pluginFlowerClientOperations[operation]
	if !ok || op.effect != effect || string(source.Effect) != effect {
		return nil, ErrPluginFlowerProtocol
	}
	ctx, err := s.pluginInvocationContext(ctx, meta, owner, bindingID, source)
	if err != nil {
		return nil, err
	}
	value, err := op.invoke(ctx, pluginClientScope{s, meta, owner, bindingID}, input)
	if err != nil {
		return nil, err
	}
	if err := s.decorateFlowerReadOutput(ctx, meta, value); err != nil {
		return nil, err
	}
	// A delayed result belongs to its original binding and grants. Revocation
	// after dispatch must not disclose data or turn a completed effect into a
	// safe-to-retry failure.
	if err := s.validatePluginFlowerResult(ctx, meta, owner, bindingID, source); err != nil {
		if effect != "read" {
			return nil, mutation.Unknown(err)
		}
		return nil, err
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	if len(raw) > 1500000 {
		return nil, errors.New("Redi response exceeds the client frame limit; use its paginated read")
	}
	return raw, nil
}

func (s *Service) validatePluginFlowerResult(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID string, source capability.ExecutionBinding) error {
	initial, ok := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
	if !ok {
		return pluginflower.ErrUnavailable
	}
	current, err := s.pluginInvocationContext(ctx, meta, owner, bindingID, source)
	if err != nil {
		return err
	}
	next, ok := current.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
	if !ok || next.BindingID != initial.BindingID || next.ProfileDigest != initial.ProfileDigest || next.GrantsDigest != initial.GrantsDigest {
		return pluginflower.ErrUnavailable
	}
	return nil
}

// Observe uses the existing canonical fragmented live stream. Closing this
// subscription detaches observation and never cancels an accepted turn.
type PluginFlowerClientSubscription struct {
	stream   *FlowerLiveStreamSubscription
	validate func(context.Context) error
	timer    *time.Timer
}

func (subscription *PluginFlowerClientSubscription) Close() {
	if subscription.timer != nil {
		subscription.timer.Stop()
	}
	subscription.stream.Close()
}

func (subscription *PluginFlowerClientSubscription) Next(ctx context.Context) (*FlowerLiveStreamFrame, error) {
	if err := subscription.validate(ctx); err != nil {
		subscription.Close()
		return nil, err
	}
	frame, err := subscription.stream.Next(ctx)
	if err != nil {
		return nil, err
	}
	if err := subscription.validate(ctx); err != nil {
		subscription.Close()
		return nil, err
	}
	return frame, nil
}

func (s *Service) ObservePluginFlowerClient(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID string, source capability.ExecutionBinding) (*PluginFlowerClientSubscription, error) {
	return s.observePluginFlowerClient(ctx, meta, owner, bindingID, "", source)
}

// ObservePluginFlowerConversation has a narrower audience than the official
// binding-wide view. Its initial baseline and every later event retain that
// scope, including descendants; another conversation is never sent then hidden.
func (s *Service) ObservePluginFlowerConversation(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID, conversationID string, source capability.ExecutionBinding) (*PluginFlowerClientSubscription, error) {
	if conversationID == "" {
		return nil, pluginflower.ErrInvalid
	}
	return s.observePluginFlowerClient(ctx, meta, owner, bindingID, conversationID, source)
}

func (s *Service) observePluginFlowerClient(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID, conversationID string, source capability.ExecutionBinding) (*PluginFlowerClientSubscription, error) {
	ctx, err := s.pluginInvocationContext(ctx, meta, owner, bindingID, source)
	if err != nil {
		return nil, err
	}
	if conversationID != "" {
		if _, err := s.pluginFlower.Conversation(ctx, owner, bindingID, conversationID); err != nil {
			return nil, err
		}
		scope, _ := pluginScope(ctx)
		scope.ConversationID = conversationID
		ctx = context.WithValue(ctx, pluginConversationScopeKey{}, scope)
	}
	stream, err := s.SubscribeFlowerLiveStream(ctx, meta, FlowerLiveStreamRequest{})
	if err != nil {
		return nil, err
	}
	validate := func(readCtx context.Context) error {
		// Retain the admission snapshot while allowing the caller's deadline to
		// bound each validation. A late frame cannot cross a changed grant.
		authority := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
		readCtx = context.WithValue(readCtx, pluginFlowerInvocationKey{}, authority)
		return s.validatePluginFlowerResult(readCtx, meta, owner, bindingID, source)
	}
	s.mu.Lock()
	stream.subscriber.pluginValidate = validate
	s.mu.Unlock()
	subscription := &PluginFlowerClientSubscription{stream: stream, validate: validate}
	if !source.Quota.ExpiresAt.IsZero() {
		subscription.timer = time.AfterFunc(time.Until(source.Quota.ExpiresAt), stream.Close)
	}
	return subscription, nil
}

func (s *Service) pluginConversationForThread(ctx context.Context, threadID string) (pluginflower.Conversation, error) {
	if err := s.requirePluginThreadScope(ctx, threadID); err != nil {
		return pluginflower.Conversation{}, err
	}
	_, c, err := s.pluginThreadOwner(ctx, threadID)
	if err == nil && c.ThreadID != identity.ThreadID(threadID).String() {
		return c, pluginflower.ErrUnavailable
	}
	return c, err
}

func decodePluginFlowerJSON(raw []byte, out any) error {
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(out); err != nil {
		return pluginflower.ErrInvalid
	}
	if err := d.Decode(new(any)); err != io.EOF {
		return pluginflower.ErrInvalid
	}
	return nil
}

func describePluginBinding(ctx context.Context, c pluginClientScope, _ pluginEmpty) (pluginBindingDescription, error) {
	binding, err := c.service.pluginFlower.Get(ctx, c.owner, c.bindingID)
	if err != nil {
		return pluginBindingDescription{}, err
	}
	profile, err := pluginflower.DecodeProfile(binding.Profile)
	if err != nil {
		return pluginBindingDescription{}, err
	}
	grants, err := pluginflower.DecodeGrants(binding.Grants, profile)
	if err != nil {
		return pluginBindingDescription{}, err
	}
	models, err := c.service.ListModelsForSession(ctx, c.meta)
	if err != nil {
		return pluginBindingDescription{}, err
	}
	preferences, err := c.service.pluginFlower.ConversationPreferences(ctx, c.owner, c.bindingID)
	if err != nil {
		return pluginBindingDescription{}, err
	}
	if grants.ModelID != "" {
		models.CurrentModel = grants.ModelID
	}
	defaultModel := models.CurrentModel
	if preferences.ModelID != "" {
		models.CurrentModel = preferences.ModelID
	}
	permission := grants.PermissionType
	if permission == "" {
		permission = "approval_required"
	}
	computerEnabled := c.service.computerUseEnabled()
	hostTools := grants.HostTools
	if !computerEnabled {
		hostTools = slices.DeleteFunc(slices.Clone(hostTools), isComputerUseToolName)
	}
	return pluginBindingDescription{Title: profile.Title, Revision: binding.Revision, Models: models, DefaultModelID: defaultModel, HostTools: hostTools, ComputerUseEnabled: computerEnabled, PermissionType: permission, StorageGeneration: c.service.StorageGeneration(), Preferences: preferences}, nil
}
