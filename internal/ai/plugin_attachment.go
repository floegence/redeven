package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"io"
	"os"
	"slices"
	"strconv"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

type pluginAttachmentPage struct {
	Data string `json:"data"`
	Next string `json:"next_cursor,omitempty"`
}

func (s *Service) pluginAttachment(ctx context.Context, meta *session.Meta, scope threadquery.Scope, in libraryReadInput, index int, source capability.ExecutionBinding) (pluginAttachmentPage, error) {
	var page pluginAttachmentPage
	if !slices.Contains(source.Permissions.Granted, "agent.conversation.attachment.read") || index < 0 || in.Ref == "" || in.Thread == "" {
		return page, pluginflower.ErrUnavailable
	}
	pos, seal, err := pluginPageCursor(in.Cursor, scope.Authority, in, "attachment:"+strconv.Itoa(index))
	if err != nil {
		return page, err
	}
	history, err := s.readFlowerHistoryPage(ctx, scope, flruntime.ThreadItemPageInput{ThreadID: identity.ThreadID(in.Thread), AnchorID: in.Ref, AncestorLeafID: pos.Leaf, Direction: flruntime.ThreadWindowAround, Limit: 1, PreviewBytes: 128})
	if err != nil {
		return page, err
	}
	if len(history.Items) != 1 || history.Items[0].ID != in.Ref || history.Items[0].Kind != flruntime.ThreadItemUser || len(history.Items[0].Attachments) <= index {
		return page, pluginflower.ErrUnavailable
	}
	item := history.Items[0]
	membership, err := canonicalUploadMembership(in.Thread, item.TurnID.String(), item.Attachments[index])
	if err != nil {
		return page, err
	}
	owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		return page, err
	}
	upload, err := s.resolveLiveUpload(ctx, owner, in.Thread, item.TurnID.String(), membership.AttachmentID, membership)
	if err != nil {
		return page, err
	}
	if pos.Anchor != "" && pos.Anchor != membership.ContentSHA256 {
		return page, threadquery.ErrCursorInvalid
	}
	if pos.Offset < 0 || int64(pos.Offset) > membership.SizeBytes {
		return page, threadquery.ErrCursorInvalid
	}
	file, err := os.Open(upload.FilePath)
	if err != nil {
		return page, err
	}
	defer file.Close()
	data, err := verifiedPluginAttachmentPage(ctx, file, membership, int64(pos.Offset))
	if err != nil {
		return page, err
	}
	page.Data = base64.StdEncoding.EncodeToString(data)
	pos.Anchor = membership.ContentSHA256
	pos.Offset += len(data)
	pos.Leaf = history.LeafID
	if int64(pos.Offset) < membership.SizeBytes {
		page.Next, err = seal(pos)
	}
	return page, err
}

// Hash the bytes actually returned, from the same open file as both surrounding ranges.
func verifiedPluginAttachmentPage(ctx context.Context, file *os.File, m CanonicalAttachmentMembership, offset int64) ([]byte, error) {
	st, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if !st.Mode().IsRegular() || st.Size() != m.SizeBytes || offset < 0 || offset > st.Size() {
		return nil, NewUploadError(UploadErrorIntegrityMismatch, false, nil)
	}
	data := make([]byte, min(int64(48<<10), st.Size()-offset))
	if _, err = io.ReadFull(io.NewSectionReader(file, offset, int64(len(data))), data); err != nil {
		return nil, err
	}
	end := offset + int64(len(data))
	stream := io.MultiReader(io.NewSectionReader(file, 0, offset), bytes.NewReader(data), io.NewSectionReader(file, end, st.Size()-end))
	hash := sha256.New()
	n, err := io.Copy(hash, attachmentContextReader{ctx, stream})
	if err != nil {
		return nil, err
	}
	if n != st.Size() || hex.EncodeToString(hash.Sum(nil)) != m.ContentSHA256 {
		return nil, NewUploadError(UploadErrorIntegrityMismatch, false, nil)
	}
	return data, nil
}
