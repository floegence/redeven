package appserver

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/containerresource"
	"github.com/floegence/redeven/internal/filesystemscope"
	runtimefs "github.com/floegence/redeven/internal/fs"
	"github.com/floegence/redeven/internal/managedwebservice"
	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/floegence/redeven/internal/projectaccess"
	"github.com/floegence/redeven/internal/projectchannels"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

const projectPath = "/_redeven_proxy/api/projects"
const projectScopeHeader = "X-Redeven-Project-ID"

var errSQLiteFile = errors.New("SQLite file unavailable")

func (g *Server) verifyProjectSQLite(ctx context.Context, path string, recheck bool) (string, error) {
	if g.scope == nil || strings.TrimSpace(path) == "" || len(path) > 4096 {
		return "", errSQLiteFile
	}
	resolved, err := g.scope.Resolve(path, filesystemscope.ResolveOptions{RequireExisting: true})
	if err != nil || !resolved.Permissions.Read || recheck && resolved.RealAbs != path {
		return "", errSQLiteFile
	}
	if g.stateDir != "" {
		state, err := filepath.EvalSymlinks(g.stateDir)
		if err != nil {
			return "", errSQLiteFile
		}
		if rel, err := filepath.Rel(state, resolved.RealAbs); err == nil && filepath.IsLocal(rel) {
			return "", errSQLiteFile
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := sqliteutil.VerifyExternalFile(ctx, resolved.RealAbs); err != nil {
		return "", errSQLiteFile
	}
	checked, err := g.scope.Resolve(path, filesystemscope.ResolveOptions{RequireExisting: true})
	if err != nil || !checked.Permissions.Read || checked.RealAbs != resolved.RealAbs {
		return "", errSQLiteFile
	}
	return checked.RealAbs, nil
}

func (g *Server) handleProjectsAPI(w http.ResponseWriter, r *http.Request) bool {
	if r.URL.Path != projectPath && !strings.HasPrefix(r.URL.Path, projectPath+"/") {
		return false
	}
	if r.URL.Path != projectPath {
		segments := strings.Split(strings.TrimPrefix(r.URL.Path, projectPath+"/"), "/")
		if len(segments) == 4 && segments[0] == "resources" && segments[3] == "projects" && r.Method == http.MethodGet {
			return g.handleProjectResourceProjects(w, r, segments[1], segments[2])
		}
		if len(segments) == 3 && segments[1] == "flower" && segments[2] == "threads" {
			if uuid.Validate(segments[0]) != nil {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				return true
			}
			return g.handleProjectFlowerThreads(w, r, segments[0])
		}
	}
	w.Header().Set("Cache-Control", "private, no-store")
	meta, ok := g.requirePermission(w, r, requiredPermissionRead)
	if !ok {
		return true
	}
	if r.Method != http.MethodGet {
		if !requireSessionPermission(w, meta, requiredPermissionWrite) {
			return true
		}
	}
	owner := meta.PersonalOwner()
	fail := func(status int, reason string) bool {
		writeJSON(w, status, apiResp{OK: false, Error: reason})
		return true
	}
	if owner.User == "" || owner.Environment == "" || owner.Namespace == "" {
		return fail(403, "personal identity required")
	}
	if g.projects == nil {
		return fail(503, "projects unavailable")
	}
	if r.URL.RawQuery != "" {
		return fail(400, "unexpected query")
	}
	var parts []string
	if r.URL.Path != projectPath {
		parts = strings.Split(strings.TrimPrefix(r.URL.Path, projectPath+"/"), "/")
	}
	var id, action, object string
	appProjectsLookup := len(parts) == 3 && parts[0] == "apps" && parts[2] == "projects" && r.Method == http.MethodGet
	if appProjectsLookup {
		id = parts[1]
		if len(id) > 128 || strings.TrimSpace(id) != id || id == "" {
			return fail(404, "not found")
		}
	} else if len(parts) > 0 {
		id = parts[0]
		if uuid.Validate(id) != nil {
			return fail(404, "not found")
		}
	}
	if len(parts) > 1 && !appProjectsLookup {
		action = parts[1]
	}
	if action == "channels" && len(parts) == 2 {
		return g.handleProjectChannels(w, r, meta, id)
	}
	if action == "questions" {
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id || meta.RestoredPersonalOwner != nil || (meta.ChannelID == "local-ui" || meta.LocalAppSession) && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
			return fail(403, "active project login required")
		}
		if err := g.projects.ProjectExists(r.Context(), owner, id, true); err != nil {
			return fail(404, "not found")
		}
		if len(parts) == 2 && r.Method == http.MethodGet {
			list, err := g.projects.Questions(r.Context(), owner, id)
			if err != nil {
				return fail(503, "questions unavailable")
			}
			var attention []ai.ProjectAttention
			if g.aiProvider != nil {
				service, lease, _, release, e := g.aiProvider.AcquireAIService(r.Context())
				if release != nil {
					defer release()
				}
				if e == nil && service != nil && lease != nil && release != nil {
					attention, _ = service.ProjectAttention(ai.WithProjectScope(lease, id, owner), meta, id)
				}
			}
			writeJSON(w, 200, apiResp{OK: true, Data: map[string]any{"questions": list, "attention": attention}})
			return true
		}
		if len(parts) != 3 || r.Method != http.MethodPost || uuid.Validate(parts[2]) != nil {
			return fail(404, "not found")
		}
		if !requireSessionPermission(w, meta, requiredPermissionFull) {
			return true
		}
		var reply projects.Reply
		if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 32<<10), &reply) != nil {
			return fail(400, "invalid reply")
		}
		if g.aiProvider == nil {
			return fail(503, "Redi unavailable")
		}
		service, lease, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if release != nil {
			defer release()
		}
		if err != nil || service == nil || lease == nil || release == nil {
			return fail(503, "Redi unavailable")
		}
		q, err := service.AnswerProjectQuestion(ai.WithProjectScope(lease, id, owner), meta, id, parts[2], reply)
		if err != nil {
			if errors.Is(err, projects.ErrInvalid) {
				return fail(400, "invalid answer")
			}
			if errors.Is(err, projects.ErrConflict) || errors.Is(err, projects.ErrMissing) {
				return fail(409, "question changed")
			}
			return fail(503, "answer delivery unconfirmed")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: q})
		return true
	}
	if action == "work-seen" && len(parts) == 3 && r.Method == http.MethodPost && uuid.Validate(parts[2]) == nil {
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id || meta.RestoredPersonalOwner != nil || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
			return fail(403, "active project login required")
		}
		var input struct {
			Update string `json:"update"`
		}
		if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 512), &input) != nil || len(input.Update) != 64 {
			return fail(400, "invalid update")
		}
		if err := g.projects.MarkWorkSeen(r.Context(), owner, id, parts[2], input.Update); err != nil {
			return fail(409, "work changed")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: true})
		return true
	}
	if action == "uploads" && (len(parts) == 3 || len(parts) == 4 && r.Method == http.MethodPut) && uuid.Validate(parts[2]) == nil {
		authorized := func() bool {
			return meta.CanRead && meta.CanWrite && meta.RestoredPersonalOwner == nil && (meta.ChannelID != "local-ui" || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current())
		}
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id || !authorized() {
			return fail(403, "project access required")
		}
		request := parts[2]
		var err error
		var offset int64
		switch r.Method {
		case http.MethodPut:
			if len(parts) != 4 || r.Header.Get("Content-Type") != "application/octet-stream" {
				return fail(400, "invalid upload chunk")
			}
			start, parseErr := strconv.ParseInt(parts[3], 10, 64)
			if parseErr != nil || start < 0 || strconv.FormatInt(start, 10) != parts[3] {
				return fail(400, "invalid upload chunk")
			}
			data, readErr := io.ReadAll(http.MaxBytesReader(w, r.Body, projects.MaterialChunkBytes))
			if readErr != nil {
				return fail(413, "invalid upload chunk")
			}
			if !authorized() {
				return fail(403, "project access required")
			}
			offset, err = g.projects.WriteUpload(r.Context(), owner, id, request, start, data)
		case http.MethodPost:
			var manifest projects.UploadManifest
			if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 4096), &manifest) != nil {
				return fail(400, "invalid upload manifest")
			}
			err = g.projects.FinishUpload(r.Context(), owner, id, request, manifest, authorized)
			offset = manifest.Size
		case http.MethodDelete:
			g.projects.CancelUpload(owner, id, request)
		default:
			return fail(405, "method not allowed")
		}
		switch {
		case err == nil:
			writeJSON(w, 200, apiResp{OK: true, Data: map[string]int64{"offset": offset}})
			return true
		case errors.Is(err, projects.ErrInvalid):
			return fail(400, "invalid upload")
		case errors.Is(err, os.ErrPermission):
			return fail(403, "project access required")
		case errors.Is(err, projects.ErrMissing):
			return fail(404, "upload unavailable")
		case errors.Is(err, projects.ErrUploadBusy):
			return fail(429, "too many pending uploads")
		case errors.Is(err, projects.ErrConflict), errors.Is(err, projects.ErrArchived):
			return fail(409, "project or upload changed")
		default:
			return fail(500, "upload failed")
		}
	}
	if action == "connections" && len(parts) == 2 && r.Method == http.MethodPost {
		if !requireSessionPermission(w, meta, requiredPermissionFull) {
			return true
		}
		authorized := func() bool {
			return meta.CanRead && meta.CanWrite && meta.CanExecute && meta.RestoredPersonalOwner == nil && (meta.ChannelID != "local-ui" || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current())
		}
		if r.Header.Get(projectScopeHeader) != id || !authorized() {
			return fail(403, "project access required")
		}
		var input projects.ConnectionRequest
		if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 128<<10), &input) != nil {
			return fail(400, "invalid connection request")
		}
		input.VerifySQLite = func(ctx context.Context, path string) (string, error) {
			return g.verifyProjectSQLite(ctx, path, input.Action == "check")
		}
		result, err := g.projects.Connection(r.Context(), owner, id, input, authorized)
		if err == nil {
			writeJSON(w, 200, apiResp{OK: true, Data: result})
			return true
		}
		status, code := 503, "unknown"
		switch {
		case errors.Is(err, errSQLiteFile):
			status, code = 422, "sqliteFile"
		case errors.Is(err, projects.ErrInvalid), errors.Is(err, projectaccess.ErrInput):
			status, code = 400, "invalid"
		case errors.Is(err, os.ErrPermission):
			status, code = 403, "denied"
		case errors.Is(err, projects.ErrMissing), errors.Is(err, projects.ErrArchived), errors.Is(err, projects.ErrConflict):
			status, code = 409, "changed"
		case errors.Is(err, projects.ErrSharedConnection):
			status, code = 409, "shared"
		case errors.Is(err, projects.ErrConnectionName):
			status, code = 409, "duplicate"
		case errors.Is(err, projects.ErrConnectionKey):
			status, code = 503, "vault"
		case errors.Is(err, projectaccess.ErrKey):
			status, code = 422, "badKey"
		case errors.Is(err, projectaccess.ErrCertificate):
			status, code = 424, "certificate"
		case errors.Is(err, projectaccess.ErrIdentity):
			status, code = 424, "identity"
		case errors.Is(err, projectaccess.ErrConnect):
			status, code = 424, "offline"
		}
		writeJSON(w, status, apiResp{OK: false, Error: "connection not confirmed", ErrorCode: code})
		return true
	}
	if len(parts) == 2 && action == "clone" && r.Method == http.MethodPost {
		authorized := func() bool {
			return meta.CanRead && session.AllowsProcessLaunch(meta) && meta.RestoredPersonalOwner == nil && (meta.ChannelID != "local-ui" || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current())
		}
		if r.Header.Get(projectScopeHeader) != id || !authorized() {
			return fail(403, "project access required")
		}
		var input projects.CloneRequest
		if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 16<<10), &input) != nil {
			return fail(400, "invalid checkout request")
		}
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
		defer cancel()
		repo, err := g.projects.CloneRepository(ctx, owner, id, input, g.fs, g.stateDir, authorized)
		switch {
		case errors.Is(err, projects.ErrInvalid), errors.Is(err, os.ErrInvalid):
			return fail(400, "invalid checkout request")
		case errors.Is(err, runtimefs.ErrCheckoutDenied), errors.Is(err, os.ErrPermission):
			return fail(403, "checkout access denied")
		case errors.Is(err, projects.ErrMissing):
			return fail(404, "project unavailable")
		case errors.Is(err, runtimefs.ErrCheckoutExists):
			return fail(409, "checkout destination exists")
		case errors.Is(err, projects.ErrCheckoutOverlap):
			return fail(422, "overlapping checkout")
		case errors.Is(err, projects.ErrConflict), errors.Is(err, projects.ErrArchived):
			return fail(412, "project changed")
		case errors.Is(err, runtimefs.ErrCheckoutFailed):
			return fail(424, "git checkout failed")
		case errors.Is(err, context.DeadlineExceeded):
			return fail(504, "checkout timed out")
		case err != nil:
			return fail(503, "check checkout status")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: repo})
		return true
	}
	if action == "delivery-preview" && (len(parts) == 3 && r.Method == http.MethodGet || len(parts) == 4 && r.Method == http.MethodDelete && uuid.Validate(parts[3]) == nil) {
		if !requireSessionPermission(w, meta, requiredPermissionFull) {
			return true
		}
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id || parts[2] == "" || len(parts[2]) > 192 {
			return fail(403, "project scope mismatch")
		}
		if g.aiProvider == nil {
			return fail(503, "Redi unavailable")
		}
		service, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if release != nil {
			defer release()
		}
		if err != nil || service == nil || ctx == nil || release == nil {
			return fail(503, "Redi unavailable")
		}
		if r.Method == http.MethodDelete {
			if err := service.ConsumeDeliveryPreview(meta, id, parts[2], parts[3]); err != nil {
				return fail(409, "review no longer pending")
			}
			writeJSON(w, 200, apiResp{OK: true, Data: map[string]bool{"removed": true}})
			return true
		}
		preview, err := service.ProjectDeliveryPreview(ctx, meta, id, parts[2])
		blocked := ""
		switch {
		case errors.Is(err, ai.ErrWorkerSandbox):
			blocked = "sandbox"
		case errors.Is(err, ai.ErrDeliveryWorker):
			blocked = "worker"
		case errors.Is(err, projects.ErrCapacity):
			blocked = "capacity"
		case errors.Is(err, projects.ErrBudget):
			blocked = "budget"
		case errors.Is(err, ai.ErrDeliveryRepository):
			blocked = "repository"
		case errors.Is(err, projects.ErrConflict) && preview != nil:
			blocked = "changed"
		case errors.Is(err, ai.ErrProjectThreadScope):
			return fail(403, "project scope mismatch")
		case err != nil:
			return fail(409, "project changed")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: map[string]any{"preview": preview, "blocked": blocked}})
		return true
	}
	if len(parts) == 3 && (action == "apply-patch" || action == "handoff") && r.Method == http.MethodPost && uuid.Validate(parts[2]) == nil {
		if !requireSessionPermission(w, meta, requiredPermissionFull) {
			return true
		}
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id || meta.RestoredPersonalOwner != nil || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
			return fail(403, "active project login required")
		}
		var input ai.ProjectPatchRequest
		var edit ai.ProjectHandoffRequest
		if action == "handoff" {
			if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 2<<20), &edit) != nil || edit.Run == "" || edit.Digest == "" || edit.Action != "renew" && uuid.Validate(edit.EditID) != nil || !slices.Contains([]string{"edit", "return", "discard", "renew"}, edit.Action) {
				return fail(400, "invalid handoff")
			}
		} else if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 16384), &input) != nil || input.Digest == "" || input.Run == "" || input.Path == "" {
			return fail(400, "invalid patch selection")
		}
		if g.aiProvider == nil {
			return fail(503, "Redi unavailable")
		}
		service, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if release != nil {
			defer release()
		}
		if err != nil || service == nil || ctx == nil || release == nil {
			return fail(503, "Redi unavailable")
		}
		if action == "handoff" {
			result, err := service.ProjectHandoff(ctx, meta, id, parts[2], edit)
			if errors.Is(err, ai.ErrWorkerSandbox) {
				writeJSON(w, 424, apiResp{OK: false, Error: "repository sandbox unavailable", ErrorCode: "sandbox"})
				return true
			}
			if errors.Is(err, projects.ErrInvalid) {
				return fail(422, "no supported text changes")
			}
			if err != nil {
				return fail(409, "review the latest work copy")
			}
			writeJSON(w, 200, apiResp{OK: true, Data: result})
			return true
		}
		status, err := service.ApplyProjectPatch(ctx, meta, id, parts[2], input)
		if err != nil {
			return fail(409, "check the original checkout and review the latest evidence")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: map[string]string{"application": status}})
		return true
	}
	if len(parts) == 3 && action == "worker-handoffs" && parts[2] != "" && r.Method == http.MethodGet {
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id {
			return fail(403, "project scope mismatch")
		}
		handoffs, err := g.projects.WorkerHandoffs(r.Context(), owner, id, parts[2])
		if errors.Is(err, projects.ErrMissing) || errors.Is(err, projects.ErrInvalid) {
			return fail(404, "not found")
		}
		if err != nil {
			return fail(503, "worker handoffs unavailable")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: handoffs})
		return true
	}
	if (len(parts) == 4 || len(parts) == 6) && action == "work-items" && parts[3] == "runs" && uuid.Validate(parts[2]) == nil && r.Method == http.MethodGet {
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id {
			return fail(403, "project scope mismatch")
		}
		if len(parts) == 4 {
			attempts, err := g.projects.WorkerAttempts(r.Context(), owner, id, parts[2])
			if err == nil && len(attempts) > 0 && attempts[0].Progress.Wait(r.Context(), r.Header.Get("X-Redeven-Run-Revision")) {
				attempts, err = g.projects.WorkerAttempts(r.Context(), owner, id, parts[2])
			}
			if errors.Is(err, projects.ErrMissing) {
				return fail(404, "not found")
			}
			if err != nil {
				return fail(503, "worker history unavailable")
			}
			writeJSON(w, 200, apiResp{OK: true, Data: attempts})
			return true
		}
		after, err := strconv.ParseInt(parts[5], 10, 64)
		if err != nil || after < 0 || !strings.HasPrefix(parts[4], "worker_") || uuid.Validate(strings.TrimPrefix(parts[4], "worker_")) != nil {
			return fail(400, "invalid worker cursor")
		}
		if g.aiProvider == nil {
			return fail(503, "Redi unavailable")
		}
		svc, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if release != nil {
			defer release()
		}
		if err != nil || svc == nil || ctx == nil || release == nil {
			return fail(503, "Redi unavailable")
		}
		page, err := svc.ProjectWorkerOutput(ctx, meta, id, parts[2], parts[4], after)
		if errors.Is(err, projects.ErrMissing) {
			return fail(404, "not found")
		}
		if err != nil {
			return fail(503, "worker output unavailable")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: page})
		return true
	}
	if len(parts) == 3 && action == "delivery-evidence" && r.Method == http.MethodGet && uuid.Validate(parts[2]) == nil {
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id {
			return fail(403, "project scope mismatch")
		}
		evidence, err := g.projects.DeliveryEvidence(r.Context(), owner, id, parts[2])
		if errors.Is(err, projects.ErrMissing) {
			return fail(404, "no evidence for the latest attempt")
		}
		if err != nil {
			return fail(503, "evidence unavailable")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: evidence})
		return true
	}
	if len(parts) == 2 && (action == "deliveries" || action == "channel-preview") && r.Method == http.MethodPost {
		if !requireSessionPermission(w, meta, requiredPermissionExecute) {
			return true
		}
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id {
			return fail(403, "project scope mismatch")
		}
		var input ai.ProjectDeliveryRequest
		if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 32<<10), &input) != nil {
			return fail(400, "invalid brief")
		}
		if g.projects.ProjectExists(r.Context(), owner, id, false) != nil {
			return fail(404, "project unavailable")
		}
		if input.Source == "" && (input.SourceThread == "" || action == "channel-preview") {
			return fail(400, "delivery review required")
		}
		if input.Source != "" {
			if g.projectChannels == nil {
				return fail(409, "channel unavailable")
			}
			channels, err := g.projectChannels.List(r.Context(), owner, id)
			if err != nil || !slices.ContainsFunc(channels, func(channel projectchannels.Channel) bool {
				return channel.Role == input.RoleID && slices.ContainsFunc(channel.Requests, func(request projects.ChannelRequest) bool { return request.ID == input.Source })
			}) {
				return fail(409, "channel request unavailable")
			}
		}
		if g.aiProvider == nil {
			return fail(503, "Redi unavailable")
		}
		service, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if release != nil {
			defer release()
		}
		if err != nil || service == nil || ctx == nil || release == nil {
			return fail(503, "Redi unavailable")
		}
		var item any
		if action == "channel-preview" {
			item, err = service.PreviewChannelDelivery(ctx, meta, id, input)
		} else {
			item, err = service.BeginProjectDelivery(ctx, meta, id, input)
		}
		switch {
		case errors.Is(err, ai.ErrProjectThreadScope):
			return fail(403, "project access required")
		case errors.Is(err, projects.ErrInvalid):
			return fail(400, "invalid brief")
		case errors.Is(err, ai.ErrDeliveryRepository):
			return fail(422, "repository unavailable")
		case errors.Is(err, ai.ErrWorkerSandbox):
			writeJSON(w, 424, apiResp{OK: false, Error: "repository sandbox unavailable", ErrorCode: "sandbox"})
			return true
		case errors.Is(err, ai.ErrDeliveryWorker):
			return fail(424, "worker unavailable")
		case errors.Is(err, projects.ErrBudget), errors.Is(err, projects.ErrCapacity):
			return fail(429, "worker limit reached")
		case errors.Is(err, projects.ErrConflict), errors.Is(err, projects.ErrMissing):
			return fail(409, "project changed")
		case err != nil:
			return fail(503, "check delivery status")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: item})
		return true
	}
	if len(parts) == 4 && action == "workers" && (parts[3] == "models" || parts[3] == "model-options") && r.Method == http.MethodPost {
		if !requireSessionPermission(w, meta, requiredPermissionFull) {
			return true
		}
		active := func() bool {
			return meta.RestoredPersonalOwner == nil && session.AllowsProcessLaunch(meta) && (meta.ChannelID != "local-ui" || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current())
		}
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id || !active() {
			return fail(403, "active project login required")
		}
		worker := parts[2]
		workspace, err := g.projects.Workspace(r.Context(), owner, id)
		if err != nil || workspace.Project.Archived {
			return fail(404, "project unavailable")
		}
		// Inspect a prospective binding only on an explicit settings request.
		// Model discovery is not a grant and never dispatches an assignment.
		if !slices.Contains(projects.DevelopmentWorkers(), worker) || (parts[3] != "model-options" && !slices.ContainsFunc(workspace.Roles, func(role projects.Role) bool {
			return !role.Disabled && slices.Contains(role.WorkerAgents, worker)
		})) {
			return fail(403, "worker not enabled")
		}
		if g.aiProvider == nil {
			return fail(503, "Redi unavailable")
		}
		service, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if release != nil {
			defer release()
		}
		if err != nil || service == nil || ctx == nil || release == nil {
			return fail(503, "Redi unavailable")
		}
		var models []string
		if worker == projects.NativeWorker {
			models, err = service.ProjectRediModels(ctx, meta)
		} else {
			models, err = service.ProjectWorkerModels(ctx, worker)
		}
		if err != nil {
			return fail(424, "worker models unavailable")
		}
		if !active() {
			return fail(403, "active project login required")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: map[string][]string{"models": append([]string{}, models...)}})
		return true
	}
	if len(parts) == 4 && action == "workers" && parts[3] == "cancel-wait" && strings.HasPrefix(parts[2], "worker_") && uuid.Validate(strings.TrimPrefix(parts[2], "worker_")) == nil {
		if r.Method != http.MethodPost {
			return fail(405, "unsupported project operation")
		}
		if !requireSessionPermission(w, meta, requiredPermissionExecute) {
			return true
		}
		if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id || meta.RestoredPersonalOwner != nil || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
			return fail(403, "active project login required")
		}
		if !g.projects.CancelWaitingWorker(owner, id, parts[2]) {
			return fail(409, "worker no longer queued")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: true})
		return true
	}
	if len(parts) == 4 && action == "workers" && parts[3] == "stop" && strings.HasPrefix(parts[2], "worker_") && uuid.Validate(strings.TrimPrefix(parts[2], "worker_")) == nil {
		if r.Method != http.MethodPost {
			return fail(405, "unsupported project operation")
		}
		if !requireSessionPermission(w, meta, requiredPermissionExecute) {
			return true
		}
		if _, err := g.projects.ProjectWorker(r.Context(), owner, id, parts[2]); errors.Is(err, projects.ErrMissing) {
			return fail(404, "not found")
		} else if err != nil {
			return fail(503, "worker state unavailable")
		}
		if g.aiProvider == nil {
			return fail(503, "Redi unavailable")
		}
		svc, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if release != nil {
			defer release()
		}
		if err != nil || svc == nil || ctx == nil || release == nil {
			return fail(503, "Redi unavailable")
		}
		status, err := svc.StopProjectWorker(ctx, meta, id, parts[2])
		if errors.Is(err, projects.ErrConflict) {
			return fail(409, "worker state changed")
		} else if err != nil {
			return fail(503, "worker state unavailable")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: map[string]string{"status": status}})
		return true
	}
	if len(parts) > 2 && !appProjectsLookup {
		object = parts[2]
		if action == "apps" {
			if object == "" || len(object) > 128 || strings.TrimSpace(object) != object {
				return fail(404, "not found")
			}
		} else if action == "resources" && object == "catalog" || action == "workers" && object == "catalog" {
			// Catalog is a fixed child route, not a project-owned UUID.
		} else if uuid.Validate(object) != nil {
			return fail(404, "not found")
		}
		if len(parts) > 3 {
			return fail(404, "not found")
		}
	}
	var result any
	var err error
	if r.Method == http.MethodGet {
		if appProjectsLookup {
			result, err = g.projects.ProjectsForApp(r.Context(), owner, id)
		} else {
			switch len(parts) {
			case 0:
				result, err = g.projects.List(r.Context(), owner)
			case 1:
				workspace, loadErr := g.projects.Workspace(r.Context(), owner, id)
				err = loadErr
				result = struct {
					projects.Workspace
					Channels bool `json:"channels_enabled,omitempty"`
				}{workspace, g.projectChannels != nil && !workspace.Project.Archived && meta.CanWrite && meta.CanExecute && meta.RestoredPersonalOwner == nil}
			case 2:
				switch action {
				case "apps":
					result, err = g.projects.ProjectApps(r.Context(), owner, id)
				case "workers":
					result, err = g.projects.ActiveWorkers(r.Context(), owner, id)
				case "work-items":
					result, err = g.projects.WorkItems(r.Context(), owner, id)
				case "resources":
					if object == "catalog" {
						result, err = g.projectResourceCatalog(r.Context())
					} else {
						workspace, workspaceErr := g.projects.Workspace(r.Context(), owner, id)
						if workspaceErr != nil {
							err = workspaceErr
						} else {
							result = workspace.Resources
						}
					}
				default:
					return fail(404, "not found")
				}
			case 3:
				if action == "workers" && object == "catalog" {
					if err = g.projects.ProjectExists(r.Context(), owner, id, true); err == nil {
						result, err = g.projectWorkerAgentCatalog(r.Context())
					}
				} else if action == "resources" && object == "catalog" {
					if err = g.projects.ProjectExists(r.Context(), owner, id, true); err == nil {
						result, err = g.projectResourceCatalog(r.Context())
					}
				} else if action == "resources" {
					return fail(404, "not found")
				} else if action != "materials" {
					return fail(404, "not found")
				}
				if action == "materials" {
					var item projects.Material
					var file *os.File
					partial := r.Header.Get("Range") != "" && r.Header.Get("If-Range") == ""
					item, file, err = g.projects.OpenMaterial(r.Context(), owner, id, object, partial)
					if err == nil {
						if item.Kind == "link" {
							return fail(400, "link has no file content")
						}
						w.Header().Set("Content-Type", "application/octet-stream")
						w.Header().Set("X-Content-Type-Options", "nosniff")
						w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": item.Name}))
						defer file.Close()
						http.ServeContent(w, r, item.Name, time.Time{}, file)
						return true
					}
				}
			default:
				return fail(404, "not found")
			}
		}
	} else {
		switch {
		case len(parts) == 2 && (action == "extensions" || action == "execution") && r.Method == http.MethodPatch:
			if !requireSessionPermission(w, meta, requiredPermissionFull) {
				return true
			}
			if len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id || meta.RestoredPersonalOwner != nil || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
				return fail(403, "project access required")
			}
		case len(parts) == 2 && (action == "remotes" || action == "cloud") && r.Method == http.MethodPost:
		case len(parts) == 3 && action == "cloud" && r.Method == http.MethodPatch:
		case len(parts) == 3 && action == "remotes" && r.Method == http.MethodDelete:
			action = "remote-remove"
		case len(parts) == 3 && action == "materials" && r.Method == http.MethodDelete:
			action = "local-remove"
		case len(parts) == 3 && action == "materials" && r.Method == http.MethodPatch:
			action = "revise"
		case len(parts) == 3 && action == "apps" && r.Method == http.MethodDelete:
			action = "app-remove"
		case len(parts) == 0 && r.Method == http.MethodPost:
			action = "create"
		case len(parts) == 1 && r.Method == http.MethodPatch:
			action = "edit"
		case len(parts) == 2 && r.Method == http.MethodPost && (action == "repositories" || action == "roles" || action == "archive" || action == "restore" || action == "materials" || action == "apps" || action == "resources"):
		case len(parts) == 2 && r.Method == http.MethodDelete && action == "resources":
			action = "resource-remove"
		case len(parts) == 3 && r.Method == http.MethodPatch && action == "roles":
		default:
			return fail(405, "unsupported project operation")
		}
		var body projects.Change
		limit := int64(128 << 10)
		if action == "materials" {
			limit = 12 << 20
		}
		if action == "extensions" {
			var selection struct {
				RequestID string `json:"request_id"`
				Revision  int64  `json:"revision"`
				projects.Extensions
			}
			if decodeStrictJSON(http.MaxBytesReader(w, r.Body, limit), &selection) != nil {
				return fail(400, "invalid extension selection")
			}
			body.RequestID, body.Revision = selection.RequestID, selection.Revision
			body.Skills, body.MCPConnections, body.AgentPlugins = selection.Skills, selection.MCPConnections, selection.AgentPlugins
		} else if err := decodeStrictJSON(http.MaxBytesReader(w, r.Body, limit), &body); err != nil {
			return fail(400, "invalid request")
		}
		if action == "materials" && body.Material != nil && (body.Material.Kind == "file" || body.Material.Kind == "directory") {
			input := body.Material
			if strings.TrimSpace(input.Path) == "" {
				return fail(400, "material path required")
			}
			resolved, resolveErr := g.scope.Resolve(input.Path, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: input.Kind == "directory"})
			if resolveErr != nil || !resolved.Permissions.Read {
				return fail(403, "material unavailable")
			}
			info, statErr := os.Lstat(resolved.RealAbs)
			if statErr != nil || input.Kind == "file" && !info.Mode().IsRegular() || input.Kind == "directory" && !info.IsDir() {
				return fail(403, "material unavailable")
			}
			input.Path = resolved.RealAbs
		}
		if action == "repositories" {
			if strings.TrimSpace(body.Path) == "" {
				return fail(400, "directory required")
			}
			resolved, resolveErr := g.scope.Resolve(body.Path, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true})
			if resolveErr != nil || !resolved.Permissions.Read {
				return fail(403, "directory unavailable")
			}
			body.Path = resolved.RealAbs
			if _, listErr := g.fs.ListDirectory(body.Path, false); listErr != nil {
				return fail(403, "directory unavailable")
			}
		}
		if (action == "resources" || action == "resource-remove") && body.ResourceOwner != "cloud" {
			if action == "resources" {
				exists, resourceErr := g.projectResourceExists(r.Context(), body.ResourceOwner, body.ResourceID)
				if resourceErr != nil {
					return fail(503, "project resource catalog unavailable")
				}
				if !exists {
					return fail(404, "project resource not found")
				}
			} else if !projectResourceReferenceValid(body.ResourceOwner, body.ResourceID) {
				return fail(400, "invalid project resource reference")
			}
		}
		if action == "create" && body.WorkerAgents != nil {
			return fail(400, "configure the manager through role settings")
		}
		if body.Models != nil && (action != "roles" || !session.AllowsProcessLaunch(meta) || meta.RestoredPersonalOwner != nil || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || !meta.LocalEntry.Current()) || len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id) {
			return fail(403, "project access required")
		}
		if action == "roles" || action == "extensions" {
			if err := g.projects.ProjectExists(r.Context(), owner, id, true); errors.Is(err, projects.ErrMissing) {
				return fail(404, "not found")
			} else if err != nil {
				return fail(503, "project unavailable")
			}
			selection := body
			if object != "" && len(body.WorkerAgents) > 0 {
				workspace, err := g.projects.Workspace(r.Context(), owner, id)
				if err != nil {
					return fail(503, "project unavailable")
				}
				for _, member := range workspace.Roles {
					if member.ID == object {
						selection.WorkerAgents = slices.DeleteFunc(slices.Clone(body.WorkerAgents), func(worker string) bool { return slices.Contains(member.WorkerAgents, worker) })
						break
					}
				}
			}
			if !g.projectRoleExtensionsValid(r.Context(), meta, selection) {
				return fail(400, "invalid project role extension selection")
			}
			if action == "extensions" && meta.ChannelID == "local-ui" && !meta.LocalEntry.Current() {
				return fail(403, "project access required")
			}
		}
		var applied string
		applied, err = g.projects.Apply(r.Context(), owner, id, action, object, body)
		result = map[string]string{"id": applied}
	}
	switch {
	case err == nil:
		writeJSON(w, 200, apiResp{OK: true, Data: result})
		return true
	case errors.Is(err, projects.ErrInvalid):
		return fail(400, err.Error())
	case errors.Is(err, projects.ErrMissing):
		return fail(404, "not found")
	case errors.Is(err, projects.ErrConflict), errors.Is(err, projects.ErrArchived):
		return fail(409, err.Error())
	default:
		g.log.Error("project operation failed", "error", err)
		return fail(500, "project operation failed")
	}
}

