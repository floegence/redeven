package ai

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"unicode"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
)

type sideRPCList struct {
	ParentID string  `json:"parent_id"`
	Limit    *int    `json:"limit,omitempty"`
	Cursor   *string `json:"cursor,omitempty"`
}

type sideRPCTarget struct {
	ParentID string `json:"parent_id"`
	ChildID  string `json:"child_id"`
}

type sideRPCOpen struct {
	sideRPCTarget
	History FlowerHistoryRequest `json:"history,omitempty"`
}

type sideRPCDelete struct {
	sideRPCTarget
	Force bool `json:"force,omitempty"`
}

type sideRPCStart struct {
	ParentID string               `json:"parent_id"`
	Turn     StartSideTurnRequest `json:"turn"`
}

type sideRPCSend struct {
	sideRPCTarget
	StorageGeneration string   `json:"storage_generation"`
	ClientRequestID   string   `json:"client_request_id"`
	Input             RunInput `json:"input"`
}

type sideRPCStop struct {
	sideRPCTarget
	StopThreadRequest
}

type sideRPCSendAck struct {
	ThreadID string `json:"thread_id"`
	SideTurnAck
}

func sideRPCSegment(id string) bool {
	return id != "" && len(id) <= 256 && !strings.ContainsAny(id, `/\`) && strings.IndexFunc(id, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) < 0
}

var errSideRPCPayload = &sessionrpc.Error{Code: 400, Message: "invalid side conversation request"}

type sideRPCSession struct {
	meta    *session.Meta
	gate    *accessgate.Gate
	acquire RPCServiceAcquire
}

func registerSideMethod[Req any, Resp any](router *sessionrpc.Router, method uint32, owner sideRPCSession, permission func(*session.Meta) error, invoke func(context.Context, *Service, *session.Meta, Req) (*Resp, error)) {
	accessgate.RegisterTyped(router, method, owner.gate, owner.meta, accessgate.RPCAccessProtected, func(ctx context.Context, raw *json.RawMessage) (*Resp, error) {
		if err := permission(owner.meta); err != nil {
			return nil, &sessionrpc.Error{Code: 403, Message: err.Error()}
		}
		if len(*raw) == 0 || len(*raw) > 2<<20 || (*raw)[0] != '{' {
			return nil, errSideRPCPayload
		}
		var req Req
		dec := json.NewDecoder(bytes.NewReader(*raw))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&req); err != nil {
			return nil, errSideRPCPayload
		}
		s, bound, release, failure := acquireRPCService(ctx, owner.acquire)
		if failure != nil {
			return nil, failure
		}
		defer release()
		result, err := invoke(bound, s, owner.meta, req)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) || errors.Is(err, flruntime.ErrThreadDeleted) || errors.Is(err, flruntime.ErrThreadNotFound) {
				return nil, &sessionrpc.Error{Code: 404, Message: "side conversation unavailable"}
			}
			var changed *SidePassageChangedError
			switch {
			case errors.As(err, &changed):
				// Dedicated application codes, never classify a generic error by its prose.
				return nil, &sessionrpc.Error{Code: 601601, Message: strconv.Itoa(changed.Index)}
			case errors.Is(err, ErrSideCreationDisabled):
				return nil, &sessionrpc.Error{Code: 601602, Message: "new side conversations are disabled"}
			case errors.Is(err, ErrSideParentWorkspaceBusy):
				return nil, &sessionrpc.Error{Code: 601604, Message: err.Error()}
			case errors.Is(err, ErrSideWorkingFilesNotPrepared):
				return nil, &sessionrpc.Error{Code: 601603, Message: err.Error()}
			case errors.Is(err, ErrFlowerStorageRestored), errors.Is(err, flruntime.ErrThreadBusy), errors.Is(err, ErrThreadWorkspaceUnavailable):
				return nil, &sessionrpc.Error{Code: 409, Message: err.Error()}
			}
			var app *sessionrpc.Error
			if errors.As(err, &app) {
				return nil, app
			}
			return nil, toAIRPCError(err)
		}
		return result, nil
	})
}

func registerSideRPC(r *sessionrpc.Router, meta *session.Meta, gate *accessgate.Gate, acquire RPCServiceAcquire) {
	owner := sideRPCSession{meta, gate, acquire}
	registerSideMethod(r, TypeID_AI_START_SIDE_TURN, owner, requireRWX, func(ctx context.Context, s *Service, m *session.Meta, in sideRPCStart) (*SideTurnAdmission, error) {
		if !sideRPCSegment(in.ParentID) || len(in.Turn.AttachmentIDs) != 0 || in.Turn.StagingScopeID != "" {
			return nil, errSideRPCPayload
		}
		if !s.EnabledForSession(m) {
			return nil, ErrNotConfigured
		}
		ack, err := s.StartSideTurn(ctx, m, in.ParentID, in.Turn)
		if err != nil {
			return nil, err
		}
		receipt := ack.SideAdmission(in.ParentID)
		return &receipt, nil
	})
	registerSideMethod(r, TypeID_AI_SEND_SIDE_TURN, owner, requireRWX, func(ctx context.Context, s *Service, m *session.Meta, in sideRPCSend) (*sideRPCSendAck, error) {
		if !sideRPCSegment(in.ParentID) || !sideRPCSegment(in.ChildID) || !validClientRequestID(in.ClientRequestID) || in.ClientRequestID != strings.TrimSpace(in.ClientRequestID) || len(in.Input.Attachments) != 0 {
			return nil, errSideRPCPayload
		}
		bound, err := s.OpenSideThread(ctx, m, in.ParentID, in.ChildID)
		if err != nil {
			return nil, err
		}
		if !s.EnabledForSession(m) {
			return nil, ErrNotConfigured
		}
		ack, err := s.SendUserTurn(bound, m, SendUserTurnRequest{ThreadID: in.ChildID, StorageGeneration: in.StorageGeneration, ClientRequestID: in.ClientRequestID, Input: in.Input})
		if err != nil {
			return nil, err
		}
		return &sideRPCSendAck{ThreadID: ack.ThreadID, SideTurnAck: ack.sideAck()}, nil
	})
	registerSideMethod(r, TypeID_AI_STOP_SIDE_THREAD, owner, requireRWX, func(ctx context.Context, s *Service, m *session.Meta, in sideRPCStop) (*StopThreadResponse, error) {
		if !sideRPCSegment(in.ParentID) || !sideRPCSegment(in.ChildID) {
			return nil, errSideRPCPayload
		}
		bound, err := s.OpenSideThread(ctx, m, in.ParentID, in.ChildID)
		if err != nil {
			return nil, err
		}
		ack, err := s.StopThread(bound, m, in.ChildID, in.StopThreadRequest)
		return &ack, err
	})
	registerSideMethod(r, TypeID_AI_LIST_SIDE_THREADS, owner, requireRead, func(ctx context.Context, s *Service, m *session.Meta, in sideRPCList) (*ListThreadsResponse, error) {
		if !sideRPCSegment(in.ParentID) || in.Limit != nil && (*in.Limit < 1 || *in.Limit > 100) || in.Cursor != nil && !sideRPCSegment(*in.Cursor) {
			return nil, errSideRPCPayload
		}
		var limit int
		var cursor string
		if in.Limit != nil {
			limit = *in.Limit
		}
		if in.Cursor != nil {
			cursor = *in.Cursor
		}
		page, err := s.ListSideThreads(ctx, m, in.ParentID, limit, cursor)
		if err == nil {
			err = s.decorateFlowerReadOutput(ctx, m, page)
		}
		return page, err
	})
	registerSideMethod(r, TypeID_AI_OPEN_SIDE_THREAD, owner, requireRead, func(ctx context.Context, s *Service, m *session.Meta, in sideRPCOpen) (*FlowerThreadDetail, error) {
		if !sideRPCSegment(in.ParentID) || !sideRPCSegment(in.ChildID) {
			return nil, errSideRPCPayload
		}
		bound, err := s.OpenSideThread(ctx, m, in.ParentID, in.ChildID)
		if err != nil {
			return nil, err
		}
		// A side observer reads its own root interest; ParentThreadID is for SubAgents only.
		detail, err := s.GetFlowerThreadHistory(bound, m, in.ChildID, in.History)
		if err == nil {
			err = s.decorateFlowerReadOutput(bound, m, detail)
		}
		return detail, err
	})
	registerSideMethod(r, TypeID_AI_DELETE_SIDE_THREAD, owner, requireRWX, func(ctx context.Context, s *Service, m *session.Meta, in sideRPCDelete) (*aiStopThreadResp, error) {
		if !sideRPCSegment(in.ParentID) || !sideRPCSegment(in.ChildID) {
			return nil, errSideRPCPayload
		}
		if err := s.DeleteSideConversation(ctx, m, in.ParentID, in.ChildID, in.Force); err != nil {
			return nil, err
		}
		return &aiStopThreadResp{OK: true}, nil
	})
}
