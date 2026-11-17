package ai

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"strconv"
	"strings"
	"sync"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

// PluginFlowerEvent projects canonical observations for custom plugin UIs.
// Item changes retain their explicit add/replace/append/body/remove semantics.
// Bounded text previews retain body locators; they are never labeled full text.
type PluginFlowerEvent struct {
	Cursor         string `json:"cursor"`
	ConversationID string `json:"conversation_id"`
	Kind           string `json:"kind"`
	Text           string `json:"text,omitempty"`
	State          string `json:"state,omitempty"`
	DetailsJSON    string `json:"details_json,omitempty"`
}

type PluginFlowerEventSubscription struct {
	stream       *PluginFlowerClientSubscription
	conversation string
	cursorPrefix string
	sequence     uint64
	reset        bool
	mu           sync.Mutex
	pending      []PluginFlowerEvent
	pendingBytes int
	itemKinds    map[string]flruntime.ThreadItemKind
}

func (s *Service) ObservePluginFlowerEvents(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID, conversationID, after string, source capability.ExecutionBinding) (*PluginFlowerEventSubscription, error) {
	encoded, _ := json.Marshal([]string{owner.User, owner.Environment, owner.Installation, bindingID, conversationID})
	hash := sha256.Sum256(encoded)
	prefix := "pf1." + hex.EncodeToString(hash[:16]) + "."
	if after != "" {
		parts := strings.Split(strings.TrimPrefix(after, prefix), ".")
		if !strings.HasPrefix(after, prefix) || len(after) > 512 || len(parts) != 2 || parts[0] == "" {
			return nil, pluginflower.ErrInvalid
		}
		if sequence, err := strconv.ParseUint(parts[1], 10, 64); err != nil || sequence == 0 {
			return nil, pluginflower.ErrInvalid
		}
	}
	stream, err := s.ObservePluginFlowerConversation(ctx, meta, owner, bindingID, conversationID, source)
	if err != nil {
		return nil, err
	}
	conversation, err := s.pluginFlower.Conversation(ctx, owner, bindingID, conversationID)
	if err != nil {
		stream.Close()
		return nil, err
	}
	// Install the bounded reading interest before returning. Its canonical
	// baseline and every later delta share the same ordered, scoped live stream.
	if _, err := s.GetFlowerThreadHistory(stream.stream.subscriber.observerContext, meta, conversation.ThreadID, FlowerHistoryRequest{ObserverID: stream.stream.subscriber.observerID, ReadingRevision: 1}); err != nil {
		stream.Close()
		return nil, err
	}
	epoch, err := newProductRequestID("observer_")
	if err != nil {
		stream.Close()
		return nil, err
	}
	return &PluginFlowerEventSubscription{stream: stream, conversation: conversationID, cursorPrefix: prefix + epoch + ".", reset: after != "", itemKinds: map[string]flruntime.ThreadItemKind{}}, nil
}

func (s *PluginFlowerEventSubscription) Close() { s.stream.Close() }

func (s *PluginFlowerEventSubscription) Next(ctx context.Context) (*PluginFlowerEvent, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for len(s.pending) == 0 {
		envelope, err := readPluginFlowerEnvelope(ctx, s.stream)
		if err != nil {
			return nil, err
		}
		if envelope.HistoryInvalidated != nil {
			return nil, ErrFlowerLiveSync
		}
		if envelope.Kind != FlowerLiveStreamThreadBatch {
			continue
		}
		if envelope.Current != nil {
			clear(s.itemKinds)
			for _, item := range envelope.Current.Items {
				s.itemKinds[item.ID] = item.Kind
			}
			kind := "snapshot"
			if s.reset {
				kind = "reset"
			}
			err = s.appendEvent(kind, "", pluginFlowerEventState(envelope.Current.Activity, envelope.Current.Attention, envelope.Current.LastOutcome), map[string]any{"schema": "redeven.flower.events/1", "current": envelope.Current, "window": envelope.Window, "replay": false})
			s.reset = false
			if err != nil {
				return nil, err
			}
		} else if update := envelope.Update; update != nil {
			for _, change := range update.Items {
				if change.Item != nil {
					s.itemKinds[change.ItemID] = change.Item.Kind
				}
				kind, text := "state", ""
				switch s.itemKinds[change.ItemID] {
				case flruntime.ThreadItemUser, flruntime.ThreadItemAssistant, flruntime.ThreadItemThinking, flruntime.ThreadItemSteering:
					kind = "message"
				case flruntime.ThreadItemTool:
					kind = "operation"
				}
				preview := false
				if change.Append != nil {
					text = change.Append.Text
				} else if change.Item != nil {
					text = change.Item.Text
					preview = change.Item.Body != nil
				}
				if err := s.appendEvent(kind, text, "", map[string]any{"schema": "redeven.flower.events/1", "base_version": update.BaseVersion, "version": update.ViewVersion, "change": change, "text_is_preview": preview}); err != nil {
					return nil, err
				}
				if change.Kind == flruntime.ThreadItemRemoved {
					delete(s.itemKinds, change.ItemID)
				}
			}
			if update.Interactions != nil {
				for _, interaction := range update.Interactions.Value {
					kind := "input"
					if interaction.Kind == flruntime.ThreadInteractionApproval {
						kind = "approval"
					}
					if err := s.appendEvent(kind, "", "", map[string]any{"schema": "redeven.flower.events/1", "version": update.ViewVersion, "interaction": interaction}); err != nil {
						return nil, err
					}
				}
			}
			if err := s.appendEvent("state", "", pluginFlowerEventState(update.Facts.Activity, update.Facts.Attention, update.Facts.LastOutcome), map[string]any{"schema": "redeven.flower.events/1", "base_version": update.BaseVersion, "version": update.ViewVersion, "facts": update.Facts}); err != nil {
				return nil, err
			}
		}
	}
	// Authority can change while an earlier projection was waiting in the local
	// queue. Recheck it at the final event boundary, including queued snapshots.
	if err := s.stream.validate(ctx); err != nil {
		s.Close()
		return nil, err
	}
	event := s.pending[0]
	s.pendingBytes -= len(event.DetailsJSON) + len(event.Text)
	s.pending[0] = PluginFlowerEvent{}
	s.pending = s.pending[1:]
	s.sequence++
	event.Cursor = s.cursorPrefix + strconv.FormatUint(s.sequence, 10)
	return &event, nil
}

