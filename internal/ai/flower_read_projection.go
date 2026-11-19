package ai

import (
	"context"
	"errors"

	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/threadreadstate"
)

var ErrFlowerReadSnapshotAhead = errors.New("read snapshot exceeds current thread state")
var ErrFlowerReadThreadNotFound = errors.New("thread not found")
var ErrInvalidFlowerReadSnapshot = errors.New("invalid read snapshot")

type FlowerMarkReadRequest struct {
	Snapshot *FlowerReadRequestSnapshot `json:"snapshot"`
}
type FlowerReadRequestSnapshot struct {
	ActivityRevision *int64 `json:"activity_revision"`
}
type FlowerMarkReadResponse struct {
	ReadStatus FlowerThreadReadView `json:"read_status"`
}

func (s *Service) EnsureFlowerReadRecords(ctx context.Context, meta *session.Meta, threads []ThreadView) (map[string]threadreadstate.Record, error) {
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	if s.ThreadReadState() == nil {
		return nil, errors.New("Flower read state is unavailable")
	}
	snapshots := make(map[string]threadreadstate.FlowerSnapshot, len(threads))
	for _, thread := range threads {
		if err := s.requirePluginThreadScope(ctx, thread.ThreadID); err != nil {
			return nil, err
		}
		snapshots[thread.ThreadID] = threadreadstate.FlowerSnapshot{ActivityRevision: max(0, thread.FlowerActivity.ActivityRevision)}
	}
	return s.ThreadReadState().EnsureFlower(ctx, meta.EndpointID, meta.UserPublicID, snapshots)
}
func (s *Service) MarkFlowerRead(ctx context.Context, meta *session.Meta, threadID string, req FlowerMarkReadRequest) (FlowerMarkReadResponse, error) {
	if req.Snapshot == nil || req.Snapshot.ActivityRevision == nil || *req.Snapshot.ActivityRevision < 0 {
		return FlowerMarkReadResponse{}, ErrInvalidFlowerReadSnapshot
	}
	thread, err := s.GetThreadSummary(ctx, meta, threadID)
	if err != nil {
		return FlowerMarkReadResponse{}, err
	}
	if thread == nil {
		return FlowerMarkReadResponse{}, ErrFlowerReadThreadNotFound
	}
	if *req.Snapshot.ActivityRevision > thread.FlowerActivity.ActivityRevision {
		return FlowerMarkReadResponse{}, ErrFlowerReadSnapshotAhead
	}
	record, err := s.ThreadReadState().AdvanceFlower(ctx, meta.EndpointID, meta.UserPublicID, threadID, threadreadstate.FlowerSnapshot{ActivityRevision: *req.Snapshot.ActivityRevision})
	if err != nil {
		return FlowerMarkReadResponse{}, err
	}
	view := projectFlowerReadStatus(*thread, record)
	return FlowerMarkReadResponse{ReadStatus: view}, nil
}
func projectFlowerReadStatus(thread ThreadView, record threadreadstate.Record) FlowerThreadReadView {
	current, seen := max(0, thread.FlowerActivity.ActivityRevision), max(0, record.LastSeenActivityRevision)
	return FlowerThreadReadView{IsUnread: current > seen, Snapshot: FlowerThreadReadSnapshot{ActivityRevision: current}, ReadState: FlowerThreadReadRecord{LastSeenActivityRevision: seen}}
}
func (s *Service) decoratePluginFlowerReadOutput(ctx context.Context, meta *session.Meta, value any) error {
	var views []*ThreadView
	switch v := value.(type) {
	case *FlowerThreadDetail:
		if v != nil {
			views = []*ThreadView{&v.Thread}
		}
	case *ListThreadsResponse:
		if v != nil {
			for i := range v.Threads {
				views = append(views, &v.Threads[i])
			}
		}
	}
	if len(views) == 0 {
		return nil
	}
	threads := make([]ThreadView, 0, len(views))
	for _, view := range views {
		threads = append(threads, *view)
	}
	records, err := s.EnsureFlowerReadRecords(ctx, meta, threads)
	if err != nil {
		return err
	}
	for _, view := range views {
		status := projectFlowerReadStatus(*view, records[view.ThreadID])
		view.ReadStatus = &status
	}
	return nil
}
