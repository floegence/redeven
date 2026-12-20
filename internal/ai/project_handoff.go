package ai

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type ProjectHandoffRequest struct {
	NativePermissions bool              `json:"native_permissions,omitempty"`
	Previous          int64             `json:"previous_expires_at_ms,omitempty"`
	Action            string            `json:"action"`
	Run               string            `json:"work_id"`
	Digest            string            `json:"digest"`
	EditID            string            `json:"edit_id"`
	Files             map[string]string `json:"files,omitempty"`
}

type ProjectHandoffResult struct {
	Expires int64             `json:"expires_at_ms,omitempty"`
	EditID  string            `json:"edit_id,omitempty"`
	Files   map[string]string `json:"files,omitempty"`
}

const handoffBytes = 256 << 10

func editableProjectFiles(ctx context.Context, root, baseline string) (map[string]string, error) {
	names, err := gitruntime.New().ProjectChangedFiles(ctx, root, baseline)
	if err != nil {
		return nil, err
	}
	files := make(map[string]string)
	remaining := handoffBytes
	for _, name := range names {
		if len(files) == 32 {
			break
		}
		if !utf8.ValidString(name) || !fs.ValidPath(name) || name == "." || strings.ContainsAny(name, "\n\r\\") || slices.ContainsFunc(strings.Split(name, "/"), func(part string) bool { return strings.EqualFold(part, ".git") }) {
			continue
		}
		path := filepath.Join(root, name)
		resolved, err := filepath.EvalSymlinks(path)
		if err != nil || resolved != path {
			continue
		}
		info, err := os.Lstat(path)
		if err != nil || !info.Mode().IsRegular() || info.Size() > int64(remaining) {
			continue
		}
		data, err := os.ReadFile(path)
		if err != nil || len(data) > remaining || !utf8.Valid(data) || strings.ContainsRune(string(data), 0) {
			continue
		}
		files[name] = string(data)
		remaining -= len(data)
	}
	return files, nil
}

func prepareReturnedCopy(ctx context.Context, source, target, scratch, baseline, original string, edits map[string]string) (string, error) {
	if len(edits) == 0 || len(edits) > 32 {
		return "", projects.ErrInvalid
	}
	if err := createDeliveryCopy(ctx, source, target, baseline); err != nil {
		return "", err
	}
	file := filepath.Join(scratch, "handoff.patch")
	if err := os.WriteFile(file, []byte(original), 0600); err != nil {
		return "", err
	}
	if err := gitruntime.New().ApplyProjectCheckPatch(ctx, target, file); err != nil {
		return "", err
	}
	if patch, err := deliveryPatch(ctx, target, baseline); err != nil || patch != original {
		return "", projects.ErrConflict
	}
	files, err := editableProjectFiles(ctx, target, baseline)
	if err != nil {
		return "", err
	}
	remaining := handoffBytes
	for name, text := range edits {
		previous, ok := files[name]
		remaining -= len(text)
		if !ok || remaining < 0 || !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
			return "", projects.ErrInvalid
		}
		if previous != text {
			if err := os.WriteFile(filepath.Join(target, name), []byte(text), 0600); err != nil {
				return "", err
			}
		}
	}
	return deliveryPatch(ctx, target, baseline)
}

