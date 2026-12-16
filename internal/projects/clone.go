package projects

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type CloneRequest struct {
	RequestID string `json:"request_id"`
	Revision  int64  `json:"revision"`
	Name      string `json:"name"`
	RemoteID  string `json:"remote_id,omitempty"`
	RemoteURL string `json:"remote_url"`
	Parent    string `json:"parent"`
	Folder    string `json:"folder"`
}

type CheckoutFilesystem interface {
	CheckoutTarget(parent, folder string) (string, error)
	CloneCheckout(ctx context.Context, remote, target string, register func(publish func() error) error) error
}

var ErrCheckoutOverlap = errors.New("checkout overlaps another project directory")

func (store *Store) CloneRepository(ctx context.Context, owner session.PersonalDataOwner, projectID string, input CloneRequest, files CheckoutFilesystem, stateDir string, authorized func() bool) (Repository, error) {
	var result Repository
	input.Name = strings.TrimSpace(input.Name)
	if !validOwner(owner) || uuid.Validate(projectID) != nil || uuid.Validate(input.RequestID) != nil || input.Revision < 1 || input.Name == "" || utf8.RuneCountInString(input.Name) > 160 || strings.IndexFunc(input.Name, unicode.IsControl) >= 0 || input.RemoteID != "" && uuid.Validate(input.RemoteID) != nil || !validSourceURL(input.RemoteURL, true) || !strings.HasPrefix(input.RemoteURL, "https://") || strings.Contains(input.RemoteURL, "#") {
		return result, ErrInvalid
	}
	if authorized == nil || !authorized() {
		return result, os.ErrPermission
	}
	ws, err := store.Workspace(ctx, owner, projectID)
	if err != nil {
		return result, err
	}
	if ws.Project.Archived {
		return result, ErrArchived
	}
	target, err := files.CheckoutTarget(input.Parent, input.Folder)
	if err != nil {
		return result, err
	}
	change := Change{RequestID: input.RequestID, Revision: input.Revision, Name: input.Name, RemoteURL: input.RemoteURL, Path: target}
	digest, err := changeDigest(projectID, "clone", input.RemoteID, change)
	if err != nil {
		return result, err
	}
	lookup := func() (Repository, error) {
		var repo Repository
		err := store.db.QueryRowContext(ctx, `SELECT id,name,path FROM project_repositories WHERE project_id=? AND path=?`, projectID, target).Scan(&repo.ID, &repo.Name, &repo.Path)
		return repo, err
	}
	var previous []byte
	err = store.db.QueryRowContext(ctx, `SELECT digest FROM project_receipts WHERE `+owned+` AND request=?`, owner.Namespace, owner.Environment, owner.User, input.RequestID).Scan(&previous)
	if err == nil {
		if !slices.Equal(previous, digest[:]) {
			return result, ErrConflict
		}
		return lookup()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return result, err
	}
	if ws.Project.Revision != input.Revision || input.RemoteID != "" && !slices.ContainsFunc(ws.Remotes, func(remote RemoteRepository) bool {
		return remote.ID == input.RemoteID && remote.URL == input.RemoteURL
	}) {
		return result, ErrConflict
	}
	overlaps := func(path string) bool {
		inside := func(root, path string) bool {
			rel, err := filepath.Rel(root, path)
			return err == nil && filepath.IsLocal(rel)
		}
		return inside(target, path) || inside(path, target)
	}
	if stateDir != "" {
		state, err := filepath.EvalSymlinks(stateDir)
		if err != nil || overlaps(state) {
			return result, os.ErrPermission
		}
	}
	if slices.ContainsFunc(ws.Repositories, func(repo Repository) bool { return overlaps(repo.Path) }) {
		return result, ErrCheckoutOverlap
	}
	if _, busy := store.cloning.LoadOrStore(target, true); busy {
		return result, ErrConflict
	}
	defer store.cloning.Delete(target)
	if !authorized() {
		return result, os.ErrPermission
	}
	err = files.CloneCheckout(ctx, input.RemoteURL, target, func(publish func() error) error {
		_, err := store.apply(ctx, owner, projectID, "clone", input.RemoteID, change, func() error {
			if !authorized() {
				return os.ErrPermission
			}
			return publish()
		})
		return err
	})
	if err != nil {
		return result, err
	}
	return lookup()
}
