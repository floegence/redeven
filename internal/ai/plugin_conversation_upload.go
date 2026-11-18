package ai

import (
	"bytes"
	"context"
	"errors"
	"time"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

// Bounded transport assembly only. SaveUpload remains the sole owner of
// attachment identity, integrity, staging, idempotency and persisted files.
// Losing this buffer never creates a turn or adopts another upload.
type pluginUploadTransport struct {
	owner          pluginflower.Owner
	bindingID      string
	conversationID string
	input          pluginUploadBegin
	data           []byte
	expires        time.Time
	finishing      bool
	result         *UploadResponse
	cancel         context.CancelFunc
	timer          *time.Timer
	deadline       time.Time
	validate       func(context.Context) error
}
type pluginUploadScope struct {
	ScopeID    string `json:"staging_scope_id"`
	Capability string `json:"capability"`
}
type pluginUploadBegin struct {
	pluginUploadScope
	RequestID  string `json:"request_id"`
	Name       string `json:"name"`
	MediaType  string `json:"media_type"`
	Source     string `json:"source"`
	SHA256     string `json:"sha256"`
	NameSHA256 string `json:"name_sha256"`
	Size       int64  `json:"size"`
}
type pluginUploadProgress struct {
	ID       string `json:"id"`
	Offset   int64  `json:"offset"`
	Complete bool   `json:"complete"`
}
type pluginUploadChunk struct {
	ID     string `json:"id"`
	Offset int64  `json:"offset"`
	Bytes  []byte `json:"bytes"`
}

var errPluginUploadExpired = errors.New("upload transport expired; retain the file and recover using the same upload request")

func (s *Service) beginPluginUpload(ctx context.Context, c pluginClientScope, in pluginUploadBegin) (pluginUploadProgress, error) {
	if in.Size < 0 || in.Size > 10<<20 || in.RequestID == "" || len(in.RequestID) > 128 || len(in.SHA256) != 64 || len(in.NameSHA256) != 64 {
		return pluginUploadProgress{}, pluginflower.ErrInvalid
	}
	owner, err := NewUploadOwner(c.meta.EndpointID, c.meta.UserPublicID, c.meta.ChannelID)
	if err != nil {
		return pluginUploadProgress{}, err
	}
	if _, err = s.authorizeUploadStagingScope(ctx, owner, in.ScopeID, in.Capability); err != nil {
		return pluginUploadProgress{}, err
	}
	id := pluginFlowerRequestKey(c.bindingID, in.ScopeID, "upload", in.RequestID)
	s.pluginUploadsMu.Lock()
	defer s.pluginUploadsMu.Unlock()
	if s.pluginUploadsClosed {
		return pluginUploadProgress{}, errPluginUploadExpired
	}
	count := 0
	for key, stream := range s.pluginUploads {
		if !stream.finishing && time.Now().After(stream.expires) {
			s.removePluginUploadLocked(key, stream)
			continue
		}
		if stream.bindingID == c.bindingID {
			count++
		}
	}
	if existing := s.pluginUploads[id]; existing != nil {
		if existing.owner != c.owner || existing.bindingID != c.bindingID || existing.input != in {
			return pluginUploadProgress{}, pluginflower.ErrConflict
		}
		return pluginUploadProgress{id, int64(len(existing.data)), existing.result != nil}, nil
	}
	if len(s.pluginUploads) >= 16 || count >= 4 {
		return pluginUploadProgress{}, errors.New("finish or cancel an active upload before starting another")
	}
	if s.pluginUploads == nil {
		s.pluginUploads = map[string]*pluginUploadTransport{}
	}
	stream := &pluginUploadTransport{owner: c.owner, bindingID: c.bindingID, input: in}
	if scope, ok := pluginScope(ctx); ok {
		stream.conversationID = scope.ConversationID
	}
	if authority, ok := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority); ok {
		stream.deadline = authority.Source.Quota.ExpiresAt
		stream.validate = func(check context.Context) error {
			check = context.WithValue(check, pluginFlowerInvocationKey{}, authority)
			return s.validatePluginFlowerResult(check, c.meta, c.owner, c.bindingID, authority.Source)
		}
	}
	s.pluginUploads[id] = stream
	s.refreshPluginUploadTimerLocked(id, stream)
	return pluginUploadProgress{ID: id}, nil
}
func (s *Service) appendPluginUpload(c pluginClientScope, in pluginUploadChunk) (pluginUploadProgress, error) {
	if len(in.Bytes) > 256<<10 || len(in.Bytes) == 0 || in.Offset < 0 {
		return pluginUploadProgress{}, pluginflower.ErrInvalid
	}
	s.pluginUploadsMu.Lock()
	defer s.pluginUploadsMu.Unlock()
	stream := s.pluginUploads[in.ID]
	if stream == nil || stream.owner != c.owner || stream.bindingID != c.bindingID || time.Now().After(stream.expires) {
		return pluginUploadProgress{}, errPluginUploadExpired
	}
	if stream.finishing || stream.result != nil {
		return pluginUploadProgress{}, pluginflower.ErrConflict
	}
	end := in.Offset + int64(len(in.Bytes))
	if end > stream.input.Size {
		return pluginUploadProgress{}, pluginflower.ErrInvalid
	}
	if in.Offset != int64(len(stream.data)) {
		if end <= int64(len(stream.data)) && bytes.Equal(stream.data[in.Offset:end], in.Bytes) {
			return pluginUploadProgress{ID: in.ID, Offset: int64(len(stream.data))}, nil
		}
		return pluginUploadProgress{}, pluginflower.ErrConflict
	}
	stream.data = append(stream.data, in.Bytes...)
	s.refreshPluginUploadTimerLocked(in.ID, stream)
	return pluginUploadProgress{ID: in.ID, Offset: int64(len(stream.data))}, nil
}
func (s *Service) finishPluginUpload(ctx context.Context, c pluginClientScope, id string) (*UploadResponse, error) {
	s.pluginUploadsMu.Lock()
	stream := s.pluginUploads[id]
	if stream == nil || stream.owner != c.owner || stream.bindingID != c.bindingID || time.Now().After(stream.expires) {
		s.pluginUploadsMu.Unlock()
		return nil, errPluginUploadExpired
	}
	if stream.result != nil {
		result := *stream.result
		s.pluginUploadsMu.Unlock()
		return &result, nil
	}
	if stream.finishing || int64(len(stream.data)) != stream.input.Size {
		s.pluginUploadsMu.Unlock()
		return nil, pluginflower.ErrConflict
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stream.cancel = cancel
	stream.finishing = true
	in := stream.input
	data := stream.data
	s.pluginUploadsMu.Unlock()
	owner, err := NewUploadOwner(c.meta.EndpointID, c.meta.UserPublicID, c.meta.ChannelID)
	var result *UploadResponse
	if err == nil {
		result, err = s.SaveUpload(ctx, SaveUploadRequest{Owner: owner, StagingScopeID: in.ScopeID, StagingCapability: in.Capability, Reader: bytes.NewReader(data), DisplayName: in.Name, DeclaredMediaType: in.MediaType, Source: in.Source, UploadRequestID: id, ExpectedContentSHA256: in.SHA256, ExpectedSizeBytes: in.Size, DisplayNameSHA256: in.NameSHA256, MaxBytes: 10 << 20})
	}
	s.pluginUploadsMu.Lock()
	stream.finishing = false
	stream.cancel = nil
	if err == nil {
		stream.result = result
		stream.data = nil
	}
	s.pluginUploadsMu.Unlock()
	return result, err
}
func (s *Service) abortPluginUpload(c pluginClientScope, id string) error {
	s.pluginUploadsMu.Lock()
	defer s.pluginUploadsMu.Unlock()
	stream := s.pluginUploads[id]
	if stream == nil {
		return nil
	}
	if stream.owner != c.owner || stream.bindingID != c.bindingID {
		return pluginflower.ErrUnavailable
	}
	if stream.finishing {
		return pluginflower.ErrConflict
	}
	s.removePluginUploadLocked(id, stream)
	return nil
}
func (s *Service) closePluginUploads(bindingID string) {
	s.closeConversationUploads(bindingID, "")
}
func (s *Service) closeConversationUploads(bindingID, conversationID string) {
	s.pluginUploadsMu.Lock()
	defer s.pluginUploadsMu.Unlock()
	if bindingID == "" {
		s.pluginUploadsClosed = true
	}
	for id, stream := range s.pluginUploads {
		if bindingID == "" || stream.bindingID == bindingID && (conversationID == "" || stream.conversationID == conversationID) {
			s.removePluginUploadLocked(id, stream)
		}
	}
}

func (s *Service) removePluginUploadLocked(id string, stream *pluginUploadTransport) {
	if stream.timer != nil {
		stream.timer.Stop()
	}
	if stream.cancel != nil {
		stream.cancel()
	}
	stream.data = nil
	delete(s.pluginUploads, id)
}

func (s *Service) refreshPluginUploadTimerLocked(id string, stream *pluginUploadTransport) {
	stream.expires = time.Now().Add(10 * time.Minute)
	if !stream.deadline.IsZero() && stream.deadline.Before(stream.expires) {
		stream.expires = stream.deadline
	}
	if stream.timer != nil {
		stream.timer.Stop()
	}
	stream.timer = time.AfterFunc(time.Until(stream.expires), func() { s.expirePluginUpload(id, stream) })
}

func (s *Service) expirePluginUpload(id string, expected *pluginUploadTransport) {
	s.pluginUploadsMu.Lock()
	defer s.pluginUploadsMu.Unlock()
	stream := s.pluginUploads[id]
	if stream != expected || time.Now().Before(stream.expires) {
		return
	}
	s.removePluginUploadLocked(id, stream)
}

func (s *Service) revalidatePluginUploads(ctx context.Context, installation string) {
	type pending struct {
		id     string
		stream *pluginUploadTransport
	}
	var checks []pending
	s.pluginUploadsMu.Lock()
	for id, stream := range s.pluginUploads {
		if stream.validate != nil && (installation == "" || stream.owner.Installation == installation) {
			checks = append(checks, pending{id, stream})
		}
	}
	s.pluginUploadsMu.Unlock()
	for _, check := range checks {
		if ctx.Err() != nil {
			return
		}
		if check.stream.validate(ctx) == nil {
			continue
		}
		s.pluginUploadsMu.Lock()
		if s.pluginUploads[check.id] == check.stream {
			s.removePluginUploadLocked(check.id, check.stream)
		}
		s.pluginUploadsMu.Unlock()
	}
}

type pluginStagingScopeResponse struct {
	UploadStagingScopeResponse
	Capability string `json:"capability"`
}

func init() {
	pluginFlowerClientOperations["staging.draft"] = pluginOperation("write", func(ctx context.Context, c pluginClientScope, in struct {
		Key string `json:"key"`
	}) (pluginStagingScopeResponse, error) {
		if !validClientRequestID(in.Key) {
			return pluginStagingScopeResponse{}, pluginflower.ErrInvalid
		}
		owner, err := NewUploadOwner(c.meta.EndpointID, c.meta.UserPublicID, c.meta.ChannelID)
		if err != nil {
			return pluginStagingScopeResponse{}, err
		}
		target := "plugin-draft:" + c.bindingID + ":" + pluginFlowerRequestKey(c.bindingID, "", "staging", in.Key)
		scope, err := c.service.CreateUploadStagingScope(ctx, owner, target)
		return pluginStagingScopeResponse{scope, scope.Capability}, err
	})
	pluginFlowerClientOperations["staging.create"] = pluginThreadOperation("write", func(s *Service, ctx context.Context, m *session.Meta, id string, _ pluginEmpty) (pluginStagingScopeResponse, error) {
		owner, err := NewUploadOwner(m.EndpointID, m.UserPublicID, m.ChannelID)
		if err != nil {
			return pluginStagingScopeResponse{}, err
		}
		scope, err := s.CreateUploadStagingScope(ctx, owner, id)
		return pluginStagingScopeResponse{scope, scope.Capability}, err
	})
	pluginFlowerClientOperations["upload.begin"] = pluginOperation("write", func(ctx context.Context, c pluginClientScope, in pluginUploadBegin) (pluginUploadProgress, error) {
		return c.service.beginPluginUpload(ctx, c, in)
	})
	pluginFlowerClientOperations["upload.chunk"] = pluginOperation("write", func(_ context.Context, c pluginClientScope, in pluginUploadChunk) (pluginUploadProgress, error) {
		return c.service.appendPluginUpload(c, in)
	})
	pluginFlowerClientOperations["upload.finish"] = pluginOperation("write", func(ctx context.Context, c pluginClientScope, in pluginIDInput) (*UploadResponse, error) {
		return c.service.finishPluginUpload(ctx, c, in.ID)
	})
	pluginFlowerClientOperations["upload.abort"] = pluginOperation("delete", func(_ context.Context, c pluginClientScope, in pluginIDInput) (pluginEmpty, error) {
		return pluginEmpty{}, c.service.abortPluginUpload(c, in.ID)
	})
	pluginFlowerClientOperations["staging.release"] = pluginOperation("delete", func(ctx context.Context, c pluginClientScope, in pluginUploadScope) (pluginEmpty, error) {
		owner, err := NewUploadOwner(c.meta.EndpointID, c.meta.UserPublicID, c.meta.ChannelID)
		if err != nil {
			return pluginEmpty{}, err
		}
		return pluginEmpty{}, c.service.ReleaseUploadStagingScope(ctx, owner, in.ScopeID, in.Capability)
	})
	pluginFlowerClientOperations["attachment.capability"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, in struct {
		ModelID string `json:"model_id"`
	}) (AttachmentCapabilities, error) {
		capability := c.service.AttachmentCapabilitiesForSession(ctx, c.meta, in.ModelID)
		capability.MaxItemBytes = min(capability.MaxItemBytes, 10<<20)
		return capability, nil
	})
}
