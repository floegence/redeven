package ai

import (
	"context"
	"errors"
	"maps"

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

func (s *Service) FlowerReadRecords(ctx context.Context, meta *session.Meta, threads []ThreadView) (map[string]threadreadstate.Record, error) {
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	if s.ThreadReadState() == nil {
		return nil, errors.New("Flower read state is unavailable")
	}
	for _, thread := range threads {
		if err := s.requirePluginThreadScope(ctx, thread.ThreadID); err != nil {
			return nil, err
		}
		if thread.catalogEndpointID != meta.EndpointID && (thread.catalogEndpointID != session.LocalEnvironmentEndpoint || !s.readsSharedLocalRoots(ctx, meta)) {
			return nil, ErrFlowerReadThreadNotFound
		}
	}
	return readFlowerCatalogRecords(ctx, s.ThreadReadState(), threads)
}

func readFlowerCatalogRecords(ctx context.Context, store *threadreadstate.Store, threads []ThreadView) (map[string]threadreadstate.Record, error) {
	groups := make(map[string][]string)
	for _, thread := range threads {
		groups[thread.catalogEndpointID] = append(groups[thread.catalogEndpointID], thread.ThreadID)
	}
	records := make(map[string]threadreadstate.Record, len(threads))
	for endpoint, ids := range groups {
		rows, err := store.ReadFlower(ctx, endpoint, ids)
		if err != nil {
			return nil, err
		}
		maps.Copy(records, rows)
	}
	return records, nil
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
	record, advanced, err := s.ThreadReadState().AdvanceFlower(ctx, thread.catalogEndpointID, threadID, threadreadstate.FlowerSnapshot{ActivityRevision: *req.Snapshot.ActivityRevision})
	if err != nil {
		return FlowerMarkReadResponse{}, err
	}
	view := FlowerReadStatus(thread.FlowerActivity.ActivityRevision, record.LastSeenActivityRevision)
	if advanced {
		if err := s.publishFlowerReadState(thread.catalogEndpointID, threadID, view); err != nil {
			return FlowerMarkReadResponse{}, err
		}
	}
	return FlowerMarkReadResponse{ReadStatus: view}, nil
}

func FlowerReadStatus(current, seen int64) FlowerThreadReadView {
	current, seen = max(0, current), max(0, seen)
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
	records, err := s.FlowerReadRecords(ctx, meta, threads)
	if err != nil {
		return err
	}
	for _, view := range views {
		status := FlowerReadStatus(view.FlowerActivity.ActivityRevision, records[view.ThreadID].LastSeenActivityRevision)
		view.ReadStatus = &status
	}
	return nil
}
