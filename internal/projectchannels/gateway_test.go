package projectchannels

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (transport roundTrip) RoundTrip(req *http.Request) (*http.Response, error) {
	return transport(req)
}

func signedMessage(t *testing.T, conn connection, sender int64, text, action string) *http.Request {
	t.Helper()
	created := time.Now().Add(2 * time.Second)
	header := http.Header{}
	var body []byte
	if conn.Platform == "feishu" {
		payload := map[string]any{
			"schema": "2.0", "header": map[string]string{"token": conn.Verification, "app_id": conn.App, "tenant_key": conn.Tenant, "event_id": uuid.NewString(), "event_type": action},
			"event": map[string]any{
				"sender":  map[string]any{"sender_id": map[string]string{"open_id": strconv.FormatInt(sender, 10)}, "sender_type": "user", "tenant_key": conn.Tenant},
				"message": map[string]any{"message_id": "om_request", "chat_type": "group", "chat_id": "777", "message_type": "text", "create_time": strconv.FormatInt(created.UnixMilli(), 10), "content": `{"text":"@_user_1 ` + text + `"}`, "mentions": []any{map[string]any{"key": "@_user_1", "id": map[string]string{"open_id": conn.Bot}}}},
			},
		}
		if action == "url_verification" {
			payload = map[string]any{"type": action, "challenge": "verify", "token": conn.Verification}
		}
		plain, _ := json.Marshal(payload)
		padding := aes.BlockSize - len(plain)%aes.BlockSize
		plain = append(plain, bytes.Repeat([]byte{byte(padding)}, padding)...)
		key := sha256.Sum256([]byte(conn.EncryptKey))
		block, err := aes.NewCipher(key[:])
		if err != nil {
			t.Fatal(err)
		}
		iv := make([]byte, aes.BlockSize)
		rand.Read(iv)
		cipher.NewCBCEncrypter(block, iv).CryptBlocks(plain, plain)
		body, _ = json.Marshal(map[string]string{"encrypt": base64.StdEncoding.EncodeToString(append(iv, plain...))})
		stamp, nonce := strconv.FormatInt(time.Now().Unix(), 10), uuid.NewString()
		sig := sha256.Sum256(append([]byte(stamp+nonce+conn.EncryptKey), body...))
		header.Set("X-Lark-Request-Timestamp", stamp)
		header.Set("X-Lark-Request-Nonce", nonce)
		header.Set("X-Lark-Signature", hex.EncodeToString(sig[:]))
	} else {
		actor := map[string]any{"id": sender, "type": "User"}
		body, _ = json.Marshal(map[string]any{"action": action, "installation": map[string]int{"id": 321}, "repository": map[string]any{"id": 777, "full_name": "owner/bookshop"}, "issue": map[string]int{"number": 9}, "sender": actor, "comment": map[string]any{"user": actor, "id": 45, "created_at": created, "body": "@reader " + text}})
		mac := hmac.New(sha256.New, []byte(conn.WebhookKey))
		mac.Write(body)
		header.Set("X-GitHub-Event", "issue_comment")
		header.Set("X-GitHub-Delivery", uuid.NewString())
		header.Set("X-Hub-Signature-256", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	}
	request := httptest.NewRequest("POST", "/events/"+conn.ID, bytes.NewReader(body))
	request.Header = header
	return request
}

func verifyChannelWork(t *testing.T, store *projects.Store, owner session.PersonalDataOwner, project, role string, repo projects.Repository, input projects.ChannelRequest) {
	t.Helper()
	ctx := t.Context()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	bind := func(thread string) error {
		scope := projects.WithDelivery(ctx, projects.Delivery{Source: input.ID, Repository: repo.ID, Goal: input.Body, Criteria: "check", Workers: []string{"codex"}, Scope: &projects.DeliveryScope{Baseline: strings.Repeat("a", 40), Worker: "codex", Version: "version", Reason: "channel", Expires: time.Now().Add(time.Minute).UnixMilli()}})
		key := uuid.NewString()
		digest := sha256.Sum256([]byte(thread))
		check(store.PrepareThread(scope, owner, project, role, 1, key, digest[:]))
		return store.BindThread(scope, owner, project, role, 1, key, thread)
	}
	check(bind("delivery"))
	if !errors.Is(bind("duplicate"), projects.ErrConflict) {
		t.Fatal("second dispatch")
	}
	item, err := store.ThreadWorkItem(ctx, owner, project, role, "delivery")
	check(err)
	check(store.AdvanceDelivery(ctx, owner, project, "delivery", false))
	check(store.AdvanceDelivery(ctx, owner, project, "delivery", true))
	check(store.ReserveWorker(ctx, owner, projects.WorkerRun{ID: "worker", ProjectID: project, RoleID: role, ThreadID: "delivery", WorkerID: "codex", WorkItemID: item.ID, RepositoryID: repo.ID, Task: "fixture"}, "turn", "run", "call", "version", repo.Path))
	check(store.WorkerStarted(ctx, "worker"))
	if item.Scope == nil || item.Scope.SourceThread != "delivery" {
		t.Fatal("channel item not isolated")
	}
	check(store.RecordDeliveryEvidence(ctx, projects.DeliveryEvidence{RunID: "worker", Command: "test", Patch: "fixture", ExitCode: 0}))
	check(store.SettleWorker(ctx, "worker", "completed", "internal-only"))
	check(store.RecordWorkOutputRead(ctx, owner, project, role, "delivery", "worker", 1))
	check(store.AcknowledgeWorker(ctx, owner, project, role, "delivery", "worker"))
	check(store.AcceptWorkItem(ctx, owner, project, role, "delivery", "worker", "internal-only"))
}

func TestProjectChannelsSignedDeliveryAndReply(t *testing.T) {
	for _, scenario := range []string{"feishu", "github", "feishu/lost", "github/lost"} {
		t.Run(scenario, func(t *testing.T) {
			platform, _, lost := strings.Cut(scenario, "/")
			ctx := t.Context()
			check := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}
			root := t.TempDir()
			path := filepath.Join(root, "projects.sqlite")
			store, err := projects.Open(path)
			check(err)
			t.Cleanup(func() { store.Close() })
			owner := session.PersonalDataOwner{Namespace: "left", Environment: "local", User: "owner"}
			project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{Name: "Bookshop", RequestID: uuid.NewString()})
			check(err)
			_, err = store.Apply(ctx, owner, project, "repositories", "", projects.Change{Name: "Reader", Path: t.TempDir(), Revision: 1, RequestID: uuid.NewString()})
			check(err)
			workspace, err := store.Workspace(ctx, owner, project)
			check(err)
			role, repo := workspace.Roles[0].ID, workspace.Repositories[0]
			conn := connection{ID: "reader", App: "app", Bot: "reader", Platform: platform, Routes: []route{{Project: project, Source: "777", Alias: "mobile", Senders: []string{"42"}}}}
			action := "im.message.receive_v1"
			if platform == "github" {
				key, err := rsa.GenerateKey(rand.Reader, 2048)
				check(err)
				conn.PrivateKey = string(pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key)}))
				conn.WebhookKey = uuid.NewString()
				conn.Installation = 321
				action = "created"
			} else {
				conn.EncryptKey = uuid.NewString()
				conn.Tenant = "team"
				conn.Verification = uuid.NewString()
				conn.Secret = uuid.NewString()
			}
			config := filepath.Join(root, "private.json")
			write := func(connections ...connection) {
				raw, err := json.Marshal(map[string]any{"port": 15432, "connections": connections})
				check(err)
				check(os.WriteFile(config, raw, 0600))
			}
			write(conn, conn)
			if _, err := Load(config, store); err == nil {
				t.Fatal("ambiguous application identity")
			}
			write(conn)
			check(os.Chmod(config, 0644))
			if _, err := Load(config, store); err == nil {
				t.Fatal("accepted a readable credential file")
			}
			check(os.Chmod(config, 0600))
			gateway, err := Load(config, store)
			check(err)
			start := func(receiver *Gateway) {
				receiver.port = 0
				check(receiver.Start())
				t.Cleanup(receiver.Close)
				if !strings.HasPrefix(receiver.server.Addr, "127.0.0.1:") {
					t.Fatal("callback must be loopback-only")
				}
			}
			start(gateway)
			client := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
			list := func() Channel {
				rows, err := gateway.List(ctx, owner, project)
				check(err)
				if len(rows) != 1 {
					t.Fatal(rows)
				}
				return rows[0]
			}
			channel := list().ID
			call := func(req *http.Request, status int) string {
				t.Helper()
				outgoing, err := http.NewRequestWithContext(ctx, req.Method, "http://"+gateway.server.Addr+req.URL.Path, req.Body)
				check(err)
				outgoing.Header = req.Header
				result, err := client.Do(outgoing)
				check(err)
				defer result.Body.Close()
				if result.StatusCode != status {
					t.Fatalf("%d want %d", result.StatusCode, status)
				}
				data, err := io.ReadAll(result.Body)
				check(err)
				return string(data)
			}
			call(httptest.NewRequest("GET", "/_redeven_proxy/api/projects", nil), 404)
			if platform == "feishu" && !strings.Contains(call(signedMessage(t, conn, 42, "", "url_verification"), 200), `"challenge":"verify"`) {
				t.Fatal("challenge failed")
			}
			call(signedMessage(t, conn, 42, "/mobile unbound", action), 200)
			if len(list().Requests) != 0 {
				t.Fatal("received before authorization")
			}
			check(store.SetChannel(ctx, owner, project, channel, role, 0))
			wrong := owner
			wrong.User = "other"
			if _, err := gateway.List(ctx, wrong, project); !errors.Is(err, projects.ErrMissing) {
				t.Fatal("foreign access", err)
			}
			if store.SetChannel(ctx, wrong, project, channel, "", 1) == nil || store.SetChannel(ctx, owner, project, channel, "", 0) == nil {
				t.Fatal("invalid revoke")
			}
			bad := signedMessage(t, conn, 42, "/mobile forged", action)
			bad.Body = io.NopCloser(strings.NewReader("{}"))
			call(bad, 401)
			call(signedMessage(t, conn, 42, "/unknown wrong alias", action), 200)
			call(signedMessage(t, conn, 42, "/mobile edited", "edited"), 200)
			call(signedMessage(t, conn, 43, "/mobile unauthorized", action), 200)
			if len(list().Requests) != 0 {
				t.Fatal("invalid inbound request")
			}
			for range 2 {
				call(signedMessage(t, conn, 42, "/mobile test bookmarks", action), 200)
			}
			gateway.Close()
			if socket, err := net.DialTimeout("tcp4", gateway.server.Addr, time.Second); err == nil {
				socket.Close()
				t.Fatal("callback socket still listening after close")
			}
			check(store.Close())
			store, err = projects.Open(path)
			check(err)
			gateway, err = Load(config, store)
			check(err)
			start(gateway)
			state := list()
			if len(state.Requests) != 1 || state.Requests[0].Body != "test bookmarks" || state.Role != role {
				t.Fatal(state)
			}
			input := state.Requests[0]
			if rows, err := store.WorkItems(ctx, owner, project); err != nil || len(rows) != 0 {
				t.Fatal("inbound message launched work")
			}
			if _, err := store.ClaimChannelReply(ctx, owner, project, channel, input.ID); !errors.Is(err, projects.ErrConflict) {
				t.Fatal("reply without verification", err)
			}
			verifyChannelWork(t, store, owner, project, role, repo, input)
			item, err := store.ThreadWorkItem(ctx, owner, project, role, "delivery")
			check(err)
			if list().Requests[0].Item != item.ID {
				t.Fatal("wrong item")
			}
			sends := 0
			gateway.client.Transport = roundTrip(func(req *http.Request) (*http.Response, error) {
				body, err := io.ReadAll(req.Body)
				check(err)
				out := ""
				switch req.URL.String() {
				case githubAPI + "app/installations/321/access_tokens":
					if !bytes.Contains(body, []byte(`"repository_ids":[777]`)) || strings.Count(req.Header.Get("Authorization"), ".") != 2 {
						t.Fatal("unscoped GitHub token")
					}
					out = `{"token":"fixture"}`
				case feishuAPI + "auth/v3/tenant_access_token/internal":
					out = `{"code":0,"tenant_access_token":"fixture"}`
				case githubAPI + "repos/owner/bookshop/issues/9/comments", feishuAPI + "im/v1/messages/om_request/reply":
					sends++
					if lost {
						return nil, io.ErrUnexpectedEOF
					}
					if req.Header.Get("Authorization") != "Bearer fixture" || bytes.Contains(body, []byte("internal-only")) || bytes.Contains(body, []byte(input.Body)) || !bytes.Contains(body, []byte(input.ID)) {
						t.Fatal("unsafe reply")
					}
					if platform == "feishu" {
						if !bytes.Contains(body, []byte(`"reply_in_thread":true`)) {
							t.Fatal("not in thread")
						}
						out = `{"code":0,"data":{"message_id":"om_reply"}}`
					} else {
						out = `{"id":46}`
					}
				default:
					t.Fatal("unexpected endpoint")
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(out))}, nil
			})
			leases := 0
			if gateway.Reply(ctx, owner, project, channel, input.ID, func() bool { leases++; return leases == 1 }) == nil || sends != 0 || list().Requests[0].Reply != "" {
				t.Fatal("expired lease admitted a reply")
			}
			current := func() bool { return true }
			err = gateway.Reply(ctx, owner, project, channel, input.ID, current)
			if lost != (err != nil) {
				t.Fatal("incorrect delivery status", err)
			}
			gateway.Close()
			check(store.Close())
			store, err = projects.Open(path)
			check(err)
			gateway.store = store
			start(gateway)
			status := list().Requests[0].Reply
			if gateway.Reply(ctx, owner, project, channel, input.ID, current) == nil || sends != 1 || lost && status != "unknown" || !lost && !strings.HasPrefix(status, "sent:") {
				t.Fatal("reply not idempotent")
			}
			check(store.SetChannel(ctx, owner, project, channel, "", 1))
			call(signedMessage(t, conn, 42, "/mobile revoked", action), 200)
			if len(list().Requests) != 0 {
				t.Fatal("revoked route received input")
			}
		})
	}
}

func TestProjectChannelsDisabledByDefault(t *testing.T) {
	gateway, err := Load("", nil)
	if err != nil || gateway != nil || gateway.Start() != nil || gateway.Configured(uuid.NewString()) {
		t.Fatal("unconfigured runtime opened a receiver")
	}
	gateway.Close()
}
