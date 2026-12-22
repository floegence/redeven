package appserver

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/documents"
	"github.com/google/uuid"
)

const docsPath = "/_redeven_proxy/api/docs"
const docsScopeHeader = "X-Redeven-Docs-Scope"

func (g *Server) handleDocuments(w http.ResponseWriter, r *http.Request) bool {
	if r.URL.Path != docsPath && !strings.HasPrefix(r.URL.Path, docsPath+"/") {
		return false
	}
	w.Header().Set("Cache-Control", "private, no-store")
	fail := func(code int) bool { writeJSON(w, code, apiResp{OK: false, Error: http.StatusText(code)}); return true }
	meta, ok := g.requirePermission(w, r, requiredPermissionRead)
	if !ok {
		return true
	}
	owner := meta.PersonalOwner()
	live := func() bool {
		return r.Context().Err() == nil && meta.RestoredPersonalOwner == nil && (meta.ChannelID != LocalUIChannelID || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current())
	}
	if owner.User == "" || owner.Environment == "" || owner.Namespace == "" || !live() {
		return fail(403)
	}
	// Fence in-flight requests to the identity that opened the editor. The
	// header confers no authority. Document access is checked inside the store.
	if len(r.Header.Values(docsScopeHeader)) != 1 || r.Header.Get(docsScopeHeader) != uiCacheScope(meta) {
		return fail(403)
	}
	if g.documents == nil {
		return fail(503)
	}
	if r.URL.RawQuery != "" {
		return fail(400)
	}
	path := strings.TrimPrefix(r.URL.Path, docsPath)
	if r.Method != "GET" && path != "/join" && !(path == "/search" && r.Method == "POST") && !requireSessionPermission(w, meta, requiredPermissionWrite) {
		return true
	}
	ctx := r.Context()
	decode := func(v any) bool { return decodeStrictJSON(http.MaxBytesReader(w, r.Body, 4<<20), v) == nil }
	var data any
	var err error
	switch {
	case r.Method == "POST" && path == "/xlsx":
		raw, e := io.ReadAll(http.MaxBytesReader(w, r.Body, documents.MaxExcelUpload))
		if e != nil {
			return fail(413)
		}
		data, err = documents.ImportExcel(raw)
	case r.Method == "POST" && path == "/spaces":
		var change documents.SpaceChange
		if !decode(&change) {
			return fail(400)
		}
		if !live() {
			return fail(403)
		}
		data, err = g.documents.ChangeSpace(ctx, owner, change)
	case r.Method == "GET" && strings.HasPrefix(path, "/spaces/"):
		data, err = g.documents.TeamMembers(ctx, owner, strings.TrimPrefix(path, "/spaces/"))
	case r.Method == "GET" && strings.HasPrefix(path, "/inbox/"):
		scope, value, _ := strings.Cut(strings.TrimPrefix(path, "/inbox/"), "/")
		before, e := strconv.ParseInt(value, 10, 64)
		if e != nil || (scope != "unread" && scope != "all") {
			return fail(400)
		}
		data, err = g.documents.Inbox(ctx, owner, before, scope == "unread")
	case r.Method == "POST" && path == "/inbox":
		var change struct {
			Seq int64 `json:"seq"`
			All bool  `json:"all"`
		}
		if !decode(&change) {
			return fail(400)
		}
		if !live() {
			return fail(403)
		}
		err = g.documents.MarkSeen(ctx, owner, change.Seq, change.All)
		data = struct{}{}
	case r.Method == "GET" && path == "":
		data, err = g.documents.List(ctx, owner, "", 0)
	case r.Method == "POST" && path == "/search":
		var in documents.SearchQuery
		if !decode(&in) {
			return fail(400)
		}
		data, err = g.documents.Search(ctx, owner, in, 40)
	case r.Method == "GET" && path == "/library":
		data, err = g.documents.Library(ctx, owner)
	case (r.Method == "PUT" || r.Method == "DELETE") && strings.HasPrefix(path, "/folders/"):
		var change struct {
			Previous string `json:"previous"`
			Name     string `json:"name"`
		}
		if !decode(&change) || (r.Method == "DELETE") != (strings.TrimSpace(change.Name) == "") {
			return fail(400)
		}
		if !live() {
			return fail(403)
		}
		err = g.documents.ChangeFolder(ctx, owner, strings.TrimPrefix(path, "/folders/"), change.Previous, change.Name)
		data = struct{}{}
	case r.Method == "GET" && path == "/events":
		g.documentEvents(w, r, owner, live, "", "")
		return true
	case r.Method == "POST" && path == "/join":
		var in struct {
			Code string `json:"code"`
		}
		if !decode(&in) {
			return fail(400)
		}
		if !live() {
			return fail(403)
		}
		data, err = g.documents.Join(ctx, owner, in.Code)
	default:
		id, action, _ := strings.Cut(strings.TrimPrefix(path, "/"), "/")
		if uuid.Validate(id) != nil {
			return fail(404)
		}
		switch {
		case r.Method == "GET" && strings.HasPrefix(action, "xlsx/"):
			rev, e := strconv.ParseInt(strings.TrimPrefix(action, "xlsx/"), 10, 64)
			if e != nil || rev < 1 {
				return fail(400)
			}
			doc, e := g.documents.Read(ctx, owner, id, 0)
			if e != nil || doc.Workbook == nil {
				return fail(404)
			}
			if doc.Revision != rev {
				return fail(409)
			}
			file, e := doc.Workbook.ExportExcel()
			if e != nil {
				return fail(422)
			}
			latest, e := g.documents.Read(ctx, owner, id, 0)
			if !live() || e != nil || latest.Grant != doc.Grant || latest.Revision != rev {
				return fail(409)
			}
			w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
			w.Header().Set("Content-Disposition", `attachment; filename="workbook.xlsx"`)
			_, _ = w.Write(file)
			return true
		case r.Method == "GET" && strings.HasPrefix(action, "events/"):
			client := strings.TrimPrefix(action, "events/")
			if uuid.Validate(client) != nil {
				return fail(400)
			}
			g.documentEvents(w, r, owner, live, id, client)
			return true
		case r.Method == "POST" && action == "cursor":
			var c struct {
				documents.Cursor
				Client string `json:"client"`
			}
			if !decode(&c) {
				return fail(400)
			}
			if !live() {
				return fail(403)
			}
			err = g.documents.Move(ctx, owner, id, c.Client, c.Cursor)
			data = struct{}{}
		case r.Method == "GET" && (action == "directory" || strings.HasPrefix(action, "directory/")):
			_, thread, _ := strings.Cut(action, "/")
			data, err = g.documents.Directory(ctx, owner, id, thread)
		case r.Method == "GET" && strings.HasPrefix(action, "revisions/"):
			value := strings.TrimPrefix(action, "revisions/")
			if uuid.Validate(value) == nil {
				data, err = g.documents.Revisions(ctx, owner, id, value, 0)
			} else {
				before, e := strconv.ParseInt(value, 10, 64)
				if e != nil {
					return fail(400)
				}
				data, err = g.documents.Revisions(ctx, owner, id, "", before)
			}
		case r.Method == "POST" && action == "revisions":
			var change documents.RevisionChange
			if !decode(&change) {
				return fail(400)
			}
			if !live() {
				return fail(403)
			}
			err = g.documents.ChangeRevision(ctx, owner, id, change)
			data = struct{}{}
		case r.Method == "GET" && action == "members":
			data, err = g.documents.Members(ctx, owner, id)
		case r.Method == "PUT" && action == "members":
			var change struct {
				Grant string `json:"grant"`
				Role  string `json:"role"`
			}
			if !decode(&change) {
				return fail(400)
			}
			if !live() {
				return fail(403)
			}
			err = g.documents.ChangeMember(ctx, owner, id, change.Grant, change.Role)
			data = struct{}{}
		case r.Method == "PUT" && action == "name":
			var change struct {
				Name *string `json:"name"`
			}
			if !decode(&change) || change.Name == nil {
				return fail(400)
			}
			if !live() {
				return fail(403)
			}
			err = g.documents.SetName(ctx, owner, id, *change.Name)
			data = struct{}{}
		case r.Method == "GET" && action == "comments":
			data, err = g.documents.Discussions(ctx, owner, id)
		case r.Method == "GET" && strings.HasPrefix(action, "comments/"):
			thread, value, _ := strings.Cut(strings.TrimPrefix(action, "comments/"), "/")
			before, e := strconv.Atoi(value)
			if e != nil || uuid.Validate(thread) != nil {
				return fail(400)
			}
			data, err = g.documents.Replies(ctx, owner, id, thread, before)
		case r.Method == "POST" && action == "comments":
			var input documents.CommentChange
			if !decode(&input) {
				return fail(400)
			}
			if !live() {
				return fail(403)
			}
			err = g.documents.Discuss(ctx, owner, id, input)
			data = struct{}{}
		case r.Method == "POST" && action == "organize":
			var change documents.PlacementChange
			if !decode(&change) {
				return fail(400)
			}
			if !live() {
				return fail(403)
			}
			err = g.documents.Organize(ctx, owner, id, change)
			data = struct{}{}
		case action == "writing" || strings.HasPrefix(action, "writing/"):
			if !requireSessionPermission(w, meta, requiredPermissionFull) {
				return true
			}
			if r.Method == "GET" && action == "writing" {
				data, err = g.documents.Writings(ctx, owner, id)
				break
			}
			thread, num, hasNum := strings.Cut(strings.TrimPrefix(action, "writing/"), "/")
			if uuid.Validate(thread) != nil {
				return fail(400)
			}
			n := 0
			if hasNum {
				v, e := strconv.Atoi(num)
				if e != nil || v < 1 {
					return fail(400)
				}
				n = v
			}
			if r.Method == "GET" {
				data, err = g.documents.Writing(ctx, owner, id, thread, n)
			} else if r.Method == "DELETE" && hasNum {
				err = g.documents.DeleteWriting(ctx, owner, id, thread, n)
				data = struct{}{}
			} else {
				return fail(405)
			}
		case r.Method == "GET" && action == "":
			data, err = g.documents.Read(ctx, owner, id, 0)
		case (r.Method == "GET" || r.Method == "DELETE") && strings.HasPrefix(action, "proposal/"):
			proposal := strings.TrimPrefix(action, "proposal/")
			if uuid.Validate(proposal) != nil {
				return fail(400)
			}
			if r.Method == "GET" {
				data, err = g.documents.Review(ctx, owner, id, proposal)
			} else {
				data, err = g.documents.Dismiss(ctx, owner, id, proposal)
			}
		case r.Method == "GET" && strings.HasPrefix(action, "version/"):
			version, e := strconv.ParseInt(strings.TrimPrefix(action, "version/"), 10, 64)
			if e != nil || version < 1 {
				return fail(400)
			}
			data, err = g.documents.Read(ctx, owner, id, version)
		case r.Method == "GET" && strings.HasPrefix(action, "history/"):
			before, e := strconv.ParseInt(strings.TrimPrefix(action, "history/"), 10, 64)
			if e != nil {
				return fail(400)
			}
			data, err = g.documents.List(ctx, owner, id, before)
		case r.Method == "PUT" && action == "":
			var in documents.Change
			if !decode(&in) {
				return fail(400)
			}
			if !live() {
				return fail(403)
			}
			if in.CellReview != nil && !requireSessionPermission(w, meta, requiredPermissionFull) {
				return true
			}
			data, err = g.documents.Save(ctx, owner, id, in)
		case r.Method == "POST" && action == "invite":
			var in struct {
				Editable *bool  `json:"editable"`
				Role     string `json:"role"`
			}
			if !decode(&in) {
				return fail(400)
			}
			if !live() {
				return fail(403)
			}
			if in.Editable != nil && in.Role != "" {
				return fail(400)
			}
			if in.Role == "" {
				data, err = g.documents.Invite(ctx, owner, id, in.Editable != nil && *in.Editable)
			} else {
				data, err = g.documents.InviteRole(ctx, owner, id, in.Role)
			}
		case r.Method == "DELETE" && action == "access":
			err = g.documents.Revoke(ctx, owner, id)
			data = struct{}{}
		case r.Method == "GET" && action == "links":
			data, err = g.documents.Connections(ctx, owner, id)
		case action == "joint" && r.Method != "POST":
			if !requireSessionPermission(w, meta, requiredPermissionFull) {
				return true
			}
			if r.Method == "GET" {
				data, err = g.documents.Joint(ctx, owner, id)
				break
			}
			var review struct {
				ID       string           `json:"id"`
				Selected map[string][]int `json:"selected"`
			}
			if !decode(&review) || uuid.Validate(review.ID) != nil {
				return fail(400)
			}
			if !live() {
				return fail(403)
			}
			switch r.Method {
			case "DELETE":
				err = g.documents.DismissJoint(ctx, owner, id, review.ID)
				data = struct{}{}
			case "PUT":
				data, err = g.documents.ApplyJoint(ctx, owner, id, review.ID, review.Selected)
			default:
				return fail(405)
			}
		case r.Method == "POST" && (action == "suggest" || action == "joint" || action == "dashboard"):
			if !requireSessionPermission(w, meta, requiredPermissionFull) {
				return true
			}
			var in struct {
				Results   map[string]string               `json:"results,omitempty"`
				Signals   map[string]documents.SeriesHint `json:"signals,omitempty"`
				Clean     bool                            `json:"clean,omitempty"`
				Pivot     bool                            `json:"pivot,omitempty"`
				Chart     bool                            `json:"chart,omitempty"`
				Formulas  bool                            `json:"formulas,omitempty"`
				Grant     string                          `json:"grant,omitempty"`
				Thread    *documents.WritingScope         `json:"thread,omitempty"`
				Revision  int64                           `json:"revision"`
				Request   string                          `json:"request"`
				Selection *string                         `json:"selection"`
				Ask       bool                            `json:"ask"`
				Auto      bool                            `json:"auto"`
				History   []ai.DocumentExchange           `json:"history,omitempty"`
			}
			var spec documents.DashboardRequest
			var analysis documents.DashboardContext
			var joint documents.JointRequest
			var turn ai.DocumentTurn
			var source string
			if action == "dashboard" {
				if !decode(&spec) {
					return fail(400)
				}
				analysis, err = g.documents.DashboardContext(ctx, owner, id, spec)
				if err != nil {
					break
				}
				turn.Dashboard = analysis.Source.Headers()
				turn.Design = analysis.Design
				turn.History = analysis.History
				turn.Request = spec.Request
			} else if action == "joint" {
				if !decode(&joint) {
					return fail(400)
				}
				turn.Sources, err = g.documents.JointContext(ctx, owner, id, joint)
				if err != nil {
					break
				}
				turn.Request = joint.Request
				turn.Ask = true
				for _, p := range turn.Sources {
					if p.Edit {
						turn.Ask = false
					}
				}
			} else {
				if !decode(&in) {
					return fail(400)
				}
				// A proposal has no write authority. It must still refer to a live editable revision.
				doc, e := g.documents.Read(ctx, owner, id, 0)
				if e != nil || !doc.Editable || doc.Dashboard {
					return fail(404)
				}
				if doc.Revision != in.Revision {
					return fail(409)
				}
				if doc.Spreadsheet {
					if in.Thread == nil || in.Thread.Kind != "cells" || in.Selection != nil || in.History != nil {
						return fail(400)
					}
					if in.Grant != doc.Grant {
						return fail(409)
					}
					turn.Cells, err = in.Thread.SheetContext(doc.Workbook, in.Results)
					if err != nil {
						break
					}
					if in.Signals != nil {
						if !in.Ask {
							return fail(400)
						}
						if err = turn.Cells.WithSignals(in.Signals); err != nil {
							break
						}
					}
					turn.Formulas = in.Formulas
					turn.Pivot = in.Pivot
					turn.Clean = in.Clean
					if in.Clean && (in.Ask || in.Formulas || in.Chart || in.Pivot) {
						return fail(400)
					}
					turn.Chart = in.Chart
					if (in.Chart || in.Pivot) && (in.Chart && in.Pivot || in.Ask || in.Formulas) {
						return fail(400)
					}
				} else if in.Clean || in.Pivot || in.Chart || in.Formulas || in.Signals != nil || in.Results != nil || in.Grant != "" {
					return fail(400)
				}
				source = doc.Markdown
				if in.Selection != nil {
					source = *in.Selection
					if source == "" {
						return fail(400)
					}
				}
				if in.Thread != nil {
					if in.Thread.Revision != in.Revision || in.Selection != nil || in.History != nil {
						return fail(400)
					}
					source, in.History, err = g.documents.WritingContext(ctx, owner, id, *in.Thread)
					if err != nil {
						break
					}
				}
				if len(source) > 64<<10 {
					return fail(413)
				}
				if in.Auto && (in.Thread == nil || doc.Spreadsheet || in.Ask) {
					return fail(400)
				}
				turn.Request, turn.Ask, turn.Auto, turn.History = in.Request, in.Ask, in.Auto, in.History
				if turn.Cells == nil {
					turn.Passage = source
				}
			}
			if !turn.Valid() {
				return fail(400)
			}
			if g.aiProvider == nil {
				return fail(503)
			}
			limit, cancel := context.WithTimeout(ctx, 90*time.Second)
			defer cancel()
			service, lease, _, release, e := g.aiProvider.AcquireAIService(limit)
			if release != nil {
				defer release()
			}
			if e != nil || service == nil || release == nil || lease == nil {
				return fail(503)
			}
			current := func() bool {
				if !live() {
					return false
				}
				if action == "dashboard" {
					_, e := g.documents.DashboardContext(lease, owner, id, spec)
					return e == nil
				}
				if action == "joint" {
					_, e := g.documents.JointContext(lease, owner, id, joint)
					return e == nil
				}
				snapshot, e := g.documents.Read(lease, owner, id, 0)
				return e == nil && snapshot.Editable && snapshot.Revision == in.Revision && (turn.Cells == nil || snapshot.Grant == in.Grant)
			}
			suggestion, e := service.SuggestDocument(lease, meta, turn, current)
			if !current() {
				return fail(409)
			}
			if e != nil {
				if errors.Is(e, ai.ErrNotConfigured) {
					return fail(503)
				}
				return fail(502)
			}
			if turn.Auto {
				suggestion, in.Ask, e = ai.ParseWritingReply(suggestion)
				if e != nil {
					return fail(502)
				}
			}
			if action == "dashboard" {
				plan, e := analysis.Source.Propose(suggestion)
				if e != nil {
					return fail(502)
				}
				if spec.Thread != nil {
					if analysis.Design != nil && len(plan.Board.Cards) == len(analysis.Design.Cards) {
						plan.Board.PreserveLayout(analysis.Design.Cards)
					}
					err = g.documents.AppendDashboard(lease, owner, id, spec, plan)
					raw, _ := json.Marshal(plan.Board.Design())
					data = map[string]string{"edits": string(raw)}
					break
				}
				data = plan
				break
			}
			if action == "joint" {
				answer, drafts, e := turn.JointResult(suggestion)
				if e != nil {
					return fail(502)
				}
				data, err = g.documents.StageJoint(lease, owner, id, joint, answer, drafts)
				break
			}
			if turn.Cells != nil && !in.Ask {
				doc, e := g.documents.Read(lease, owner, id, 0)
				if e != nil || doc.Revision != in.Revision || doc.Grant != in.Grant {
					return fail(409)
				}
				if in.Pivot {
					p, e := in.Thread.PivotProposal(doc.Workbook, suggestion)
					if e != nil {
						return fail(502)
					}
					suggestion = p.Proposal()
				} else if in.Chart {
					c, e := in.Thread.ChartProposal(doc.Workbook, suggestion)
					if e != nil {
						return fail(502)
					}
					suggestion = c.Proposal()
				} else {
					var changes [][2]string
					if in.Clean {
						changes, e = in.Thread.CleanEdits(doc.Workbook, suggestion)
					} else {
						changes, e = in.Thread.CellEdits(doc.Workbook, suggestion, in.Formulas)
					}
					if e != nil {
						return fail(502)
					}
					if in.Clean && len(changes) == 0 {
						data = map[string]bool{"unchanged": true}
						break
					}
					raw, _ := json.Marshal(changes)
					suggestion = string(raw)
				}
			}
			if in.Thread != nil {
				err = g.documents.AppendWriting(lease, owner, id, *in.Thread, documents.Exchange{Request: in.Request, Reply: suggestion, Ask: in.Ask, Grant: in.Grant})
				if err != nil {
					break
				}
			}
			if in.Ask {
				data = map[string]string{"answer": suggestion}
			} else if turn.Cells != nil {
				data = map[string]string{"edits": suggestion}
			} else {
				parts := documents.ReviewPlan(documents.Content{Markdown: source}, documents.Content{Markdown: suggestion})
				data = map[string]any{"markdown": suggestion, "parts": parts}
			}
		default:
			return fail(405)
		}
	}
	switch {
	case errors.Is(err, documents.ErrContextLimit):
		return fail(413)
	case errors.Is(err, documents.ErrInvalid):
		return fail(400)
	case errors.Is(err, documents.ErrMissing):
		return fail(404)
	case errors.Is(err, documents.ErrConflict):
		return fail(409)
	case err != nil:
		return fail(500)
	}
	writeJSON(w, 200, apiResp{OK: true, Data: data})
	return true
}

