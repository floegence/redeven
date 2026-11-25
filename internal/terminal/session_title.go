package terminal

import (
	"context"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
)

type sessionTitleRequest struct {
	SessionID            string  `json:"session_id"`
	Title                *string `json:"title"`
	ConversationRevision uint64  `json:"conversation_revision,omitempty"`
}

type sessionTitleResponse struct {
	Title string `json:"title"`
}

func (m *Manager) setSessionTitle(req *sessionTitleRequest) (*sessionTitleResponse, error) {
	if req == nil || req.Title == nil || strings.TrimSpace(req.SessionID) == "" {
		return nil, &sessionrpc.Error{Code: 400, Message: "session_id and title are required"}
	}
	id := strings.TrimSpace(req.SessionID)
	title := strings.TrimSpace(*req.Title)
	if utf8.RuneCountInString(title) > 120 || strings.ContainsFunc(title, func(r rune) bool {
		return unicode.IsControl(r) || unicode.In(r, unicode.Zl, unicode.Zp, unicode.Bidi_Control)
	}) {
		return nil, &sessionrpc.Error{Code: 400, Message: "title must be a single line of at most 120 characters"}
	}
	m.mu.Lock()
	record, ok := m.sessionLifecycle[id]
	if !ok || record.Lifecycle != SessionLifecycleOpen || m.sessionGroupIDs[id] == "" {
		m.mu.Unlock()
		return nil, &sessionrpc.Error{Code: 404, Message: "terminal session not found"}
	}
	changed := record.customTitle != title
	record.customTitle = title
	m.sessionLifecycle[id] = record
	if observed := m.agentSessions[id]; observed != nil {
		observed.pendingRename = nil
		if title != "" && observed.conversation.Agent == "claude" && observed.identity != "" && req.ConversationRevision != 0 && req.ConversationRevision == observed.conversation.Revision {
			observed.pendingRename = &claudeTitleEdit{identity: observed.identity, contextRevision: observed.conversation.ContextRevision, title: title, expires: time.Now().Add(5 * time.Second)}
		}
	}
	m.mu.Unlock()
	if changed {
		m.broadcastSessionsChanged(terminalSessionsChangedPayload{Reason: "renamed", SessionID: id, TimestampMs: time.Now().UnixMilli()})
	}
	return &sessionTitleResponse{Title: title}, nil
}

func registerTerminalSessionTitleRPC(m *Manager, router *sessionrpc.Router, meta *session.Meta, gate *accessgate.Gate) {
	accessgate.RegisterTyped[sessionTitleRequest, sessionTitleResponse](router, TypeID_TERMINAL_SESSION_SET_TITLE, gate, meta, accessgate.RPCAccessProtected, func(_ context.Context, req *sessionTitleRequest) (*sessionTitleResponse, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		return m.setSessionTitle(req)
	})
}
