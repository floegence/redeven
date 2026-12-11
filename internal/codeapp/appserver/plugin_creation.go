package appserver

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/session"
)

const appCreationAPI = "/_redeven_proxy/api/app-creation"

func decodeAppDraftJSON(r *http.Request, out any) error {
	d := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	d.DisallowUnknownFields()
	if err := d.Decode(out); err != nil {
		return plugincreation.ErrInvalid
	}
	if d.Decode(&struct{}{}) != io.EOF {
		return plugincreation.ErrInvalid
	}
	return nil
}
func writeAppDraftResult(w http.ResponseWriter, value any, err error) {
	if err == nil {
		writeJSON(w, 200, apiResp{OK: true, Data: value})
		return
	}
	status := 500
	code := "APP_DRAFT_OPERATION_FAILED"
	switch {
	case errors.Is(err, plugincreation.ErrInvalid):
		status = 400
		code = "APP_DRAFT_INVALID_REQUEST"
	case errors.Is(err, plugincreation.ErrNotFound):
		status = 404
		code = "APP_DRAFT_NOT_FOUND"
	case errors.Is(err, plugincreation.ErrConflict), errors.Is(err, plugincreation.ErrDeleting):
		status = 409
		code = "APP_DRAFT_CONFLICT"
	}
	writeJSON(w, status, apiResp{OK: false, Error: err.Error(), ErrorCode: code})
}
func (g *Server) handleAppCreationAPI(w http.ResponseWriter, r *http.Request) bool {
	if r == nil || !strings.HasPrefix(r.URL.Path, appCreationAPI+"/") {
		return false
	}
	w.Header().Set("Cache-Control", "no-store")
	permission := requiredPermissionRead
	if r.Method != http.MethodGet {
		permission = requiredPermissionFull
	}
	meta, ok := g.requirePermission(w, r, permission)
	if !ok {
		return true
	}
	if g.pluginCreation == nil {
		writeJSON(w, 503, apiResp{OK: false, Error: "App creation unavailable", ErrorCode: "APP_CREATION_UNAVAILABLE"})
		return true
	}
	owner, err := plugincreation.OwnerFromSession(meta)
	if err != nil {
		writeAppDraftResult(w, nil, err)
		return true
	}
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, appCreationAPI+"/"), "/")
	if r.URL.RawQuery != "" {
		writeAppDraftResult(w, nil, plugincreation.ErrConflict)
		return true
	}
	if len(parts) == 1 && parts[0] == "drafts" {
		if r.Method == http.MethodGet {
			v, e := g.pluginCreation.Store.List(r.Context(), owner)
			if e == nil {
				g.presentPluginDrafts(r.Context(), meta, v)
			}
			writeAppDraftResult(w, v, e)
			return true
		}
		if r.Method == http.MethodPost {
			var req struct {
				RequestID string `json:"request_id"`
			}
			if e := decodeAppDraftJSON(r, &req); e != nil {
				writeAppDraftResult(w, nil, e)
				return true
			}
			v, e := g.pluginCreation.Create(r.Context(), meta, req.RequestID)
			writeAppDraftResult(w, v, e)
			return true
		}
	}
	if len(parts) == 2 && parts[0] == "threads" && r.Method == http.MethodGet {
		v, e := g.pluginCreation.Store.ForThread(r.Context(), owner, parts[1])
		writeAppDraftResult(w, v, e)
		return true
	}
	if len(parts) >= 2 && parts[0] == "drafts" {
		id := parts[1]
		d, e := g.pluginCreation.Store.Get(r.Context(), owner, id)
		if e != nil {
			writeAppDraftResult(w, nil, e)
			return true
		}
		if len(parts) == 2 && r.Method == http.MethodGet {
			values := []plugincreation.Draft{d}
			g.presentPluginDrafts(r.Context(), meta, values)
			writeAppDraftResult(w, values[0], nil)
			return true
		}
		if len(parts) == 3 && r.Method == http.MethodPost {
			switch parts[2] {
			case "resume":
				var req struct{}
				if e = decodeAppDraftJSON(r, &req); e == nil {
					d, e = g.pluginCreation.ResumePreparation(r.Context(), meta, id)
					if e == nil && d.LaunchRequestID != "" {
						if g.aiProvider == nil {
							e = errors.New("Flower unavailable")
						} else {
							svc, ctx, _, release, failure := g.aiProvider.AcquireAIService(r.Context())
							if release != nil {
								defer release()
							}
							if failure != nil {
								e = failure
							} else if svc == nil || ctx == nil {
								e = errors.New("Flower unavailable")
							} else {
								d, e = svc.ResumePluginDraft(ctx, meta, id)
							}
						}
					}
				}
				writeAppDraftResult(w, d, e)
				return true
			case "rename":
				var req struct {
					Revision int64  `json:"revision"`
					Title    string `json:"title"`
				}
				if e = decodeAppDraftJSON(r, &req); e == nil {
					d, e = g.pluginCreation.Store.Rename(r.Context(), owner, id, req.Revision, req.Title)
				}
				writeAppDraftResult(w, d, e)
				return true
			case "turns", "delete":
				if g.aiProvider == nil {
					writeJSON(w, 503, apiResp{OK: false, Error: "Flower unavailable"})
					return true
				}
				svc, ctx, _, release, e := g.aiProvider.AcquireAIService(r.Context())
				if release != nil {
					defer release()
				}
				if e != nil || svc == nil || ctx == nil {
					writeJSON(w, 503, apiResp{OK: false, Error: "Flower unavailable"})
					return true
				}
				if parts[2] == "delete" {
					var req struct {
						Revision int64 `json:"revision"`
					}
					if e = decodeAppDraftJSON(r, &req); e == nil {
						d, e = svc.DeletePluginDraft(ctx, meta, id, req.Revision)
					}
					writeAppDraftResult(w, d, e)
					return true
				}
				body, e := decodeAIUserTurnRequest(r.Body)
				if e != nil {
					writeAppDraftResult(w, nil, plugincreation.ErrConflict)
					return true
				}
				scope, capability, e := optionalUploadStagingHeaders(r)
				if e != nil || strings.TrimSpace(body.StagingScopeID) != scope {
					writeAppDraftResult(w, nil, plugincreation.ErrConflict)
					return true
				}
				body.StagingCapability = capability
				if body.Create != nil {
					if body.ThreadID != "" || body.ClientRequestID != "" {
						writeAppDraftResult(w, nil, plugincreation.ErrConflict)
						return true
					}
					body.PluginDraftID = id
				} else {
					if d.ThreadID == "" || body.ThreadID != "" && body.ThreadID != d.ThreadID {
						writeAppDraftResult(w, nil, plugincreation.ErrConflict)
						return true
					}
					body.ThreadID = d.ThreadID
				}
				result, e := svc.SendUserTurn(ctx, meta, body)
				if e != nil {
					writeAIUserTurnError(w, e)
					return true
				}
				writeJSON(w, 202, apiResp{OK: true, Data: result})
				return true
			}
		}
	}
	writeJSON(w, 404, apiResp{OK: false, Error: "not found"})
	return true
}