func (g *Server) projectRoleExtensionsValid(ctx context.Context, meta *session.Meta, change projects.Change) bool {
	if len(change.Skills) == 0 && len(change.MCPConnections) == 0 && len(change.AgentPlugins) == 0 && len(change.WorkerAgents) == 0 {
		return true
	}
	if g.aiProvider == nil {
		return false
	}
	service, leaseCtx, _, release, err := g.aiProvider.AcquireAIService(ctx)
	if err != nil || service == nil || leaseCtx == nil || release == nil {
		if release != nil {
			release()
		}
		return false
	}
	defer release()
	return service.ValidProjectExtensions(meta, change)
}

func (g *Server) projectWorkerAgentCatalog(ctx context.Context) (ai.WorkerAgentCatalog, error) {
	if g.aiProvider == nil {
		return ai.WorkerAgentCatalog{}, errors.New("Redi is unavailable")
	}
	service, leaseCtx, _, release, err := g.aiProvider.AcquireAIService(ctx)
	if err != nil || service == nil || leaseCtx == nil || release == nil {
		if release != nil {
			release()
		}
		return ai.WorkerAgentCatalog{}, errors.New("Redi is unavailable")
	}
	defer release()
	return service.WorkerAgentCatalog(ctx), nil
}

type projectResource = ai.ProjectResource

