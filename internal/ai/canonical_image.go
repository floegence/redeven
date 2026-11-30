package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"regexp"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
)

var canonicalMediaLocatorPattern = regexp.MustCompile("^media:v1:[a-f0-9]{64}$")

type canonicalImageSnapshot struct {
	Attachment    flruntime.MessageAttachment
	Body          []byte
	SHA256        string
	Width, Height int
}

// Product authorization and canonical membership are checked before any bytes
// are opened. Preview and model rereads share this single authority boundary.
func (s *Service) readCanonicalThreadImage(ctx context.Context, meta *session.Meta, threadID, locator, resourceRef string) (canonicalImageSnapshot, error) {
	return s.readCanonicalItemImage(ctx, meta, threadID, "", locator, resourceRef)
}

func (s *Service) readCanonicalItemImage(ctx context.Context, meta *session.Meta, threadID, itemID, locator, resourceRef string) (snapshot canonicalImageSnapshot, err error) {
	defer func() {
		var pathError *os.PathError
		if errors.As(err, &pathError) {
			err = errors.New("canonical image snapshot bytes are unavailable")
		}
	}()
	scope, err := s.flowerHistoryScope(ctx, meta, strings.TrimSpace(threadID))
	if err != nil {
		return canonicalImageSnapshot{}, err
	}
	matches := func(a flruntime.MessageAttachment) bool {
		if locator != "" {
			candidate, err := a.Locator()
			return err == nil && candidate == locator
		}
		return a.ResourceRef == resourceRef
	}
	var attachment flruntime.MessageAttachment
	var turnID string
	if itemID == "" {
		attachment, turnID, err = s.findCanonicalAttachment(ctx, scope, threadID, "", matches)
	} else {
		reader, ok := s.threadRuntime.(flruntime.ThreadItemPageReader)
		if !ok {
			return canonicalImageSnapshot{}, flruntime.ErrUnsupportedStoreCapability
		}
		page, pageErr := reader.ItemPage(ctx, scope, flruntime.ThreadItemPageInput{ThreadID: identity.ThreadID(threadID), AnchorID: itemID, Direction: flruntime.ThreadWindowAround, Limit: 1, PreviewBytes: 128})
		if pageErr != nil || len(page.Items) != 1 || page.Items[0].ID != itemID || page.Items[0].Kind != flruntime.ThreadItemTool {
			return canonicalImageSnapshot{}, errors.New("image source item is unavailable")
		}
		attachment, turnID, err = findCanonicalThreadAttachment(flruntime.ThreadView{Items: page.Items}, "", matches)
	}
	if err != nil {
		return canonicalImageSnapshot{}, errors.New("image snapshot is not admitted in this thread")
	}
	if !strings.HasPrefix(attachment.MIMEType, "image/") {
		return canonicalImageSnapshot{}, errors.New("canonical attachment is not an image")
	}
	maxBytes := maxImageReadBytes
	if computerFrameResourcePattern.MatchString(attachment.ResourceRef) {
		maxBytes = maxComputerFrameBytes
	}
	if attachment.SizeBytes <= 0 || attachment.SizeBytes > int64(maxBytes) {
		return canonicalImageSnapshot{}, errors.New("canonical image exceeds supported size")
	}
	var body []byte
	var expected string
	if imageSnapshotResourcePattern.MatchString(attachment.ResourceRef) {
		body, checked, err := s.toolMedia.readChecked(ctx, attachment.ResourceRef)
		if err != nil {
			return canonicalImageSnapshot{}, err
		}
		descriptor := toolMediaDescriptor(attachment.ResourceRef)
		if checked == nil || descriptor.MIMEType != attachment.MIMEType || int64(len(body)) != attachment.SizeBytes {
			return canonicalImageSnapshot{}, errors.New("canonical image descriptor differs from verified snapshot")
		}
		return canonicalImageSnapshot{Attachment: attachment, Body: body, SHA256: descriptor.SHA256, Width: checked.width, Height: checked.height}, nil
	}
	if computerFrameResourcePattern.MatchString(attachment.ResourceRef) {
		body, err = s.resolveToolMedia(ctx, attachment.ResourceRef)
		expected = toolMediaDescriptor(attachment.ResourceRef).SHA256
	} else {
		membership, err := canonicalUploadMembership(threadID, turnID, attachment)
		if err != nil {
			return canonicalImageSnapshot{}, err
		}
		expected = membership.ContentSHA256
		owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
		if err != nil {
			return canonicalImageSnapshot{}, err
		}
		if err := s.retainCanonicalUploadForOwner(ctx, owner, threadID, membership); err != nil {
			return canonicalImageSnapshot{}, err
		}
		upload, err := s.resolveLiveUpload(ctx, owner, threadID, turnID, membership.AttachmentID, membership)
		if err != nil {
			return canonicalImageSnapshot{}, err
		}
		if upload == nil || upload.Info == nil || upload.Info.Name != attachment.Name || normalizeMediaType(upload.Info.DetectedMediaType) != attachment.MIMEType || upload.Info.SizeBytes != attachment.SizeBytes || !strings.EqualFold(upload.Info.ContentSHA256, expected) {
			return canonicalImageSnapshot{}, errors.New("canonical upload descriptor changed")
		}
		body, err = readAttachmentSnapshot(ctx, upload.FilePath, attachment.SizeBytes)
	}
	if err != nil {
		return canonicalImageSnapshot{}, err
	}
	if err := ctx.Err(); err != nil {
		return canonicalImageSnapshot{}, err
	}
	digest := sha256.Sum256(body)
	actual := hex.EncodeToString(digest[:])
	if int64(len(body)) != attachment.SizeBytes || actual != expected {
		return canonicalImageSnapshot{}, errors.New("canonical image snapshot size or digest changed")
	}
	_, format, dimensions, err := decodeBoundedImageWithinLimit(body, maxBytes)
	if err != nil {
		return canonicalImageSnapshot{}, err
	}
	if "image/"+format != attachment.MIMEType {
		return canonicalImageSnapshot{}, errors.New("canonical image snapshot format changed")
	}
	return canonicalImageSnapshot{Attachment: attachment, Body: body, SHA256: actual, Width: dimensions.Width, Height: dimensions.Height}, nil
}
