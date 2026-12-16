package projectchannels

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/projects"
	"github.com/google/uuid"
)

func (gateway *Gateway) processPendingAnswer(ctx context.Context, link projects.ChannelLink) {
	if job, err := gateway.store.BeginAnswer(ctx, link); err == nil {
		gateway.processAnswer(ctx, link, job)
	}
}

func TestManagedAnswerFromGitHubThroughFlower(t *testing.T) {
	ctx := t.Context()
	gateway, owner, project, role := managedProject(t)
	var modelCalls, posts atomic.Int32
	var output atomic.Value
	output.Store("2")
	provider := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodPost || request.URL.Path != "/v1/chat/completions" {
			http.NotFound(writer, request)
			return
		}
		modelCalls.Add(1)
		body, _ := io.ReadAll(request.Body)
		var payload struct {
			Tools    []any `json:"tools"`
			Messages []any `json:"messages"`
		}
		if json.Unmarshal(body, &payload) != nil || len(payload.Tools) != 0 || len(payload.Messages) != 2 || strings.Contains(string(body), "unrelated document") || strings.Contains(string(body), "/issues/") || !strings.Contains(string(body), "pickup") || !strings.Contains(string(body), "14 days") {
			t.Error("unexpected model input scope")
		}
		writer.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(writer, "data: {\"id\":\"chatcmpl-answer\",\"model\":\"reader\",\"object\":\"chat.completion.chunk\",\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":%q}}]}\n\n", output.Load().(string))
		fmt.Fprint(writer, "data: {\"id\":\"chatcmpl-answer\",\"model\":\"reader\",\"object\":\"chat.completion.chunk\",\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
	}))
	defer provider.Close()
	service, err := ai.NewService(ai.Options{StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: "studio/reader", Providers: []config.AIProvider{{ID: "studio", Type: "openai_compatible", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "reader"}}}}}, ResolveProviderAPIKey: func(string) (string, bool, error) { return "fixture", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	gateway.AnswerModel = service.ProjectAnswer
	for index, text := range []string{"Pickup is free.\n\nReturns are due after 14 days.", "unrelated document"} {
		if _, err = gateway.store.Apply(ctx, owner, project, "materials", "", projects.Change{RequestID: uuid.NewString(), Name: strconv.Itoa(index), Revision: int64(index + 1), Material: &projects.MaterialInput{Kind: "document", Text: text}}); err != nil {
			t.Fatal(err)
		}
	}
	workspace, err := gateway.store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	doc := workspace.Materials[0]
	var received []issueComment
	var found issueComment
	gateway.client.Transport = roundTrip(func(request *http.Request) (*http.Response, error) {
		switch request.URL.Path {
		case "/user":
			return channelResponse(githubPerson{Login: "reader", ID: 42, Type: "User"})
		case "/repos/org/docs":
			return channelResponse(map[string]any{"id": 17, "full_name": "org/docs"})
		case "/repos/org/docs/issues/comments":
			return channelResponse(received)
		case "/repos/org/docs/issues/comments/272":
			if request.Method != "GET" {
				t.Error("reconciliation must be read-only")
			}
			return channelResponse(found)
		case "/repos/org/docs/issues/6/comments":
			var payload struct {
				Body string `json:"body"`
			}
			if request.Method != "POST" || json.NewDecoder(request.Body).Decode(&payload) != nil || payload.Body != "Returns are due after 14 days." {
				t.Error("outbound is not the exact approved passage")
			}
			if posts.Add(1) > 1 {
				return nil, errors.New("response lost")
			}
			return channelResponse(map[string]int{"id": 71})
		default:
			return nil, ErrTarget
		}
	})
	allowed := func() bool { return true }
	if err = gateway.Connect(ctx, owner, project, "", 0, Setup{ChannelPlan: projects.ChannelPlan{Platform: "github", Target: "org/docs", Role: role}, Secret: uuid.NewString()}, allowed); err != nil {
		t.Fatal(err)
	}
	links, err := gateway.store.ActiveChannelLinks(ctx)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link := links[0]
	preview, err := gateway.PreviewAnswers(ctx, link, projects.AnswerScope{Document: doc.ID, Digest: doc.Digest}, allowed)
	if err != nil || preview.Scope.Model != "studio/reader" || len(preview.Excerpts) != 2 || modelCalls.Load() != 0 {
		t.Fatal("preview", err, preview)
	}
	add := func(index int) {
		t.Helper()
		stamp := time.Now().UTC().Add(time.Duration(index+1) * time.Second)
		received = append(received, issueComment{ID: int64(100 + index), User: githubPerson{Type: "User", ID: 42}, Body: "`@redeven` after pickup, when do I return my book?", Created: stamp, Updated: stamp, Issue: githubAPI + "repos/org/docs/issues/6"})
		if err := gateway.Sync(ctx, link); err != nil {
			t.Fatal(err)
		}
	}
	state := func() projects.ChannelState {
		t.Helper()
		value, err := gateway.store.Channel(ctx, owner, project, link.ID)
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
	add(0)
	gateway.processPendingAnswer(ctx, link)
	if modelCalls.Load() != 0 {
		t.Fatal("ran without authorization")
	}
	id := state().Requests[0].ID
	if _, err = gateway.DraftAnswer(ctx, link, preview.Scope, id, func() bool { return false }); err == nil {
		t.Fatal("draft without valid session")
	}
	if draft, err := gateway.DraftAnswer(ctx, link, preview.Scope, id, allowed); err != nil || draft != preview.Excerpts[1] || posts.Load() != 0 {
		t.Fatal("manual draft", err, draft, modelCalls.Load())
	}
	if err = gateway.store.GrantAnswers(ctx, link, preview.Scope); err != nil {
		t.Fatal(err)
	}
	add(1)
	gateway.processPendingAnswer(ctx, link)
	before := state()
	if before.Requests[0].AnswerStatus != "draft" || before.Requests[0].Excerpt != 2 || posts.Load() != 0 || modelCalls.Load() != 2 {
		t.Fatal("draft-only authorization", before)
	}
	if err = gateway.store.RevokeAnswers(ctx, link, before.Answers.ID); err != nil {
		t.Fatal(err)
	}
	preview.Scope.Automatic = true
	if err = gateway.store.GrantAnswers(ctx, link, preview.Scope); err != nil {
		t.Fatal(err)
	}
	for index, expected := range []string{"sent:71", "", "unknown", "", ""} {
		add(index + 2)
		output.Store([]string{"2", "2 plus private text", "2", "0", "1"}[index])
		gateway.processPendingAnswer(ctx, link)
		gateway.processPendingAnswer(ctx, link)
		row := state().Requests[0]
		if row.Reply != expected || row.Item != "" {
			t.Fatal("unexpected delivery", index, row)
		}
	}
	if posts.Load() != 2 || modelCalls.Load() != 6 || state().Answers.Used != 5 || len(state().Requests) != 7 {
		t.Fatal("incorrect number of calls", posts.Load(), modelCalls.Load(), state())
	}
	if items, err := gateway.store.WorkItems(ctx, owner, project); err != nil || len(items) != 0 {
		t.Fatal("question created work", err)
	}
	unknown := state().Requests[2]
	stamp := time.Now().UTC()
	found = issueComment{ID: 272, Issue: githubAPI + "repos/org/docs/issues/6", User: githubPerson{Login: "reader", Type: "User", ID: 42}, Body: "Returns are due after 14 days.", Created: stamp, Updated: stamp}
	linkURL := "https://github.com/org/docs/pull/6#issuecomment-272"
	if !unknown.CanVerify || gateway.ConfirmGitHub(ctx, link, unknown.ID, strings.Replace(linkURL, "/6#", "/7#", 1), allowed) == nil {
		t.Fatal("accepted another discussion")
	}
	for _, change := range []func(*issueComment){func(comment *issueComment) { comment.Body = "other" }, func(comment *issueComment) { comment.User.Login = "other" }, func(comment *issueComment) { comment.Updated = stamp.Add(time.Second) }, func(comment *issueComment) { comment.Issue += "1" }, func(comment *issueComment) {
		comment.Created = stamp.Add(-time.Hour)
		comment.Updated = comment.Created
	}} {
		original := found
		change(&found)
		if gateway.ConfirmGitHub(ctx, link, unknown.ID, linkURL, allowed) == nil {
			t.Fatal("accepted mismatched comment")
		}
		found = original
	}
	if err = gateway.ConfirmGitHub(ctx, link, unknown.ID, linkURL, allowed); err != nil || state().Requests[2].Reply != "sent:272" || posts.Load() != 2 || modelCalls.Load() != 6 {
		t.Fatal("unable to reconcile without retry", err)
	}
}

func TestManagedAnswerRevocationBeforeFeishuSend(t *testing.T) {
	ctx := t.Context()
	gateway, owner, project, role := managedProject(t)
	if _, err := gateway.store.Apply(ctx, owner, project, "materials", "", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: "FAQ", Material: &projects.MaterialInput{Kind: "document", Text: "Approved answer."}}); err != nil {
		t.Fatal(err)
	}
	workspace, err := gateway.store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	link := projects.ChannelLink{ID: uuid.NewString(), Project: project, Owner: owner, Source: "oc_room", Users: []string{"ou_person"}, Label: "bot", ChannelPlan: projects.ChannelPlan{Role: role, Platform: "feishu", Target: "Design", Senders: []string{"Colleague"}}}
	key, _ := json.Marshal(credential{App: "cli_fixture", Secret: "fixture", Bot: "ou_bot"})
	if err = gateway.store.ConnectChannel(ctx, link, key, func() bool { return true }); err != nil {
		t.Fatal(err)
	}
	links, err := gateway.store.ActiveChannelLinks(ctx)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link = links[0]
	scope := projects.AnswerScope{Document: workspace.Materials[0].ID, Digest: workspace.Materials[0].Digest, Version: 1, Model: "studio/reader", Profile: "profile", Automatic: true}
	gateway.AnswerModel = func(ctx context.Context, prompt projects.AnswerPrompt, current func() bool) (projects.AnswerResult, error) {
		return projects.AnswerResult{Model: scope.Model, Profile: scope.Profile, Choice: 1}, nil
	}
	posts := 0
	var revoke string
	gateway.client.Transport = roundTrip(func(request *http.Request) (*http.Response, error) {
		switch request.URL.Path {
		case "/open-apis/auth/v3/tenant_access_token/internal":
			if revoke != "" {
				if err := gateway.store.RevokeAnswers(ctx, link, revoke); err != nil {
					t.Fatal(err)
				}
			}
			return channelResponse(map[string]any{"code": 0, "tenant_access_token": "fixture"})
		case "/open-apis/im/v1/messages/om_1/reply":
			posts++
			var reply struct {
				Content string `json:"content"`
				Thread  bool   `json:"reply_in_thread"`
			}
			if json.NewDecoder(request.Body).Decode(&reply) != nil || !reply.Thread || reply.Content != `{"text":"Approved answer."}` {
				t.Error("wrong Feishu reply")
			}
			return channelResponse(map[string]any{"code": 0, "data": map[string]string{"message_id": "om_sent"}})
		default:
			t.Fatal("unexpected request", request.URL.Path)
			return nil, ErrTarget
		}
	})
	for index := range 2 {
		if err = gateway.store.GrantAnswers(ctx, link, scope); err != nil {
			t.Fatal(err)
		}
		state, err := gateway.store.Channel(ctx, owner, project, link.ID)
		if err != nil || state.Answers == nil {
			t.Fatal(err)
		}
		revoke = ""
		if index == 0 {
			revoke = state.Answers.ID
		}
		if err = gateway.store.ReceiveManagedChannel(ctx, link, projects.ChannelRequest{Address: link.Source, Message: "om_" + strconv.Itoa(index), Sender: "ou_person", Body: "Question", Created: state.Answers.Issued + 1}); err != nil {
			t.Fatal(err)
		}
		gateway.processPendingAnswer(ctx, link)
		if posts != index {
			t.Fatal("unexpected sends", posts)
		}
	}
}

