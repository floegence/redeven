package ai

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"unicode/utf8"

	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/filesystemscope"
)

const (
	defaultFileReadLimit    = 200
	maxFileReadLimit        = 400
	maxFileReadContentBytes = 8000
	maxFileReadJSONBytes    = 24 << 10
	maxFileReadScanBytes    = 64 << 20
	maxMutationPatchRunes   = 8000
)

type FileReadArgs struct {
	FilePath string `json:"file_path"`
	Offset   int    `json:"offset,omitempty"`
	Limit    int    `json:"limit,omitempty"`
}

type FileReadResult struct {
	rulePath    string
	Rules       []ruleDocument `json:"rule_sources,omitempty"`
	FilePath    string         `json:"file_path"`
	DisplayName string         `json:"display_name"`
	Content     string         `json:"content"`
	LineOffset  int            `json:"line_offset"`
	LineCount   int            `json:"line_count"`
	TotalLines  int            `json:"total_lines,omitempty"`
	Truncated   bool           `json:"truncated"`
	NextOffset  int            `json:"next_offset,omitempty"`
	EOF         bool           `json:"eof"`
}

type FileWriteArgs struct {
	FilePath string `json:"file_path"`
	Content  string `json:"content"`
}

type FileMutationResult struct {
	FilePath              string `json:"file_path"`
	DisplayName           string `json:"display_name"`
	OldPath               string `json:"old_path,omitempty"`
	NewPath               string `json:"new_path,omitempty"`
	ChangeType            string `json:"change_type"`
	Additions             int    `json:"additions,omitempty"`
	Deletions             int    `json:"deletions,omitempty"`
	UnifiedDiff           string `json:"unified_diff,omitempty"`
	DiffUnavailableReason string `json:"diff_unavailable_reason,omitempty"`
	Truncated             bool   `json:"truncated,omitempty"`
}

type ApplyPatchResult struct {
	FilesChanged     int                  `json:"files_changed"`
	Hunks            int                  `json:"hunks"`
	Additions        int                  `json:"additions"`
	Deletions        int                  `json:"deletions"`
	InputFormat      string               `json:"input_format"`
	NormalizedFormat string               `json:"normalized_format"`
	Files            []patchFileSummary   `json:"files"`
	Mutations        []FileMutationResult `json:"mutations"`
}

func mapToolFilePathError(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, os.ErrNotExist):
		return &aitools.ToolError{Code: aitools.ErrorCodeNotFound, Message: "file not found"}
	case errors.Is(err, filesystemscope.ErrWriteDenied), errors.Is(err, filesystemscope.ErrReadDenied):
		return &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "file access denied", Cause: err}
	case errors.Is(err, errToolPathMustAbsolute):
		return &aitools.ToolError{Code: aitools.ErrorCodeInvalidPath, Message: "file_path must be absolute"}
	default:
		return &aitools.ToolError{Code: aitools.ErrorCodeInvalidPath, Message: "invalid file_path"}
	}
}

