package projectchannels

import (
	"bytes"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
	larkim "github.com/larksuite/oapi-sdk-go/v3/service/im/v1"
)

func managedProject(t *testing.T) (*Gateway, session.PersonalDataOwner, string, string) {
	t.Helper()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{Namespace: "team", Environment: "env", User: "owner"}
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{Name: "Atlas", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(t.Context(), owner, project)
	if err != nil {
		t.Fatal(err)
	}
	gateway, err := Load("", store)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { gateway.Close(); store.Close() })
	return gateway, owner, project, workspace.Roles[0].ID
}

func channelResponse(data any) (*http.Response, error) {
	raw, err := json.Marshal(data)
	return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw))}, err
}

func TestManagedLiveSetupWithoutRestartOrListener(t *testing.T) {
	ctx := t.Context()
	gateway, owner, project, role := managedProject(t)
	arrived := make(chan struct{}, 1)
	gateway.client.Transport = roundTrip(func(req *http.Request) (*http.Response, error) {
		switch req.URL.Path {
		case "/user":
			return channelResponse(githubPerson{Login: "owner", ID: 42, Type: "User"})
		case "/repos/org/docs":
			return channelResponse(map[string]any{"id": 17, "full_name": "org/docs"})
		case "/repos/org/docs/issues/comments":
			if req.URL.Query().Get("per_page") == "1" {
				return channelResponse([]issueComment{})
			}
			stamp := time.Now().UTC()
			select {
			case arrived <- struct{}{}:
			default:
			}
			return channelResponse([]issueComment{{ID: 81, User: githubPerson{ID: 42, Type: "User"}, Body: "`@redeven` review documentation", Created: stamp, Updated: stamp, Issue: githubAPI + "repos/org/docs/issues/1"}})
		default:
			return nil, errors.New("unexpected endpoint")
		}
	})
	if err := gateway.Start(); err != nil || gateway.server != nil {
		t.Fatal("managed setup requires no inbound listener", err)
	}
	setup := Setup{ChannelPlan: projects.ChannelPlan{Platform: "github", Target: "org/docs", Role: role}, Secret: uuid.NewString()}
	if err := gateway.Connect(ctx, owner, project, "", 0, setup, func() bool { return true }); err != nil {
		t.Fatal(err)
	}
	select {
	case <-arrived:
	case <-time.After(5 * time.Second):
		t.Fatal("live connection did not wake the receiver")
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		links, err := gateway.List(ctx, owner, project)
		if err != nil || len(links) != 1 {
			t.Fatal("expected one connected source", err)
		}
		if links[0].Managed.Checked > 0 {
			if links[0].Managed.Fault != "" || len(links[0].Requests) != 1 || links[0].Requests[0].Body != "review documentation" {
				t.Fatal("live request missing")
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("poll did not complete")
		}
		time.Sleep(10 * time.Millisecond)
	}
	gateway.Close()
}

func TestManagedDirectAnswerWithoutWork(t *testing.T) {
	ctx := t.Context()
	gateway, owner, project, role := managedProject(t)
	var sent []string
	gateway.client.Transport = roundTrip(func(req *http.Request) (*http.Response, error) {
		switch req.URL.Path {
		case "/user":
			return channelResponse(githubPerson{Login: "owner", ID: 42, Type: "User"})
		case "/repos/org/docs":
			return channelResponse(map[string]any{"id": 17, "full_name": "org/docs"})
		case "/repos/org/docs/issues/comments":
			return channelResponse([]issueComment{})
		case "/repos/org/docs/issues/6/comments":
			var input struct {
				Body string `json:"body"`
			}
			if req.Method != http.MethodPost || json.NewDecoder(req.Body).Decode(&input) != nil {
				t.Fatal("invalid answer")
			}
			sent = append(sent, input.Body)
			if len(sent) > 1 {
				return nil, errors.New("response unavailable")
			}
			return channelResponse(map[string]int{"id": 91})
		default:
			return nil, errors.New("unexpected endpoint")
		}
	})
	allowed := func() bool { return true }
	setup := Setup{ChannelPlan: projects.ChannelPlan{Platform: "github", Target: "org/docs", Role: role}, Secret: uuid.NewString()}
	if err := gateway.Connect(ctx, owner, project, "", 0, setup, allowed); err != nil {
		t.Fatal(err)
	}
	links, err := gateway.List(ctx, owner, project)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link := *links[0].Managed
	for index, expected := range []string{"sent:91", "unknown"} {
		message := strconv.Itoa(90 + index*2)
		if err := gateway.store.ReceiveManagedChannel(ctx, link, projects.ChannelRequest{Message: message, Sender: "42", Address: "org/docs/issues/6", Body: "question", Created: time.Now().UnixMilli() + int64(index)}); err != nil {
			t.Fatal(err)
		}
		state, err := gateway.store.Channel(ctx, owner, project, link.ID)
		if err != nil || len(state.Requests) != index+1 {
			t.Fatal(err)
		}
		id := state.Requests[0].ID
		if gateway.Answer(ctx, link, id, "@redeven loop", allowed) == nil || gateway.Answer(ctx, link, id, "answer", func() bool { return false }) == nil {
			t.Fatal("unauthorized answer")
		}
		err = gateway.Answer(ctx, link, id, " Reviewed answer ", allowed)
		if (err == nil) != (index == 0) || gateway.Answer(ctx, link, id, "second answer", allowed) == nil || len(sent) != index+1 || sent[index] != "Reviewed answer" {
			t.Fatal("duplicate or wrong reply", err, sent)
		}
		state, err = gateway.store.Channel(ctx, owner, project, link.ID)
		if err != nil || state.Requests[0].Reply != expected || state.Requests[0].Item != "" {
			t.Fatal("missing receipt", state, err)
		}
	}
	if work, err := gateway.store.WorkItems(ctx, owner, project); err != nil || len(work) != 0 {
		t.Fatal("unexpected work", work, err)
	}
}

func verifyManagedReply(t *testing.T, gateway *Gateway, link projects.ChannelLink, request projects.ChannelRequest, endpoint string) {
	t.Helper()
	ctx := t.Context()
	if _, err := gateway.store.Apply(ctx, link.Owner, link.Project, "repositories", "", projects.Change{Name: "Reader", Path: t.TempDir(), Revision: 1, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	workspace, err := gateway.store.Workspace(ctx, link.Owner, link.Project)
	if err != nil {
		t.Fatal(err)
	}
	verifyChannelWork(t, gateway.store, link.Owner, link.Project, link.Role, workspace.Repositories[0], request)
	stateBefore, err := gateway.store.Channel(ctx, link.Owner, link.Project, link.ID)
	if err != nil || stateBefore.ReceiptUntil == 0 {
		t.Fatal("missing grant", err)
	}
	previous := gateway.client.Transport
	defer func() { gateway.client.Transport = previous }()
	sends := 0
	gateway.client.Transport = roundTrip(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() != endpoint {
			return previous.RoundTrip(req)
		}
		sends++
		data, err := io.ReadAll(req.Body)
		if err != nil || req.Method != http.MethodPost || req.Header.Get("Authorization") == "" || !bytes.Contains(data, []byte(request.ID)) || bytes.Contains(data, []byte("internal-only")) || bytes.Contains(data, []byte(request.Body)) {
			t.Fatal("invalid platform reply")
		}
		if link.Platform == "github" {
			return channelResponse(map[string]int{"id": 48})
		}
		return channelResponse(map[string]any{"code": 0, "data": map[string]string{"message_id": "om_result"}})
	})
	reply := func(authorized func() bool) error {
		return gateway.Reply(ctx, link.Owner, link.Project, link.ID, request.ID, authorized)
	}
	checks := 0
	if reply(func() bool { checks++; return checks == 1 }) == nil || sends != 0 {
		t.Fatal("sent after authorization loss")
	}
	allowed := func() bool { return true }
	if id, err := gateway.store.PendingReceipt(ctx, link); err != nil || id != request.ID {
		t.Fatal(id, err)
	}
	if link.Platform == "github" && link.Installation == 0 {
		if err := gateway.store.SetReceiptGrant(ctx, link, false, stateBefore.ReceiptUntil); err != nil {
			t.Fatal(err)
		}
		if _, err := gateway.store.ClaimManagedReply(ctx, link, request.ID, stateBefore.ReceiptUntil, false); err == nil {
			t.Fatal("revoked automatic send")
		}
		if err := gateway.store.SetReceiptGrant(ctx, link, true, 0); err != nil {
			t.Fatal(err)
		}
		if _, err := gateway.store.PendingReceipt(ctx, link); err == nil {
			t.Fatal("retroactive grant")
		}
		err = reply(allowed)
	} else {
		err = gateway.sendManaged(ctx, link, request.ID, "", nil)
	}
	if err != nil || reply(allowed) == nil || sends != 1 {
		t.Fatal("expected exactly one receipt", err)
	}
	state, err := gateway.store.Channel(ctx, link.Owner, link.Project, link.ID)
	if err != nil || len(state.Requests) != 1 || state.Requests[0].Item == "" || !strings.HasPrefix(state.Requests[0].Reply, "sent:") {
		t.Fatal("missing reply evidence", err)
	}
}

func verifyDevelopmentReceipt(t *testing.T, gateway *Gateway, link projects.ChannelLink, repository projects.Repository, job projects.DevelopmentJob, endpoint string) {
	t.Helper()
	ctx := t.Context()
	store := gateway.store
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	if job.Role != link.Role || job.Owner != link.Owner || job.Project != link.Project || job.Grant.Repository != repository.ID || job.Goal != "fix preview" {
		t.Fatal("wrong development recipient")
	}
	grant := job.Grant
	thread := uuid.NewString()
	key := uuid.NewString()
	digest := sha256.Sum256([]byte(job.Goal))
	scope := projects.WithDelivery(ctx, projects.Delivery{Development: true, Source: job.Request, Repository: repository.ID, Goal: job.Goal, Criteria: "check", Workers: []string{grant.Worker}, Scope: &projects.DeliveryScope{Baseline: grant.Baseline, Worker: grant.Worker, Version: grant.Version, Reason: "unattended", Expires: job.Deadline}})
	check(store.PrepareThread(scope, link.Owner, link.Project, link.Role, grant.RoleVersion, key, digest[:]))
	check(store.BindThread(scope, link.Owner, link.Project, link.Role, grant.RoleVersion, key, thread))
	item, err := store.ThreadWorkItem(ctx, link.Owner, link.Project, link.Role, thread)
	check(err)
	check(store.AdvanceDelivery(ctx, link.Owner, link.Project, thread, false))
	check(store.AdvanceDelivery(ctx, link.Owner, link.Project, thread, true))
	run := projects.WorkerRun{ID: uuid.NewString(), ProjectID: link.Project, RoleID: link.Role, ThreadID: thread, WorkerID: grant.Worker, WorkItemID: item.ID, RepositoryID: repository.ID, Task: job.Goal, DevelopmentRequest: job.Request}
	check(store.ReserveWorker(ctx, link.Owner, run, "turn", "run", "call", grant.Version, repository.Path))
	check(store.WorkerStarted(ctx, run.ID))
	check(store.RecordDeliveryEvidence(ctx, projects.DeliveryEvidence{RunID: run.ID, Command: "private-test", Patch: "private-patch", ExitCode: 0}))
	check(store.SettleWorker(ctx, run.ID, "completed", "internal-only"))
	check(store.RecordWorkOutputRead(ctx, link.Owner, link.Project, link.Role, thread, run.ID, 1))
	check(store.AcknowledgeWorker(ctx, link.Owner, link.Project, link.Role, thread, run.ID))
	if _, err := store.PendingReceipt(ctx, link); err == nil {
		t.Fatal("worker acknowledgment alone allowed an external success receipt")
	}
	check(store.AcceptWorkItem(ctx, link.Owner, link.Project, link.Role, thread, run.ID, "internal-only"))
	request, err := store.PendingReceipt(ctx, link)
	if err != nil || request != job.Request {
		t.Fatal("receipt not bound to accepted development request", err)
	}
	previous := gateway.client.Transport
	defer func() { gateway.client.Transport = previous }()
	sends := 0
	gateway.client.Transport = roundTrip(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() != endpoint {
			return previous.RoundTrip(req)
		}
		sends++
		data, err := io.ReadAll(req.Body)
		check(err)
		if req.Method != http.MethodPost || !bytes.Contains(data, []byte(request)) || !bytes.Contains(data, []byte("verified")) || bytes.Contains(data, []byte("private-")) || bytes.Contains(data, []byte("internal-only")) || bytes.Contains(data, []byte(job.Goal)) {
			t.Fatal("development receipt leaked non-public details or omitted its reference")
		}
		if link.Platform == "github" {
			return channelResponse(map[string]int{"id": 71})
		}
		return channelResponse(map[string]any{"code": 0, "data": map[string]string{"message_id": "om_developed"}})
	})
	check(gateway.sendManaged(ctx, link, request, "", nil))
	if gateway.sendManaged(ctx, link, request, "", nil) == nil || sends != 1 {
		t.Fatal("duplicate receipt")
	}
	if _, err := store.BeginDevelopment(ctx, link); !errors.Is(err, projects.ErrMissing) {
		t.Fatal("request admitted twice", err)
	}
	state, err := store.Channel(ctx, link.Owner, link.Project, link.ID)
	check(err)
	for _, row := range state.Requests {
		if row.ID == request && row.Item == item.ID && strings.HasPrefix(row.Reply, "sent:") {
			return
		}
	}
	t.Fatal("missing confirmed development receipt")
}

func TestManagedGitHubConnection(t *testing.T) {
	for _, app := range []bool{false, true} {
		t.Run(strconv.FormatBool(app), func(t *testing.T) {
			ctx := t.Context()
			gateway, owner, project, role := managedProject(t)
			input := Setup{ChannelPlan: projects.ChannelPlan{Platform: "github", Target: "org/book", Role: role, Mention: "reader"}, Secret: uuid.NewString()}
			if app {
				private, err := rsa.GenerateKey(rand.Reader, 2048)
				if err != nil {
					t.Fatal(err)
				}
				input.App = "1234"
				input.Secret = string(pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(private)}))
				input.Senders = []string{"editor"}
				input.Mention = ""
			}
			var comments []issueComment
			repoID := 45
			gateway.client.Transport = roundTrip(func(req *http.Request) (*http.Response, error) {
				if req.URL.Host != "api.github.com" || req.URL.Scheme != "https" || req.Header.Get("Authorization") == "" {
					t.Fatal("invalid platform request")
				}
				switch req.URL.Path {
				case "/user", "/users/editor":
					return channelResponse(githubPerson{Login: "editor", Type: "User", ID: 60})
				case "/repos/org/book/installation":
					return channelResponse(map[string]any{"app_slug": "reader", "id": 555})
				case "/app/installations/555/access_tokens":
					raw, _ := io.ReadAll(req.Body)
					if !bytes.Contains(raw, []byte(`"issues":"write"`)) || (!bytes.Contains(raw, []byte(`"repositories":["book"]`)) && !bytes.Contains(raw, []byte(`"repository_ids":[45]`))) {
						t.Fatal("wrong scope")
					}
					return channelResponse(map[string]string{"token": "app-access"})
				case "/repos/org/book":
					return channelResponse(map[string]any{"id": repoID, "full_name": "org/book"})
				case "/repos/org/book/issues/comments":
					if req.URL.Query().Get("since") == "" {
						t.Fatal("no lower bound")
					}
					return channelResponse(comments)
				default:
					t.Fatal(req.URL.Path)
					return nil, invalid
				}
			})
			plan := uuid.NewString()
			if err := gateway.store.PrepareChannel(ctx, owner, project, plan, input.ChannelPlan); err != nil {
				t.Fatal(err)
			}
			calls := 0
			if err := gateway.Connect(ctx, owner, project, plan, 1, input, func() bool { calls++; return calls < 3 }); err == nil {
				t.Fatal("accepted revoked authorization")
			}
			if accounts, err := gateway.store.ChannelAccounts(ctx, owner); err != nil || len(accounts) != 0 {
				t.Fatal("uncommitted credentials persisted")
			}
			if err := gateway.Connect(ctx, owner, project, plan, 1, input, func() bool { return true }); err != nil {
				t.Fatal(err)
			}
			rows, err := gateway.List(ctx, owner, project)
			if err != nil || len(rows) != 1 || rows[0].Role != role || rows[0].Managed.Mention != "reader" {
				t.Fatal(rows, err)
			}
			encoded, _ := json.Marshal(rows)
			if bytes.Contains(encoded, []byte(input.Secret)) || bytes.Contains(encoded, []byte("PRIVATE KEY")) {
				t.Fatal("exposed credential")
			}
			link := *rows[0].Managed
			if rows[0].ReceiptUntil != 0 {
				t.Fatal("grant by default")
			}
			if err := gateway.store.SetReceiptGrant(ctx, link, true, 0); err != nil {
				t.Fatal(err)
			}
			stamp := time.Now().Add(time.Second).UTC()
			valid := issueComment{ID: 4, Body: "`@reader` add a test", Issue: githubAPI + "repos/org/book/issues/12", Created: stamp, Updated: stamp, User: githubPerson{Login: "editor", ID: 60, Type: "User"}}
			comments = []issueComment{valid, valid, valid, valid, valid, valid, valid}
			for index := range comments {
				comments[index].ID += int64(index)
			}
			comments[1].User.ID = 90
			comments[2].User.Type = "Bot"
			comments[3].Updated = stamp.Add(time.Minute)
			comments[4].Body = "quote @reader ignored"
			comments[5].Issue = githubAPI + "repos/org/other/issues/12"
			comments[6].Created = stamp.Add(-time.Hour)
			comments[6].Updated = comments[6].Created
			for range 2 {
				if err := gateway.Sync(ctx, link); err != nil {
					t.Fatal(err)
				}
			}
			rows, err = gateway.List(ctx, owner, project)
			if err != nil || len(rows[0].Requests) != 1 || rows[0].Requests[0].Body != "add a test" || rows[0].Managed.Checked == 0 {
				t.Fatal(rows, err)
			}
			if work, err := gateway.store.WorkItems(ctx, owner, project); err != nil || len(work) != 0 {
				t.Fatal("unexpected execution")
			}
			if err := gateway.Reply(ctx, owner, project, plan, rows[0].Requests[0].ID, func() bool { return true }); err == nil {
				t.Fatal("reply before acceptance")
			}
			verifyManagedReply(t, gateway, link, rows[0].Requests[0], githubAPI+"repos/org/book/issues/12/comments")
			workspace, err := gateway.store.Workspace(ctx, owner, project)
			if err != nil {
				t.Fatal(err)
			}
			repository := workspace.Repositories[0]
			scope := projects.DevelopmentScope{Repository: repository.ID, Baseline: strings.Repeat("a", 40), Worker: "codex", Version: "1", RoleVersion: 1, Model: "studio/reader", Profile: "profile"}
			if err = gateway.store.GrantDevelopment(ctx, link, scope, func() bool { return true }); err != nil {
				t.Fatal(err)
			}
			request := valid
			request.ID, request.Body, request.Issue = 58, "@reader /develop fix preview", githubAPI+"repos/org/book/issues/14"
			request.Created = time.Now().Add(time.Second).UTC()
			request.Updated = request.Created
			comments = append(comments, request, request)
			if err = gateway.Sync(ctx, link); err != nil {
				t.Fatal(err)
			}
			job, err := gateway.store.BeginDevelopment(ctx, link)
			if err != nil {
				t.Fatal(err)
			}
			verifyDevelopmentReceipt(t, gateway, link, repository, job, githubAPI+"repos/org/book/issues/14/comments")
			repoID = 99
			if err := gateway.Sync(ctx, link); !errors.Is(err, ErrTarget) {
				t.Fatal("repository replaced", err)
			}
			repoID = 45
			input.Senders = []string{"editor"}
			input.Account, input.App, input.Secret = link.Account, "", ""
			if err := gateway.Connect(ctx, owner, project, plan, link.Revision, input, func() bool { return true }); err != nil {
				t.Fatal(err)
			}
			comments[0].ID = 100
			if err := gateway.Sync(ctx, link); err == nil {
				t.Fatal("stale synchronization advanced the cursor")
			}
			rows, err = gateway.List(ctx, owner, project)
			if err != nil || len(rows) != 1 || len(rows[0].Requests) != 0 {
				t.Fatal("received stale message after rebinding", err)
			}
			if err := gateway.store.RemoveChannel(ctx, owner, project, plan, link.Revision+1); err != nil {
				t.Fatal(err)
			}
			if err := gateway.Sync(ctx, link); err == nil {
				t.Fatal("removed connection still active")
			}
		})
	}
}

