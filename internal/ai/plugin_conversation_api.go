package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/agentconversation"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/floegence/redevplugin/v3/pkg/mutation"
)

type PluginFlowerConversation struct {
	Lifetime string `json:"lifetime,omitempty"`
	ID       string `json:"conversation_id"`
	Key      string `json:"key"`
	Title    string `json:"title"`
	Archived bool   `json:"archived"`
	Revision int64  `json:"revision"`
	State    string `json:"state"`
}
type PluginFlowerBinding struct {
	ID        string   `json:"binding_id"`
	Revision  int64    `json:"revision"`
	Protocol  string   `json:"client_protocol"`
	Available bool     `json:"available"`
	Reasons   []string `json:"unavailable_reasons"`
}
type PluginFlowerReceipt struct {
	RequestID      string `json:"request_id"`
	ConversationID string `json:"conversation_id"`
	State          string `json:"state"`
	TurnID         string `json:"turn_id"`
}

// InvokePluginFlower accepts the exact Invocation received by the platform
// adapter. This method is never exposed as an HTTP body or an RPC DTO.
func (s *Service) InvokePluginFlower(ctx context.Context, meta *session.Meta, inv capability.Invocation) (result any, resultErr error) {
	if s.pluginFlower == nil || meta == nil || !meta.CanRead {
		return nil, pluginflower.ErrUnavailable
	}
	source := inv.Execution.ExecutionBinding
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: source.PluginInstanceID}
	s.mu.Lock()
	host := s.pluginFlowerHost
	s.mu.Unlock()
	if host == nil {
		return nil, pluginflower.ErrUnavailable
	}
	if err := host.Validate(ctx, meta, source); err != nil {
		return nil, err
	}
	text := func(k string) string { v, _ := inv.Arguments[k].(string); return v }
	revision := func(k string) int64 {
		switch v := inv.Arguments[k].(type) {
		case float64:
			return int64(v)
		case int64:
			return v
		case int:
			return int64(v)
		case json.Number:
			n, _ := v.Int64()
			return n
		}
		return 0
	}
	method := source.TargetMethod
	for name, value := range source.Target.Fields {
		if value != inv.Arguments[name] {
			return nil, pluginflower.ErrUnavailable
		}
	}
	if method == "agent.conversation.bind" || method == agentconversation.OpenRoleMethod {
		var raw json.RawMessage
		var err error
		var expected *int64
		objectKey := text("object_key")
		if method == agentconversation.OpenRoleMethod {
			resolver, ok := host.(interface {
				DeclaredRole(context.Context, *session.Meta, capability.ExecutionBinding) (agentconversation.DeclaredRole, error)
			})
			if !ok {
				return nil, pluginflower.ErrUnavailable
			}
			var role agentconversation.DeclaredRole
			role, err = resolver.DeclaredRole(ctx, meta, source)
			raw, objectKey = role.Profile, role.ObjectKey
		} else {
			raw, err = json.Marshal(inv.Arguments["profile"])
			r := revision("expected_revision")
			expected = &r
		}
		if err != nil {
			return nil, err
		}
		p, err := pluginflower.DecodeProfile(raw)
		if err != nil {
			return nil, err
		}
		if _, err := host.Methods(ctx, meta, source, p.Methods); err != nil {
			return nil, err
		}
		contextMethods, err := host.Methods(ctx, meta, source, p.ContextMethods)
		if err != nil {
			return nil, err
		}
		for _, method := range contextMethods {
			if method.Tool.Mutating {
				return nil, pluginflower.ErrInvalid
			}
		}
		b, err := s.pluginFlower.OpenProfile(ctx, owner, objectKey, p.ID, source.ActiveFingerprint, raw, expected, func() error { return host.Validate(ctx, meta, source) })
		if err != nil {
			return nil, err
		}
		return s.pluginFlowerBindingView(b)
	}
	bindingID := text("binding_id")
	nativeContext := ctx
	ctx, err := s.pluginInvocationContext(ctx, meta, owner, bindingID, source)
	if err != nil {
		return nil, err
	}
	if strings.HasPrefix(method, "agent.conversation.library.") {
		development, err := s.developmentLibrary(ctx, meta, source)
		if err != nil {
			return nil, err
		}
		switch method {
		case "agent.conversation.library.create", "agent.conversation.library.rename", "agent.conversation.library.delete":
			if development {
				nativeContext = ctx
			}
			return s.managePluginLibrary(nativeContext, meta, owner, bindingID, text("thread_id"), text("title"), text("request_id"), source, development)
		case "agent.conversation.library.send", "agent.conversation.library.cancel_send", "agent.conversation.library.result":
			thread := text("thread_id")
			if thread == "" || source.Target.Fields["thread_id"] != thread || !slices.Contains(source.Permissions.Granted, "agent.conversation.library.read") {
				return nil, pluginflower.ErrUnavailable
			}
			if method != "agent.conversation.library.result" && (source.Effect != capability.EffectExecute || !slices.Contains(source.Permissions.Granted, "agent.conversation.library.send")) {
				return nil, pluginflower.ErrUnavailable
			}
			if _, err := s.scopedLibrary(ctx, meta, owner, libraryReadInput{Binding: bindingID, Thread: thread}, development); err != nil {
				return nil, err
			}
			if !development {
				ctx = context.WithValue(ctx, pluginConversationScopeKey{}, pluginConversationScope{Owner: owner, BindingID: bindingID, SharedThread: thread})
			}
			c := pluginflower.Conversation{ID: thread, ThreadID: thread, BindingID: bindingID}
			switch method {
			case "agent.conversation.library.send":
				return s.sendPluginConversation(ctx, meta, c, text("request_id"), text("text"), text("model_id"), text("effort"))
			case "agent.conversation.library.cancel_send":
				return pluginEmpty{}, s.cancelOriginalPluginSend(ctx, meta, c, text("request_id"))
			default:
				result, err := s.originalPluginSendResult(ctx, meta, c, pluginReplyInput{RequestID: text("request_id"), Cursor: text("cursor")})
				if err != nil {
					return nil, err
				}
				return result, s.validatePluginFlowerResult(ctx, meta, owner, bindingID, source)
			}
		}
		return s.readPluginLibrary(ctx, meta, owner, source, inv.Arguments, development)
	}
	if strings.HasPrefix(method, "agent.conversation.client.") && method != "agent.conversation.client.observe" {
		if text("operation") == "conversation.reply" {
			if text("conversation_id") == "" {
				return nil, pluginflower.ErrInvalid
			}
			ctx = context.WithValue(ctx, pluginConversationScopeKey{}, pluginConversationScope{Owner: owner, BindingID: bindingID, ConversationID: text("conversation_id")})
		}
		if method == "agent.conversation.client.execute" && text("operation") == "mcp.inspect" {
			// A private host context, installed only by the trusted settings path,
			// is required in addition to the platform-issued execution authority.
			var input PluginFlowerMCPConfigurationRequest
			if json.Unmarshal([]byte(text("input_json")), &input) != nil {
				return nil, pluginflower.ErrInvalid
			}
			result, err := pluginMCPInspect(ctx, pluginClientScope{service: s, meta: meta, owner: owner, bindingID: bindingID}, input)
			if err != nil {
				return nil, err
			}
			return map[string]any{"output_json": string(result)}, nil
		}
		raw, err := s.PluginFlowerClient(ctx, meta, owner, bindingID, source, text("protocol"), strings.TrimPrefix(method, "agent.conversation.client."), text("operation"), json.RawMessage(text("input_json")))
		if err != nil {
			return nil, err
		}
		return map[string]any{"output_json": string(raw)}, nil
	}
	switch method {
	case "agent.conversation.pick":
		return s.consumePluginSelection(ctx, meta, owner, bindingID, text("request_id"), text("access"), source)
	case "agent.conversation.threads", "agent.conversation.locate":
		return s.pluginThreadCatalog(ctx, meta, bindingID, owner, source, inv.Arguments)
	case "agent.conversation.models":
		description, err := describePluginBinding(ctx, pluginClientScope{service: s, meta: meta, bindingID: bindingID, owner: owner}, pluginEmpty{})
		if err != nil {
			return nil, err
		}
		type choice struct {
			ID      string   `json:"id"`
			Label   string   `json:"label"`
			Efforts []string `json:"efforts"`
		}
		choices := make([]choice, 0, len(description.Models.Models))
		for _, m := range description.Models.Models {
			choices = append(choices, choice{ID: m.ID, Label: m.Label, Efforts: append([]string{}, m.ReasoningCapability.SupportedLevels...)})
		}
		return map[string]any{"current": description.Models.CurrentModel, "models": choices}, s.validatePluginFlowerResult(ctx, meta, owner, bindingID, source)
	case "agent.conversation.open":
		if text("lifetime") == "temporary" && s.temporaryParent == nil {
			return nil, ErrPluginConversationClosed
		}
		var prefs *pluginConversationPreferences
		if text("agent") != "" {
			if text("agent") != "host" || text("lifetime") != "temporary" || s.temporaryParent == nil {
				return nil, pluginflower.ErrInvalid
			}
			prefs = &pluginConversationPreferences{HostAgent: true}
		}
		c, _, err := s.openPluginConversation(ctx, meta, owner, bindingID, text("key"), text("title"), prefs)
		if err != nil {
			return nil, err
		}
		return s.pluginFlowerConversationView(ctx, meta, c)
	case "agent.conversation.list":
		after := text("cursor")
		if len(after) > 128 {
			return nil, pluginflower.ErrInvalid
		}
		archived, _ := inv.Arguments["archived"].(bool)
		items, next, err := s.pluginFlower.ConversationPage(ctx, owner, bindingID, after, archived, 50)
		if err != nil {
			return nil, err
		}
		out := make([]PluginFlowerConversation, 0, len(items))
		for _, c := range items {
			view, err := s.pluginFlowerConversationView(ctx, meta, c)
			if err != nil {
				return nil, err
			}
			out = append(out, view)
		}
		return struct {
			Conversations []PluginFlowerConversation `json:"conversations"`
			Next          string                     `json:"next_cursor"`
		}{out, next}, nil
	case "agent.conversation.context":
		b, err := s.pluginFlower.SetContext(ctx, owner, bindingID, revision("revision"), json.RawMessage(text("context_json")))
		return map[string]any{"revision": b.Revision}, err
	case "agent.conversation.configure":
		// The trusted product configuration panel commits exact reviewed grants.
		// This confirmed capability call returns the resulting availability only.
		b, err := s.pluginFlower.Get(ctx, owner, bindingID)
		if err != nil {
			return nil, err
		}
		view, err := s.pluginFlowerBindingView(b)
		if err != nil {
			return nil, err
		}
		return map[string]any{"revision": view.Revision, "available": view.Available, "unavailable_reasons": view.Reasons}, nil
	case "agent.conversation.dispose":
		return pluginEmpty{}, s.DeletePluginAgent(ctx, meta, owner, bindingID, revision("revision"))
	}
	c, err := s.pluginFlower.Conversation(ctx, owner, bindingID, text("conversation_id"))
	var selected pluginflower.SelectedThread
	if strings.HasPrefix(text("conversation_id"), "pfs_") {
		write := method == "agent.conversation.send" || method == "agent.conversation.cancel_send"
		switch method {
		case "agent.conversation.get", "agent.conversation.history", "agent.conversation.body", "agent.conversation.window", "agent.conversation.attachment", "agent.conversation.result", "agent.conversation.receipt", "agent.conversation.send", "agent.conversation.cancel_send":
		default:
			return nil, pluginflower.ErrUnavailable
		}
		var b pluginflower.Binding
		b, selected, err = s.selectedThread(ctx, meta, owner, bindingID, text("conversation_id"), write)
		if err != nil {
			return nil, err
		}
		if source.Effect == capability.EffectRead {
			defer func() {
				if resultErr != nil {
					return
				}
				_, _, resultErr = s.selectedThread(ctx, meta, owner, bindingID, selected.ID, false)
				if resultErr == nil {
					resultErr = s.validatePluginFlowerResult(ctx, meta, owner, bindingID, source)
				}
				if resultErr != nil {
					result = nil
				}
			}()
		}
		if method == "agent.conversation.get" {
			return s.selectedThreadView(ctx, meta, b, selected)
		}
		ctx = context.WithValue(ctx, pluginConversationScopeKey{}, pluginConversationScope{Owner: owner, BindingID: bindingID, SharedThread: selected.Thread})
		c = pluginflower.Conversation{ID: selected.ID, ThreadID: selected.Thread, BindingID: bindingID, Lifecycle: "active", Key: selected.ID, Revision: b.Revision}
	}
	if err != nil {
		return nil, err
	}
	switch method {
	case "agent.conversation.close":
		if s.temporaryParent == nil {
			return nil, pluginflower.ErrInvalid
		}
		return pluginEmpty{}, s.DeletePluginConversation(ctx, meta, owner, bindingID, c.ID, c.Revision)
	case "agent.conversation.history", "agent.conversation.body", "agent.conversation.window", "agent.conversation.attachment":
		in := libraryReadInput{Binding: bindingID, Thread: c.ThreadID, Cursor: text("cursor"), Ref: text("ref"), Limit: int(revision("limit")), After: text("after")}
		if in.Limit < 0 || in.Limit > 100 {
			return nil, pluginflower.ErrInvalid
		}
		scope, err := s.flowerHistoryScope(ctx, meta, c.ThreadID)
		if err != nil {
			return nil, err
		}
		// Bind pagination to the exact grant. Reauthorizing the same thread must not revive its old cursor.
		scope.Authority = pluginFlowerRequestKey(bindingID, c.ID, "public-history", scope.Authority)
		var out any
		switch method {
		case "agent.conversation.attachment":
			out, err = s.pluginAttachment(ctx, meta, scope, in, int(revision("index")), source)
		case "agent.conversation.history":
			out, err = s.pluginPublicMessages(ctx, scope, in)
		case "agent.conversation.body":
			out, err = s.pluginPublicBody(ctx, scope, in)
		default:
			out, err = s.pluginPublicWindow(ctx, scope, in)
		}
		if err != nil {
			return nil, err
		}
		if err = s.requirePluginThreadScope(ctx, c.ThreadID); err != nil {
			return nil, err
		}
		return out, s.validatePluginFlowerResult(ctx, meta, owner, bindingID, source)
	case "agent.conversation.events.read":
		if s.temporaryParent == nil {
			return nil, pluginflower.ErrInvalid
		}
		return s.readTemporaryEvents(ctx, meta, owner, c, source, text("after"))
	case "agent.conversation.get":
		return s.pluginFlowerConversationView(ctx, meta, c)
	case "agent.conversation.update":
		return s.updatePluginFlowerConversation(ctx, meta, owner, bindingID, c, revision("revision"), inv.Arguments)
	case "agent.conversation.fork":
		c, _, err := s.ForkPluginConversation(ctx, meta, owner, bindingID, c.ID, text("key"), text("request_id"), text("source_item_id"))
		if err != nil {
			return nil, err
		}
		return s.pluginFlowerConversationView(ctx, meta, c)
	case "agent.conversation.delete":
		return pluginEmpty{}, s.DeletePluginConversation(ctx, meta, owner, bindingID, c.ID, revision("revision"))
	case "agent.conversation.send":
		return s.sendPluginConversation(ctx, meta, c, text("request_id"), text("text"), text("model_id"), text("effort"))
	case "agent.conversation.receipt":
		return s.pluginFlowerReceipt(ctx, c, text("request_id"))
	case "agent.conversation.result":
		page, err := s.originalPluginSendResult(ctx, meta, c, pluginReplyInput{RequestID: text("request_id"), Cursor: text("cursor")})
		if err != nil {
			return nil, err
		}
		return page, s.validatePluginFlowerResult(ctx, meta, owner, bindingID, source)
	case "agent.conversation.cancel_send":
		return pluginEmpty{}, s.cancelOriginalPluginSend(ctx, meta, c, text("request_id"))
	case "agent.conversation.stop":
		if err := s.requirePluginThreadWritable(ctx, c.ThreadID); err != nil {
			return nil, err
		}
		current, err := s.threadRuntime.View(ctx, identity.ThreadID(c.ThreadID))
		if err != nil {
			return nil, err
		}
		_, err = s.threadRuntime.Cancel(ctx, flruntime.CancelInput{ThreadID: current.ThreadID, ExpectedTurnID: current.TurnID, ExpectedRunID: current.RunID, RequestKey: flruntime.RequestKey(pluginFlowerRequestKey(bindingID, c.ID, "stop", text("request_id"))), Mode: flruntime.CancelModeGraceful, IncludeDescendants: true})
		return pluginEmpty{}, err
	case "agent.conversation.approve":
		if text("protocol") != PluginFlowerClientProtocol || source.Confirmation.ConfirmationID == "" {
			return nil, ErrPluginFlowerProtocol
		}
		var approval SubmitFlowerApprovalRequest
		if err := decodePluginFlowerJSON([]byte(text("approval_json")), &approval); err != nil {
			return nil, err
		}
		if approval.ThreadID != c.ThreadID {
			return nil, pluginflower.ErrUnavailable
		}
		if err := s.consumePluginFlowerReview(ctx, meta, bindingID, c.ID, approval); err != nil {
			return nil, err
		}
		result, err := s.submitFlowerApproval(ctx, meta, approval)
		if err != nil {
			// The exact review is consumed before dispatch. A failed acknowledgment
			// is not proof that the canonical decision (and resulting effect) failed.
			// Reconcile current interactions; never silently replay an approval.
			return nil, mutation.Unknown(err)
		}
		raw, err := json.Marshal(result)
		return map[string]any{"output_json": string(raw)}, err
	default:
		return nil, ErrPluginFlowerProtocol
	}
}