func (g *Server) projectResourceCatalog(ctx context.Context) ([]projectResource, error) {
	return ProjectResourceCatalog(ctx, g.managed, g.containers)
}

func ProjectResourceCatalog(ctx context.Context, managed managedwebservice.Backend, containers *containerresource.Service) ([]ai.ProjectResource, error) {
	items := make([]projectResource, 0)
	available := false
	if managed != nil {
		available = true
		services, err := managed.List(ctx)
		if err != nil {
			return nil, err
		}
		for _, service := range services {
			items = append(items, projectResource{Owner: "managed_web_service", ID: service.ServiceID, Kind: "Web Service", Name: service.Name, Status: service.Status})
		}
	}
	if containers != nil {
		available = true
		services, err := containers.ContainerServices(ctx)
		if err != nil {
			return nil, err
		}
		for _, service := range services.Services {
			items = append(items, projectResource{Owner: "container_service", ID: service.ServiceID, Kind: "Container Service", Name: service.Name, Status: string(service.State)})
		}
	}
	if !available {
		return nil, errors.New("project infrastructure resource owners are unavailable")
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Owner != items[j].Owner {
			return items[i].Owner < items[j].Owner
		}
		return items[i].ID < items[j].ID
	})
	return items, nil
}

func projectResourceReferenceValid(owner, resourceID string) bool {
	return (owner == "managed_web_service" || owner == "container_service") && resourceID != "" && len(resourceID) <= 256 && strings.TrimSpace(resourceID) == resourceID && !strings.ContainsAny(resourceID, "/\\\x00")
}

