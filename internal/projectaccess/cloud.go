package projectaccess

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/aws/signer/v4"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
	"golang.org/x/oauth2/jwt"
)

var cloudClient = &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
var cloudID = regexp.MustCompile(`^[a-zA-Z0-9._:-]{1,128}$`)

func cloudResponse(client *http.Client, request *http.Request, output any) error {
	response, err := client.Do(request)
	if err != nil {
		return ErrConnect
	}
	defer response.Body.Close()
	if response.StatusCode == 400 || response.StatusCode == 401 || response.StatusCode == 403 {
		return ErrIdentity
	}
	if response.StatusCode != 200 {
		return ErrConnect
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 1<<20+1))
	if err != nil || len(data) > 1<<20 {
		return ErrConnect
	}
	if request.URL.Host == "sts.us-east-1.amazonaws.com" {
		err = xml.Unmarshal(data, output)
	} else {
		err = json.Unmarshal(data, output)
	}
	if err != nil {
		return ErrConnect
	}
	return nil
}

func (cfg Config) verifyCloud(ctx context.Context, client *http.Client) (Verification, error) {
	result := Verification{Kind: "account"}
	if cfg.Driver != "azure" && (cfg.Tenant != "" || cfg.Subscription != "") || cfg.Driver != "aws" && cfg.Driver != "aliyun" && cfg.Driver != "tencent" && cfg.Token != "" {
		return result, ErrInput
	}
	if cfg.Driver == "google" || cfg.Driver == "cloudflare" {
		if cfg.User != "" {
			return result, ErrInput
		}
	} else if !cloudID.MatchString(cfg.User) {
		return result, ErrInput
	}
	switch cfg.Driver {
	case "aws":
		result.Provider = "AWS"
		request, _ := http.NewRequestWithContext(ctx, "GET", "https://sts.us-east-1.amazonaws.com/?Action=GetCallerIdentity&Version=2011-06-15", nil)
		creds := aws.Credentials{AccessKeyID: cfg.User, SecretAccessKey: cfg.Secret, SessionToken: cfg.Token}
		if v4.NewSigner().SignHTTP(ctx, creds, request, hashText(""), "sts", "us-east-1", time.Now().UTC()) != nil {
			return result, ErrInput
		}
		var info struct {
			Account string `xml:"GetCallerIdentityResult>Account"`
		}
		if err := cloudResponse(client, request, &info); err != nil {
			return result, err
		}
		result.Target = info.Account
	case "aliyun", "tencent":
		var info struct {
			AccountID string `json:"AccountId"`
			Response  struct {
				Account string `json:"AccountId"`
				Error   *struct{ Code string }
			}
		}
		request := cfg.identityRequest(ctx, time.Now().UTC())
		if err := cloudResponse(client, request, &info); err != nil {
			return result, err
		}
		result.Provider, result.Target = "Alibaba Cloud", info.AccountID
		if cfg.Driver == "tencent" {
			if info.Response.Error != nil {
				return result, ErrIdentity
			}
			result.Provider, result.Target = "Tencent Cloud", info.Response.Account
		}
	case "cloudflare":
		result.Provider = "Cloudflare"
		request, _ := http.NewRequestWithContext(ctx, "GET", "https://api.cloudflare.com/client/v4/user/tokens/verify", nil)
		request.Header.Set("Authorization", "Bearer "+cfg.Secret)
		var info struct {
			Success bool
			Result  struct{ Status, ID string }
		}
		if err := cloudResponse(client, request, &info); err != nil {
			return result, err
		}
		if !info.Success || info.Result.Status != "active" {
			return result, ErrIdentity
		}
		result.Target = info.Result.ID
	case "azure":
		result.Provider = "Microsoft Azure"
		for _, value := range []string{cfg.User, cfg.Tenant, cfg.Subscription} {
			if uuid.Validate(value) != nil || len(value) != 36 {
				return result, ErrInput
			}
		}
		form := url.Values{"grant_type": {"client_credentials"}, "client_id": {cfg.User}, "client_secret": {cfg.Secret}, "scope": {"https://management.azure.com/.default"}}
		login, _ := http.NewRequestWithContext(ctx, "POST", "https://login.microsoftonline.com/"+cfg.Tenant+"/oauth2/v2.0/token", strings.NewReader(form.Encode()))
		login.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		var auth struct {
			Token string `json:"access_token"`
		}
		if err := cloudResponse(client, login, &auth); err != nil {
			return result, err
		}
		if auth.Token == "" {
			return result, ErrIdentity
		}
		request, _ := http.NewRequestWithContext(ctx, "GET", "https://management.azure.com/subscriptions/"+cfg.Subscription+"?api-version=2022-12-01", nil)
		request.Header.Set("Authorization", "Bearer "+auth.Token)
		var info struct{ SubscriptionID, State string }
		if err := cloudResponse(client, request, &info); err != nil {
			return result, err
		}
		if !strings.EqualFold(info.SubscriptionID, cfg.Subscription) || info.State != "Enabled" {
			return result, ErrIdentity
		}
		result.Target = info.SubscriptionID
	case "google":
		result.Provider = "Google Cloud"
		var key struct {
			Type       string
			Project    string `json:"project_id"`
			Email      string `json:"client_email"`
			PrivateKey string `json:"private_key"`
		}
		if json.Unmarshal([]byte(cfg.Secret), &key) != nil || key.Type != "service_account" || !cloudID.MatchString(key.Project) || !strings.HasSuffix(key.Email, ".gserviceaccount.com") || key.PrivateKey == "" {
			return result, ErrKey
		}
		config := jwt.Config{Email: key.Email, PrivateKey: []byte(key.PrivateKey), TokenURL: "https://oauth2.googleapis.com/token", Scopes: []string{"https://www.googleapis.com/auth/cloud-platform.read-only"}}
		token, err := config.TokenSource(context.WithValue(ctx, oauth2.HTTPClient, client)).Token()
		if err != nil || !token.Valid() {
			return result, ErrIdentity
		}
		request, _ := http.NewRequestWithContext(ctx, "GET", "https://cloudresourcemanager.googleapis.com/v3/projects/"+key.Project, nil)
		request.Header.Set("Authorization", "Bearer "+token.AccessToken)
		var info struct{ ProjectID, State string }
		if err := cloudResponse(client, request, &info); err != nil {
			return result, err
		}
		if info.ProjectID != key.Project || info.State != "ACTIVE" {
			return result, ErrIdentity
		}
		result.Target = info.ProjectID
	default:
		return result, ErrInput
	}
	if !cloudID.MatchString(result.Target) {
		return result, ErrIdentity
	}
	return result, nil
}