func (s *Service) ProjectHandoff(ctx context.Context, meta *session.Meta, project, id string, input ProjectHandoffRequest) (ProjectHandoffResult, error) {
	var result ProjectHandoffResult
	active := func() bool {
		return meta != nil && meta.CanRead && session.AllowsProcessLaunch(meta) && meta.RestoredPersonalOwner == nil && (meta.ChannelID != "local-ui" || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current())
	}
	if !active() || input.Action != "renew" && uuid.Validate(input.EditID) != nil {
		return result, ErrProjectThreadScope
	}
	s.mu.Lock()
	manager, scope := s.workerAgents, s.scope
	s.mu.Unlock()
	if manager == nil || manager.store == nil {
		return result, ErrDeliveryWorker
	}
	store, owner := manager.store, meta.PersonalOwner()
	item, err := store.ProjectWorkItem(ctx, owner, project, id)
	if err != nil || item.Scope == nil || item.LastRun != input.Run || input.Action != "renew" && item.ReturnedDigest != "" || !slices.Contains([]string{"interrupted", "failed", "cancelled"}, item.Status) {
		return result, projects.ErrConflict
	}
	proof, err := store.DeliveryEvidence(ctx, owner, project, id)
	if err != nil || proof.RunID != input.Run {
		return result, projects.ErrConflict
	}
	if input.Action == "renew" {
		if !input.NativePermissions || item.Editing || input.Previous != item.Scope.Expires || input.Previous > time.Now().UnixMilli() || validateDeliverySnapshot(ctx, s.stateDir, item, proof) != nil {
			return result, projects.ErrConflict
		}
		repos, err := eligibleWorkerRepositories(ctx, store, scope, s.stateDir, owner, project)
		position := slices.IndexFunc(repos, func(repo projects.Repository) bool { return repo.ID == item.RepositoryID })
		if err != nil || position < 0 {
			return result, ErrDeliveryRepository
		}
		route, err := store.WorkerRoute(ctx, owner, project, item.RoleID, []string{item.Scope.Worker})
		if err != nil || len(route.Workers) == 0 {
			return result, ErrDeliveryWorker
		}
		cli, _, err := resolveProjectWorker(item.Scope.Worker, repos[position].Path, s.stateDir, route.AntigravityLauncher)
		if err != nil || cli.version != item.Scope.Version || cli.taskMode() != "development" || !active() {
			return result, ErrDeliveryWorker
		}
		if err := checkDeliveryVerifier(ctx, s.stateDir); err != nil {
			return result, err
		}
		result.Expires, err = store.RenewDelivery(ctx, owner, project, id, input.Run, input.Digest, input.Previous)
		return result, err
	}
	if input.Digest != proof.Digest || proof.Patch == "" || proof.EditID != "" && proof.EditID != input.EditID {
		return result, projects.ErrConflict
	}
	if input.Action == "discard" && active() {
		return result, store.EndHandoff(ctx, owner, project, id, input.Run, input.EditID, "", "")
	}
	valid := func() bool {
		repos, err := eligibleWorkerRepositories(ctx, store, scope, s.stateDir, owner, project)
		return err == nil && slices.ContainsFunc(repos, func(repo projects.Repository) bool { return repo.ID == item.RepositoryID }) && active()
	}
	if !valid() || validateDeliverySnapshot(ctx, s.stateDir, item, proof) != nil {
		return result, projects.ErrConflict
	}
	source, err := deliveryWorkspace(s.stateDir, item.CopyID())
	if err != nil {
		return result, err
	}
	switch input.Action {
	case "edit":
		files, err := editableProjectFiles(ctx, source, item.Scope.Baseline)
		if err != nil || !valid() {
			return result, projects.ErrConflict
		}
		if len(files) == 0 {
			return result, projects.ErrInvalid
		}
		if proof.EditID == "" {
			if err := store.BeginHandoff(ctx, owner, project, id, input.Run, proof.Digest, input.EditID); err != nil {
				return result, err
			}
		}
		return ProjectHandoffResult{EditID: input.EditID, Files: files}, nil
	case "return":
		if !item.Editing || proof.EditID != input.EditID {
			return result, projects.ErrConflict
		}
		scratch, err := workerPrivateDir(s.stateDir, "handoff-")
		if err != nil {
			return result, err
		}
		defer os.RemoveAll(scratch)
		generation := uuid.NewString()
		target, err := deliveryWorkspace(s.stateDir, generation)
		if err != nil {
			return result, err
		}
		staging := filepath.Join(scratch, "copy")
		patch, err := prepareReturnedCopy(ctx, source, staging, scratch, item.Scope.Baseline, proof.Patch, input.Files)
		if err != nil || patch == proof.Patch || len(patch) > 1<<20 || !valid() || validateDeliverySnapshot(ctx, s.stateDir, item, proof) != nil {
			return result, projects.ErrConflict
		}
		if err = os.Rename(staging, target); err != nil {
			return result, err
		}
		if !active() {
			os.RemoveAll(target)
			return result, ErrProjectThreadScope
		}
		err = store.EndHandoff(ctx, owner, project, id, input.Run, input.EditID, generation, patch)
		if err == projects.ErrConflict {
			os.RemoveAll(target)
		}
		return result, err
	default:
		return result, projects.ErrInvalid
	}
}
