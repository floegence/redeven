package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"os"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

type pluginStagedFileInput struct {
	pluginUploadScope
	AttachmentID string `json:"attachment_id"`
	Offset       int64  `json:"offset,omitempty"`
}
type pluginLiveFileInput struct {
	AttachmentID string `json:"attachment_id"`
	TurnID       string `json:"turn_id,omitempty"`
	QueueID      string `json:"queue_id,omitempty"`
	Offset       int64  `json:"offset"`
}

func pluginOpenedUploadChunk(opened *OpenUploadResult, offset int64) (FlowerFileChunk, error) {
	file, err := os.Open(opened.FilePath)
	if err != nil {
		return FlowerFileChunk{}, err
	}
	defer file.Close()
	chunk, err := ReadFlowerFileChunk(file, offset)
	if err == nil {
		chunk.MediaType = opened.Info.MimeType
	}
	return chunk, err
}
func pluginBytesChunk(data []byte, media string, offset int64) (FlowerFileChunk, error) {
	if offset < 0 || offset > int64(len(data)) {
		return FlowerFileChunk{}, ErrFlowerFileOffset
	}
	next := min(offset+256<<10, int64(len(data)))
	sum := sha256.Sum256(data)
	return FlowerFileChunk{Bytes: data[offset:next], NextOffset: next, Size: int64(len(data)), Version: hex.EncodeToString(sum[:]), MediaType: media}, nil
}
func init() {
	pluginFlowerClientOperations["files.read"] = pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		Path    string `json:"path"`
		Working bool   `json:"working"`
		Offset  int64  `json:"offset"`
	}) (FlowerFileChunk, error) {
		file, err := s.OpenTaskFile(ctx, m, id, in.Path, in.Working)
		if err != nil {
			return FlowerFileChunk{}, err
		}
		defer file.Close()
		return ReadFlowerFileChunk(file, in.Offset)
	})
	pluginFlowerClientOperations["staging.read"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, in pluginStagedFileInput) (FlowerFileChunk, error) {
		owner, err := NewUploadOwner(c.meta.EndpointID, c.meta.UserPublicID, c.meta.ChannelID)
		if err != nil {
			return FlowerFileChunk{}, err
		}
		opened, err := c.service.OpenStagingUpload(ctx, owner, in.ScopeID, in.Capability, in.AttachmentID)
		if err != nil {
			return FlowerFileChunk{}, err
		}
		return pluginOpenedUploadChunk(opened, in.Offset)
	})
	pluginFlowerClientOperations["staging.delete"] = pluginOperation("delete", func(ctx context.Context, c pluginClientScope, in pluginStagedFileInput) (pluginEmpty, error) {
		owner, err := NewUploadOwner(c.meta.EndpointID, c.meta.UserPublicID, c.meta.ChannelID)
		if err != nil {
			return pluginEmpty{}, err
		}
		return pluginEmpty{}, c.service.DeleteStagingScopeUpload(ctx, owner, in.ScopeID, in.Capability, in.AttachmentID)
	})
	pluginFlowerClientOperations["staging.bind"] = pluginThreadOperation("write", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		pluginUploadScope
		ExpectedTargetID string `json:"expected_target_id"`
	}) (pluginStagingScopeResponse, error) {
		scope, err := s.BindDraftUploadStaging(ctx, m, in.ScopeID, in.Capability, in.ExpectedTargetID, id)
		return pluginStagingScopeResponse{scope, in.Capability}, err
	})
	pluginFlowerClientOperations["attachment.read"] = pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in pluginLiveFileInput) (FlowerFileChunk, error) {
		owner, err := NewUploadOwner(m.EndpointID, m.UserPublicID, m.ChannelID)
		if err != nil {
			return FlowerFileChunk{}, err
		}
		var opened *OpenUploadResult
		if in.QueueID != "" && in.TurnID == "" {
			opened, err = s.OpenQueuedUpload(ctx, owner, id, in.QueueID, in.AttachmentID)
		} else if in.TurnID != "" && in.QueueID == "" {
			var membership CanonicalAttachmentMembership
			membership, err = s.findCanonicalUpload(ctx, owner, id, in.TurnID, in.AttachmentID)
			if err == nil {
				opened, err = s.resolveLiveUpload(ctx, owner, id, in.TurnID, in.AttachmentID, membership)
			}
		} else {
			return FlowerFileChunk{}, pluginflower.ErrInvalid
		}
		if err != nil {
			return FlowerFileChunk{}, err
		}
		return pluginOpenedUploadChunk(opened, in.Offset)
	})
	pluginFlowerClientOperations["image.read"] = pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		ResourceRef string `json:"resource_ref"`
		ItemID      string `json:"item_id"`
		Offset      int64  `json:"offset"`
	}) (FlowerFileChunk, error) {
		body, media, err := s.ResolveToolImageForItem(ctx, m, id, in.ItemID, in.ResourceRef)
		if err != nil {
			return FlowerFileChunk{}, err
		}
		return pluginBytesChunk(body, media, in.Offset)
	})
	pluginFlowerClientOperations["computer.viewer"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, in ComputerViewerRequest) (pluginEmpty, error) {
		return pluginEmpty{}, c.service.SetComputerViewer(ctx, c.meta, in)
	})
	pluginFlowerClientOperations["computer.frame"] = pluginThreadOperation("read", func(s *Service, ctx context.Context, m *session.Meta, id string, in struct {
		TargetID    string                       `json:"target_id"`
		ResourceRef string                       `json:"resource_ref,omitempty"`
		Offset      int64                        `json:"offset"`
		Private     *ComputerPrivateFrameRequest `json:"private,omitempty"`
	}) (FlowerFileChunk, error) {
		var body []byte
		var err error
		if in.Private != nil {
			if in.Private.ThreadID != id || in.ResourceRef != "" {
				return FlowerFileChunk{}, pluginflower.ErrInvalid
			}
			body, err = s.ReadPrivateComputerFrame(ctx, m, *in.Private)
		} else {
			body, err = s.ResolveTargetToolAttachmentForThread(ctx, m, id, in.TargetID, in.ResourceRef)
		}
		if err != nil {
			return FlowerFileChunk{}, err
		}
		media := http.DetectContentType(body)
		if media != "image/png" && media != "image/jpeg" && media != "image/webp" {
			return FlowerFileChunk{}, pluginflower.ErrInvalid
		}
		return pluginBytesChunk(body, media, in.Offset)
	})
	pluginFlowerClientOperations["computer.input"] = pluginOperation("execute", func(ctx context.Context, c pluginClientScope, in ComputerUserInput) (pluginEmpty, error) {
		return pluginEmpty{}, c.service.InputComputerControl(ctx, c.meta, in)
	})
}
