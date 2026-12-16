package projects

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"hash"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

const MaterialChunkBytes = 2 << 20
const maxPendingUploads = 8
const uploadIdleTime = 15 * time.Minute

var ErrUploadBusy = errors.New("too many pending material uploads")

type UploadManifest struct {
	Name     string `json:"name"`
	Revision int64  `json:"revision"`
	Size     int64  `json:"size"`
	Digest   string `json:"sha256"`
}

type uploadKey struct {
	owner   session.PersonalDataOwner
	project string
	request string
}

type materialUpload struct {
	mu       sync.Mutex
	file     *os.File
	digest   hash.Hash
	offset   int64
	expiry   *time.Timer
	deadline time.Time
}

func (store *Store) beginUpload(key uploadKey) (*materialUpload, error) {
	store.uploadMu.Lock()
	defer store.uploadMu.Unlock()
	if store.closing {
		return nil, os.ErrClosed
	}
	if current, exists := store.uploads.Load(key); exists {
		return current.(*materialUpload), nil
	}
	count := 0
	store.uploads.Range(func(other, _ any) bool {
		if other.(uploadKey).owner == key.owner {
			count++
		}
		return count < maxPendingUploads
	})
	if count >= maxPendingUploads {
		return nil, ErrUploadBusy
	}
	upload := &materialUpload{digest: sha256.New()}
	store.uploads.Store(key, upload)
	return upload, nil
}

func (store *Store) discardUpload(key uploadKey, upload *materialUpload) {
	upload.mu.Lock()
	defer upload.mu.Unlock()
	store.removeUpload(key, upload)
}

func (store *Store) removeUpload(key uploadKey, upload *materialUpload) {
	if !store.uploads.CompareAndDelete(key, upload) {
		return
	}
	if upload.expiry != nil {
		upload.expiry.Stop()
	}
	if upload.file != nil {
		upload.file.Close()
		os.Remove(upload.file.Name())
	}
}

func (store *Store) CancelUpload(owner session.PersonalDataOwner, project, request string) {
	key := uploadKey{owner, project, request}
	if value, exists := store.uploads.Load(key); exists {
		store.discardUpload(key, value.(*materialUpload))
	}
}

func (store *Store) WriteUpload(ctx context.Context, owner session.PersonalDataOwner, project, request string, offset int64, data []byte) (int64, error) {
	if uuid.Validate(request) != nil || offset < 0 || len(data) > MaterialChunkBytes || offset > 0 && len(data) == 0 {
		return 0, ErrInvalid
	}
	if err := store.ProjectExists(ctx, owner, project, false); err != nil {
		return 0, err
	}
	key := uploadKey{owner, project, request}
	value, exists := store.uploads.Load(key)
	if !exists {
		if offset != 0 {
			return 0, ErrMissing
		}
		var err error
		value, err = store.beginUpload(key)
		if err != nil {
			return 0, err
		}
	}
	upload := value.(*materialUpload)
	upload.mu.Lock()
	defer upload.mu.Unlock()
	if current, _ := store.uploads.Load(key); current != upload || upload.offset != offset {
		return 0, ErrConflict
	}
	if upload.file == nil {
		dir := filepath.Join(store.blobs, project)
		if err := os.MkdirAll(dir, 0700); err != nil {
			store.removeUpload(key, upload)
			return 0, err
		}
		file, err := os.CreateTemp(dir, ".upload-*")
		if err != nil {
			store.removeUpload(key, upload)
			return 0, err
		}
		upload.file = file
	}
	if _, err := upload.file.Write(data); err != nil {
		store.removeUpload(key, upload)
		return 0, err
	}
	upload.digest.Write(data)
	upload.offset += int64(len(data))
	upload.deadline = time.Now().Add(uploadIdleTime)
	if upload.expiry == nil {
		upload.expiry = time.AfterFunc(uploadIdleTime, func() {
			upload.mu.Lock()
			defer upload.mu.Unlock()
			if current, _ := store.uploads.Load(key); current != upload {
				return
			}
			if remaining := time.Until(upload.deadline); remaining > 0 {
				upload.expiry.Reset(remaining)
				return
			}
			store.removeUpload(key, upload)
		})
	}
	return upload.offset, nil
}

func (store *Store) FinishUpload(ctx context.Context, owner session.PersonalDataOwner, project, request string, manifest UploadManifest, authorized func() bool) error {
	if !validOwner(owner) || uuid.Validate(project) != nil || uuid.Validate(request) != nil || manifest.Size < 0 || strings.TrimSpace(manifest.Name) == "" || len(manifest.Digest) != sha256.Size*2 {
		return ErrInvalid
	}
	if authorized == nil || !authorized() {
		return os.ErrPermission
	}
	key := uploadKey{owner, project, request}
	value, exists := store.uploads.Load(key)
	var upload *materialUpload
	if exists {
		upload = value.(*materialUpload)
		upload.mu.Lock()
		defer upload.mu.Unlock()
		defer store.removeUpload(key, upload)
		if current, _ := store.uploads.Load(key); current == upload {
			if upload.file == nil || upload.offset != manifest.Size || hex.EncodeToString(upload.digest.Sum(nil)) != manifest.Digest {
				return ErrInvalid
			}
			if err := upload.file.Sync(); err != nil {
				return err
			}
			if err := upload.file.Close(); err != nil {
				return err
			}
		} else {
			upload = nil
		}
	}
	change := Change{RequestID: request, Revision: manifest.Revision, Name: manifest.Name, uploadSize: manifest.Size}
	_, err := store.apply(ctx, owner, project, "upload", manifest.Digest, change, func() error {
		if upload == nil {
			return ErrMissing
		}
		if !authorized() {
			return os.ErrPermission
		}
		return os.Rename(upload.file.Name(), filepath.Join(store.blobs, project, manifest.Digest))
	})
	return err
}