func (s *PluginFlowerEventSubscription) appendEvent(kind, text, state string, details any) error {
	raw, err := json.Marshal(details)
	if err != nil || len(raw) > 1000000 || len(text) > 1000000 || len(s.pending) >= 512 || s.pendingBytes+len(raw)+len(text) > 8<<20 {
		return ErrFlowerLiveSync
	}
	s.pending = append(s.pending, PluginFlowerEvent{ConversationID: s.conversation, Kind: kind, Text: text, State: state, DetailsJSON: string(raw)})
	s.pendingBytes += len(raw) + len(text)
	return nil
}

func pluginFlowerEventState(activity flruntime.ThreadActivity, attention flruntime.AttentionSummary, outcome *flruntime.TurnOutcome) string {
	if attention.ApprovalCount > 0 || attention.InputCount > 0 {
		return "waiting"
	}
	if activity == flruntime.ThreadActivityActive {
		return "running"
	}
	if outcome != nil {
		return string(*outcome)
	}
	return "idle"
}

func readPluginFlowerEnvelope(ctx context.Context, stream *PluginFlowerClientSubscription) (FlowerLiveStreamEnvelope, error) {
	var first FlowerLiveStreamFragment
	var assembled []byte
	for index := 0; ; index++ {
		frame, err := stream.Next(ctx)
		if err != nil {
			return FlowerLiveStreamEnvelope{}, err
		}
		if len(frame.Data) > flowerLiveFrameByteLimit {
			return FlowerLiveStreamEnvelope{}, ErrFlowerLiveSync
		}
		var envelope FlowerLiveStreamEnvelope
		if json.Unmarshal(frame.Data, &envelope) == nil && envelope.SchemaVersion == FlowerLiveSchemaVersion {
			if index != 0 {
				return envelope, ErrFlowerLiveSync
			}
			return envelope, nil
		}
		var part FlowerLiveStreamFragment
		if json.Unmarshal(frame.Data, &part) != nil || part.TotalBytes <= 0 || part.TotalBytes > flowerLiveEnvelopeByteLimit || part.FragmentCount < 1 || part.FragmentCount > (flowerLiveEnvelopeByteLimit+flowerLiveFragmentByteLimit-1)/flowerLiveFragmentByteLimit {
			return envelope, ErrFlowerLiveSync
		}
		if index == 0 {
			first = part
		}
		if part.EnvelopeID == "" || part.EnvelopeID != first.EnvelopeID || part.FragmentIndex != index || part.FragmentCount != first.FragmentCount || part.TotalBytes != first.TotalBytes {
			return envelope, ErrFlowerLiveSync
		}
		data, err := base64.StdEncoding.Strict().DecodeString(part.DataBase64)
		if err != nil || len(data) > flowerLiveFragmentByteLimit || len(assembled)+len(data) > first.TotalBytes {
			return envelope, ErrFlowerLiveSync
		}
		assembled = append(assembled, data...)
		if index+1 == first.FragmentCount {
			if len(assembled) != first.TotalBytes || json.Unmarshal(assembled, &envelope) != nil || envelope.SchemaVersion != FlowerLiveSchemaVersion {
				return envelope, ErrFlowerLiveSync
			}
			return envelope, nil
		}
	}
}
