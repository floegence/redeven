package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"strings"
	"sync/atomic"

	flprovider "github.com/floegence/floret/v7/provider"
	"github.com/segmentio/asm/base64"
)

const flowerModelRequestMaxBytes int64 = 32 << 20
const flowerModelImagePolicy = "image-jpeg85-2560-v1"
const flowerModelImageMaxDimension = 2560

// Ephemeral transport facts, not authorization or a durable image record.
type modelImageRepresentation struct {
	Policy       string `json:"policy"`
	SHA256       string `json:"sha256"`
	SourceSHA256 string `json:"source_sha256"`
	SourceWidth  int    `json:"source_width"`
	SourceHeight int    `json:"source_height"`
	Width        int    `json:"width"`
	Height       int    `json:"height"`
	Orientation  int    `json:"orientation"`
}

func modelImageBytes(part ContentPart) ([]byte, error) {
	prefix := "data:" + normalizeMediaType(part.MimeType) + ";base64,"
	if !strings.HasPrefix(part.FileURI, prefix) {
		return nil, errors.New("model image requires authorized inline bytes")
	}
	encoded := strings.TrimPrefix(part.FileURI, prefix)
	if len(encoded) > base64.StdEncoding.EncodedLen(maxComputerFrameBytes) {
		return nil, &flprovider.MediaLimitError{Kind: "bytes", Actual: int64(base64.StdEncoding.DecodedLen(len(encoded))), Limit: maxComputerFrameBytes}
	}
	body, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, errors.New("invalid model image encoding")
	}
	return body, nil
}
func isModelImagePart(part ContentPart) bool {
	kind := strings.ToLower(strings.TrimSpace(part.Type))
	return kind == "image" || (kind == "file" && strings.HasPrefix(normalizeMediaType(part.MimeType), "image/"))
}

type modelImagePreparationError struct{ cause error }

func (e *modelImagePreparationError) Error() string {
	return "image preparation failed: " + e.cause.Error()
}
func (e *modelImagePreparationError) Unwrap() error { return e.cause }
func (e *modelImagePreparationError) ProviderRetryAdvice() flprovider.RetryAdvice {
	return flprovider.RetryAdvice{Category: flprovider.RetryPermanent}
}

type preparedImageMemo struct {
	source     [sha256.Size]byte
	sourceMIME string
	uri        string
	mime       string
	info       modelImageRepresentation
	notice     string
}

type modelImageMemo struct {
	last atomic.Pointer[preparedImageMemo]
}

func prepareModelImage(ctx context.Context, part ContentPart) (ContentPart, string, error) {
	return (*modelImageMemo)(nil).prepare(ctx, part)
}