func TestManagedFeishuNamesAndMessages(t *testing.T) {
	ctx := t.Context()
	gateway, owner, project, role := managedProject(t)
	input := Setup{ChannelPlan: projects.ChannelPlan{Platform: "feishu", Target: "Design", Role: role, Senders: []string{"Colleague"}}, App: "cli_fixture", Secret: uuid.NewString()}
	duplicate := true
	gateway.client.Transport = roundTrip(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host != "open.feishu.cn" {
			t.Fatal("unexpected host")
		}
		switch req.URL.Path {
		case "/open-apis/auth/v3/tenant_access_token/internal":
			return channelResponse(map[string]any{"code": 0, "tenant_access_token": "fixture"})
		case "/open-apis/bot/v3/info":
			return channelResponse(map[string]any{"code": 0, "bot": map[string]any{"open_id": "ou_bot"}})
		case "/open-apis/im/v1/chats":
			return channelResponse(map[string]any{"code": 0, "data": map[string]any{"items": []any{map[string]any{"name": "Design", "chat_id": "oc_room"}}}})
		case "/open-apis/im/v1/chats/oc_room/members":
			members := []any{map[string]any{"name": "Colleague", "member_id": "ou_person"}}
			if duplicate {
				members = append(members, map[string]any{"name": "Colleague", "member_id": "ou_other"})
			}
			return channelResponse(map[string]any{"code": 0, "data": map[string]any{"items": members}})
		default:
			t.Fatal(req.URL.Path)
			return nil, invalid
		}
	})
	connect := func() error { return gateway.Connect(ctx, owner, project, "", 0, input, func() bool { return true }) }
	if err := connect(); !errors.Is(err, ErrSender) {
		t.Fatal("ambiguous sender", err)
	}
	duplicate = false
	if err := connect(); err != nil {
		t.Fatal(err)
	}
	links, err := gateway.store.ActiveChannelLinks(ctx)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link := links[0]
	if err := gateway.store.SetReceiptGrant(ctx, link, true, 0); err != nil {
		t.Fatal(err)
	}
	key, err := gateway.credential(ctx, link)
	if err != nil {
		t.Fatal(err)
	}
	raw := `{"schema":"2.0","header":{"app_id":"cli_fixture","tenant_key":"team","event_type":"im.message.receive_v1"},"event":{"sender":{"sender_id":{"open_id":"ou_person"},"sender_type":"user","tenant_key":"team"},"message":{"message_id":"om_event","chat_type":"group","chat_id":"oc_room","message_type":"text","create_time":"STAMP","content":"{\"text\":\"@_user_1 fix preview\"}","mentions":[{"key":"@_user_1","id":{"open_id":"ou_bot"}}]}}}`
	raw = strings.ReplaceAll(raw, "STAMP", strconv.FormatInt(time.Now().UnixMilli()+1000, 10))
	for index, payload := range []string{strings.ReplaceAll(raw, "ou_person", "ou_other"), strings.ReplaceAll(raw, "oc_room", "oc_other"), raw, raw} {
		var event larkim.P2MessageReceiveV1
		if err = json.Unmarshal([]byte(payload), &event); err != nil {
			t.Fatal(err)
		}
		if err = gateway.receiveFeishu(ctx, link, key, &event); err != nil {
			t.Fatal(err)
		}
		rows, err := gateway.List(ctx, owner, project)
		if err != nil || len(rows[0].Requests) != min(1, max(0, index-1)) {
			t.Fatal(index, rows, err)
		}
	}
	state, err := gateway.store.Channel(ctx, owner, project, link.ID)
	if err != nil || len(state.Requests) != 1 {
		t.Fatal("missing Feishu request", err)
	}
	verifyManagedReply(t, gateway, link, state.Requests[0], feishuAPI+"im/v1/messages/om_event/reply")
	workspace, err := gateway.store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = gateway.store.Apply(ctx, owner, project, "repositories", "", projects.Change{RequestID: uuid.NewString(), Revision: workspace.Project.Revision, Name: "App", Path: t.TempDir()}); err != nil {
		t.Fatal(err)
	}
	workspace, err = gateway.store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	scope := projects.DevelopmentScope{Repository: workspace.Repositories[0].ID, Baseline: strings.Repeat("a", 40), Worker: "codex", Version: "1", RoleVersion: 1, Model: "studio/reader", Profile: "profile"}
	if err = gateway.store.GrantDevelopment(ctx, link, scope, func() bool { return true }); err != nil {
		t.Fatal(err)
	}
	var develop larkim.P2MessageReceiveV1
	if err = json.Unmarshal([]byte(strings.NewReplacer("om_event", "om_develop", "fix preview", "/develop fix preview").Replace(raw)), &develop); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err = gateway.receiveFeishu(ctx, link, key, &develop); err != nil {
			t.Fatal(err)
		}
	}
	job, err := gateway.store.BeginDevelopment(ctx, link)
	if err != nil || job.Role != role || job.Goal != "fix preview" || job.Grant.DevelopmentScope != scope {
		t.Fatal("incorrect Feishu work", err)
	}
	if _, err = gateway.store.BeginDevelopment(ctx, link); !errors.Is(err, projects.ErrMissing) {
		t.Fatal("Feishu redelivery started another job", err)
	}
	verifyDevelopmentReceipt(t, gateway, link, workspace.Repositories[0], job, feishuAPI+"im/v1/messages/om_develop/reply")
}
