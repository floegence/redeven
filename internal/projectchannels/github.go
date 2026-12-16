package projectchannels

import (
	"context"
	"crypto"
	"crypto/hmac"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/projects"
)

const githubAPI = "https://api.github.com/"

var issueAddress = regexp.MustCompile(`^[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+/issues/[1-9][0-9]*$`)

func parsePrivateKey(value string) *rsa.PrivateKey {
	block, _ := pem.Decode([]byte(value))
	if block == nil {
		return nil
	}
	key, err := x509.ParsePKCS1PrivateKey(block.Bytes)
	if err != nil {
		decoded, _ := x509.ParsePKCS8PrivateKey(block.Bytes)
		key, _ = decoded.(*rsa.PrivateKey)
	}
	if key == nil || key.N.BitLen() < 2048 || key.Validate() != nil {
		return nil
	}
	return key
}

func (conn connection) github(header http.Header, body []byte) (event, error) {
	mac := hmac.New(sha256.New, []byte(conn.WebhookKey))
	mac.Write(body)
	if !hmac.Equal([]byte(header.Get("X-Hub-Signature-256")), []byte("sha256="+hex.EncodeToString(mac.Sum(nil)))) {
		return event{}, invalid
	}
	if header.Get("X-GitHub-Event") != "issue_comment" || header.Get("X-GitHub-Delivery") == "" {
		return event{}, nil
	}
	type person struct {
		ID   int64
		Type string
	}
	var payload struct {
		Action       string
		Installation struct{ ID int64 }
		Repository   struct {
			ID   int64
			Name string `json:"full_name"`
		}
		Sender  person
		Issue   struct{ Number int64 }
		Comment struct {
			ID      int64
			User    person
			Body    string
			Created time.Time `json:"created_at"`
		}
	}
	if json.Unmarshal(body, &payload) != nil || payload.Installation.ID != conn.Installation {
		return event{}, invalid
	}
	comment := payload.Comment
	parts := strings.Fields(comment.Body)
	if payload.Action != "created" || comment.ID <= 0 || payload.Sender.ID <= 0 || payload.Sender.Type != "User" || payload.Sender != comment.User || len(parts) < 2 || !strings.EqualFold(parts[0], "@"+conn.Bot) && !strings.EqualFold(parts[0], "@"+conn.Bot+"[bot]") {
		return event{}, nil
	}
	address := payload.Repository.Name + "/issues/" + strconv.FormatInt(payload.Issue.Number, 10)
	if !issueAddress.MatchString(address) || strings.Contains(address, "/../") || strings.Contains(address, "/./") || comment.Created.IsZero() {
		return event{}, invalid
	}
	return event{strconv.FormatInt(payload.Repository.ID, 10), projects.ChannelRequest{
		Message: strconv.FormatInt(comment.ID, 10), Sender: strconv.FormatInt(comment.User.ID, 10), Address: address,
		Body: strings.TrimPrefix(strings.TrimSpace(comment.Body), parts[0]), Created: comment.Created.UnixMilli(),
	}}, nil
}

func (gateway *Gateway) installationToken(ctx context.Context, conn connection, source string) (string, error) {
	repo, err := strconv.ParseInt(source, 10, 64)
	if err != nil || repo < 1 {
		return "", invalid
	}
	return gateway.mintInstallationToken(ctx, conn, "repository_ids", []int64{repo})
}

func (conn connection) jwt() (string, error) {
	now := time.Now().Unix()
	claims, _ := json.Marshal(map[string]any{"iat": now - 60, "exp": now + 480, "iss": conn.App})
	encode := base64.RawURLEncoding.EncodeToString
	unsigned := encode([]byte(`{"alg":"RS256","typ":"JWT"}`)) + "." + encode(claims)
	digest := sha256.Sum256([]byte(unsigned))
	signature, err := rsa.SignPKCS1v15(rand.Reader, conn.key, crypto.SHA256, digest[:])
	if err != nil {
		return "", err
	}
	return unsigned + "." + encode(signature), nil
}

func (gateway *Gateway) mintInstallationToken(ctx context.Context, conn connection, selector string, repositories any) (string, error) {
	jwt, err := conn.jwt()
	if err != nil {
		return "", err
	}
	var result struct{ Token string }
	endpoint := githubAPI + "app/installations/" + strconv.FormatInt(conn.Installation, 10) + "/access_tokens"
	err = gateway.post(ctx, endpoint, jwt, map[string]any{selector: repositories, "permissions": map[string]string{"issues": "write"}}, &result)
	return result.Token, err
}

func githubReplyText(input projects.ChannelRequest) string {
	if input.Body != "" {
		return input.Body
	}
	return "Redeven: the project role verified the work requested in [this comment](https://github.com/" + input.Address + "#issuecomment-" + input.Message + "). Receipt: `" + input.ID + "`."
}

func (gateway *Gateway) replyGitHub(ctx context.Context, token string, input projects.ChannelRequest) (string, error) {
	var result struct{ ID int64 }
	if !issueAddress.MatchString(input.Address) || strings.Contains(input.Address, "/../") || strings.Contains(input.Address, "/./") {
		return "", invalid
	}
	if err := gateway.post(ctx, githubAPI+"repos/"+input.Address+"/comments", token, map[string]string{"body": githubReplyText(input)}, &result); err != nil || result.ID < 1 {
		return "", invalid
	}
	return strconv.FormatInt(result.ID, 10), nil
}