func (memo *modelImageMemo) prepare(ctx context.Context, part ContentPart) (out ContentPart, notice string, resultErr error) {
	defer func() {
		if resultErr != nil && !errors.Is(resultErr, context.Canceled) && !errors.Is(resultErr, context.DeadlineExceeded) {
			resultErr = &modelImagePreparationError{cause: resultErr}
		}
	}()
	if err := ctx.Err(); err != nil {
		return ContentPart{}, "", err
	}
	if !isModelImagePart(part) {
		return part, "", nil
	}
	part.Type = "image"
	part.MimeType = normalizeMediaType(part.MimeType)
	body, err := modelImageBytes(part)
	if err != nil {
		return ContentPart{}, "", err
	}
	if part.ModelImage != nil {
		info := part.ModelImage
		sourceHash, hashErr := hex.DecodeString(info.SourceSHA256)
		cfg, format, err := image.DecodeConfig(bytes.NewReader(body))
		if err != nil || hashErr != nil || len(sourceHash) != sha256.Size || info.Policy != flowerModelImagePolicy || info.SHA256 != fmt.Sprintf("%x", sha256.Sum256(body)) || "image/"+format != normalizeMediaType(part.MimeType) || cfg.Width != info.Width || cfg.Height != info.Height || max(cfg.Width, cfg.Height) > flowerModelImageMaxDimension || info.SourceWidth < 1 || info.SourceHeight < 1 || info.Orientation < 1 || info.Orientation > 8 {
			return ContentPart{}, "", errors.New("invalid prepared model image")
		}
		return part, "", nil
	}
	sourceMIME := part.MimeType
	var digest [sha256.Size]byte
	if memo != nil {
		digest = sha256.Sum256(body)
		if cached := memo.last.Load(); cached != nil && cached.source == digest && cached.sourceMIME == sourceMIME {
			if err := ctx.Err(); err != nil {
				return ContentPart{}, "", err
			}
			info := cached.info
			part.FileURI, part.MimeType, part.ModelImage = cached.uri, cached.mime, &info
			return part, cached.notice, nil
		}
	}
	prepared, err := flprovider.PrepareModelImage(ctx, body, flprovider.ModelImageOptions{JPEGQuality: 85, MaxDimension: flowerModelImageMaxDimension, MaxSourceBytes: maxComputerFrameBytes, MaxPixels: 32 << 20})
	if err != nil {
		return ContentPart{}, "", err
	}
	if "image/"+detectedImageFormat(body) != normalizeMediaType(part.MimeType) {
		return ContentPart{}, "", errors.New("image content differs from its declared format")
	}
	part.MimeType = prepared.MIMEType
	part.FileURI = "data:" + prepared.MIMEType + ";base64," + base64.StdEncoding.EncodeToString(prepared.Bytes)
	part.ModelImage = &modelImageRepresentation{Policy: flowerModelImagePolicy, SHA256: prepared.SHA256, SourceSHA256: prepared.SourceSHA256, SourceWidth: prepared.SourceWidth, SourceHeight: prepared.SourceHeight, Width: prepared.Width, Height: prepared.Height, Orientation: prepared.Orientation}
	notice = fmt.Sprintf("Model image: %dx%d; original: %dx%d; original_bytes=%d model_bytes=%d. Original-backed crops use original coordinates. Computer image handles use model_pixels; image_pixels and native/CSS coordinates retain their original units. For fine text, image_read can crop a current file_path or a saved media:v1 locator.", prepared.Width, prepared.Height, prepared.SourceWidth, prepared.SourceHeight, prepared.SourceBytes, len(prepared.Bytes))
	if memo != nil && len(prepared.Bytes) <= maxComputerFrameBytes {
		memo.last.Store(&preparedImageMemo{source: digest, sourceMIME: sourceMIME, uri: part.FileURI, mime: part.MimeType, info: *part.ModelImage, notice: notice})
	}
	return part, notice, nil
}
func detectedImageFormat(body []byte) string {
	_, format, _ := image.DecodeConfig(bytes.NewReader(body))
	return format
}

// Every adapter shares this boundary, including direct calls and Desktop RPC.
// Prepared inputs are validated without a second lossy encoding.
func prepareModelGatewayImages(ctx context.Context, req ModelGatewayRequest) (ModelGatewayRequest, error) {
	var err error
	req.Messages, err = prepareMessageImages(ctx, req.Messages, req.ownedMessages)
	if err == nil && req.Compaction && req.PreviousState != nil {
		req.CompactionConsumed, err = prepareMessageImages(ctx, req.CompactionConsumed, req.ownedMessages)
		if err == nil {
			req.CompactionFragmented, err = prepareMessageImages(ctx, req.CompactionFragmented, req.ownedMessages)
		}
	}
	return req, err
}

func prepareMessageImages(ctx context.Context, source []Message, owned bool) ([]Message, error) {
	// Caller-owned input must remain detached through dispatch and retry.
	messages := source
	if !owned {
		messages = append([]Message(nil), source...)
	}
	for i, msg := range messages {
		parts := msg.Content
		if !owned {
			parts = append([]ContentPart(nil), msg.Content...)
		}
		for j, part := range msg.Content {
			if !isModelImagePart(part) {
				continue
			}
			prepared, _, err := prepareModelImage(ctx, part)
			if err != nil {
				return nil, fmt.Errorf("prepare model image %d/%d: %w", i, j, err)
			}
			parts[j] = prepared
		}
		messages[i].Content = parts
	}
	return messages, nil
}