func (g *Server) documentEvents(w http.ResponseWriter, r *http.Request, owner documents.Owner, live func() bool, id, client string) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "stream unavailable", 503)
		return
	}
	changes, release := g.documents.Subscribe(owner)
	defer release()
	var presence *documents.Presence
	if id != "" {
		presence, _ = g.documents.Enter(r.Context(), owner, id, client)
		defer presence.Leave()
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	ticker := time.NewTicker(12 * time.Second)
	defer ticker.Stop()
	const changed = "event: changed\ndata: {}\n\n"
	frame := changed
	for live() {
		if presence != nil {
			roster, err := presence.Roster(r.Context())
			if err != nil {
				presence.Leave()
				presence = nil
				frame = changed
			} else {
				body, err := json.Marshal(roster)
				if err != nil || !live() {
					return
				}
				frame += "event: presence\ndata: " + string(body) + "\n\n"
			}
		}
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(10 * time.Second))
		if _, err := io.WriteString(w, frame); err != nil {
			return
		}
		flusher.Flush()
		select {
		case <-r.Context().Done():
			return
		case _, ok := <-changes:
			if !ok {
				return
			}
			frame = changed
		case <-presence.Changes():
			frame = ""
		case <-ticker.C:
			frame = ": keepalive\n\n"
		}
	}
}