func (g *Server) projectResourceExists(ctx context.Context, owner, resourceID string) (bool, error) {
	if !projectResourceReferenceValid(owner, resourceID) {
		return false, nil
	}
	switch owner {
	case "managed_web_service":
		if g.managed == nil {
			return false, errors.New("managed Web Services are unavailable")
		}
		service, err := g.managed.Inspect(ctx, resourceID)
		if err != nil {
			_, _, status, _ := managedwebservice.ErrorDetails(err)
			if status == http.StatusNotFound {
				return false, nil
			}
			return false, err
		}
		return service != nil && service.ServiceID == resourceID, nil
	case "container_service":
		if g.containers == nil {
			return false, errors.New("container services are unavailable")
		}
		services, err := g.containers.ContainerServices(ctx)
		if err != nil {
			return false, err
		}
		for _, service := range services.Services {
			if service.ServiceID == resourceID {
				return true, nil
			}
		}
	}
	return false, nil
}

func (g *Server) handleProjectResourceProjects(w http.ResponseWriter, r *http.Request, owner, resourceID string) bool {
	w.Header().Set("Cache-Control", "private, no-store")
	meta, ok := g.requirePermission(w, r, requiredPermissionRead)
	if !ok {
		return true
	}
	if g.projects == nil {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "projects unavailable"})
		return true
	}
	ownerID, err := url.PathUnescape(owner)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid resource owner"})
		return true
	}
	resourceID, err = url.PathUnescape(resourceID)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid resource id"})
		return true
	}
	items, err := g.projects.ProjectsForResource(r.Context(), meta.PersonalOwner(), ownerID, resourceID)
	if err != nil {
		if errors.Is(err, projects.ErrInvalid) {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid resource reference"})
		} else {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "resource project lookup failed"})
		}
		return true
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"projects": items}})
	return true
}

