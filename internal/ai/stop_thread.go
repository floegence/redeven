package ai

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

// Stop eligibility is an all-or-nothing product projection. Never serialize
// a subset of a Floret snapshot or use its content hash as authorization.
type FlowerStopScope struct {
	Review   bool                        `json:"review,omitempty"`
	Snapshot *flruntime.StopSubtreeInput `json:"snapshot,omitempty"`
}

func (s *Service) ReviewFlowerStop(ctx context.Context, meta *session.Meta, id string, _ struct{}) (*FlowerStopScope, error) {
	if _, err := s.flowerHistoryScope(ctx, meta, id); err != nil {
		return nil, err
	}
	return s.flowerStopScope(ctx, meta, identity.ThreadID(id))
}

func (s *Service) requireStopMember(ctx context.Context, meta *session.Meta, id identity.ThreadID) error {
	settings, err := s.threadSettingsForRead(ctx, meta, id.String())
	if err != nil {
		return err
	}
	if settings == nil {
		return sql.ErrNoRows
	}
	return s.requireInteractiveThreadAuthority(ctx, meta.EndpointID, id.String())
}

func (s *Service) requireStopTargets(ctx context.Context, meta *session.Meta, in flruntime.StopSubtreeInput) error {
	seen := map[identity.ThreadID]bool{in.ThreadID: true}
	for _, target := range in.Targets {
		if seen[target.ThreadID] {
			continue
		}
		if err := s.requireStopMember(ctx, meta, target.ThreadID); err != nil {
			return err
		}
		seen[target.ThreadID] = true
	}
	return nil
}

func stopProjectionDenied(err error) bool {
	return errors.Is(err, sql.ErrNoRows) || errors.Is(err, automation.ErrNotFound) || errors.Is(err, automation.ErrUnauthorized) || errors.Is(err, pluginflower.ErrUnavailable)
}

func (s *Service) flowerStopScope(ctx context.Context, meta *session.Meta, root identity.ThreadID) (*FlowerStopScope, error) {
	out := &FlowerStopScope{}
	stopper, ok := s.threadRuntime.(flruntime.ThreadSubtreeStopper)
	if !ok || requireRWX(meta) != nil {
		return out, nil
	}
	if err := s.requireStopMember(ctx, meta, root); err != nil {
		if stopProjectionDenied(err) {
			return out, nil
		}
		return nil, err
	}
	in, err := stopper.SubtreeExecutions(ctx, root)
	if err != nil {
		return nil, err
	}
	if in.ThreadID != root || in.RequestKey == "" {
		return nil, errors.New("invalid canonical stop inventory")
	}
	if len(in.Targets) == 0 {
		return out, nil
	}
	if err := s.requireStopTargets(ctx, meta, in); err != nil {
		if stopProjectionDenied(err) {
			return out, nil
		}
		return nil, err
	}
	out.Snapshot = &in
	return out, nil
}

