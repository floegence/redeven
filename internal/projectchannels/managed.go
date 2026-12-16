package projectchannels

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var ErrAccount = errors.New("channel account unavailable")
var ErrTarget = errors.New("channel source unavailable")
var ErrSender = errors.New("channel sender unavailable")

type Setup struct {
	projects.ChannelPlan
	Account string `json:"account,omitempty"`
	App     string `json:"app_id,omitempty"`
	Secret  string `json:"secret,omitempty"`
}

type credential struct {
	App    string
	Secret string
	Bot    string
}

func (gateway *Gateway) credential(ctx context.Context, link projects.ChannelLink) (credential, error) {
	data, err := gateway.store.ChannelCredential(ctx, link.Owner, link.Platform, link.Account)
	var key credential
	if err != nil || json.Unmarshal(data, &key) != nil || key.Secret == "" {
		return key, ErrAccount
	}
	return key, nil
}

func (gateway *Gateway) get(ctx context.Context, endpoint, token string, output any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return invalid
	}
	req.Header.Set("Authorization", "Bearer "+token)
	response, err := gateway.client.Do(req)
	if err != nil {
		return ErrTarget
	}
	defer response.Body.Close()
	if response.StatusCode == 401 || response.StatusCode == 403 {
		return ErrAccount
	}
	if response.StatusCode != 200 || json.NewDecoder(io.LimitReader(response.Body, 8<<20)).Decode(output) != nil {
		return ErrTarget
	}
	return nil
}

func (gateway *Gateway) Connect(ctx context.Context, owner session.PersonalDataOwner, project, id string, revision int64, input Setup, authorized func() bool) error {
	if !input.Valid() || authorized == nil || !authorized() || gateway.store.ProjectExists(ctx, owner, project, false) != nil || len(input.Secret) > 32768 || input.App != "" && !identifier.MatchString(input.App) {
		return projects.ErrInvalid
	}
	ctx, cancel := context.WithTimeout(ctx, 35*time.Second)
	defer cancel()
	if id == "" && revision == 0 {
		id = uuid.NewString()
	} else if uuid.Validate(id) != nil || revision <= 0 {
		return projects.ErrInvalid
	}
	link := projects.ChannelLink{ID: id, Revision: revision, ChannelPlan: input.ChannelPlan, Owner: owner, Project: project, Account: input.Account}
	key := credential{App: input.App, Secret: strings.TrimSpace(input.Secret)}
	if input.Account != "" {
		if input.App != "" || input.Secret != "" {
			return projects.ErrInvalid
		}
		var err error
		key, err = gateway.credential(ctx, link)
		if err != nil {
			return err
		}
	}
	if key.Secret == "" {
		return ErrAccount
	}
	var err error
	if link.Platform == "github" {
		err = gateway.verifyGitHub(ctx, &link, &key)
	} else {
		err = gateway.verifyFeishu(ctx, &link, &key)
	}
	if err != nil {
		return err
	}
	var data []byte
	if input.Account == "" {
		data, err = json.Marshal(key)
		if err != nil {
			return invalid
		}
	}
	if err = gateway.store.ConnectChannel(ctx, link, data, authorized); err != nil {
		return err
	}
	gateway.Notify()
	return nil
}

func (gateway *Gateway) Notify() {
	select {
	case gateway.wake <- struct{}{}:
	default:
	}
}