func (g *Server) handleProjectFlowerThreads(w http.ResponseWriter, r *http.Request, projectID string) bool {
	w.Header().Set("Cache-Control", "private, no-store")
	permission := requiredPermissionRead
	if r.Method == http.MethodPost {
		permission = requiredPermissionFull
	}
	meta, ok := g.requirePermission(w, r, permission)
	if !ok {
		return true
	}
	if g.projects == nil || g.aiProvider == nil {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "project Redi is unavailable"})
		return true
	}
	owner := meta.PersonalOwner()
	if owner.User == "" || owner.Environment == "" || owner.Namespace == "" {
		writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "personal identity required"})
		return true
	}
	switch r.Method {
	case http.MethodGet:
		if err := validateProjectThreadListQuery(r.URL.Query()); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid project thread query"})
			return true
		}
		if err := g.projects.ProjectExists(r.Context(), owner, projectID, true); err != nil {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return true
		}
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		if limit == 0 {
			limit = 50
		}
		service, leaseCtx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if err != nil || service == nil || leaseCtx == nil || release == nil {
			if release != nil {
				release()
			}
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "Redi is unavailable"})
			return true
		}
		defer release()
		ctx := ai.WithProjectScope(leaseCtx, projectID, owner)
		result, err := service.ListProjectThreads(ctx, meta, projectID, limit, strings.TrimSpace(r.URL.Query().Get("cursor")))
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "project Redi threads are unavailable"})
			return true
		}
		homes, err := g.projects.RoleHomes(ctx, owner, projectID)
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "role conversations are unavailable"})
			return true
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: struct {
			*ai.ListThreadsResponse
			Homes map[string]string `json:"role_homes"`
		}{result, homes}})
		return true
	case http.MethodPost:
		if r.URL.RawQuery != "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "unexpected query"})
			return true
		}
		var input struct {
			ClientRequestID string `json:"client_request_id"`
			RoleID          string `json:"role_id"`
			RoleVersion     int64  `json:"role_version"`
			Primary         bool   `json:"primary"`
			Title           string `json:"title"`
			ModelID         string `json:"model_id,omitempty"`
			PermissionType  string `json:"permission_type,omitempty"`
			RepositoryID    string `json:"repository_id,omitempty"`
			WorkItemID      string `json:"work_item_id,omitempty"`
		}
		if err := decodeStrictJSON(http.MaxBytesReader(w, r.Body, 16<<10), &input); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid project thread request"})
			return true
		}
		if input.Primary && input.WorkItemID != "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "a role home cannot be a work context"})
			return true
		}
		role, err := g.projects.RoleVersion(r.Context(), owner, projectID, input.RoleID, input.RoleVersion)
		if err != nil || role.Disabled {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "project role not found"})
			return true
		}
		workingDir := ""
		if input.WorkItemID != "" {
			item, err := g.projects.RoleWorkItem(r.Context(), owner, projectID, role.ID, input.WorkItemID)
			if err != nil || item.ExecutionThread != "" && input.RepositoryID != "" && input.RepositoryID != item.RepositoryID {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "work item or repository not found"})
				return true
			}
			if item.ExecutionThread != "" {
				input.RepositoryID = item.RepositoryID
			}
		}
		if input.RepositoryID != "" {
			workspace, err := g.projects.Workspace(r.Context(), owner, projectID)
			if err != nil {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				return true
			}
			found := false
			for _, repository := range workspace.Repositories {
				if repository.ID == input.RepositoryID {
					workingDir, found = repository.Path, true
					break
				}
			}
			if !found {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "project repository not found"})
				return true
			}
			resolved, err := g.scope.Resolve(workingDir, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true})
			if err != nil || !resolved.Permissions.Read {
				writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "project repository is unavailable"})
				return true
			}
		}
		input.ClientRequestID = strings.TrimSpace(input.ClientRequestID)
		if _, err := identity.ParseLogicalRequestID(input.ClientRequestID); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid project Redi request"})
			return true
		}
		input.Title = strings.TrimSpace(input.Title)
		input.ModelID = strings.TrimSpace(input.ModelID)
		if input.WorkItemID == "" && role.Models.Chat != "" {
			if input.ModelID != "" && input.ModelID != role.Models.Chat {
				writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "role model changed; refresh before sending"})
				return true
			}
			input.ModelID = role.Models.Chat
		}
		input.PermissionType = strings.TrimSpace(input.PermissionType)
		intent, err := json.Marshal(struct {
			ProjectID      string `json:"project_id"`
			RoleID         string `json:"role_id"`
			RoleVersion    int64  `json:"role_version"`
			Title          string `json:"title"`
			ModelID        string `json:"model_id"`
			PermissionType string `json:"permission_type"`
			RepositoryID   string `json:"repository_id"`
			WorkItemID     string `json:"work_item_id,omitempty"`
			Primary        bool   `json:"primary,omitempty"`
		}{projectID, role.ID, role.Version, input.Title, input.ModelID, input.PermissionType, input.RepositoryID, input.WorkItemID, input.Primary})
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "project Redi thread could not be prepared"})
			return true
		}
		intentDigest := sha256.Sum256(intent)
		service, leaseCtx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if err != nil || service == nil || leaseCtx == nil || release == nil {
			if release != nil {
				release()
			}
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "Redi is unavailable"})
			return true
		}
		defer release()
		ctx := ai.WithProjectThreadCreation(ai.WithProjectScope(leaseCtx, projectID, owner), projectID, role.ID, role.Version, input.ClientRequestID, intentDigest[:])
		if input.Primary {
			g.roleHomeMu.Lock()
			defer g.roleHomeMu.Unlock()
			existing, err := g.projects.RoleHomeForRequest(ctx, owner, projectID, role.ID, role.Version, input.ClientRequestID, intentDigest[:])
			if err != nil {
				if errors.Is(err, projects.ErrConflict) {
					writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "role conversation changed; refresh before sending"})
				} else {
					writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "role conversations are unavailable"})
				}
				return true
			}
			if existing != "" {
				view, err := service.GetThreadSummary(ctx, meta, existing)
				if err != nil || view == nil || workingDir != "" && view.WorkingDir != workingDir || input.PermissionType != "" && view.PermissionType != input.PermissionType || role.Models.Chat == "" && input.ModelID != "" && view.ModelID != input.ModelID {
					writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "role conversation changed; refresh before sending"})
					return true
				}
				writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"client_request_id": input.ClientRequestID, "thread": view}})
				return true
			}
			ctx = projects.WithRoleHome(ctx)
		}
		ctx = projects.WithWorkItemCreation(ctx, input.WorkItemID)
		thread, err := service.CreateThreadWithOptions(ctx, meta, ai.CreateThreadRequest{
			ClientRequestID: input.ClientRequestID,
			Title:           strings.TrimSpace(input.Title),
			ModelID:         strings.TrimSpace(input.ModelID),
			PermissionType:  strings.TrimSpace(input.PermissionType),
			WorkingDir:      &workingDir,
		})
		if err != nil {
			writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "project Redi thread could not be created"})
			return true
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"client_request_id": input.ClientRequestID, "thread": thread}})
		return true
	default:
		writeJSON(w, http.StatusMethodNotAllowed, apiResp{OK: false, Error: "unsupported project Redi operation"})
		return true
	}
}

