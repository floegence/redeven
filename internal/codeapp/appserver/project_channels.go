package appserver

import (
	"context"
	"errors"
	"net/http"
	"slices"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/projectchannels"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

func (g *Server) projectDevelopment(ctx context.Context, job projects.DevelopmentJob) error {
	service, lease, _, release, err := g.aiProvider.AcquireAIService(ctx)
	if err != nil || service == nil || release == nil {
		return projectchannels.ErrAnswerModel
	}
	defer release()
	return service.BeginDevelopment(lease, job)
}

func (g *Server) projectAnswerModel(ctx context.Context, prompt projects.AnswerPrompt, authorized func() bool) (projects.AnswerResult, error) {
	service, lease, _, release, err := g.aiProvider.AcquireAIService(ctx)
	if err != nil || service == nil || release == nil {
		return projects.AnswerResult{}, projectchannels.ErrAnswerModel
	}
	defer release()
	return service.ProjectAnswer(lease, prompt, authorized)
}

func (g *Server) handleProjectChannels(w http.ResponseWriter, r *http.Request, meta *session.Meta, id string) bool {
	owner := meta.PersonalOwner()
	fail := func(status int, reason string) bool {
		writeJSON(w, status, apiResp{OK: false, Error: reason})
		return true
	}
	if g.projectChannels == nil || len(r.Header.Values(projectScopeHeader)) != 1 || r.Header.Get(projectScopeHeader) != id || g.projects.ProjectExists(r.Context(), owner, id, false) != nil {
		return fail(404, "channel unavailable")
	}
	channels, err := g.projectChannels.List(r.Context(), owner, id)
	if err != nil {
		return fail(503, "channels unavailable")
	}
	if r.Method == http.MethodGet {
		writeJSON(w, 200, apiResp{OK: true, Data: channels})
		return true
	}
	if r.Method != http.MethodPost {
		return fail(405, "unsupported channel operation")
	}
	if !requireSessionPermission(w, meta, requiredPermissionExecute) {
		return true
	}
	authorized := func() bool {
		return meta.RestoredPersonalOwner == nil && (meta.ChannelID != "local-ui" || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current())
	}
	if !authorized() {
		return fail(403, "active login required")
	}
	var input struct {
		NativePermissions bool                       `json:"native_permissions,omitempty"`
		Development       *projects.DevelopmentScope `json:"development,omitempty"`
		Permalink         string                     `json:"permalink,omitempty"`
		Scope             *projects.AnswerScope      `json:"scope,omitempty"`
		Grant             string                     `json:"grant_id,omitempty"`
		Answer            string                     `json:"answer"`
		Until             int64                      `json:"receipt_until"`
		Channel           string                     `json:"channel_id"`
		Action            string                     `json:"action"`
		Role              string                     `json:"role_id"`
		Request           string                     `json:"request_id"`
		Revision          int64                      `json:"revision"`
		Setup             *projectchannels.Setup     `json:"setup,omitempty"`
	}
	if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 65536), &input) != nil || (input.Action == "connect") != (input.Setup != nil) {
		return fail(400, "invalid channel operation")
	}
	if input.Action == "accounts" {
		accounts, err := g.projects.ChannelAccounts(r.Context(), owner)
		if err != nil {
			return fail(503, "accounts unavailable")
		}
		writeJSON(w, 200, apiResp{OK: true, Data: accounts})
		return true
	}
	index := slices.IndexFunc(channels, func(channel projectchannels.Channel) bool {
		return channel.ID == input.Channel && channel.Revision == input.Revision
	})
	if index < 0 && !(input.Action == "connect" && input.Channel == "" && input.Revision == 0) {
		return fail(409, "channel changed")
	}
	var managed *projects.ChannelLink
	if index >= 0 {
		managed = channels[index].Managed
	}
	if managed != nil && managed.Account == "" && input.Action != "connect" && input.Action != "remove" {
		return fail(409, "channel not connected")
	}
	switch input.Action {
	case "preview_development", "enable_development", "revoke_development":
		if managed == nil || managed.Role == "" || !authorized() || !meta.CanRead || !session.AllowsProcessLaunch(meta) {
			return fail(403, "active project authority required")
		}
		if input.Action == "revoke_development" {
			err = g.projects.RevokeDevelopment(r.Context(), *managed, input.Grant)
			break
		}
		if input.Development == nil || input.Development.Repository == "" {
			return fail(400, "repository required")
		}
		if g.aiProvider == nil {
			return fail(409, "model unavailable")
		}
		service, lease, _, release, acquireErr := g.aiProvider.AcquireAIService(r.Context())
		if acquireErr != nil || service == nil || release == nil {
			err = projectchannels.ErrAnswerModel
			break
		}
		defer release()
		var scope projects.DevelopmentScope
		scope, err = service.PreviewDevelopment(lease, meta, *managed, input.Development.Repository, input.Development.Worker)
		var pin *ai.WorkerPinRequired
		if input.Action == "preview_development" && errors.As(err, &pin) && authorized() {
			writeJSON(w, 200, apiResp{OK: true, Data: map[string]any{"worker_choices": pin.Workers}})
			return true
		}
		if err != nil {
			break
		}
		if !authorized() {
			return fail(403, "active login required")
		}
		if input.Action == "preview_development" {
			writeJSON(w, 200, apiResp{OK: true, Data: scope})
			return true
		}
		if !input.NativePermissions || scope != *input.Development {
			return fail(409, "development scope changed")
		}
		err = g.projects.GrantDevelopment(r.Context(), *managed, scope, authorized)
	case "confirm_github":
		if managed == nil || managed.Role == "" {
			return fail(409, "channel inactive")
		}
		err = g.projectChannels.ConfirmGitHub(r.Context(), *managed, input.Request, input.Permalink, authorized)
	case "preview_answers", "enable_answers", "draft_answer", "revoke_answers", "read_draft":
		if managed == nil || managed.Role == "" || !authorized() {
			return fail(409, "channel inactive")
		}
		if input.Action == "revoke_answers" {
			err = g.projects.RevokeAnswers(r.Context(), *managed, input.Grant)
			break
		}
		if input.Action == "read_draft" {
			grant := channels[index].Answers
			if grant == nil || grant.ID != input.Grant {
				return fail(409, "answer authorization changed")
			}
			for _, request := range channels[index].Requests {
				if request.ID != input.Request || request.AnswerStatus != "draft" || request.Item != "" || request.Reply != "" {
					continue
				}
				parts, readErr := g.projects.AnswerDocument(r.Context(), *managed, grant.Document, grant.Digest)
				if readErr != nil || request.Excerpt < 1 || request.Excerpt > len(parts) || !authorized() {
					return fail(409, "document changed")
				}
				writeJSON(w, 200, apiResp{OK: true, Data: map[string]string{"draft": parts[request.Excerpt-1]}})
				return true
			}
			return fail(409, "draft unavailable")
		}
		if input.Scope == nil {
			return fail(400, "document required")
		}
		if input.Action == "draft_answer" {
			var draft string
			draft, err = g.projectChannels.DraftAnswer(r.Context(), *managed, *input.Scope, input.Request, authorized)
			if err == nil {
				writeJSON(w, 200, apiResp{OK: true, Data: map[string]string{"draft": draft}})
				return true
			}
			break
		}
		var preview projectchannels.AnswerPreview
		preview, err = g.projectChannels.PreviewAnswers(r.Context(), *managed, *input.Scope, authorized)
		if err != nil {
			break
		}
		if !authorized() {
			return fail(403, "active login required")
		}
		if input.Action == "preview_answers" {
			writeJSON(w, 200, apiResp{OK: true, Data: preview})
			return true
		}
		if preview.Scope != *input.Scope {
			return fail(409, "answer scope changed")
		}
		err = g.projects.GrantAnswers(r.Context(), *managed, preview.Scope)
	case "enable_receipts", "revoke_receipts", "answer":
		if managed == nil || managed.Role == "" || !authorized() {
			return fail(409, "channel inactive")
		}
		if input.Action == "answer" {
			err = g.projectChannels.Answer(r.Context(), *managed, input.Request, input.Answer, authorized)
		} else {
			err = g.projects.SetReceiptGrant(r.Context(), *managed, input.Action == "enable_receipts", input.Until)
		}
	case "connect":
		if index >= 0 && (managed == nil || managed.Platform != input.Setup.Platform) {
			return fail(409, "channel changed")
		}
		err = g.projectChannels.Connect(r.Context(), owner, id, input.Channel, input.Revision, *input.Setup, authorized)
	case "remove":
		if managed == nil {
			return fail(400, "not managed")
		}
		err = g.projects.RemoveChannel(r.Context(), owner, id, input.Channel, input.Revision)
	case "sync":
		if managed == nil || managed.Platform != "github" || managed.Role == "" {
			return fail(400, "not active")
		}
		err = g.projectChannels.Sync(r.Context(), *managed)
	case "configure":
		err = g.projects.SetChannel(r.Context(), owner, id, input.Channel, input.Role, input.Revision)
	case "dismiss":
		err = g.projects.DismissChannelRequest(r.Context(), owner, id, input.Channel, input.Request)
	case "reply":
		err = g.projectChannels.Reply(r.Context(), owner, id, input.Channel, input.Request, authorized)
	default:
		return fail(400, "unsupported channel operation")
	}
	if err != nil {
		code := ""
		switch {
		case errors.Is(err, ai.ErrDeliveryRepository):
			code = "repository"
		case errors.Is(err, ai.ErrWorkerSandbox):
			code = "sandbox"
		case errors.Is(err, ai.ErrDeliveryWorker):
			code = "worker"
		case errors.Is(err, projects.ErrBudget), errors.Is(err, projects.ErrCapacity):
			code = "capacity"
		case errors.Is(err, ai.ErrNotConfigured), errors.Is(err, projectchannels.ErrAnswerModel):
			code = "answer_model"
		case errors.Is(err, projectchannels.ErrAccount):
			code = "account"
		case errors.Is(err, projectchannels.ErrTarget):
			code = "target"
		case errors.Is(err, projectchannels.ErrSender):
			code = "sender"
		case errors.Is(err, projects.ErrInvalid):
			code = "invalid"
		}
		if code != "" {
			writeJSON(w, 422, apiResp{OK: false, Error: "channel configuration failed", ErrorCode: code})
			return true
		}
		return fail(409, "check channel status")
	}
	g.projectChannels.Notify()
	writeJSON(w, 200, apiResp{OK: true, Data: true})
	return true
}