func pluginFlowerRequestKey(binding, conversation, operation, request string) string {
	digest := sha256.Sum256([]byte(binding + "\x00" + conversation + "\x00" + operation + "\x00" + request))
	return "plugin-" + hex.EncodeToString(digest[:])
}

func pluginConversationCommandKey(c pluginflower.Conversation, operation, request string) string {
	id := c.ID
	if strings.HasPrefix(id, "pfs_") {
		id = c.ThreadID
	} // A selection is a grant, not a second conversation.
	return pluginFlowerRequestKey(c.BindingID, id, operation, request)
}

func (s *Service) sendPluginConversation(ctx context.Context, meta *session.Meta, c pluginflower.Conversation, request, text, model, effort string) (PluginFlowerReceipt, error) {
	a := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
	a.Selection = &pluginSendSelection{Model: model, Effort: effort}
	ctx = context.WithValue(ctx, pluginFlowerInvocationKey{}, a)
	key := pluginConversationCommandKey(c, "send", request)
	out, err := s.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: c.ThreadID, ClientRequestID: key, Model: model, Options: RunOptions{ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevel(effort)}}, Input: RunInput{Text: text}, StorageGeneration: s.StorageGeneration()})
	if err != nil {
		return PluginFlowerReceipt{}, err
	}
	return PluginFlowerReceipt{RequestID: request, ConversationID: c.ID, State: "accepted", TurnID: out.TurnID}, nil
}