func TestManagedDevelopmentIsNotAQuestion(t *testing.T) {
	ctx := t.Context()
	gateway, owner, project, role := managedProject(t)
	for index, change := range []projects.Change{{Name: "API", Path: t.TempDir()}, {Name: "FAQ", Material: &projects.MaterialInput{Kind: "document", Text: "Public answer"}}} {
		change.RequestID = uuid.NewString()
		change.Revision = int64(index + 1)
		if _, err := gateway.store.Apply(ctx, owner, project, []string{"repositories", "materials"}[index], "", change); err != nil {
			t.Fatal(err)
		}
	}
	workspace, err := gateway.store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	link := projects.ChannelLink{ID: uuid.NewString(), Project: project, Owner: owner, Source: "17", Users: []string{"42"}, Label: "@reader", ChannelPlan: projects.ChannelPlan{Role: role, Platform: "github", Target: "org/docs", Mention: "reader", Senders: []string{"reader"}}}
	key, _ := json.Marshal(credential{Secret: "fixture"})
	authorized := func() bool { return true }
	if err = gateway.store.ConnectChannel(ctx, link, key, authorized); err != nil {
		t.Fatal(err)
	}
	links, err := gateway.store.ActiveChannelLinks(ctx)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link = links[0]
	if err = gateway.store.GrantAnswers(ctx, link, projects.AnswerScope{Document: workspace.Materials[0].ID, Digest: workspace.Materials[0].Digest, Version: 1, Model: "studio/reader", Profile: "profile", Automatic: true}); err != nil {
		t.Fatal(err)
	}
	scope := projects.DevelopmentScope{Repository: workspace.Repositories[0].ID, Baseline: strings.Repeat("a", 40), Worker: "codex", Version: "1", RoleVersion: 1, Model: "studio/reader", Profile: "profile"}
	if err = gateway.store.GrantDevelopment(ctx, link, scope, authorized); err != nil {
		t.Fatal(err)
	}
	stamp := time.Now().Add(time.Second).UTC()
	gateway.client.Transport = roundTrip(func(request *http.Request) (*http.Response, error) {
		switch request.URL.Path {
		case "/repos/org/docs":
			return channelResponse(map[string]any{"id": 17, "full_name": "org/docs"})
		case "/repos/org/docs/issues/comments":
			comment := issueComment{ID: 60, User: githubPerson{Type: "User", ID: 42}, Body: "@reader /develop add tests", Created: stamp, Updated: stamp, Issue: githubAPI + "repos/org/docs/issues/6"}
			return channelResponse([]issueComment{comment, comment})
		default:
			t.Error("unexpected external reply")
			return nil, ErrTarget
		}
	})
	gateway.AnswerModel = func(context.Context, projects.AnswerPrompt, func() bool) (projects.AnswerResult, error) {
		t.Error("development command sent to FAQ")
		return projects.AnswerResult{}, projects.ErrInvalid
	}
	var calls atomic.Int32
	gateway.Develop = func(_ context.Context, job projects.DevelopmentJob) error {
		calls.Add(1)
		if job.Goal != "add tests" || job.Role != role || job.Owner != owner || job.Grant.DevelopmentScope != scope {
			t.Error("incorrect role scope")
		}
		return projects.ErrConflict
	}
	if err = gateway.Start(); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		state, err := gateway.store.Channel(ctx, owner, project, link.ID)
		if err != nil {
			t.Fatal(err)
		}
		if len(state.Requests) == 1 && state.Requests[0].DevelopmentStatus == "review" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("request not returned for review")
		}
		time.Sleep(10 * time.Millisecond)
	}
	gateway.Close()
	if _, err = gateway.store.BeginDevelopment(ctx, link); !errors.Is(err, projects.ErrMissing) || calls.Load() != 1 {
		t.Fatal("duplicate effect", err)
	}
	if _, err = gateway.store.BeginAnswer(ctx, link); !errors.Is(err, projects.ErrMissing) {
		t.Fatal("unexpected Q&A", err)
	}
}

