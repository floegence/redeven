package ai

import (
	"context"
	"errors"
	"io"
	"time"

	"github.com/floegence/redeven/internal/pluginflower"
)

// The official view consumes the ordinary Flower frames and reading interests.
// Temporary views read those frames directly, without a durable event carrier.
type temporaryLiveReader struct {
	Observer string `json:"observer"`
}

func init() {
	pluginFlowerClientOperations["live.attach"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, _ pluginEmpty) (temporaryLiveReader, error) {
		if c.service.temporaryParent == nil {
			return temporaryLiveReader{}, pluginflower.ErrInvalid
		}
		scope, ok := pluginScope(ctx)
		if !ok || scope.ConversationID == "" {
			return temporaryLiveReader{}, pluginflower.ErrUnavailable
		}
		live, cancel := context.WithCancel(context.WithoutCancel(ctx))
		stop := context.AfterFunc(c.service.lifecycleCtx, cancel)
		sub, err := c.service.SubscribeFlowerLiveStream(live, c.meta, FlowerLiveStreamRequest{})
		if err != nil {
			stop()
			cancel()
			return temporaryLiveReader{}, err
		}
		context.AfterFunc(sub.subscriber.observerContext, func() { stop(); cancel() })
		return temporaryLiveReader{sub.subscriber.observerID}, nil
	})
	pluginFlowerClientOperations["live.next"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, in temporaryLiveReader) (map[string]string, error) {
		sub, e := c.temporaryReader(ctx, in.Observer)
		if errors.Is(e, ErrFlowerLiveSync) {
			return map[string]string{"state": "reset"}, nil
		}
		if e != nil {
			return nil, e
		}
		bounded, cancel := context.WithTimeout(ctx, 8*time.Second)
		defer cancel()
		frame, e := sub.Next(bounded)
		if errors.Is(e, ErrFlowerLiveSync) || errors.Is(e, io.EOF) {
			return map[string]string{"state": "reset"}, nil
		}
		if errors.Is(e, context.DeadlineExceeded) && ctx.Err() == nil {
			return map[string]string{}, nil
		}
		if e != nil {
			return nil, e
		}
		return map[string]string{"data": string(frame.Data)}, nil
	})
	pluginFlowerClientOperations["live.detach"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, in temporaryLiveReader) (pluginEmpty, error) {
		sub, e := c.temporaryReader(ctx, in.Observer)
		if e == nil {
			sub.Close()
		}
		if errors.Is(e, ErrFlowerLiveSync) {
			e = nil
		}
		return pluginEmpty{}, e
	})
}
func (c pluginClientScope) temporaryReader(ctx context.Context, id string) (*FlowerLiveStreamSubscription, error) {
	s := c.service
	if s.temporaryParent == nil || id == "" {
		return nil, pluginflower.ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, sub := range s.flowerLiveSubscribers {
		if sub.observerID == id && samePluginScope(ctx, sub.observerContext) {
			return sub.reader, nil
		}
	}
	return nil, ErrFlowerLiveSync
}