func (s *Service) cancelOriginalPluginSend(ctx context.Context, meta *session.Meta, c pluginflower.Conversation, request string) error {
	if err := requireRWX(meta); err != nil {
		return err
	}
	if err := s.requirePluginThreadWritable(ctx, c.ThreadID); err != nil {
		return err
	}
	r, view, err := s.pluginFlowerRequestView(ctx, c, request)
	if err != nil {
		return err
	}
	if r.State == "unknown" {
		return pluginflower.ErrUnavailable
	}
	if r.State == "cancelled" || r.State == "completed" || r.State == "failed" || r.State == "interrupted" {
		return nil
	}
	if view == nil {
		return pluginflower.ErrConflict
	}
	key := pluginConversationCommandKey(c, "send", request)
	if queued, ok := queuedInputFor(*view, key); ok {
		_, err := s.TakeBackQueuedInput(ctx, meta, c.ThreadID, queued.ID, queuedInputFingerprint(queued.Input))
		return err
	}
	for _, turn := range view.Turns {
		if r.TurnID == "" || turn.TurnID.String() != r.TurnID {
			continue
		}
		if turn.Outcome != nil {
			return nil
		}
		if view.TurnID != turn.TurnID || view.RunID != turn.RunID || turn.RunID == "" {
			return pluginflower.ErrConflict
		}
		_, err = s.threadRuntime.Cancel(ctx, flruntime.CancelInput{ThreadID: view.ThreadID, ExpectedTurnID: turn.TurnID, ExpectedRunID: turn.RunID, RequestKey: flruntime.RequestKey(pluginConversationCommandKey(c, "cancel_send", request)), Mode: flruntime.CancelModeGraceful, IncludeDescendants: true})
		return err
	}
	return pluginflower.ErrConflict
}
func (s *Service) pluginFlowerBindingView(b pluginflower.Binding) (PluginFlowerBinding, error) {
	p, err := pluginflower.DecodeProfile(b.Profile)
	if err != nil {
		return PluginFlowerBinding{}, err
	}
	g, err := pluginflower.DecodeGrants(b.Grants, p)
	if err != nil {
		return PluginFlowerBinding{}, err
	}
	reasons := []string{}
	for _, slot := range p.MCPSlots {
		if !slot.Required {
			continue
		}
		found := false
		for _, grant := range g.MCP {
			if grant.Slot == slot.ID {
				found = true
				break
			}
		}
		if !found {
			reasons = append(reasons, "mcp_slot_unbound:"+slot.ID)
		}
	}
	if b.Lifecycle != "active" {
		reasons = append(reasons, "binding_"+b.Lifecycle)
	}
	return PluginFlowerBinding{ID: b.ID, Revision: b.Revision, Protocol: PluginFlowerClientProtocol, Available: len(reasons) == 0, Reasons: reasons}, nil
}
func (s *Service) pluginFlowerConversationView(ctx context.Context, meta *session.Meta, c pluginflower.Conversation) (PluginFlowerConversation, error) {
	if c.Lifecycle != "active" && c.Lifecycle != "archived" {
		return PluginFlowerConversation{}, pluginflower.ErrUnavailable
	}
	view, err := s.GetThreadSummary(ctx, meta, c.ThreadID)
	if err != nil {
		return PluginFlowerConversation{}, err
	}
	if view == nil {
		return PluginFlowerConversation{}, pluginflower.ErrUnavailable
	}
	state := "idle"
	switch view.RunStatus {
	case "running", "accepted", "recovering", "finalizing":
		state = "running"
	case "waiting_approval", "waiting_user":
		state = "waiting"
	case "failed", "timed_out":
		state = "failed"
	}
	out := PluginFlowerConversation{ID: c.ID, Key: c.Key, Title: view.Title, Archived: c.Lifecycle == "archived", Revision: c.Revision, State: state}
	if s.temporaryParent != nil {
		out.Lifetime = "temporary"
	}
	return out, nil
}
func (s *Service) pluginFlowerReceipt(ctx context.Context, c pluginflower.Conversation, requestID string) (PluginFlowerReceipt, error) {
	out, _, err := s.pluginFlowerRequestView(ctx, c, requestID)
	// The published receipt contract predates the interrupted terminal outcome.
	if out.State == "interrupted" {
		out.State = "failed"
	}
	return out, err
}