func hashText(text string) string {
	digest := sha256.Sum256([]byte(text))
	return hex.EncodeToString(digest[:])
}

func signText(key []byte, text string) []byte {
	signer := hmac.New(sha256.New, key)
	signer.Write([]byte(text))
	return signer.Sum(nil)
}

func (cfg Config) identityRequest(ctx context.Context, now time.Time) *http.Request {
	if cfg.Driver == "aliyun" {
		request, _ := http.NewRequestWithContext(ctx, "GET", "https://sts.aliyuncs.com/", nil)
		request.Header.Set("Accept", "application/json")
		request.Header.Set("x-acs-action", "GetCallerIdentity")
		request.Header.Set("x-acs-content-sha256", hashText(""))
		request.Header.Set("x-acs-date", now.Format(time.RFC3339))
		request.Header.Set("x-acs-signature-nonce", uuid.NewString())
		request.Header.Set("x-acs-version", "2015-04-01")
		headers := "host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version"
		if cfg.Token != "" {
			request.Header.Set("x-acs-security-token", cfg.Token)
			headers = "host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-security-token;x-acs-signature-nonce;x-acs-version"
		}
		canonical := "GET\n/\n\nhost:" + request.Host + "\n"
		for _, name := range strings.Split(headers, ";")[1:] {
			canonical += name + ":" + request.Header.Get(name) + "\n"
		}
		canonical += "\n" + headers + "\n" + hashText("")
		signature := signText([]byte(cfg.Secret), "ACS3-HMAC-SHA256\n"+hashText(canonical))
		request.Header.Set("Authorization", "ACS3-HMAC-SHA256 Credential="+cfg.User+",SignedHeaders="+headers+",Signature="+hex.EncodeToString(signature))
		return request
	}
	request, _ := http.NewRequestWithContext(ctx, "POST", "https://sts.tencentcloudapi.com/", strings.NewReader("{}"))
	date, stamp := now.Format(time.DateOnly), strconv.FormatInt(now.Unix(), 10)
	request.Header.Set("Content-Type", "application/json; charset=utf-8")
	request.Header.Set("X-TC-Action", "GetCallerIdentity")
	request.Header.Set("X-TC-Version", "2018-08-13")
	request.Header.Set("X-TC-Region", "ap-guangzhou")
	if cfg.Token != "" {
		request.Header.Set("X-TC-Token", cfg.Token)
	}
	request.Header.Set("X-TC-Timestamp", stamp)
	scope := date + "/sts/tc3_request"
	canonical := "POST\n/\n\ncontent-type:application/json; charset=utf-8\nhost:" + request.Host + "\n\ncontent-type;host\n" + hashText("{}")
	key := signText(signText(signText([]byte("TC3"+cfg.Secret), date), "sts"), "tc3_request")
	signature := signText(key, "TC3-HMAC-SHA256\n"+stamp+"\n"+scope+"\n"+hashText(canonical))
	request.Header.Set("Authorization", "TC3-HMAC-SHA256 Credential="+cfg.User+"/"+scope+", SignedHeaders=content-type;host, Signature="+hex.EncodeToString(signature))
	return request
}
