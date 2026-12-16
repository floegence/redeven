package projectchannels

import (
	"bytes"
	"context"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type connection struct {
	ID           string  `json:"id"`
	Platform     string  `json:"platform"`
	App          string  `json:"app_id"`
	Bot          string  `json:"bot"`
	Tenant       string  `json:"tenant"`
	Secret       string  `json:"app_secret"`
	Verification string  `json:"verification_token"`
	EncryptKey   string  `json:"encrypt_key"`
	Installation int64   `json:"installation_id"`
	WebhookKey   string  `json:"webhook_secret"`
	PrivateKey   string  `json:"private_key"`
	Routes       []route `json:"routes"`
	key          *rsa.PrivateKey
}

type route struct {
	Project string   `json:"project_id"`
	Source  string   `json:"source"`
	Alias   string   `json:"alias"`
	Senders []string `json:"senders"`
	id      string
}

type Channel struct {
	ID         string                `json:"id"`
	Connection string                `json:"connection"`
	Platform   string                `json:"platform"`
	Source     string                `json:"source"`
	Alias      string                `json:"alias"`
	Senders    []string              `json:"senders"`
	Managed    *projects.ChannelLink `json:"managed,omitempty"`
	projects.ChannelState
}

type Gateway struct {
	ModelReady  func() bool
	Develop     func(context.Context, projects.DevelopmentJob) error
	AnswerModel func(context.Context, projects.AnswerPrompt, func() bool) (projects.AnswerResult, error)
	port        int
	store       *projects.Store
	connections []connection
	client      *http.Client
	server      *http.Server
	stop        context.CancelFunc
	done        chan struct{}
	wake        chan struct{}
	syncing     sync.Map
}

var identifier = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,128}$`)
var invalid = errors.New("invalid private project channel configuration")

func Load(path string, store *projects.Store) (*Gateway, error) {
	gateway := &Gateway{store: store, wake: make(chan struct{}, 1), client: &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	if path == "" {
		if store == nil {
			return nil, nil
		}
		return gateway, nil
	}
	info, err := os.Lstat(path)
	if !filepath.IsAbs(path) || err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 1<<20 || store == nil {
		return nil, invalid
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, invalid
	}
	defer file.Close()
	opened, err := file.Stat()
	if err != nil || !os.SameFile(info, opened) {
		return nil, invalid
	}
	var config struct {
		Port        int          `json:"port"`
		Connections []connection `json:"connections"`
	}
	decoder := json.NewDecoder(io.LimitReader(file, (1<<20)+1))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&config) != nil || decoder.Decode(new(any)) != io.EOF || config.Port < 1024 || config.Port > 65535 || len(config.Connections) == 0 {
		return nil, invalid
	}
	seen := map[string]bool{}
	for index := range config.Connections {
		conn := &config.Connections[index]
		identity := strings.Join([]string{conn.Platform, conn.App, conn.Tenant, strconv.FormatInt(conn.Installation, 10)}, ":")
		if !identifier.MatchString(conn.ID) || seen[conn.ID] || seen[identity] || !identifier.MatchString(conn.Bot) || !identifier.MatchString(conn.App) || len(conn.Routes) == 0 {
			return nil, invalid
		}
		seen[conn.ID], seen[identity] = true, true
		switch conn.Platform {
		case "feishu":
			if !identifier.MatchString(conn.Tenant) || conn.Verification == "" || len(conn.EncryptKey) < 16 || conn.Secret == "" || conn.Installation != 0 {
				return nil, invalid
			}
		case "github":
			conn.key = parsePrivateKey(conn.PrivateKey)
			if conn.key == nil || conn.Installation <= 0 || len(conn.WebhookKey) < 16 || conn.Tenant != "" {
				return nil, invalid
			}
		default:
			return nil, invalid
		}
		for position := range conn.Routes {
			target := &conn.Routes[position]
			key := identity + ":" + target.Source + ":" + target.Alias
			if uuid.Validate(target.Project) != nil || !identifier.MatchString(target.Source) || target.Alias != "" && !identifier.MatchString(target.Alias) || seen[key] || len(target.Senders) == 0 {
				return nil, invalid
			}
			if conn.Platform == "github" {
				if repo, err := strconv.ParseInt(target.Source, 10, 64); err != nil || repo <= 0 || strconv.FormatInt(repo, 10) != target.Source {
					return nil, invalid
				}
			}
			seen[key] = true
			for _, sender := range target.Senders {
				if !identifier.MatchString(sender) {
					return nil, invalid
				}
			}
			slices.Sort(target.Senders)
			input, _ := json.Marshal([]any{identity, conn.ID, conn.Bot, target})
			target.id = uuid.NewSHA1(uuid.NameSpaceURL, input).String()
		}
	}
	gateway.port, gateway.connections = config.Port, config.Connections
	return gateway, nil
}

func (gateway *Gateway) Start() error {
	if gateway == nil {
		return nil
	}
	if gateway.stop != nil {
		return nil
	}
	if len(gateway.connections) > 0 {
		listener, err := net.Listen("tcp4", "127.0.0.1:"+strconv.Itoa(gateway.port))
		if err != nil {
			return err
		}
		server := &http.Server{Addr: listener.Addr().String(), Handler: gateway, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 10 * time.Second, MaxHeaderBytes: 16 << 10}
		gateway.server = server
		go server.Serve(listener)
	}
	ctx, cancel := context.WithCancel(context.Background())
	gateway.stop = cancel
	gateway.done = make(chan struct{})
	go gateway.runManaged(ctx)
	return nil
}

func (gateway *Gateway) Close() {
	if gateway != nil && gateway.stop != nil {
		gateway.stop()
		<-gateway.done
		gateway.stop = nil
	}
	if gateway != nil && gateway.server != nil {
		_ = gateway.server.Close()
	}
}

func (gateway *Gateway) Configured(project string) bool {
	return gateway != nil && slices.ContainsFunc(gateway.connections, func(conn connection) bool {
		return slices.ContainsFunc(conn.Routes, func(target route) bool { return target.Project == project })
	})
}

func (gateway *Gateway) List(ctx context.Context, owner session.PersonalDataOwner, project string) ([]Channel, error) {
	channels := []Channel{}
	if gateway == nil {
		return channels, nil
	}
	if err := gateway.store.ProjectExists(ctx, owner, project, true); err != nil {
		return nil, err
	}
	for _, conn := range gateway.connections {
		for _, target := range conn.Routes {
			if target.Project != project {
				continue
			}
			state, err := gateway.store.Channel(ctx, owner, project, target.id)
			if err != nil {
				return nil, err
			}
			channels = append(channels, Channel{target.id, conn.ID, conn.Platform, target.Source, target.Alias, target.Senders, nil, state})
		}
	}
	links, err := gateway.store.ChannelLinks(ctx, owner, project)
	if err != nil {
		return nil, err
	}
	for _, link := range links {
		state, err := gateway.store.Channel(ctx, owner, project, link.ID)
		if err != nil {
			return nil, err
		}
		if state.Revision != link.Revision {
			return nil, projects.ErrConflict
		}
		channels = append(channels, Channel{ID: link.ID, Platform: link.Platform, Connection: link.Target, Source: link.Source, Senders: link.Senders, Managed: &link, ChannelState: state})
	}
	return channels, nil
}

type event struct {
	source string
	projects.ChannelRequest
}

func (gateway *Gateway) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	if request.Method != http.MethodPost || request.URL.RawQuery != "" {
		writer.WriteHeader(http.StatusNotFound)
		return
	}
	for _, conn := range gateway.connections {
		if request.URL.Path != "/events/"+conn.ID {
			continue
		}
		body, err := io.ReadAll(http.MaxBytesReader(writer, request.Body, 1<<20))
		if err != nil {
			writer.WriteHeader(http.StatusRequestEntityTooLarge)
			return
		}
		var input event
		var challenge string
		if conn.Platform == "feishu" {
			input, challenge, err = conn.feishu(request.Header, body)
		} else {
			input, err = conn.github(request.Header, body)
		}
		if err != nil {
			writer.WriteHeader(http.StatusUnauthorized)
			return
		}
		if challenge != "" {
			writer.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(writer).Encode(map[string]string{"challenge": challenge})
			return
		}
		alias := ""
		input.Body = strings.TrimSpace(input.Body)
		if strings.HasPrefix(input.Body, "/") {
			selector := strings.Fields(input.Body)[0]
			alias = strings.TrimPrefix(selector, "/")
			if !identifier.MatchString(alias) {
				writer.WriteHeader(http.StatusOK)
				return
			}
			input.Body = strings.TrimSpace(strings.TrimPrefix(input.Body, selector))
		}
		for _, target := range conn.Routes {
			if target.Source != input.source || target.Alias != alias || !slices.Contains(target.Senders, input.Sender) || input.Body == "" {
				continue
			}
			ctx, cancel := context.WithTimeout(request.Context(), 2*time.Second)
			err := gateway.store.ReceiveChannel(ctx, target.Project, target.id, input.ChannelRequest)
			cancel()
			if err != nil && !errors.Is(err, projects.ErrInvalid) {
				writer.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			break
		}
		writer.WriteHeader(http.StatusOK)
		return
	}
	writer.WriteHeader(http.StatusNotFound)
}

func (gateway *Gateway) post(ctx context.Context, endpoint, token string, payload, output any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(data))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	result, err := gateway.client.Do(request)
	if err != nil {
		return err
	}
	defer result.Body.Close()
	if result.StatusCode < 200 || result.StatusCode >= 300 || json.NewDecoder(io.LimitReader(result.Body, 1<<20)).Decode(output) != nil {
		return errors.New("channel response unavailable")
	}
	return nil
}

func (gateway *Gateway) Reply(ctx context.Context, owner session.PersonalDataOwner, project, channel, request string, authorized func() bool) error {
	if gateway == nil || authorized == nil || !authorized() || gateway.store.ProjectExists(ctx, owner, project, false) != nil {
		return projects.ErrMissing
	}
	links, err := gateway.store.ChannelLinks(ctx, owner, project)
	if err != nil {
		return err
	}
	for _, link := range links {
		if link.ID == channel {
			return gateway.replyManaged(ctx, link, request, authorized)
		}
	}
	for _, conn := range gateway.connections {
		for _, target := range conn.Routes {
			if target.Project != project || target.id != channel {
				continue
			}
			state, err := gateway.store.Channel(ctx, owner, project, channel)
			if err != nil || !slices.ContainsFunc(state.Requests, func(row projects.ChannelRequest) bool {
				return row.ID == request && row.Item != "" && row.Reply == "" && slices.Contains(target.Senders, row.Sender)
			}) {
				return projects.ErrConflict
			}
			var token string
			if conn.Platform == "github" {
				token, err = gateway.installationToken(ctx, conn, target.Source)
			} else {
				token, err = gateway.tenantToken(ctx, conn)
			}
			if err != nil || token == "" {
				return errors.New("channel authentication unavailable")
			}
			if !authorized() {
				return projects.ErrConflict
			}
			input, err := gateway.store.ClaimChannelReply(ctx, owner, project, channel, request)
			if err != nil {
				return err
			}
			var external string
			if conn.Platform == "github" {
				external, err = gateway.replyGitHub(ctx, token, input)
			} else {
				external, err = gateway.replyFeishu(ctx, token, input)
			}
			if err != nil || external == "" {
				return errors.New("channel reply unconfirmed")
			}
			return gateway.store.RecordChannelReply(ctx, channel, request, external)
		}
	}
	return projects.ErrMissing
}