// The owner-scoped inventory supplies exact thread IDs. Acquire Flower once for
// the list and read summaries only; a failed read remains explicitly unknown.
func (g *Server) presentPluginDrafts(ctx context.Context, meta *session.Meta, drafts []plugincreation.Draft) {
	var svc *ai.Service
	var readCtx context.Context
	for _, draft := range drafts {
		if draft.Lifecycle == "active" && draft.ThreadID != "" && g.aiProvider != nil {
			current, currentCtx, _, release, err := g.aiProvider.AcquireAIService(ctx)
			if release != nil {
				defer release()
			}
			if err == nil && current != nil && currentCtx != nil {
				svc, readCtx = current, currentCtx
			}
			break
		}
	}
	for i, draft := range drafts {
		draft = g.pluginCreation.PresentDraft(ctx, meta, draft)
		runStatus := "idle"
		if draft.Lifecycle == "active" && draft.ThreadID != "" {
			runStatus = "unavailable"
			if svc != nil {
				if summary, err := svc.GetThreadSummary(readCtx, meta, draft.ThreadID); err == nil && summary != nil {
					runStatus = summary.RunStatus
					if summary.QueuedTurnCount > 0 && (runStatus == "idle" || runStatus == "success" || runStatus == "canceled") {
						runStatus = "queued"
					}
				}
			}
		}
		draft.WorkStatus = pluginDraftWorkStatus(draft, runStatus)
		drafts[i] = draft
	}
}

func pluginDraftWorkStatus(draft plugincreation.Draft, runStatus string) string {
	switch {
	case draft.Lifecycle != "active":
		return draft.Lifecycle
	case draft.LaunchPending:
		return "queued"
	case runStatus == "waiting_user" || runStatus == "waiting_approval":
		return runStatus
	case runStatus == "running" || draft.BuildStatus == "running":
		return "running"
	case runStatus == "queued":
		return "queued"
	case runStatus == "unavailable" || draft.BuildStatus == "unavailable":
		return "unavailable"
	case draft.BuildStatus == "failed" || draft.BuildStatus == "interrupted":
		return "failed"
	case runStatus == "idle" && draft.Version != "":
		return "success"
	default:
		return runStatus
	}
}
