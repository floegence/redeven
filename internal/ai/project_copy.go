package ai

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/google/uuid"
)

type ProjectPatchRequest struct {
	Run        string `json:"work_id"`
	Digest     string `json:"digest"`
	Baseline   string `json:"baseline"`
	Repository string `json:"repository_id"`
	Path       string `json:"path"`
}

func (s *Service) ApplyProjectPatch(ctx context.Context, meta *session.Meta, project, id string, input ProjectPatchRequest) (string, error) {
	authorized := func() bool {
		return meta != nil && meta.CanRead && session.AllowsProcessLaunch(meta) && meta.RestoredPersonalOwner == nil && (meta.ChannelID != "local-ui" || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current())
	}
	if !authorized() {
		return "", ErrProjectThreadScope
	}
	s.mu.Lock()
	manager, scope := s.workerAgents, s.scope
	s.mu.Unlock()
	if manager == nil || manager.store == nil {
		return "", ErrDeliveryWorker
	}
	store, owner := manager.store, meta.PersonalOwner()
	item, err := store.ProjectWorkItem(ctx, owner, project, id)
	if err != nil || item.Status != "verified" || item.Scope == nil || item.LastRun != input.Run || item.RepositoryID != input.Repository || item.Scope.Baseline != input.Baseline {
		return "", projects.ErrConflict
	}
	proof, err := store.DeliveryEvidence(ctx, owner, project, id)
	if err != nil || proof.ExitCode != 0 || proof.RunID != input.Run || proof.Digest != input.Digest || fmt.Sprintf("%x", sha256.Sum256([]byte(proof.Patch))) != input.Digest {
		return "", projects.ErrConflict
	}
	if proof.Application != "" {
		return proof.Application, nil
	}
	validRepo := func() bool {
		repos, err := eligibleWorkerRepositories(ctx, store, scope, s.stateDir, owner, project)
		return err == nil && slices.ContainsFunc(repos, func(repo projects.Repository) bool { return repo.ID == input.Repository && repo.Path == input.Path })
	}
	if !validRepo() || validateWorkerRepositoryTree(ctx, input.Path) != nil || validateDeliverySnapshot(ctx, s.stateDir, item, proof) != nil {
		return "", projects.ErrConflict
	}
	identity, err := workerDirectoryIdentity(input.Path)
	if err != nil {
		return "", projects.ErrConflict
	}
	dir, err := workerPrivateDir(s.stateDir, "apply-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(dir)
	file := filepath.Join(dir, "review.patch")
	if err = os.WriteFile(file, []byte(proof.Patch), 0600); err != nil {
		return "", err
	}
	claimed := false
	err = gitruntime.New().ApplyReviewedPatch(ctx, input.Path, input.Baseline, file, func() error {
		current, err := workerDirectoryIdentity(input.Path)
		if err != nil || current != identity || !validRepo() || !authorized() {
			return projects.ErrConflict
		}
		err = store.ClaimPatch(ctx, owner, project, id, input.Run, input.Digest, input.Baseline, input.Repository, input.Path)
		claimed = err == nil
		return err
	})
	if !claimed {
		return "", projects.ErrConflict
	}
	if err != nil || store.PatchApplied(context.WithoutCancel(ctx), input.Run) != nil {
		return "unknown", nil
	}
	return "applied", nil
}

func createDeliveryCopy(ctx context.Context, source, target, base string) error {
	if err := gitruntime.New().CopyProjectBaseline(ctx, source, target, base); err != nil {
		return err
	}
	return validateWorkerRepositoryTree(ctx, target)
}

func deliveryPatch(ctx context.Context, root, base string) (string, error) {
	if err := validateWorkerRepositoryTree(ctx, root); err != nil {
		return "", err
	}
	return gitruntime.New().ProjectCopyPatch(ctx, root, base)
}

func deliveryWorkspace(stateDir, item string) (string, error) {
	if uuid.Validate(item) != nil || !filepath.IsAbs(stateDir) {
		return "", projects.ErrInvalid
	}
	state, err := filepath.EvalSymlinks(stateDir)
	if err != nil {
		return "", err
	}
	return filepath.Join(storagecontract.LocationPath(state, "projects"), "workspaces", item), nil
}

func validateDeliverySnapshot(ctx context.Context, stateDir string, item projects.WorkItem, evidence projects.DeliveryEvidence) error {
	if item.Scope == nil || evidence.RunID == "" || item.LastRun != evidence.RunID {
		return projects.ErrConflict
	}
	root, err := deliveryWorkspace(stateDir, item.CopyID())
	if err != nil {
		return err
	}
	if _, err := workerDirectoryIdentity(root); err != nil {
		return err
	}
	expected := evidence.Patch
	if item.ReturnedDigest != evidence.ReturnedDigest {
		return projects.ErrConflict
	}
	if item.ReturnedDigest != "" {
		expected = evidence.ReturnedPatch
		if fmt.Sprintf("%x", sha256.Sum256([]byte(expected))) != item.ReturnedDigest {
			return projects.ErrConflict
		}
	}
	patch, err := deliveryPatch(ctx, root, item.Scope.Baseline)
	if err != nil || patch != expected {
		return errors.New("the work copy no longer matches the recorded patch; do not reuse the previous check")
	}
	return nil
}

func (manager *workerAgentManager) checkRelatedWork(ctx context.Context, stateDir string, owner session.PersonalDataOwner, project string, root projects.WorkItem) error {
	if root.Children == 0 && len(root.Dependencies) == 0 {
		return nil
	}
	store := manager.store
	items, err := store.WorkItems(ctx, owner, project)
	if err != nil {
		return err
	}
	byID := make(map[string]projects.WorkItem, len(items))
	children := make(map[string][]projects.WorkDependency)
	for _, item := range items {
		byID[item.ID] = item
		if item.Parent != "" {
			children[item.Parent] = append(children[item.Parent], projects.WorkDependency{Item: item.ID, Run: item.LastRun})
		}
	}
	pending := []projects.WorkItem{root}
	seen := map[string]bool{}
	for len(pending) > 0 {
		current := pending[0]
		pending = pending[1:]
		if len(children[current.ID]) != current.Children {
			return projects.ErrConflict
		}
		for _, ref := range slices.Concat(current.Dependencies, children[current.ID]) {
			item, ok := byID[ref.Item]
			if !ok || item.Status != "verified" || item.LastRun != ref.Run || item.Evidence == "" {
				return errors.New("related work is not verified at the expected attempt; inspect the group before acceptance")
			}
			if seen[item.ID] {
				continue
			}
			seen[item.ID] = true
			if item.Scope != nil {
				proof, err := store.DeliveryEvidence(ctx, owner, project, item.ID)
				if err != nil || proof.ExitCode != 0 || validateDeliverySnapshot(ctx, stateDir, item, proof) != nil {
					return errors.New("related work no longer matches its verified evidence")
				}
			}
			pending = append(pending, item)
		}
	}
	return nil
}

func (r *run) checkDeliveryAcceptance(ctx context.Context, owner session.PersonalDataOwner, project string, item projects.WorkItem, workID string) error {
	if workID == "" && item.Children == 0 {
		return errors.New("acceptance requires the latest reviewed Worker report or verified child items; a role response is not a deliverable")
	}
	if err := r.host.workerAgents.checkRelatedWork(ctx, r.stateDir, owner, project, item); err != nil {
		return err
	}
	if item.Scope == nil {
		return nil
	}
	if item.LastRun != workID || item.Status != "review" {
		return projects.ErrConflict
	}
	evidence, err := r.host.workerAgents.store.DeliveryEvidence(ctx, owner, project, item.ID)
	if err != nil || evidence.ExitCode != 0 {
		return projects.ErrConflict
	}
	return validateDeliverySnapshot(ctx, r.stateDir, item, evidence)
}

func (request *workerAgentStartRequest) useDeliveryCopy(ctx context.Context) error {
	copyID := request.WorkItemID
	if request.Generation != "" {
		copyID = request.Generation
	}
	root, err := deliveryWorkspace(request.StateDir, copyID)
	if err != nil {
		return err
	}
	if request.Predecessor == "" {
		parent := filepath.Dir(root)
		if err := os.MkdirAll(parent, 0700); err != nil {
			return err
		}
		if _, err := workerDirectoryIdentity(parent); err != nil {
			return err
		}
		if err := createDeliveryCopy(ctx, request.WorkingDir, root, request.Scope.Baseline); err != nil {
			return err
		}
	}
	request.WorkingDir = root
	return nil
}

var errNoDeliveryCheck = errors.New("no independent verification command provided")

func captureDeliveryEvidence(ctx context.Context, request workerAgentStartRequest, scratch, command string, capture *workerAgentOutputCapture) (projects.DeliveryEvidence, error) {
	evidence := projects.DeliveryEvidence{RunID: capture.workID, ExitCode: -1, Command: command}
	base := request.Scope.Baseline
	patch, err := deliveryPatch(ctx, request.WorkingDir, base)
	if err != nil {
		return evidence, err
	}
	evidence.Patch = patch
	if strings.TrimSpace(command) == "" {
		return evidence, errNoDeliveryCheck
	}
	if patch == "" {
		return evidence, errors.New("no tracked changes to verify")
	}
	checkRoot := filepath.Join(scratch, "verification")
	if err := createDeliveryCopy(ctx, request.WorkingDir, checkRoot, base); err != nil {
		return evidence, err
	}
	patchFile := filepath.Join(scratch, "changes.patch")
	if err := os.WriteFile(patchFile, []byte(patch), 0600); err != nil {
		return evidence, err
	}
	if err := gitruntime.New().ApplyProjectCheckPatch(ctx, checkRoot, patchFile); err != nil {
		return evidence, err
	}
	identity, err := workerDirectoryIdentity(checkRoot)
	if err != nil {
		return evidence, err
	}
	temp, err := os.MkdirTemp(scratch, "check-")
	if err != nil {
		return evidence, err
	}
	if request.AuthorizeDevelopment != nil && request.AuthorizeDevelopment(ctx) != nil {
		return evidence, errors.New("development authorization changed before independent verification")
	}
	step := workerStepEvent{verifier: true, key: "verification", tool: "verification", state: "running", detail: command}
	capture.activity.observe(step)
	observed, err := runOfflineCheck(ctx, checkRoot, temp, identity, command)
	if err != nil {
		step.state = "failed"
		capture.activity.observe(step)
		return evidence, err
	}
	step.state = "completed"
	step.output = observed.Output
	step.exit = &observed.Code
	capture.activity.observe(step)
	evidence.ExitCode, evidence.Output = observed.Code, observed.Output
	if _, err := fmt.Fprintf(capture, "\nIndependent check on a clean copy of the proposed patch: %s\nExit code: %d\n%s\n", command, observed.Code, observed.Output); err != nil {
		return evidence, err
	}
	if observed.Code != 0 {
		return evidence, errors.New("independent verification failed")
	}
	if after, err := deliveryPatch(ctx, checkRoot, base); err != nil || after != patch {
		evidence.ExitCode = -1
		return evidence, errors.New("verification changed the proposed patch")
	}
	if ctx.Err() != nil || request.AuthorizeDevelopment != nil && request.AuthorizeDevelopment(ctx) != nil {
		evidence.ExitCode = -1
		return evidence, errors.New("development authorization ended during independent verification")
	}
	return evidence, nil
}

func (manager *workerAgentManager) finishDelivery(ctx context.Context, request workerAgentStartRequest, capture *workerAgentOutputCapture, status string) error {
	dir, err := workerPrivateDir(request.StateDir, "verify-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	if status == "unknown" {
		return errors.New("worker state unconfirmed")
	}
	command := ""
	if status == "completed" {
		command = request.VerificationCommand
	} else {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
	}
	evidence, err := captureDeliveryEvidence(ctx, request, dir, command, capture)
	if errors.Is(err, exec.ErrWaitDelay) {
		return err
	}
	recordCtx, stop := context.WithTimeout(context.Background(), 15*time.Second)
	defer stop()
	if ctx.Err() != nil && status == "completed" {
		if evidence.Patch == "" {
			evidence, err = captureDeliveryEvidence(recordCtx, request, dir, "", capture)
		}
		err = errors.Join(ctx.Err(), err)
	}
	if err != nil && evidence.Patch == "" && !errors.Is(err, errNoDeliveryCheck) {
		return err
	}
	if err != nil && evidence.ExitCode == 0 {
		evidence.ExitCode = -1
	}
	if saveErr := manager.store.RecordDeliveryEvidence(recordCtx, evidence); saveErr != nil {
		return saveErr
	}
	return err
}