func TestManagedAnswersRunWithoutInteractiveSession(t *testing.T) {
	ctx := t.Context()
	gateway, owner, project, role := managedProject(t)
	if _, err := gateway.store.Apply(ctx, owner, project, "materials", "", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: "FAQ", Material: &projects.MaterialInput{Kind: "document", Text: "Verified text."}}); err != nil {
		t.Fatal(err)
	}
	workspace, err := gateway.store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	link := projects.ChannelLink{ID: uuid.NewString(), Project: project, Owner: owner, Source: "17", Users: []string{"42"}, Label: "@reader", ChannelPlan: projects.ChannelPlan{Role: role, Platform: "github", Target: "org/docs", Mention: "reader", Senders: []string{"reader"}}}
	key, _ := json.Marshal(credential{Secret: "fixture"})
	if err = gateway.store.ConnectChannel(ctx, link, key, func() bool { return true }); err != nil {
		t.Fatal(err)
	}
	links, err := gateway.store.ActiveChannelLinks(ctx)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link = links[0]
	scope := projects.AnswerScope{Document: workspace.Materials[0].ID, Digest: workspace.Materials[0].Digest, Version: 1, Model: "studio/reader", Profile: "profile", Automatic: true}
	if err = gateway.store.GrantAnswers(ctx, link, scope); err != nil {
		t.Fatal(err)
	}
	var calls, posts atomic.Int32
	var received atomic.Int32
	stamp := time.Now().Add(time.Second).UTC()
	gateway.client.Transport = roundTrip(func(request *http.Request) (*http.Response, error) {
		switch request.URL.Path {
		case "/repos/org/docs":
			return channelResponse(map[string]any{"id": 17, "full_name": "org/docs"})
		case "/repos/org/docs/issues/comments":
			received.Add(1)
			return channelResponse([]issueComment{{ID: 60, User: githubPerson{Type: "User", ID: 42}, Body: "`@reader` what is pickup?", Created: stamp, Updated: stamp, Issue: githubAPI + "repos/org/docs/issues/6"}})
		case "/repos/org/docs/issues/6/comments", "/repos/org/docs/issues/7/comments":
			return channelResponse(map[string]int32{"id": 100 + posts.Add(1)})
		default:
			return nil, ErrTarget
		}
	})
	gateway.AnswerModel = func(_ context.Context, prompt projects.AnswerPrompt, current func() bool) (projects.AnswerResult, error) {
		if !current() {
			return projects.AnswerResult{}, projects.ErrConflict
		}
		if prompt.Question != "" {
			index := calls.Add(1)
			if (index == 2) != (prompt.Previous == 1) {
				t.Errorf("incorrect discussion context: turn %d previous %d", index, prompt.Previous)
			}
		}
		return projects.AnswerResult{Model: scope.Model, Profile: scope.Profile, Choice: 1}, nil
	}
	waitFor := func(expected int) {
		t.Helper()
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			state, err := gateway.store.Channel(ctx, owner, project, link.ID)
			if err != nil {
				t.Fatal(err)
			}
			if len(state.Requests) == expected && state.Requests[0].Reply == "sent:"+strconv.Itoa(100+expected) {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("did not deliver %d: polls=%d turns=%d posts=%d", expected, received.Load(), calls.Load(), posts.Load())
	}
	if err = gateway.Start(); err != nil {
		t.Fatal(err)
	}
	waitFor(1)
	gateway.Close()
	if err = gateway.Start(); err != nil {
		t.Fatal(err)
	}
	for index := range 2 {
		input := projects.ChannelRequest{Message: strconv.Itoa(61 + index), Sender: "42", Address: "org/docs/issues/" + strconv.Itoa(6+index), Body: "Follow-up", Created: stamp.Add(time.Duration(index+1) * time.Second).UnixMilli()}
		for range 2 {
			if err = gateway.store.ReceiveManagedChannel(ctx, link, input); err != nil {
				t.Fatal(err)
			}
			gateway.Notify()
		}
		waitFor(index + 2)
	}
	gateway.Close()
	if calls.Load() != 3 || posts.Load() != 3 {
		t.Fatal("replayed question after restart")
	}
}