func validateProjectThreadListQuery(query url.Values) error {
	for key, values := range query {
		if (key != "limit" && key != "cursor") || len(values) != 1 {
			return errors.New("invalid query")
		}
	}
	if raw := strings.TrimSpace(query.Get("limit")); raw != "" {
		limit, err := strconv.Atoi(raw)
		if err != nil || limit < 1 || limit > 200 {
			return errors.New("invalid limit")
		}
	}
	if len(query.Get("cursor")) > 512 {
		return errors.New("invalid cursor")
	}
	return nil
}

// History queries use POST for structured cursors and item selections. Match
// the complete route shape so new commands remain blocked after archival.
func projectThreadRead(r *http.Request) bool {
	if r.Method == http.MethodGet {
		return true
	}
	path, ok := strings.CutPrefix(r.URL.Path, "/_redeven_proxy/api/ai/threads/")
	if !ok || r.Method != http.MethodPost {
		return false
	}
	parts := strings.Split(path, "/")
	if parts[0] == "" {
		return false
	}
	if len(parts) == 4 {
		return parts[1] == "subagents" && parts[2] != "" && parts[3] == "detail"
	}
	if len(parts) != 2 {
		return false
	}
	switch parts[1] {
	case "history", "history-page", "history-release", "history-item", "history-body", "turn-error",
		"reading-page", "reading-controls", "reading-locate", "reading-details", "reading-children", "reading-stop-scope",
		"activity-structure", "activity-field", "activity-value", "tool-preview", "subagent-events":
		return true
	}
	return false
}

func (g *Server) projectThreadScopeRequest(w http.ResponseWriter, r *http.Request) (*http.Request, bool) {
	values := r.Header.Values(projectScopeHeader)
	if len(values) == 0 {
		return r, true
	}
	if g == nil || g.projects == nil {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "projects unavailable"})
		return nil, false
	}
	projectID := strings.TrimSpace(values[0])
	if len(values) != 1 || projectID == "" || strings.ContainsAny(projectID, ",\r\n") || uuid.Validate(projectID) != nil {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid project scope"})
		return nil, false
	}
	meta, ok := g.requirePermission(w, r, requiredPermissionRead)
	if !ok {
		return nil, false
	}
	owner := meta.PersonalOwner()
	if err := g.projects.ProjectExists(r.Context(), owner, projectID, true); err != nil {
		writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
		return nil, false
	}
	if !projectThreadRead(r) {
		if err := g.projects.ProjectExists(r.Context(), owner, projectID, false); err != nil {
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "project is archived"})
			return nil, false
		}
	}
	return r.WithContext(ai.WithProjectScope(r.Context(), projectID, owner)), true
}