func (gateway *Gateway) runManaged(ctx context.Context) {
	defer close(gateway.done)
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	var workers sync.WaitGroup
	defer workers.Wait()
	type streamState struct {
		stop       context.CancelFunc
		generation string
	}
	streams := map[string]streamState{}
	for ctx.Err() == nil {
		links, err := gateway.store.ActiveChannelLinks(ctx)
		if err == nil {
			active := map[string]string{}
			for _, link := range links {
				if link.Platform == "feishu" {
					active[link.Account] += link.ID + ":" + strconv.FormatInt(link.Revision, 10) + ";"
				}
			}
			for account, stream := range streams {
				if active[account] != stream.generation {
					stream.stop()
					delete(streams, account)
				}
			}
			modelReady := len(links) > 0 && (gateway.ModelReady == nil || gateway.ModelReady())
			for _, link := range links {
				if modelReady && gateway.Develop != nil {
					for range 2 {
						job, claimErr := gateway.store.BeginDevelopment(ctx, link)
						if claimErr != nil {
							break
						}
						workers.Go(func() {
							run, stop := context.WithDeadline(ctx, time.UnixMilli(job.Deadline))
							defer stop()
							if err := gateway.Develop(run, job); err != nil {
								_ = gateway.store.FailDevelopment(context.WithoutCancel(ctx), job)
							}
						})
					}
				}
				if modelReady && gateway.AnswerModel != nil {
					if job, err := gateway.store.BeginAnswer(ctx, link); err == nil {
						workers.Go(func() { defer gateway.Notify(); gateway.processAnswer(ctx, link, job) })
					}
				}
				if request, err := gateway.store.PendingReceipt(ctx, link); err == nil {
					workers.Go(func() { _ = gateway.sendManaged(ctx, link, request, "", nil) })
				}
				if link.Platform == "feishu" {
					if streams[link.Account].stop == nil {
						stream, stop := context.WithCancel(ctx)
						streams[link.Account] = streamState{stop, active[link.Account]}
						workers.Go(func() { gateway.listenFeishu(stream, link) })
					}
				} else if time.Since(time.UnixMilli(link.Checked)) >= 30*time.Second {
					workers.Go(func() { _ = gateway.Sync(ctx, link) })
				}
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-gateway.wake:
		}
	}
}

func (gateway *Gateway) Sync(ctx context.Context, link projects.ChannelLink) error {
	if link.Platform != "github" || link.Account == "" || link.Role == "" {
		return projects.ErrInvalid
	}
	if _, busy := gateway.syncing.LoadOrStore(link.ID, true); busy {
		return projects.ErrConflict
	}
	defer gateway.syncing.Delete(link.ID)
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	key, err := gateway.credential(ctx, link)
	cursor := link.Cursor
	if err == nil {
		cursor, err = gateway.pullGitHub(ctx, link, key)
	}
	fault := ""
	if err != nil {
		fault = "sync"
		if errors.Is(err, ErrAccount) {
			fault = "account"
		}
	}
	if updateErr := gateway.store.ChannelProgress(ctx, link, cursor, fault); updateErr != nil {
		return updateErr
	}
	if err == nil {
		gateway.Notify()
	}
	return err
}

func (gateway *Gateway) replyManaged(ctx context.Context, link projects.ChannelLink, request string, authorized func() bool) error {
	if authorized == nil {
		return projects.ErrInvalid
	}
	return gateway.sendManaged(ctx, link, request, "", authorized)
}

func (gateway *Gateway) Answer(ctx context.Context, link projects.ChannelLink, request, answer string, authorized func() bool) error {
	answer = strings.TrimSpace(answer)
	if authorized == nil || !authorized() || answer == "" || len(answer) > 2048 || strings.Contains(answer, "\x00") || link.Platform == "github" && strings.Contains(strings.ToLower(answer), "@"+strings.ToLower(link.Mention)) {
		return projects.ErrInvalid
	}
	return gateway.sendManaged(ctx, link, request, answer, authorized)
}

func (gateway *Gateway) sendManaged(ctx context.Context, link projects.ChannelLink, request, answer string, authorized func() bool) error {
	state, err := gateway.store.Channel(ctx, link.Owner, link.Project, link.ID)
	var until int64
	if authorized == nil {
		until = state.ReceiptUntil
		if until == 0 || answer != "" {
			return projects.ErrConflict
		}
	}
	if err != nil || state.Revision != link.Revision || !slices.ContainsFunc(state.Requests, func(row projects.ChannelRequest) bool {
		return row.ID == request && (row.Item == "") == (answer != "") && row.Reply == "" && slices.Contains(link.Users, row.Sender)
	}) {
		return projects.ErrConflict
	}
	token, err := gateway.replyToken(ctx, link)
	if err != nil || token == "" || authorized != nil && !authorized() {
		return ErrAccount
	}
	row, err := gateway.store.ClaimManagedReply(ctx, link, request, until, answer != "")
	if err != nil {
		return err
	}
	row.Body = answer
	return gateway.sendClaimed(ctx, link, token, row)
}

func (gateway *Gateway) replyToken(ctx context.Context, link projects.ChannelLink) (string, error) {
	key, err := gateway.credential(ctx, link)
	if err != nil {
		return "", err
	}
	if link.Platform == "github" {
		return gateway.gitHubAccess(ctx, &link, &key, false)
	}
	return gateway.tenantToken(ctx, connection{App: key.App, Secret: key.Secret})
}

func (gateway *Gateway) sendClaimed(ctx context.Context, link projects.ChannelLink, token string, row projects.ChannelRequest) error {
	var message string
	var err error
	if link.Platform == "github" {
		if err = gateway.store.PrepareGitHubReply(ctx, link, row.ID, githubReplyText(row)); err != nil {
			return err
		}
		message, err = gateway.replyGitHub(ctx, token, row)
	} else {
		message, err = gateway.replyFeishu(ctx, token, row)
	}
	if err != nil || message == "" {
		return ErrTarget
	}
	return gateway.store.RecordChannelReply(ctx, link.ID, row.ID, message)
}
