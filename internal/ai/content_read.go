package ai

import (
	"context"
	"errors"
	"slices"
	"unicode/utf8"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage/spi"
	"github.com/floegence/floret/v7/threadquery"
	fltools "github.com/floegence/floret/v7/tools"
)

const contentReadPageBytes = 8000

func (s *Service) readOutputRange(ctx context.Context, scope threadquery.Scope, in threadquery.ContentRange) (threadquery.ContentPage, error) {
	var empty threadquery.ContentPage
	ref, err := fltools.ParseOutputReference(in.Source)
	if err != nil {
		return empty, threadQueryArgumentsError{cause: err}
	}
	if !slices.Contains(scope.ThreadIDs, ref.ThreadID) {
		return empty, errReadPermissionDenied
	}
	output, ok := s.threadRuntime.(flruntime.ThreadOutputService)
	if !ok {
		return empty, errors.New("saved output reader unavailable")
	}
	read := func(at int64, n int) (flruntime.ToolOutputPage, error) {
		return output.ReadToolOutput(ctx, flruntime.ToolOutputReadInput{ThreadID: ref.ThreadID, Ref: in.Source, Offset: at, MaxBytes: max(4, n)})
	}
	n := int(min(contentReadPageBytes, in.EndByte-in.StartByte))
	p, err := read(in.StartByte, n)
	if err != nil {
		return empty, err
	}
	if in.EndByte > p.RetainedBytes {
		return empty, threadQueryArgumentsError{cause: threadquery.ErrInvalidQuery}
	}
	if in.EndByte < p.RetainedBytes && in.EndByte != in.StartByte {
		if _, err := read(in.EndByte, 4); err != nil {
			return empty, err
		}
	}
	text := p.Text
	if len(text) > n {
		text = text[:n]
	}
	if !utf8.ValidString(text) || n > 0 && len(text) == 0 {
		return empty, threadQueryArgumentsError{cause: threadquery.ErrInvalidQuery}
	}
	page := threadquery.ContentPage{Text: text}
	in.StartByte += int64(len(text))
	if in.StartByte < in.EndByte {
		page.NextRead = &in
	}
	return page, nil
}

type outputMatch struct {
	flruntime.ToolOutputMatch
	Read threadquery.ContentRange `json:"read"`
}
type outputMatches struct {
	flruntime.ToolOutputSearchResult
	Matches []outputMatch `json:"matches"`
}

// Probe at most one rune's width at the left edge. The page reader supplies
// a valid right edge, even if the context window ends inside a rune.
func describeMatches(ctx context.Context, out flruntime.ThreadOutputService, read flruntime.ToolOutputReadInput, result flruntime.ToolOutputSearchResult) (outputMatches, error) {
	wrapped := outputMatches{ToolOutputSearchResult: result, Matches: []outputMatch{}}
	for _, m := range result.Matches {
		start := max(0, m.Offset-96)
		end := min(result.RetainedBytes, m.EndOffset+96)
		var page flruntime.ToolOutputPage
		var err error
		for i := 0; i < utf8.UTFMax && start <= m.Offset; i++ {
			read.Offset = start
			read.MaxBytes = max(4, int(end-start))
			page, err = out.ReadToolOutput(ctx, read)
			if err == nil {
				break
			}
			if !errors.Is(err, spi.ErrInvalidArgument) {
				return wrapped, err
			}
			start++
		}
		if err != nil {
			return wrapped, err
		}
		if page.NextOffset < m.EndOffset {
			return wrapped, errors.New("search match no longer readable")
		}
		wrapped.Matches = append(wrapped.Matches, outputMatch{m, threadquery.ContentRange{Source: result.Ref, StartByte: start, EndByte: min(page.NextOffset, result.RetainedBytes)}})
	}
	return wrapped, nil
}
