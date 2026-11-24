package ai

import (
	"context"

	flruntime "github.com/floegence/floret/v7/runtime"
)

func (s *Service) recordSidebarInteraction(ctx context.Context, endpoint, thread, confirmedRequest string, at int64) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), s.persistTimeout())
	defer cancel()
	if confirmedRequest != "" {
		authority, err := s.threadsDB.GetExecutionAuthority(ctx, confirmedRequest)
		if err != nil {
			s.handleCanonicalThreadSummaryFailure(endpoint, thread, err)
			return
		}
		if authority == nil || authority.ThreadID != thread || authority.EndpointID != endpoint {
			return
		}
		at = authority.CreatedAtUnixMs
	}
	if at <= 0 {
		return
	}
	changed, err := s.threadsDB.AdvanceSidebarInteraction(ctx, endpoint, thread, at)
	if err != nil {
		s.handleCanonicalThreadSummaryFailure(endpoint, thread, err)
	} else if changed {
		s.requestCanonicalThreadSummary(endpoint, thread)
	}
}

func (s *Service) recordSidebarAnswers(ctx context.Context, endpoint string, view flruntime.ThreadView, ids []string) {
	var at int64
	for _, interaction := range view.Interactions {
		if interaction.Resolution == nil || !interaction.Resolved {
			continue
		}
		for _, id := range ids {
			if id == interaction.ID {
				at = max(at, interaction.Resolution.At.UnixMilli())
			}
		}
	}
	s.recordSidebarInteraction(ctx, endpoint, view.ThreadID.String(), "", at)
}