func (s *Service) pluginFlowerRequestView(ctx context.Context, c pluginflower.Conversation, requestID string) (PluginFlowerReceipt, *flruntime.ThreadView, error) {
	out := PluginFlowerReceipt{RequestID: requestID, ConversationID: c.ID, State: "unknown"}
	if err := s.requirePluginThreadScope(ctx, c.ThreadID); err != nil {
		return out, nil, err
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadSendStateReader)
	if !ok {
		return out, nil, errors.New("canonical send lookup is unavailable")
	}
	key := pluginConversationCommandKey(c, "send", requestID)
	disposition, found, err := reader.LookupSendState(ctx, flruntime.LookupSendInput{ThreadID: identity.ThreadID(c.ThreadID), RequestKey: flruntime.RequestKey(key)})
	if err != nil || !found {
		return out, nil, err
	}
	switch disposition.State {
	case flruntime.SendRemoved:
		out.State = "cancelled"
		return out, nil, nil
	case flruntime.SendRedirected:
		// Another command consumed the input; this send has no independent result.
		out.State = "interrupted"
		return out, nil, nil
	case flruntime.SendQueued:
		out.State = "accepted"
	case flruntime.SendStarted:
		out.TurnID = disposition.TurnID.String()
	default:
		return out, nil, pluginflower.ErrUnavailable
	}
	current, err := s.threadRuntime.View(ctx, identity.ThreadID(c.ThreadID))
	if err != nil {
		return out, nil, err
	}
	for _, turn := range current.Turns {
		if turn.TurnID.String() == out.TurnID && turn.Outcome != nil {
			switch *turn.Outcome {
			case flruntime.TurnOutcomeCompleted:
				out.State = "completed"
			case flruntime.TurnOutcomeFailed:
				out.State = "failed"
			case flruntime.TurnOutcomeCancelled:
				out.State = "cancelled"
			case flruntime.TurnOutcomeInterrupted:
				out.State = "interrupted"
			}
			return out, &current, nil
		}
	}
	if out.TurnID == "" || current.TurnID.String() != out.TurnID {
		return out, &current, nil
	}
	switch current.Activity {
	case flruntime.ThreadActivityIdle:
		// Only the terminal marker of this turn is evidence of its outcome.
	default:
		out.State = "running"
		for _, interaction := range current.Interactions {
			if !interaction.Resolved {
				out.State = "waiting"
				break
			}
		}
	}
	return out, &current, nil
}
func (s *Service) updatePluginFlowerConversation(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID string, c pluginflower.Conversation, revision int64, args map[string]any) (PluginFlowerConversation, error) {
	unlock, err := s.pluginFlower.Lock(ctx, owner, bindingID)
	if err != nil {
		return PluginFlowerConversation{}, err
	}
	defer unlock()
	c, err = s.pluginFlower.Conversation(ctx, owner, bindingID, c.ID)
	if err != nil {
		return PluginFlowerConversation{}, err
	}
	if c.Revision != revision {
		return PluginFlowerConversation{}, pluginflower.ErrConflict
	}
	archived := c.Lifecycle == "archived"
	if value, ok := args["archived"].(bool); ok {
		archived = value
	}
	if archived && c.ThreadID != "" {
		if err := s.requirePluginConversationTreeIdle(ctx, identity.ThreadID(c.ThreadID)); err != nil {
			return PluginFlowerConversation{}, err
		}
	}
	if title, ok := args["title"].(string); ok {
		if c.Lifecycle == "archived" {
			return PluginFlowerConversation{}, errors.New("unarchive the conversation before renaming it")
		}
		if err := s.RenameThread(ctx, meta, c.ThreadID, title); err != nil {
			return PluginFlowerConversation{}, err
		}
	}
	c, err = s.pluginFlower.SetArchived(ctx, owner, bindingID, c.ID, revision, archived)
	if err != nil {
		return PluginFlowerConversation{}, err
	}
	return s.pluginFlowerConversationView(ctx, meta, c)
}
