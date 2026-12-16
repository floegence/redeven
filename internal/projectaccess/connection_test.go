package projectaccess

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/projectaccess/testdata/sshfixture"
	"github.com/google/uuid"
	"golang.org/x/crypto/ssh"
)

func TestProjectSSHConfirmation(t *testing.T) {
	server, err := sshfixture.Start("fixture-password")
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	config := Config{Driver: "ssh", Host: "127.0.0.1", Port: server.Port, User: "fixture", Secret: "fixture-password"}
	verify := func(want error) Verification {
		t.Helper()
		result, err := config.Verify(t.Context())
		if !errors.Is(err, want) {
			t.Fatalf("verify = %v, want %v", err, want)
		}
		return result
	}
	config.Secret = ""
	challenge := verify(ErrHostKey)
	config.Secret = "fixture-password"
	if challenge.Fingerprint != server.Fingerprint {
		t.Fatal("wrong host fingerprint")
	}
	config.Fingerprint = "changed"
	verify(ErrCertificate)
	if server.Logins.Load() != 0 {
		t.Fatal("authentication before confirmation")
	}
	config.Fingerprint = challenge.Fingerprint
	verify(nil)
	if server.Logins.Load() != 1 {
		t.Fatal("expected one login")
	}
	config.Secret = "invalid-fixture"
	verify(ErrIdentity)
	config.Key = true
	verify(ErrKey)
	block, err := ssh.MarshalPrivateKeyWithPassphrase(server.ClientKey, "fixture", []byte("fixture-lock"))
	if err != nil {
		t.Fatal(err)
	}
	config.Secret, config.Token = string(pem.EncodeToMemory(block)), "fixture-lock"
	verify(nil)
}

type transportFunc func(*http.Request) (*http.Response, error)

func (handler transportFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return handler(request)
}

func TestProjectCloudIdentities(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	service, _ := json.Marshal(map[string]string{"type": "service_account", "client_email": "fixture@sample.iam.gserviceaccount.com", "project_id": "sample", "private_key": string(pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key)})), "token_uri": "https://invalid.example/ignored"})
	subscription := uuid.NewString()
	for _, test := range []struct {
		config                 Config
		host, body, want, auth string
	}{
		{Config{Driver: "aws", User: "test-id", Secret: "fixture", Token: "temporary"}, "sts.us-east-1.amazonaws.com", `<GetCallerIdentityResponse><GetCallerIdentityResult><Account>123456789012</Account></GetCallerIdentityResult></GetCallerIdentityResponse>`, "123456789012", "AWS4-HMAC-SHA256 "},
		{Config{Driver: "aliyun", User: "test-id", Secret: "fixture", Token: "temporary"}, "sts.aliyuncs.com", `{"AccountId":"123"}`, "123", "ACS3-HMAC-SHA256 "},
		{Config{Driver: "tencent", User: "test-id", Secret: "fixture", Token: "temporary"}, "sts.tencentcloudapi.com", `{"Response":{"AccountId":"456"}}`, "456", "TC3-HMAC-SHA256 "},
		{Config{Driver: "cloudflare", Secret: "fixture"}, "api.cloudflare.com", `{"success":true,"result":{"id":"example","status":"active"}}`, "example", "Bearer fixture"},
		{Config{Driver: "google", Secret: string(service)}, "cloudresourcemanager.googleapis.com", `{"projectId":"sample","state":"ACTIVE"}`, "sample", "Bearer temporary"},
		{Config{Driver: "azure", User: uuid.NewString(), Tenant: uuid.NewString(), Subscription: subscription, Secret: "fixture"}, "management.azure.com", `{"subscriptionId":"` + subscription + `","state":"Enabled"}`, subscription, "Bearer temporary"},
	} {
		t.Run(test.config.Driver, func(t *testing.T) {
			for _, reject := range []bool{false, true} {
				client := &http.Client{Transport: transportFunc(func(request *http.Request) (*http.Response, error) {
					if request.URL.Scheme != "https" || strings.Contains(request.URL.String(), "fixture") {
						t.Fatal("invalid transport")
					}
					body, status := test.body, 200
					switch request.URL.Host {
					case "oauth2.googleapis.com", "login.microsoftonline.com":
						body = `{"access_token":"temporary","expires_in":3600,"token_type":"Bearer"}`
					case test.host:
						if test.config.Driver == "tencent" && (request.Header.Get("X-TC-Region") == "" || request.Header.Get("X-TC-Token") != "temporary") {
							t.Fatal("missing region or temporary token")
						}
						if test.config.Driver == "aliyun" && (request.Header.Get("x-acs-security-token") != "temporary" || !strings.Contains(request.Header.Get("Authorization"), ";x-acs-security-token;")) {
							t.Fatal("missing signed temporary token")
						}
						if !strings.HasPrefix(request.Header.Get("Authorization"), test.auth) {
							t.Fatal("missing authentication")
						}
						if test.config.Driver == "aws" && request.Header.Get("X-Amz-Security-Token") != "temporary" {
							t.Fatal("missing temporary token")
						}
						if reject {
							status = 403
							body = "sensitive upstream message"
						}
					default:
						t.Fatal("unexpected destination")
					}
					return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{"Content-Type": {"application/json"}}}, nil
				})}
				result, err := test.config.verifyCloud(t.Context(), client)
				if reject {
					if err != ErrIdentity || result.Target != "" {
						t.Fatal("rejection was not sanitized")
					}
				} else if err != nil || result.Target != test.want {
					t.Fatalf("identity: %v, %v", result, err)
				}
			}
		})
	}
}

func TestProjectConnectionPolicies(t *testing.T) {
	for _, config := range []Config{{Driver: "unknown", Secret: "fixture"}, {Driver: "postgres", Host: "example.org", Port: 5432, User: "fixture", Secret: "fixture", LocalPlain: true}, {Driver: "redis", Host: "localhost", Port: 6379, Secret: "fixture", LocalPlain: true}, {Driver: "ssh", Host: "example.org:20", Port: 22, User: "fixture", Secret: "fixture"}, {Driver: "azure", Tenant: "../other", User: "fixture", Secret: "fixture"}, {Driver: "aws", Host: "example.org", User: "fixture", Secret: "fixture"}} {
		if _, err := config.Verify(context.Background()); err != ErrInput {
			t.Fatalf("%s: %v", config.Driver, err)
		}
	}
}
