package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
)

const maxComputerFrameBytes = 16 << 20

// toolMediaStore stores immutable host-owned image bytes. Floret owns every
// canonical descriptor and membership; this store never reconstructs history.
type toolMediaStore struct {
	directory string
	writes    *toolMediaGate
	checked   *atomic.Pointer[checkedImageSnapshot]
}

func newToolMediaStore(directory string) toolMediaStore {
	return toolMediaStore{directory: directory, writes: newToolMediaGate(), checked: new(atomic.Pointer[checkedImageSnapshot])}
}

func (s toolMediaStore) path(ref string) (string, error) {
	if !filepath.IsAbs(s.directory) {
		return "", errors.New("invalid tool media reference")
	}
	if imageSnapshotResourcePattern.MatchString(ref) {
		parts := strings.Split(strings.TrimPrefix(ref, "image://"), "/")
		return filepath.Join(s.directory, "images", parts[0]+"."+parts[1]), nil
	}
	if !computerFrameResourcePattern.MatchString(ref) {
		return "", errors.New("invalid tool media reference")
	}
	parts := strings.Split(strings.TrimPrefix(ref, "computer://"), "/")
	return filepath.Join(s.directory, parts[0], parts[1]+".png"), nil
}

func checkedComputerPreview(call TargetToolCall, a TargetToolAttachment, body []byte) (image.Config, error) {
	if a.MIMEType != "image/jpeg" {
		return checkedComputerFrame(a, body)
	}
	if !call.liveFrame || call.userInput || !strings.HasPrefix(call.TargetID, "macos-window-") || call.previewWidth < 1 || call.previewHeight < 1 || len(body) > 10<<20 || int64(len(body)) != a.SizeBytes || !computerFrameResourcePattern.MatchString(a.ResourceRef) {
		return image.Config{}, errors.New("invalid native preview")
	}
	hash := sha256.Sum256(body)
	if a.SHA256 != hex.EncodeToString(hash[:]) || a.ResourceRef != "computer://"+call.TargetID+"/"+a.SHA256 {
		return image.Config{}, errors.New("native preview changed")
	}
	c, err := jpeg.DecodeConfig(bytes.NewReader(body))
	if err != nil || c.Width < 1 || c.Height < 1 || c.Width > call.previewWidth || c.Height > call.previewHeight || c.Width*c.Height > 4096*4096 {
		return image.Config{}, errors.New("invalid native preview dimensions")
	}
	return c, nil
}

func validateComputerResultFrame(call TargetToolCall, a TargetToolAttachment, body []byte) error {
	if !call.liveFrame {
		return validateComputerFrame(a, body)
	}
	_, err := checkedComputerPreview(call, a, body)
	return err
}

func validateComputerFrame(attachment TargetToolAttachment, body []byte) error {
	_, err := checkedComputerFrame(attachment, body)
	return err
}

func checkedComputerFrame(attachment TargetToolAttachment, body []byte) (image.Config, error) {
	if !computerFrameResourcePattern.MatchString(attachment.ResourceRef) || attachment.MIMEType != "image/png" || len(body) == 0 || len(body) > maxComputerFrameBytes || attachment.SizeBytes != int64(len(body)) {
		return image.Config{}, errors.New("invalid computer frame descriptor")
	}
	sum := sha256.Sum256(body)
	hash := hex.EncodeToString(sum[:])
	if hash != attachment.SHA256 || !strings.HasSuffix(attachment.ResourceRef, "/"+hash) {
		return image.Config{}, errors.New("computer frame content changed")
	}
	return checkedComputerPixels(body)
}

func checkedComputerPixels(body []byte) (image.Config, error) {
	if len(body) == 0 || len(body) > maxComputerFrameBytes {
		return image.Config{}, errors.New("invalid computer frame size")
	}
	config, err := png.DecodeConfig(bytes.NewReader(body))
	if err != nil || config.Width < 1 || config.Height < 1 || config.Width > 16384 || config.Height > 16384 || int64(config.Width)*int64(config.Height) > 32<<20 {
		return image.Config{}, errors.New("invalid computer frame dimensions")
	}
	// Decode the complete bounded image, not just its signature or header.
	if _, err := png.Decode(bytes.NewReader(body)); err != nil {
		return image.Config{}, errors.New("invalid computer frame image")
	}
	return config, nil
}

func (s toolMediaStore) put(ctx context.Context, attachment TargetToolAttachment, body []byte) error {
	if s.writes == nil {
		return errors.New("tool media store is unavailable")
	}
	release, err := s.writes.write(ctx)
	if err != nil {
		return err
	}
	defer release()
	if err := ctx.Err(); err != nil {
		return err
	}
	destination, err := s.path(attachment.ResourceRef)
	if err != nil {
		return err
	}
	if _, err := s.validateToolMedia(attachment, body); err != nil {
		return err
	}
	if _, err := os.Stat(destination); err == nil {
		_, err = s.read(ctx, attachment.ResourceRef)
		return err
	} else if !os.IsNotExist(err) {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(destination), 0700); err != nil {
		return err
	}
	temp, err := os.CreateTemp(filepath.Dir(destination), ".snapshot-")
	if err != nil {
		return err
	}
	defer os.Remove(temp.Name())
	if _, err := temp.Write(body); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Sync(); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	return os.Rename(temp.Name(), destination)
}

func (s toolMediaStore) read(ctx context.Context, ref string) ([]byte, error) {
	body, _, err := s.readChecked(ctx, ref)
	return body, err
}

func (s toolMediaStore) readChecked(ctx context.Context, ref string) ([]byte, *checkedImageSnapshot, error) {
	if err := ctx.Err(); err != nil {
		return nil, nil, err
	}
	path, err := s.path(ref)
	if err != nil {
		return nil, nil, err
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, nil, err
	}
	defer file.Close()
	body, err := io.ReadAll(io.LimitReader(file, maxComputerFrameBytes+1))
	if err != nil {
		return nil, nil, err
	}
	attachment := toolMediaDescriptor(ref)
	attachment.SizeBytes = int64(len(body))
	checked, err := s.validateToolMedia(attachment, body)
	if err != nil {
		return nil, nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, nil, err
	}
	return body, checked, nil
}