// StopThread asks Floret's single thread runtime owner to cancel the current
// execution. Exact requests retain their target and request identity across
// transport retries; the upstream owner rejects stale execution targets.
func (s *Service) StopThread(ctx context.Context, meta *session.Meta, threadID string, requests ...StopThreadRequest) (StopThreadResponse, error) {
	if s == nil {
		return StopThreadResponse{}, errors.New("nil service")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if err := requireRWX(meta); err != nil {
		return StopThreadResponse{}, err
	}
	threadID = strings.TrimSpace(threadID)
	if strings.TrimSpace(meta.EndpointID) == "" || threadID == "" {
		return StopThreadResponse{}, errors.New("invalid request")
	}
	endpoint, err := s.writableThreadStorage(ctx, meta, threadID)
	if err != nil {
		return StopThreadResponse{}, err
	}
	if err := s.requireInteractiveThreadAuthority(ctx, endpoint, threadID); err != nil {
		return StopThreadResponse{}, err
	}
	typed, err := s.typedFloretRuntime()
	if err != nil {
		return StopThreadResponse{}, err
	}
	if len(requests) > 1 {
		return StopThreadResponse{}, errors.New("invalid stop request")
	}
	var request StopThreadRequest
	if len(requests) == 1 {
		request = requests[0]
	}
	if side, ok := sideSessionFromContext(ctx); ok {
		_, turnErr := identity.ParseTurnID(request.ExpectedTurnID)
		_, runErr := identity.ParseRunID(request.ExpectedRunID)
		_, keyErr := identity.ParseLogicalRequestID(request.ClientRequestID)
		if side.child != threadID || request.Subtree != nil || turnErr != nil || runErr != nil || keyErr != nil {
			return StopThreadResponse{}, errors.New("side stop requires an exact execution and request identity")
		}
	}
	request.ExpectedTurnID = strings.TrimSpace(request.ExpectedTurnID)
	request.ExpectedRunID = strings.TrimSpace(request.ExpectedRunID)
	request.ClientRequestID = strings.TrimSpace(request.ClientRequestID)
	if !s.localTurnOwner(meta, threadID) {
		return StopThreadResponse{}, errRWXPermissionDenied
	}
	if _, side := sideSessionFromContext(ctx); !side && endpoint != meta.EndpointID {
		if request.Subtree != nil || request.ExpectedRunID == "" || request.ClientRequestID == "" || !s.ownsCloudTurn(ctx, meta, threadID, request.ExpectedTurnID) {
			return StopThreadResponse{}, errRWXPermissionDenied
		}
	}
	if snapshot := request.Subtree; snapshot != nil {
		if snapshot.ThreadID.String() != threadID || len(snapshot.Targets) == 0 || snapshot.RequestKey == "" || request.ExpectedTurnID != "" || request.ExpectedRunID != "" {
			return StopThreadResponse{}, errors.New("invalid stop snapshot")
		}
		stopper, ok := typed.(flruntime.ThreadSubtreeStopper)
		if !ok {
			return StopThreadResponse{}, errors.New("subtree stop is unavailable")
		}
		if err := s.requireStopMember(ctx, meta, snapshot.ThreadID); err != nil {
			return StopThreadResponse{}, err
		}
		if err := s.requireStopTargets(ctx, meta, *snapshot); err != nil {
			return StopThreadResponse{}, err
		}
		result, err := stopper.StopSubtree(ctx, *snapshot)
		// Suppression alone need not produce a new turn observation.
		s.scheduleFlowerSubagentsPatch(meta.EndpointID, threadID)
		if err != nil {
			if len(result.Admitted)+len(result.Suppressed)+len(result.AlreadyEnded) != 0 {
				return StopThreadResponse{Status: "partial", Result: &result}, nil
			}
			return StopThreadResponse{}, err
		}
		status := "ended"
		if len(result.Admitted) > 0 {
			status = "stopping"
		} else if len(result.Suppressed) > 0 {
			status = "suppressed"
		}
		return StopThreadResponse{OK: true, Status: status, Result: &result}, nil
	}
	exact := request.ExpectedTurnID != "" || request.ExpectedRunID != "" || request.ClientRequestID != ""
	if exact && (request.ExpectedTurnID == "" || request.ExpectedRunID == "" || request.ClientRequestID == "") {
		return StopThreadResponse{}, errors.New("stop requires expected_turn_id, expected_run_id and client_request_id together")
	}
	requestID := "stop:" + request.ClientRequestID
	if !exact {
		requestID, err = newProductRequestID("stop_")
		if err != nil {
			return StopThreadResponse{}, err
		}
	}
	requestKey := flruntime.RequestKey(requestID)
	commands, ok := typed.(flruntime.ThreadCommandService)
	if !ok {
		return StopThreadResponse{}, errors.New("published Floret command acknowledgment is unavailable")
	}
	_, err = commands.CancelAck(ctx, flruntime.CancelInput{ThreadID: identity.ThreadID(threadID), ExpectedTurnID: identity.TurnID(request.ExpectedTurnID), ExpectedRunID: identity.RunID(request.ExpectedRunID), RequestKey: requestKey, Mode: flruntime.CancelModeGraceful, IncludeDescendants: true})
	if err != nil && !errors.Is(err, flruntime.ErrThreadNotFound) && !errors.Is(err, flruntime.ErrThreadDeleted) {
		return StopThreadResponse{}, err
	}
	return StopThreadResponse{OK: true}, nil
}
