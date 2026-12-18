package appserver

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/automation/schedule"
)

const automationAPI = "/_redeven_proxy/api/automation"

func writeAutomation(w http.ResponseWriter, value any, err error) {
	if err == nil {
		writeJSON(w, 200, apiResp{OK: true, Data: value})
		return
	}
	status := 500
	code := "AUTOMATION_FAILED"
	switch {
	case errors.Is(err, automation.ErrNotFound):
		status = 404
		code = "AUTOMATION_NOT_FOUND"
	case errors.Is(err, automation.ErrInvalid):
		status = 400
		code = "AUTOMATION_INVALID"
	case errors.Is(err, automation.ErrUnauthorized):
		status = 403
		code = "AUTOMATION_UNAUTHORIZED"
	case errors.Is(err, automation.ErrConflict), errors.Is(err, automation.ErrUnknown):
		status = 409
		code = "AUTOMATION_CONFLICT"
	}
	var detail *automation.EditError
	var meta any
	if errors.As(err, &detail) {
		meta = detail.InvalidArgumentsMeta()
	}
	writeJSON(w, status, apiResp{OK: false, Error: err.Error(), ErrorCode: code, Meta: meta})
}
func (g *Server) handleAutomationAPI(w http.ResponseWriter, r *http.Request) bool {
	if !strings.HasPrefix(r.URL.Path, automationAPI+"/") {
		return false
	}
	w.Header().Set("Cache-Control", "no-store")
	permission := requiredPermissionRead
	writeRequest := r.Method != http.MethodGet && !(r.Method == http.MethodPost && (strings.HasSuffix(r.URL.Path, "/files") || strings.HasSuffix(r.URL.Path, "/file") || strings.HasSuffix(r.URL.Path, "/file-content") || strings.HasSuffix(r.URL.Path, "/diff")))
	if writeRequest {
		permission = requiredPermissionFull
	}
	meta, ok := g.requirePermission(w, r, permission)
	if !ok {
		return true
	}
	if g.automation == nil {
		writeJSON(w, 503, apiResp{OK: false, Error: "Automation unavailable"})
		return true
	}
	o, err := g.automationOwnerForRequest(r.Context(), meta, r.Header.Values(projectScopeHeader))
	if err != nil {
		automationScopeHTTPError(w, err)
		return true
	}
	r = r.WithContext(automationProjectContext(r.Context(), o))
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, automationAPI+"/"), "/")
	if r.URL.RawQuery != "" {
		query, parseErr := url.ParseQuery(r.URL.RawQuery)
		isHistory := r.Method == http.MethodGet && len(parts) == 3 && parts[0] == "workflows" && (parts[2] == "runs" || parts[2] == "versions")
		isAllRuns := r.Method == http.MethodGet && len(parts) == 1 && parts[0] == "runs"
		isUsage := r.Method == http.MethodGet && len(parts) == 3 && parts[0] == "runs" && parts[2] == "usage"
		valid := parseErr == nil && (isHistory || isAllRuns || isUsage)
		for key, values := range query {
			allowed := key == "before" && !isUsage || isUsage && (key == "sort" || key == "offset") ||
				isAllRuns && (key == "status" || key == "search") ||
				isHistory && parts[2] == "runs" && key == "usage" && query.Get(key) == "1"
			if len(values) != 1 || values[0] == "" || !allowed {
				valid = false
			}
		}
		if !valid {
			writeAutomation(w, nil, automation.ErrInvalid)
			return true
		}
	}
	if o.ProjectID != "" && writeRequest && !archivedProjectAutomationWriteAllowed(r.Method, parts) {
		personal := meta.PersonalOwner()
		if err := g.projects.ProjectExists(r.Context(), personal, o.ProjectID, false); err != nil {
			automationScopeHTTPError(w, err)
			return true
		}
	}
	if len(parts) == 1 && parts[0] == "runs" && r.Method == http.MethodGet {
		query := r.URL.Query()
		v, e := g.automation.AllRunSummaries(r.Context(), o, query.Get("before"), query.Get("status"), query.Get("search"))
		writeAutomation(w, v, e)
		return true
	}
	if len(parts) == 1 && parts[0] == "options" && r.Method == http.MethodGet {
		if g.aiProvider == nil {
			writeAutomation(w, ai.AutomationOptions{Models: []ai.Model{}}, nil)
			return true
		}
		svc, ctx, _, release, e := g.aiProvider.AcquireAIService(r.Context())
		if release != nil {
			defer release()
		}
		if e != nil {
			writeAutomation(w, nil, e)
			return true
		}
		v, e := svc.AutomationOptions(ctx, meta)
		writeAutomation(w, v, e)
		return true
	}
	if len(parts) == 1 && parts[0] == "role-workflows" && r.Method == http.MethodGet {
		items, err := g.automation.ListRoleWorkflows(r.Context(), o)
		writeAutomation(w, items, err)
		return true
	}
	if len(parts) == 1 && parts[0] == "workflows" {
		if r.Method == http.MethodGet {
			v, e := g.automation.ListOverview(r.Context(), o)
			writeAutomation(w, v, e)
			return true
		}
		if r.Method == http.MethodPost {
			var req struct {
				RequestID  string                `json:"request_id"`
				Definition automation.Definition `json:"definition"`
			}
			if err = decodeAppDraftJSON(r, &req); err == nil && req.Definition.Format == automation.FlowFormat {
				var v automation.Workflow
				v, err = g.automation.Create(r.Context(), o, req.RequestID, req.Definition)
				writeAutomation(w, v, err)
			} else {
				writeAutomation(w, nil, automation.ErrInvalid)
			}
			return true
		}
	}
	writeRun := func(run automation.Run, e error) {
		if e != nil {
			writeAutomation(w, nil, e)
			return
		}
		detail, err := g.automation.Detail(r.Context(), o, run)
		if err != nil {
			writeAutomation(w, nil, errors.New("run detail unavailable"))
			return
		}
		writeAutomation(w, detail, nil)
	}
	if len(parts) >= 2 && parts[0] == "workflows" {
		id := parts[1]
		flow, e := g.automation.Get(r.Context(), o, id)
		if e != nil {
			writeAutomation(w, nil, e)
			return true
		}
		if len(parts) == 5 && parts[2] == "requests" && parts[4] == "resolve" && r.Method == http.MethodPost {
			run, err := g.automation.ResolveRequest(r.Context(), o, id, parts[3])
			if run == nil || err != nil {
				writeAutomation(w, map[string]bool{"closed": true}, err)
				return true
			}
			detail, err := g.automation.Detail(r.Context(), o, *run)
			writeAutomation(w, map[string]any{"run": detail, "closed": false}, err)
			return true
		}
		if len(parts) == 4 && parts[2] == "requests" && r.Method == http.MethodGet {
			run, err := g.automation.RunForRequest(r.Context(), o, parts[3])
			if err == nil && run.WorkflowID != id {
				err = automation.ErrNotFound
			}
			writeRun(run, err)
			return true
		}
		if len(parts) == 4 && parts[2] == "trigger-schedule" && r.Method == http.MethodGet {
			if g.automationSchedules == nil {
				writeAutomation(w, nil, automation.ErrNotFound)
			} else {
				v, e := g.automationSchedules.Get(r.Context(), o, id, parts[3])
				writeAutomation(w, v, e)
			}
			return true
		}
		if len(parts) == 3 && (parts[2] == "schedule" || parts[2] == "schedule-history" || parts[2] == "schedule-preview" || parts[2] == "schedule-pause") {
			if g.automationSchedules == nil {
				writeAutomation(w, nil, automation.ErrNotFound)
				return true
			}
			switch {
			case parts[2] == "schedule-pause" && r.Method == http.MethodPost:
				var req struct{ Revision int64 }
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				e = g.automationSchedules.Pause(r.Context(), o, id, req.Revision)
				writeAutomation(w, map[string]bool{"paused": e == nil}, e)
				return true
			case parts[2] == "schedule" && r.Method == http.MethodGet:
				v, e := g.automationSchedules.Get(r.Context(), o, id)
				writeAutomation(w, v, e)
				return true
			case parts[2] == "schedule" && r.Method == http.MethodPost:
				var req automation.ScheduleInput
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				v, e := g.automationSchedules.Save(r.Context(), o, id, req)
				writeAutomation(w, v, e)
				return true
			case parts[2] == "schedule-history" && r.Method == http.MethodGet:
				v, e := g.automationSchedules.Claims(r.Context(), o, id)
				writeAutomation(w, v, e)
				return true
			case parts[2] == "schedule-preview" && r.Method == http.MethodPost:
				var req struct {
					Cadence schedule.Cadence `json:"cadence"`
				}
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				dates := []time.Time{}
				at := time.Now().UTC()
				for range 5 {
					at, e = req.Cadence.Next(at)
					if e != nil {
						break
					}
					dates = append(dates, at)
				}
				if e != nil {
					e = automation.ErrInvalid
				}
				writeAutomation(w, dates, e)
				return true
			}
		}
		if len(parts) == 5 && parts[2] == "triggers" && r.Method == http.MethodPost {
			var req struct {
				Revision   int64           `json:"revision"`
				RequestID  string          `json:"request_id"`
				Version    int64           `json:"version"`
				Enabled    bool            `json:"enabled"`
				Source     string          `json:"source"`
				OccurredAt time.Time       `json:"occurred_at"`
				Input      json.RawMessage `json:"input"`
			}
			if e = decodeAppDraftJSON(r, &req); e != nil {
				writeAutomation(w, nil, automation.ErrInvalid)
				return true
			}
			if parts[4] == "enable" {
				var v automation.Workflow
				if g.automationSchedules != nil {
					v, e = g.automationSchedules.SetTrigger(r.Context(), o, id, parts[3], req.Version, req.Enabled, req.Revision)
				} else {
					v, e = g.automation.SetTrigger(r.Context(), o, id, parts[3], req.Version, req.Enabled, req.Revision)
				}
				writeAutomation(w, v, e)
				return true
			}
			if parts[4] == "invoke" {
				v, e := g.automation.TriggerRun(r.Context(), o, id, parts[3], req.RequestID, req.Version, req.Source, req.OccurredAt, req.Input)
				writeRun(v, e)
				return true
			}
		}
		if len(parts) == 2 && r.Method == http.MethodGet {
			writeAutomation(w, flow, nil)
			return true
		}
		if len(parts) == 3 && parts[2] == "runs" && r.Method == http.MethodGet {
			v, e := g.automation.RunSummaries(r.Context(), o, id, r.URL.Query().Get("before"))
			if e == nil && r.URL.Query().Get("usage") == "1" && len(v.Items) > 0 && g.aiProvider != nil {
				svc, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
				if release != nil {
					defer release()
				}
				if err == nil && svc != nil {
					_ = svc.AutomationHistoryUsage(ctx, meta, id, v.Items)
				}
			}
			writeAutomation(w, v, e)
			return true
		}
		if len(parts) == 3 && parts[2] == "versions" && r.Method == http.MethodGet {
			var before int64
			if raw := r.URL.Query().Get("before"); raw != "" {
				before, e = strconv.ParseInt(raw, 10, 64)
				if e != nil || before < 1 {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
			}
			v, e := g.automation.Versions(r.Context(), o, id, before)
			writeAutomation(w, v, e)
			return true
		}
		if len(parts) == 4 && parts[2] == "versions" && r.Method == http.MethodGet {
			version, err := strconv.ParseInt(parts[3], 10, 64)
			if err != nil || version < 1 {
				writeAutomation(w, nil, automation.ErrInvalid)
				return true
			}
			v, e := g.automation.Publication(r.Context(), o, id, version)
			writeAutomation(w, v, e)
			return true
		}
		if len(parts) == 3 && parts[2] == "latest-edit" && r.Method == http.MethodGet {
			receipt, err := g.automation.LatestEdit(r.Context(), o, id)
			writeAutomation(w, receipt, err)
			return true
		}
		if len(parts) == 4 && parts[2] == "edits" && r.Method == http.MethodGet {
			receipt, err := g.automation.EditReceipt(r.Context(), o, id, parts[3])
			writeAutomation(w, receipt, err)
			return true
		}
		if len(parts) == 3 && r.Method == http.MethodPost {
			switch parts[2] {
			case "restore-version":
				var req automation.RestoreVersionRequest
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
				} else {
					v, e := g.automation.RestoreVersion(r.Context(), o, id, req)
					writeAutomation(w, v, e)
				}
				return true
			case "edit":
				var req automation.EditRequest
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
				} else {
					receipt, err := g.automation.Edit(r.Context(), o, id, req)
					writeAutomation(w, receipt, err)
				}
				return true
			case "undo-edit":
				var req automation.UndoEditRequest
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
				} else {
					receipt, err := g.automation.UndoEdit(r.Context(), o, id, req)
					writeAutomation(w, receipt, err)
				}
				return true
			case "review-edits":
				var req automation.DraftReviewRequest
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
				} else if req.ExpectedRevision != flow.Revision {
					writeAutomation(w, nil, automation.ErrConflict)
				} else {
					writeAutomation(w, automation.ReviewDraft(flow.Definition, req), nil)
				}
				return true
			case "diff":
				var req struct {
					Before automation.Definition `json:"before"`
					After  automation.Definition `json:"after"`
				}
				// Two valid 4 MiB publication snapshots plus the request envelope.
				decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, (8<<20)+1024))
				decoder.DisallowUnknownFields()
				if e = decoder.Decode(&req); e != nil || decoder.Decode(&struct{}{}) != io.EOF {
					writeAutomation(w, nil, automation.ErrInvalid)
				} else {
					writeAutomation(w, automation.DiffDefinitions(req.Before, req.After), nil)
				}
				return true

			case "archive":
				var req struct {
					Revision int64 `json:"revision"`
				}
				if e = decodeAppDraftJSON(r, &req); e == nil {
					flow, e = g.automation.Archive(r.Context(), o, id, req.Revision)
				}
				writeAutomation(w, flow, e)
				return true
			case "save":
				var req struct {
					Revision   int64                 `json:"revision"`
					Definition automation.Definition `json:"definition"`
				}
				if e = decodeAppDraftJSON(r, &req); e == nil {
					if flow.Plugin == nil && req.Definition.Format != automation.FlowFormat {
						writeAutomation(w, nil, automation.ErrInvalid)
						return true
					}
					flow, e = g.automation.Save(r.Context(), o, id, req.Revision, req.Definition)
				}
				writeAutomation(w, flow, e)
				return true
			case "validate":
				var req struct {
					Definition automation.Definition `json:"definition"`
				}
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
				} else {
					issues := req.Definition.Validate()
					if g.aiProvider != nil {
						svc, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
						if release != nil {
							defer release()
						}
						if err != nil {
							writeAutomation(w, nil, err)
							return true
						}
						modelIssues, err := svc.AutomationModelIssues(ctx, meta, req.Definition)
						if err != nil {
							writeAutomation(w, nil, err)
							return true
						}
						issues = append(issues, modelIssues...)
					}
					writeAutomation(w, issues, nil)
				}
				return true
			case "publish":
				var req struct {
					Plans           map[string]automation.PlanDecision `json:"plans,omitempty"`
					ExportDirectory string                             `json:"export_directory,omitempty"`
					Revision        int64                              `json:"revision"`
					Tools           []string                           `json:"tools"`
					ExpiresAt       time.Time                          `json:"expires_at"`
				}
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				if g.aiProvider == nil {
					needsFlower := len(req.Tools) != 0
					for _, node := range flow.Definition.AllNodes() {
						needsFlower = needsFlower || node.Kind == "agent" || node.Kind == "task" || node.Kind == "parallel"
					}
					if needsFlower {
						writeAutomation(w, nil, automation.ErrUnauthorized)
						return true
					}
				}
				if g.aiProvider != nil {
					svc, ctx, _, release, validationErr := g.aiProvider.AcquireAIService(r.Context())
					if release != nil {
						defer release()
					}
					if validationErr == nil {
						var options []ai.AutomationToolOption
						if flow.Plugin == nil && slices.ContainsFunc(req.Tools, func(name string) bool { return strings.HasPrefix(name, "mcp_") }) {
							options, validationErr = svc.WorkflowExtensionTools(ctx, meta, flow.ID)
						}
						if validationErr == nil {
							validationErr = svc.ValidateAutomationPublication(ctx, meta, flow.Definition, req.Tools, options...)
						}
					}
					if validationErr != nil {
						writeAutomation(w, nil, validationErr)
						return true
					}
				}
				authority, err := automation.PublicationAuthorityForOwner(meta, g.configPath, o)
				if err != nil {
					writeAutomation(w, nil, err)
					return true
				}
				grant := automation.Grant{Enabled: true, Tools: req.Tools, ExpiresAt: req.ExpiresAt, Model: flow.Definition.Model, WorkingDirectory: flow.Definition.WorkingDirectory, Authority: authority}
				grant.ExportDirectory = req.ExportDirectory
				v, e := g.automation.Publish(r.Context(), o, id, req.Revision, grant, req.Plans)
				writeAutomation(w, v, e)
				return true
			case "revoke":
				var req struct{}
				if e = decodeAppDraftJSON(r, &req); e == nil {
					e = g.automation.Revoke(r.Context(), o, id)
				}
				writeAutomation(w, map[string]bool{"revoked": e == nil}, e)
				return true
			case "run":
				var req struct {
					RequestID   string          `json:"request_id"`
					Version     int64           `json:"version"`
					Purpose     string          `json:"purpose"`
					Entry       string          `json:"entry,omitempty"`
					Input       json.RawMessage `json:"input,omitempty"`
					ScheduledAt time.Time       `json:"scheduled_at"`
				}
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				v, e := g.automation.CreateRunWithInput(r.Context(), o, id, req.RequestID, req.Version, req.Purpose, req.ScheduledAt, req.Entry, req.Input)
				writeRun(v, e)
				return true
			case "designer-turns":
				if g.aiProvider == nil {
					writeAutomation(w, nil, errors.New("Redi unavailable"))
					return true
				}
				body, e := decodeAIUserTurnRequest(r.Body)
				if e != nil || strings.TrimSpace(body.ThreadID) != "" {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				scope, capability, e := optionalUploadStagingHeaders(r)
				if e != nil || strings.TrimSpace(body.StagingScopeID) != scope {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				body.StagingCapability = capability
				svc, ctx, _, release, e := g.aiProvider.AcquireAIService(r.Context())
				if release != nil {
					defer release()
				}
				if e != nil {
					writeAutomation(w, nil, e)
					return true
				}
				ctx = automationProjectContext(ctx, o)
				result, e := svc.SendAutomationDesignerTurn(ctx, meta, id, body)
				if e != nil {
					writeAIUserTurnError(w, e)
					return true
				}
				writeJSON(w, http.StatusAccepted, apiResp{OK: true, Data: result})
				return true
			case "designer":
				var req struct{}
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				if g.aiProvider == nil {
					writeAutomation(w, nil, errors.New("Redi unavailable"))
					return true
				}
				svc, ctx, _, release, e := g.aiProvider.AcquireAIService(r.Context())
				if release != nil {
					defer release()
				}
				if e != nil {
					writeAutomation(w, nil, e)
					return true
				}
				v, e := svc.PrepareAutomationDesigner(ctx, meta, id)
				writeAutomation(w, v, e)
				return true
			}
		}
	}
	if len(parts) == 3 && parts[0] == "runs" && parts[2] == "usage" && r.Method == http.MethodGet {
		w.Header().Set("Cache-Control", "no-store")
		if g.aiProvider == nil {
			writeAutomation(w, nil, errors.New("Redi unavailable"))
			return true
		}
		var offset int
		if raw := r.URL.Query().Get("offset"); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n < 0 {
				writeAutomation(w, nil, automation.ErrInvalid)
				return true
			}
			offset = n
		}
		svc, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if release != nil {
			defer release()
		}
		if err != nil {
			writeAutomation(w, nil, err)
			return true
		}
		if svc == nil {
			writeAutomation(w, nil, errors.New("Redi unavailable"))
			return true
		}
		v, err := svc.AutomationRunUsage(ctx, meta, parts[1], r.URL.Query().Get("sort"), offset)
		writeAutomation(w, v, err)
		return true
	}
	if len(parts) >= 2 && parts[0] == "runs" {
		id := parts[1]
		run, e := g.automation.Run(r.Context(), o, id)
		if e != nil {
			writeAutomation(w, nil, e)
			return true
		}
		if len(parts) == 2 && r.Method == http.MethodGet {
			writeRun(run, nil)
			return true
		}
		if len(parts) == 4 && r.Method == http.MethodGet {
			if parts[2] == "instructions" {
				node, ok := run.Node(parts[3])
				if !ok {
					writeAutomation(w, nil, automation.ErrNotFound)
					return true
				}
				writeAutomation(w, map[string]any{"instruction": node.Instruction, "references": node.References}, nil)
				return true
			}
			if parts[2] == "evidence" {
				for _, c := range run.Contributions {
					if c.ID == parts[3] {
						writeAutomation(w, c, nil)
						return true
					}
				}
			}
			if parts[2] == "results" {
				for _, a := range run.Attempts {
					if a.ID == parts[3] {
						writeAutomation(w, a.Result, nil)
						return true
					}
				}
			}
		}
		if len(parts) == 3 && parts[2] == "presentations" && r.Method == http.MethodGet {
			if g.aiProvider == nil || len(run.Attempts) == 0 {
				writeAutomation(w, []ai.AutomationPresentation{}, nil)
				return true
			}
			svc, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
			if release != nil {
				defer release()
			}
			if err != nil {
				writeAutomation(w, nil, err)
				return true
			}
			v, err := svc.AutomationPresentations(ctx, meta, run)
			writeAutomation(w, v, err)
			return true
		}
		if len(parts) == 5 && parts[2] == "attempts" && parts[4] == "context" && r.Method == http.MethodGet {
			if g.aiProvider == nil {
				writeAutomation(w, nil, automation.ErrNotFound)
				return true
			}
			svc, ctx, _, release, e := g.aiProvider.AcquireAIService(r.Context())
			if release != nil {
				defer release()
			}
			if e != nil {
				writeAutomation(w, nil, e)
				return true
			}
			v, e := svc.AutomationContextReceipt(ctx, meta, id, parts[3])
			writeAutomation(w, v, e)
			return true
		}
		if len(parts) == 3 && parts[2] == "artifacts" && r.Method == http.MethodGet {
			writeAutomation(w, run.Artifacts, nil)
			return true
		}
		if len(parts) == 4 && parts[2] == "artifacts" && r.Method == http.MethodGet {
			for _, artifact := range run.Artifacts {
				if artifact.ID == parts[3] {
					w.Header().Set("Content-Type", "text/html; charset=utf-8")
					w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'")
					w.Header().Set("X-Content-Type-Options", "nosniff")
					w.Header().Set("Content-Disposition", "attachment; filename=report.html")
					_, _ = w.Write([]byte(artifact.Content))
					return true
				}
			}
			writeAutomation(w, nil, automation.ErrNotFound)
			return true
		}
		if len(parts) == 3 && r.Method == http.MethodPost && (parts[2] == "files" || parts[2] == "file" || parts[2] == "file-content") {
			var req struct {
				Path   string `json:"path"`
				Offset int64  `json:"offset,omitempty"`
			}
			if e = decodeAppDraftJSON(r, &req); e != nil {
				writeAutomation(w, nil, automation.ErrInvalid)
				return true
			}
			if parts[2] == "files" {
				v, e := g.automation.Files(r.Context(), o, id, req.Path)
				writeAutomation(w, v, e)
				return true
			}
			f, e := g.automation.File(r.Context(), o, id, req.Path)
			if e != nil {
				writeAutomation(w, nil, e)
				return true
			}
			defer f.Close()
			if parts[2] == "file-content" {
				chunk, err := ai.ReadFlowerFileChunk(f, req.Offset)
				if errors.Is(err, ai.ErrFlowerFileOffset) {
					err = automation.ErrInvalid
				}
				writeAutomation(w, chunk, err)
				return true
			}
			w.Header().Set("Content-Type", "application/octet-stream")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filepath.Base(req.Path)))
			_, _ = io.Copy(w, f)
			return true
		}
		if len(parts) == 3 && r.Method == http.MethodPost {
			switch parts[2] {
			case "cancel":
				var req struct{}
				if e = decodeAppDraftJSON(r, &req); e == nil {
					run, e = g.automation.RequestCancel(r.Context(), o, id)
				}
				writeRun(run, e)
				return true
			case "retry":
				var req automation.RetryRequest
				if e = decodeAppDraftJSON(r, &req); e == nil {
					run, e = g.automation.Retry(r.Context(), o, id, req)
				}
				writeRun(run, e)
				return true
			case "resume":
				var req struct {
					AttemptID string          `json:"attempt_id"`
					Event     string          `json:"event"`
					Input     json.RawMessage `json:"input"`
				}
				if e = decodeAppDraftJSON(r, &req); e == nil {
					if len(req.Input) == 0 {
						req.Input = json.RawMessage(`{}`)
					}
					run, e = g.automation.ResumeWait(r.Context(), o, id, req.AttemptID, req.Event, req.Input)
				}
				writeRun(run, e)
				return true
			case "approve":
				var req struct {
					AttemptID string `json:"attempt_id"`
				}
				if e = decodeAppDraftJSON(r, &req); e == nil {
					run, e = g.automation.Approve(r.Context(), o, id, req.AttemptID)
				}
				writeRun(run, e)
				return true
			case "context":
				var req automation.ContextQuery
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				page, err := run.Evidence("", req)
				if req.View == "" { // Original revision-only readers expect an array.
					writeAutomation(w, page.Contributions, err)
				} else {
					writeAutomation(w, page, err)
				}
				return true
			case "impact":
				var req struct {
					Target string `json:"target"`
				}
				if e = decodeAppDraftJSON(r, &req); e != nil {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				ids := run.Impact(req.Target)
				if len(ids) == 0 {
					writeAutomation(w, nil, automation.ErrInvalid)
					return true
				}
				writeAutomation(w, map[string]any{"steps": ids, "revision": run.Revision}, nil)
				return true
			case "contribute":
				var req struct {
					Revision int64  `json:"revision"`
					Target   string `json:"target,omitempty"`
					ID       string `json:"id"`
					Text     string `json:"text"`
					Basis    int64  `json:"basis"`
				}
				if e = decodeAppDraftJSON(r, &req); e == nil {
					run, e = g.automation.Contribute(r.Context(), o, id, automation.Contribution{ID: req.ID, Target: req.Target, Kind: "requirement", Text: req.Text, Basis: req.Basis, Data: json.RawMessage(`{}`)}, req.Revision)
				}
				writeRun(run, e)
				return true
			}
		}
	}
	writeAutomation(w, nil, automation.ErrNotFound)
	return true
}

func archivedProjectAutomationWriteAllowed(method string, parts []string) bool {
	if method != http.MethodPost || len(parts) != 3 {
		return false
	}
	if parts[0] == "runs" && parts[2] == "cancel" {
		return true
	}
	return parts[0] == "workflows" && (parts[2] == "schedule-pause" || parts[2] == "archive")
}