func splitFileReadLines(content string) []string {
	if content == "" {
		return nil
	}
	lines := strings.SplitAfter(content, "\n")
	if len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

func splitMutationDiffLines(content string) []string {
	if content == "" {
		return nil
	}
	lines := strings.Split(content, "\n")
	if len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

type mutationDiffLine struct {
	oldLine int
	newLine int
	prefix  byte
	text    string
}

type mutationDiffHunk struct {
	oldStart int
	oldCount int
	newStart int
	newCount int
	lines    []mutationDiffLine
}

func buildMutationDiffHunks(before string, after string) []mutationDiffHunk {
	beforeLines := splitMutationDiffLines(before)
	afterLines := splitMutationDiffLines(after)
	const maxDiffLines = 100_000
	if len(beforeLines) > maxDiffLines || len(afterLines) > maxDiffLines {
		return nil
	}
	prefix := 0
	for prefix < len(beforeLines) && prefix < len(afterLines) && beforeLines[prefix] == afterLines[prefix] {
		prefix++
	}
	suffix := 0
	for prefix+suffix < len(beforeLines) && prefix+suffix < len(afterLines) {
		beforeIdx := len(beforeLines) - 1 - suffix
		afterIdx := len(afterLines) - 1 - suffix
		if beforeLines[beforeIdx] != afterLines[afterIdx] {
			break
		}
		suffix++
	}
	if prefix == len(beforeLines) && prefix == len(afterLines) {
		return nil
	}
	beforeEnd := len(beforeLines) - suffix
	afterEnd := len(afterLines) - suffix
	if beforeEnd < prefix {
		beforeEnd = prefix
	}
	if afterEnd < prefix {
		afterEnd = prefix
	}
	lines := make([]mutationDiffLine, 0, beforeEnd-prefix+afterEnd-prefix)
	for idx := prefix; idx < beforeEnd; idx++ {
		lines = append(lines, mutationDiffLine{oldLine: idx + 1, prefix: '-', text: beforeLines[idx]})
	}
	for idx := prefix; idx < afterEnd; idx++ {
		lines = append(lines, mutationDiffLine{newLine: idx + 1, prefix: '+', text: afterLines[idx]})
	}
	return []mutationDiffHunk{{
		oldStart: prefix + 1,
		oldCount: beforeEnd - prefix,
		newStart: prefix + 1,
		newCount: afterEnd - prefix,
		lines:    lines,
	}}
}

func newFileMutationResult(filePath string, changeType string, before string, after string) FileMutationResult {
	return newFileMutationResultWithPaths(filePath, "", "", changeType, before, after)
}

func newFileMutationResultWithPaths(filePath string, oldPath string, newPath string, changeType string, before string, after string) FileMutationResult {
	return newFileMutationResultWithPatch(filePath, oldPath, newPath, changeType, mutationUnifiedDiff(filePath, oldPath, newPath, changeType, before, after))
}

func newFileMutationResultWithPatch(filePath string, oldPath string, newPath string, changeType string, patch mutationPatchText) FileMutationResult {
	cleanFilePath := strings.TrimSpace(filePath)
	cleanOldPath := strings.TrimSpace(oldPath)
	cleanNewPath := strings.TrimSpace(newPath)
	result := FileMutationResult{
		FilePath:    cleanFilePath,
		DisplayName: displayNameForFilePath(firstNonEmptyString(cleanNewPath, cleanFilePath, cleanOldPath)),
		OldPath:     cleanOldPath,
		NewPath:     cleanNewPath,
		ChangeType:  strings.TrimSpace(changeType),
		Additions:   patch.additions,
		Deletions:   patch.deletions,
		UnifiedDiff: patch.text,
		Truncated:   patch.truncated,
	}
	if result.DisplayName == "" {
		result.DisplayName = displayNameForFilePath(cleanFilePath)
	}
	if result.UnifiedDiff == "" && strings.TrimSpace(changeType) != "noop" {
		result.DiffUnavailableReason = "No textual diff is available."
	}
	return result
}

type mutationPatchText struct {
	text      string
	additions int
	deletions int
	truncated bool
}

func displayNameForFilePath(path string) string {
	path = strings.TrimSpace(path)
	if path == "" || path == "/dev/null" {
		return ""
	}
	clean := filepath.Clean(path)
	if clean == "." {
		return stripDisplayNameContentRef(path)
	}
	return stripDisplayNameContentRef(filepath.Base(clean))
}

func isDisplayNameContentRefSuffix(value string) bool {
	value = strings.TrimSpace(value)
	if value == "" {
		return false
	}
	if strings.HasPrefix(value, "L") && len(value) > 1 {
		for _, r := range value[1:] {
			if r < '0' || r > '9' {
				return false
			}
		}
		return true
	}
	if len(value) < 8 {
		return false
	}
	for _, r := range value {
		if (r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') || (r >= 'A' && r <= 'F') {
			continue
		}
		return false
	}
	return true
}

func stripDisplayNameContentRef(value string) string {
	out := strings.TrimSpace(value)
	for {
		idx := strings.LastIndex(out, "#")
		if idx < 0 {
			return out
		}
		if !isDisplayNameContentRefSuffix(out[idx+1:]) {
			return out
		}
		out = strings.TrimSpace(out[:idx])
	}
}

func mutationActionPath(filePath string, oldPath string, newPath string, changeType string) string {
	changeType = strings.ToLower(strings.TrimSpace(changeType))
	if changeType == "delete" {
		return ""
	}
	return firstNonEmptyString(newPath, filePath, oldPath)
}

func mutationDirectoryPath(actionPath string, oldPath string, newPath string) string {
	path := firstNonEmptyString(actionPath, newPath, oldPath)
	if path == "" || path == "/dev/null" {
		return ""
	}
	return filepath.Dir(path)
}

func mutationPatchPaths(filePath string, oldPath string, newPath string, changeType string) (string, string) {
	changeType = strings.ToLower(strings.TrimSpace(changeType))
	cleanFilePath := strings.TrimSpace(filePath)
	cleanOldPath := firstNonEmptyString(oldPath, cleanFilePath)
	cleanNewPath := firstNonEmptyString(newPath, cleanFilePath)
	if changeType == "create" {
		cleanOldPath = "/dev/null"
	}
	if changeType == "delete" {
		cleanNewPath = "/dev/null"
	}
	return cleanOldPath, cleanNewPath
}

func mutationUnifiedDiff(filePath string, oldPath string, newPath string, changeType string, before string, after string) mutationPatchText {
	if before == after {
		return mutationPatchText{}
	}
	hunks := buildMutationDiffHunks(before, after)
	oldPatchPath, newPatchPath := mutationPatchPaths(filePath, oldPath, newPath, changeType)
	oldDisplayPath, newDisplayPath := mutationPatchPaths(displayNameForFilePath(oldPatchPath), "", displayNameForFilePath(newPatchPath), changeType)
	return renderMutationPatch(oldDisplayPath, newDisplayPath, hunks)
}

func renderMutationPatch(oldPath string, newPath string, hunks []mutationDiffHunk) mutationPatchText {
	if len(hunks) == 0 {
		return mutationPatchText{}
	}
	var builder strings.Builder
	builder.WriteString("--- ")
	builder.WriteString(patchMarkerPath(oldPath, "a/"))
	builder.WriteByte('\n')
	builder.WriteString("+++ ")
	builder.WriteString(patchMarkerPath(newPath, "b/"))
	builder.WriteByte('\n')
	additions := 0
	deletions := 0
	for _, hunk := range hunks {
		fmt.Fprintf(&builder, "@@ -%d,%d +%d,%d @@\n", hunk.oldStart, hunk.oldCount, hunk.newStart, hunk.newCount)
		for _, line := range hunk.lines {
			if line.prefix == '+' {
				additions++
			}
			if line.prefix == '-' {
				deletions++
			}
			builder.WriteByte(line.prefix)
			builder.WriteString(line.text)
			builder.WriteByte('\n')
		}
	}
	text, truncated := truncateMutationPatchText(builder.String())
	return mutationPatchText{text: text, additions: additions, deletions: deletions, truncated: truncated}
}

func patchMarkerPath(path string, prefix string) string {
	path = filepath.ToSlash(strings.TrimSpace(path))
	if path == "" {
		path = "/dev/null"
	}
	if path == "/dev/null" {
		return path
	}
	if strings.HasPrefix(path, prefix) {
		return path
	}
	return prefix + strings.TrimPrefix(path, "/")
}

func truncateMutationPatchText(text string) (string, bool) {
	text = strings.TrimRight(text, "\n")
	if text == "" {
		return "", false
	}
	runes := []rune(text)
	if len(runes) <= maxMutationPatchRunes {
		return text, false
	}
	return string(runes[:maxMutationPatchRunes]), true
}

func normalizeFileReadWindow(offset int, limit int) (startLine int, lineLimit int) {
	startLine = offset
	if startLine <= 0 {
		startLine = 1
	}
	lineLimit = limit
	if lineLimit <= 0 {
		lineLimit = defaultFileReadLimit
	}
	if lineLimit > maxFileReadLimit {
		lineLimit = maxFileReadLimit
	}
	return startLine, lineLimit
}

func (r *run) toolFileRead(ctx context.Context, args FileReadArgs) (FileReadResult, error) {
	return r.readScopedFile(ctx, args, 2400)
}

func (r *run) readScopedFile(ctx context.Context, args FileReadArgs, ruleBudget int) (FileReadResult, error) {
	if err := ctx.Err(); err != nil {
		return FileReadResult{}, err
	}
	scope, err := r.fileScope(ctx)
	if err != nil {
		return FileReadResult{}, mapToolCwdError(err)
	}
	file, err := scope.Registry.OpenRead(scope.resolveInput(args.FilePath))
	if err != nil {
		return FileReadResult{}, mapToolFilePathError(err)
	}
	defer func() { _ = file.Close() }()
	if !scope.reviewedTarget(file.Name()) {
		return FileReadResult{}, sandboxDenied()
	}
	info, err := file.Stat()
	if err != nil {
		return FileReadResult{}, mapToolFilePathError(err)
	}
	if !info.Mode().IsRegular() {
		return FileReadResult{}, errors.New("file_path must be a regular file")
	}
	start, limit := normalizeFileReadWindow(args.Offset, args.Limit)
	out := FileReadResult{FilePath: file.Name(), DisplayName: displayNameForFilePath(file.Name()), LineOffset: start}
	if r.ruleScope != nil && slices.Contains(promptRepoRuleCandidateNames, filepath.Base(args.FilePath)) {
		logical := scope.resolveInput(args.FilePath)
		parent, err := scope.ResolveExistingPath(filepath.Dir(logical))
		if err != nil {
			return FileReadResult{}, err
		}
		out.rulePath = filepath.Join(parent, filepath.Base(logical))
	}
	if out.rulePath != "" {
		ruleBudget = 2400
	}
	out.Rules, err = r.ruleDocumentsForRead(ctx, filepath.Dir(out.FilePath), ruleBudget)
	if err != nil {
		return FileReadResult{}, err
	}
	reader := bufio.NewReaderSize(io.LimitReader(file, maxFileReadScanBytes+1), 64<<10)
	var content strings.Builder
	scanned, lineNumber, encodedBytes := 0, 0, 0
	for {
		if err := ctx.Err(); err != nil {
			return FileReadResult{}, err
		}
		_, peekErr := reader.Peek(1)
		if errors.Is(peekErr, io.EOF) {
			out.EOF, out.TotalLines = true, lineNumber
			out.LineOffset = min(start, lineNumber+1)
			break
		}
		if peekErr != nil {
			return FileReadResult{}, peekErr
		}
		if out.LineCount == limit {
			break
		}
		lineNumber++
		var line []byte
		for {
			if err := ctx.Err(); err != nil {
				return FileReadResult{}, err
			}
			part, readErr := reader.ReadSlice('\n')
			scanned += len(part)
			if scanned > maxFileReadScanBytes {
				return FileReadResult{}, fmt.Errorf("read scan exceeds %d bytes; use a targeted search or a specialized reader", maxFileReadScanBytes)
			}
			if lineNumber >= start {
				if len(line)+len(part) > maxFileReadContentBytes {
					if out.LineCount == 0 {
						if bytes.IndexByte(part, 0) >= 0 {
							return FileReadResult{}, fileReadNotText(lineNumber)
						}
						return FileReadResult{}, &aitools.ToolError{Code: aitools.ErrorCodeFileReadLineTooLong, Message: fmt.Sprintf("line %d exceeds the %d-byte page limit; use a specialized reader for this line", lineNumber, maxFileReadContentBytes)}
					}
					out.Content, out.Truncated, out.NextOffset = content.String(), true, start+out.LineCount
					return out, nil
				}
				line = append(line, part...)
			}
			if errors.Is(readErr, bufio.ErrBufferFull) {
				continue
			}
			if readErr != nil && !errors.Is(readErr, io.EOF) {
				return FileReadResult{}, readErr
			}
			break
		}
		if lineNumber < start {
			continue
		}
		if !utf8.Valid(line) || bytes.IndexByte(line, 0) >= 0 {
			return FileReadResult{}, fileReadNotText(lineNumber)
		}
		encoded, err := json.Marshal(string(line))
		if err != nil {
			return FileReadResult{}, err
		}
		if content.Len()+len(line) > maxFileReadContentBytes || encodedBytes+len(encoded)-2 > maxFileReadJSONBytes {
			if out.LineCount == 0 {
				return FileReadResult{}, &aitools.ToolError{Code: aitools.ErrorCodeFileReadLineTooLong, Message: fmt.Sprintf("line %d exceeds the encoded page limit; use a specialized reader for this line", lineNumber)}
			}
			break
		}
		content.Write(line)
		encodedBytes += len(encoded) - 2
		out.LineCount++
	}
	out.Content, out.Truncated = content.String(), !out.EOF
	if out.Truncated {
		out.NextOffset = start + out.LineCount
	}
	return out, nil
}

func fileReadNotText(line int) *aitools.ToolError {
	return &aitools.ToolError{Code: aitools.ErrorCodeFileReadNotText, Message: fmt.Sprintf("line %d is not UTF-8 text (binary data)", line)}
}

func (r *run) toolFileWrite(ctx context.Context, args FileWriteArgs) (FileMutationResult, error) {
	if err := ctx.Err(); err != nil {
		return FileMutationResult{}, err
	}
	if strings.TrimSpace(args.FilePath) == "" {
		return FileMutationResult{}, errInvalidToolPath
	}
	scope, err := r.fileScope(ctx)
	if err != nil {
		return FileMutationResult{}, mapToolCwdError(err)
	}
	resolved, err := scope.Registry.ResolveTarget(scope.resolveInput(args.FilePath), filesystemscope.ResolveOptions{ForWrite: true})
	if err != nil {
		return FileMutationResult{}, mapToolFilePathError(err)
	}
	path := resolved.RealAbs
	if !scope.reviewedTarget(path) {
		return FileMutationResult{}, sandboxDenied()
	}
	if err := r.checkWriteRules(ctx, filepath.Dir(path)); err != nil {
		return FileMutationResult{}, err
	}
	original := ""
	mode := os.FileMode(0o644)
	changeType := "create"
	if info, statErr := os.Stat(path); statErr == nil {
		if !scope.allowsOverwrite(path) {
			return FileMutationResult{}, errors.New("file already exists and requires overwrite review")
		}
		if info.IsDir() {
			return FileMutationResult{}, errors.New("file_path must reference a file")
		}
		mode = info.Mode().Perm()
		changeType = "update"
		current, readErr := scope.Registry.ReadFile(path)
		if readErr != nil {
			return FileMutationResult{}, readErr
		}
		original = string(current)
		if original == args.Content {
			return newFileMutationResult(path, "noop", original, args.Content), nil
		}
	} else if !errors.Is(statErr, os.ErrNotExist) {
		return FileMutationResult{}, statErr
	}
	if !scope.allowsOverwrite(path) {
		err = scope.Registry.CreateFile(path, []byte(args.Content), mode)
	} else if scope.Sandbox != nil {
		err = scope.Registry.ReplaceFile(path, []byte(args.Content), mode)
	} else if err = os.MkdirAll(filepath.Dir(path), 0755); err == nil {
		// Keep existing in-place write semantics for ordinary files and hard links.
		err = os.WriteFile(path, []byte(args.Content), mode)
	}
	if err != nil {
		return FileMutationResult{}, err
	}
	return newFileMutationResult(path, changeType, original, args.Content), nil
}
