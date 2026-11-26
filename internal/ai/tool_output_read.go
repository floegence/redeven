package ai

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"unicode/utf8"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	fltools "github.com/floegence/floret/v7/tools"
)

type retainedOutputReadInput struct {
	Ref        string `json:"ref"`
	Cursor     string `json:"cursor,omitempty"`
	Offset     *int64 `json:"offset,omitempty"`
	MaxBytes   int    `json:"max_bytes,omitempty"`
	Literal    string `json:"literal,omitempty"`
	MaxMatches int    `json:"max_matches,omitempty"`
}

func (s *Service) readRetainedToolOutput(ctx context.Context, scope threadquery.Scope, in retainedOutputReadInput, search bool) (any, error) {
	ref, err := fltools.ParseOutputReference(in.Ref)
	if err != nil {
		return nil, threadQueryArgumentsError{cause: err}
	}
	authorized := false
	for _, id := range scope.ThreadIDs {
		if id == ref.ThreadID {
			authorized = true
			break
		}
	}
	if !authorized {
		return nil, errReadPermissionDenied
	}
	output, ok := s.threadRuntime.(flruntime.ThreadOutputService)
	if !ok {
		return nil, errors.New("tool output reading is unavailable")
	}
	offset := int64(0)
	if in.Offset != nil {
		offset = *in.Offset
	}
	if in.Cursor != "" {
		if in.Offset != nil || !strings.HasPrefix(in.Cursor, "output-offset:") {
			return nil, threadQueryArgumentsError{cause: errors.New("invalid output cursor")}
		}
		offset, err = strconv.ParseInt(strings.TrimPrefix(in.Cursor, "output-offset:"), 10, 64)
		if err != nil {
			return nil, threadQueryArgumentsError{cause: err}
		}
	}
	if offset < 0 || in.MaxBytes < 0 || in.MaxBytes > 65536 || in.MaxBytes > 0 && in.MaxBytes < 4 || in.MaxMatches < 0 || in.MaxMatches > 32 {
		return nil, threadQueryArgumentsError{cause: errors.New("invalid output read budget")}
	}
	read := flruntime.ToolOutputReadInput{ThreadID: ref.ThreadID, Ref: in.Ref, Offset: offset, MaxBytes: in.MaxBytes}
	if search {
		if in.Literal == "" || len(in.Literal) > 256 || !utf8.ValidString(in.Literal) {
			return nil, threadQueryArgumentsError{cause: errors.New("literal requires 1 to 256 UTF-8 bytes")}
		}
		result, err := output.SearchToolOutput(ctx, flruntime.ToolOutputSearchInput{ToolOutputReadInput: read, Literal: in.Literal, MaxMatches: in.MaxMatches})
		if err != nil {
			return nil, err
		}
		return describeMatches(ctx, output, read, result)
	}
	if in.Literal != "" || in.MaxMatches != 0 {
		return nil, threadQueryArgumentsError{cause: errors.New("search arguments require tool_output_search")}
	}
	page, err := output.ReadToolOutput(ctx, read)
	if err != nil {
		return nil, err
	}
	cursor := ""
	if page.HasMore {
		cursor = "output-offset:" + strconv.FormatInt(page.NextOffset, 10)
	}
	return struct {
		flruntime.ToolOutputPage
		NextCursor string `json:"next_cursor,omitempty"`
	}{page, cursor}, nil
}
