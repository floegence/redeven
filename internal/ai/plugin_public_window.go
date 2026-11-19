package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/pluginflower"
)

type pluginPublicWindowView struct {
	State string           `json:"state"`
	Items []libraryMessage `json:"items"`
}
type pluginPublicWindow struct {
	Cursor string                  `json:"cursor"`
	View   *pluginPublicWindowView `json:"view,omitempty"`
}

// The cursor identifies only what was disclosed, so private activity cannot
// leak through cursor changes. No transcript, observer ticket or event spool
// survives the read. A reconnect starts with the current authorized baseline.
func (s *Service) pluginPublicWindow(ctx context.Context, scope threadquery.Scope, in libraryReadInput) (pluginPublicWindow, error) {
	source, ok := s.threadRuntime.(flruntime.ThreadWindowSource)
	if !ok {
		return pluginPublicWindow{}, pluginflower.ErrUnavailable
	}
	sub, err := source.SubscribeWindowUpdates(ctx, scope)
	if err != nil {
		return pluginPublicWindow{}, err
	}
	defer sub.Close()
	input := flruntime.ThreadWindowInput{ThreadID: identity.ThreadID(in.Thread), Limit: in.Limit, PreviewBytes: 1024, ActivityFields: true}
	if err = sub.SetWindow(ctx, scope, input); err != nil {
		return pluginPublicWindow{}, err
	}
	wait, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	refreshPending := true
	for {
		u, e := sub.Next(wait)
		if e != nil {
			if errors.Is(e, context.DeadlineExceeded) && ctx.Err() == nil && in.After != "" {
				return pluginPublicWindow{Cursor: in.After}, nil
			}
			return pluginPublicWindow{}, e
		}
		if u.Window == nil || u.Window.Value == nil {
			if !refreshPending {
				if e = sub.SetWindow(wait, scope, input); e != nil {
					return pluginPublicWindow{}, e
				}
				refreshPending = true
			}
			continue
		}
		refreshPending = false
		view := pluginPublicWindowView{State: pluginFlowerEventState(u.Facts.Activity, u.Facts.Attention, u.Facts.LastOutcome), Items: publicFlowerMessages(u.Window.Value.Items)}
		raw, e := json.Marshal(view)
		if e != nil {
			return pluginPublicWindow{}, e
		}
		sum := sha256.Sum256(raw)
		cursor := hex.EncodeToString(sum[:])
		if cursor != in.After {
			return pluginPublicWindow{Cursor: cursor, View: &view}, nil
		}
	}
}
