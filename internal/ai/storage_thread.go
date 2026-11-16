package ai

import (
	"context"
	"errors"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
)

// StorageThreadInfo uses existing scoped settings and the published canonical
// summary. Storage never opens a full conversation or interprets upstream files.
type StorageThread struct {
	Title            string
	TessivenCanvasID string
	CanClean         bool
}

func (s *Service) StorageThreadInfo(ctx context.Context, meta *session.Meta, id string) (StorageThread, error) {
	settings, err := s.threadSettingsForRead(ctx, meta, id)
	if err != nil {
		return StorageThread{}, err
	}
	if settings == nil {
		return StorageThread{}, errors.New("thread unavailable")
	}
	summary, err := threadSummaryFromRuntime(ctx, s.threadRuntime, identity.ThreadID(id))
	if err != nil {
		return StorageThread{}, err
	}
	if summary.ID.String() != id {
		return StorageThread{}, errors.New("thread identity changed")
	}
	canvasID, err := s.tessivenThreadCanvas(ctx, id)
	if err != nil {
		return StorageThread{}, err
	}
	return StorageThread{TessivenCanvasID: canvasID, Title: strings.TrimSpace(summary.Title), CanClean: meta.CanWrite && meta.CanExecute && summary.Activity != flruntime.ThreadActivityActive && summary.QueueCount == 0 && summary.Attention.InputCount == 0 && summary.Attention.ApprovalCount == 0 && !s.taskFilesBusy(meta.EndpointID, id)}, nil
}
