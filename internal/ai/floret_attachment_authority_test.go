package ai

import (
	"context"
	"database/sql"
	"errors"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
)

type attachmentPageRuntime struct {
	flruntime.ThreadService
	read func(context.Context, threadquery.Scope, flruntime.ThreadItemPageInput) (flruntime.ThreadItemPage, error)
}

func (r attachmentPageRuntime) ItemPage(ctx context.Context, scope threadquery.Scope, in flruntime.ThreadItemPageInput) (flruntime.ThreadItemPage, error) {
	return r.read(ctx, scope, in)
}

func TestCanonicalAttachmentLookupAllowsAppendAndKeepsPathAuthority(t *testing.T) {
	attachment := flruntime.MessageAttachment{ResourceRef: "host:retained", Name: "image.png", MIMEType: "image/png", SizeBytes: 12}
	scope := threadquery.Scope{Authority: "reader", ThreadIDs: []identity.ThreadID{"thread"}}
	for _, mode := range []string{"append", "path-replaced", "cancelled", "other-turn", "missing", "stalled"} {
		t.Run(mode, func(t *testing.T) {
			calls := 0
			pathErr := errors.New("canonical path replaced")
			service := &Service{threadRuntime: attachmentPageRuntime{read: func(ctx context.Context, got threadquery.Scope, in flruntime.ThreadItemPageInput) (flruntime.ThreadItemPage, error) {
				calls++
				if got.Authority != scope.Authority || len(got.ThreadIDs) != 1 || got.ThreadIDs[0] != "thread" || in.ThreadID != "thread" || in.Limit != 50 || in.PreviewBytes != 128 || in.Direction != flruntime.ThreadWindowBefore {
					t.Fatalf("scope or read bound changed: %+v %+v", got, in)
				}
				if calls == 1 {
					if in.AnchorID != "" || in.AncestorLeafID != "" {
						t.Fatal("first page was not current")
					}
					return flruntime.ThreadItemPage{LeafID: "original-leaf", FirstItemID: "boundary", HasBefore: true}, nil
				}
				if calls != 2 || in.AnchorID != "boundary" || in.AncestorLeafID != "original-leaf" {
					t.Fatalf("lost ancestor or repeated scan: %+v calls=%d", in, calls)
				}
				if mode == "path-replaced" {
					return flruntime.ThreadItemPage{}, pathErr
				}
				if mode == "cancelled" {
					return flruntime.ThreadItemPage{}, context.Canceled
				}
				page := flruntime.ThreadItemPage{LeafID: "appended-leaf", FirstItemID: "attachment", Items: []flruntime.ThreadItem{{ID: "attachment", Kind: flruntime.ThreadItemUser, TurnID: "original-turn", Attachments: []flruntime.MessageAttachment{attachment}}}}
				if mode == "missing" || mode == "stalled" {
					page.Items = nil
				}
				if mode == "stalled" {
					page.FirstItemID, page.HasBefore = "boundary", true
				}
				return page, nil
			}}}
			turn := "original-turn"
			if mode == "other-turn" {
				turn = "unrelated-turn"
			}
			found, foundTurn, err := service.findCanonicalAttachment(t.Context(), scope, "thread", turn, func(a flruntime.MessageAttachment) bool { return a.ResourceRef == attachment.ResourceRef })
			switch mode {
			case "append":
				if err != nil || found != attachment || foundTurn != turn {
					t.Fatalf("attachment=%+v turn=%s error=%v", found, foundTurn, err)
				}
			case "path-replaced":
				if !errors.Is(err, pathErr) {
					t.Fatalf("path error=%v", err)
				}
			case "cancelled":
				if !errors.Is(err, context.Canceled) {
					t.Fatalf("cancellation=%v", err)
				}
			case "missing", "other-turn":
				if !errors.Is(err, sql.ErrNoRows) {
					t.Fatalf("unreadable attachment=%v", err)
				}
			case "stalled":
				if err == nil {
					t.Fatal("nonadvancing page accepted")
				}
			}
			if calls != 2 {
				t.Fatalf("page calls=%d", calls)
			}
		})
	}
}
