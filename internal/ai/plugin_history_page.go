package ai

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"sync"
	"time"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/observation"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/pluginflower"
)

// History anchors can name undisclosed items. A process-local key keeps these
// cursors opaque and binds them to their query; each read still needs live authority.
var pluginHistoryCipher = sync.OnceValues(func() (cipher.AEAD, error) {
	var key [32]byte
	if _, err := rand.Read(key[:]); err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
})

type pluginHistoryCursor struct {
	Leaf    string
	Anchor  string
	Offset  int
	Through int
	Expires int64
}

func pluginPageCursor(raw string, authority string, in libraryReadInput, kind string) (pluginHistoryCursor, func(pluginHistoryCursor) (string, error), error) {
	var current pluginHistoryCursor
	aead, err := pluginHistoryCipher()
	if err != nil {
		return current, nil, err
	}
	aad, err := json.Marshal([]any{kind, authority, in.Thread, in.Ref, in.Limit})
	if err != nil {
		return current, nil, err
	}
	seal := func(pos pluginHistoryCursor) (string, error) {
		v, err := json.Marshal(pos)
		if err != nil {
			return "", err
		}
		return base64.RawURLEncoding.EncodeToString(aead.Seal(nil, nil, v, aad)), nil
	}
	if raw == "" {
		current.Expires = time.Now().Add(5 * time.Minute).Unix()
		return current, seal, nil
	}
	if len(raw) > 2048 {
		return current, nil, threadquery.ErrCursorInvalid
	}
	data, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return current, nil, threadquery.ErrCursorInvalid
	}
	plain, err := aead.Open(nil, nil, data, aad)
	if err != nil || json.Unmarshal(plain, &current) != nil || current.Expires <= time.Now().Unix() {
		return current, nil, threadquery.ErrCursorInvalid
	}
	return current, seal, nil
}

func (s *Service) pluginPublicMessages(ctx context.Context, scope threadquery.Scope, in libraryReadInput) (libraryPage[libraryMessage], error) {
	out := libraryPage[libraryMessage]{Items: []libraryMessage{}}
	pos, seal, err := pluginPageCursor(in.Cursor, scope.Authority, in, "messages")
	if err != nil {
		return out, err
	}
	page, err := s.readFlowerHistoryPage(ctx, scope, flruntime.ThreadItemPageInput{ThreadID: identity.ThreadID(in.Thread), AncestorLeafID: pos.Leaf, AnchorID: pos.Anchor, Direction: flruntime.ThreadWindowBefore, Limit: in.Limit, PreviewBytes: 1024})
	if err != nil {
		return out, err
	}
	if pos.Leaf != "" && page.LeafID != pos.Leaf {
		return out, threadquery.ErrCursorInvalid
	}
	out.Items = publicFlowerMessages(page.Items)
	if page.HasBefore {
		if page.FirstItemID == "" || page.FirstItemID == pos.Anchor {
			return out, threadquery.ErrCursorInvalid
		}
		pos.Leaf, pos.Anchor = page.LeafID, page.FirstItemID
		out.Next, err = seal(pos)
	}
	return out, err
}

func publicFlowerMessages(items []flruntime.ThreadItem) []libraryMessage {
	out := make([]libraryMessage, 0, len(items))
	for _, item := range items {
		if item.Kind == flruntime.ThreadItemTool && item.Activity != nil {
			// A tool row is a status indicator. Its presentation, text and
			// attachments can contain private inputs and results.
			switch status := item.Activity.Status; status {
			case observation.ActivityStatusPending, observation.ActivityStatusRunning, observation.ActivityStatusWaiting, observation.ActivityStatusSuccess, observation.ActivityStatusError, observation.ActivityStatusDeclined, observation.ActivityStatusCanceled, observation.ActivityStatusUnknown:
				out = append(out, libraryMessage{ID: item.ID, Order: item.Ordinal, Role: "tool", TurnID: item.TurnID, ToolStatus: string(status), Live: item.Live})
			}
			continue
		}
		if item.Kind != flruntime.ThreadItemUser && item.Kind != flruntime.ThreadItemAssistant {
			continue
		}
		m := libraryMessage{ID: item.ID, Role: string(item.Kind), TurnID: item.TurnID, Order: item.Ordinal, Preview: item.Text, Live: item.Live, HasMoreText: item.Body != nil && item.Body.Bytes > len(item.Text)}
		for _, a := range item.Attachments {
			m.Attachments = append(m.Attachments, publicMessageAttachment{Name: a.Name, MediaType: a.MIMEType, Size: a.SizeBytes})
		}
		out = append(out, m)
	}
	return out
}

func (s *Service) pluginPublicBody(ctx context.Context, scope threadquery.Scope, in libraryReadInput) (libraryBody, error) {
	var out libraryBody
	pages, ok := s.threadRuntime.(flruntime.ThreadItemPageReader)
	if !ok {
		return out, pluginflower.ErrUnavailable
	}
	texts, ok := s.threadRuntime.(flruntime.ThreadItemTextReader)
	if !ok {
		return out, pluginflower.ErrUnavailable
	}
	locators, ok := s.threadRuntime.(flruntime.ThreadItemBodyReader)
	if !ok {
		return out, pluginflower.ErrUnavailable
	}
	pos, seal, err := pluginPageCursor(in.Cursor, scope.Authority, in, "body")
	if err != nil {
		return out, err
	}
	id := identity.ThreadID(in.Thread)
	page, err := pages.ItemPage(ctx, scope, flruntime.ThreadItemPageInput{ThreadID: id, AnchorID: in.Ref, AncestorLeafID: pos.Leaf, Direction: flruntime.ThreadWindowAround, Limit: 1, PreviewBytes: 128})
	if err != nil {
		return out, err
	}
	if len(page.Items) != 1 || page.Items[0].ID != in.Ref || (page.Items[0].Kind != flruntime.ThreadItemUser && page.Items[0].Kind != flruntime.ThreadItemAssistant) {
		return out, pluginflower.ErrUnavailable
	}
	if pos.Leaf != "" && page.LeafID != pos.Leaf {
		return out, threadquery.ErrCursorInvalid
	}
	locator, err := locators.ItemBody(ctx, scope, flruntime.ThreadItemBodyInput{ThreadID: id, ItemID: in.Ref})
	if err != nil {
		return out, err
	}
	if locator.Field != flruntime.ThreadBodyContent {
		return out, pluginflower.ErrUnavailable
	}
	if pos.Leaf == "" {
		pos.Leaf, pos.Through = page.LeafID, locator.Bytes
	}
	chunk, err := texts.ReadItemText(ctx, scope, flruntime.ThreadItemTextInput{ThreadID: id, ItemID: in.Ref, EntryID: locator.EntryID, SourceID: locator.SourceID, RunID: locator.RunID, Field: locator.Field, OffsetBytes: pos.Offset, ThroughBytes: pos.Through})
	if err != nil {
		return out, err
	}
	out.Text = chunk.Text
	pos.Offset += len(chunk.Text)
	if pos.Offset < chunk.ThroughBytes {
		if len(chunk.Text) == 0 {
			return out, threadquery.ErrCursorInvalid
		}
		out.Next, err = seal(pos)
	}
	return out, err
}
