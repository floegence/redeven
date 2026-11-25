package containerengine

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"
)

const (
	testAMD64Digest  = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
	testARM64Digest  = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
	testConfigDigest = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
)

func TestOCIReleaseDiscoveryPaginatesAndSelectsPlatformDigest(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		if request.Header.Get("Authorization") != "Basic "+base64.StdEncoding.EncodeToString([]byte("user:secret")) {
			t.Errorf("registry credential was not applied")
		}
		switch {
		case request.URL.Path == "/v2/team/app/tags/list" && request.URL.Query().Get("last") == "":
			response.Header().Set("Link", `</v2/team/app/tags/list?n=100&last=1.0.0>; rel=next`)
			_ = json.NewEncoder(response).Encode(map[string]any{"tags": []string{"1.0.0"}})
		case request.URL.Path == "/v2/team/app/tags/list":
			_ = json.NewEncoder(response).Encode(map[string]any{"tags": []string{"arm-only", "bad tag"}})
		case strings.HasPrefix(request.URL.Path, "/v2/team/app/manifests/"):
			response.Header().Set("Content-Type", "application/vnd.oci.image.index.v1+json")
			manifests := []map[string]any{{"digest": testARM64Digest, "platform": map[string]string{"os": "linux", "architecture": "arm64"}}}
			if strings.HasSuffix(request.URL.Path, "/1.0.0") {
				manifests = append(manifests, map[string]any{"digest": testAMD64Digest, "platform": map[string]string{"os": "linux", "architecture": "amd64"}})
			}
			_ = json.NewEncoder(response).Encode(map[string]any{"schemaVersion": 2, "manifests": manifests})
		default:
			t.Fatalf("unexpected request %s", request.URL)
		}
	}))
	t.Cleanup(server.Close)
	host := strings.TrimPrefix(server.URL, "https://")
	discovery := OCIReleaseDiscovery{Client: server.Client()}
	request := OCIReleaseTagsRequest{Reference: host + "/team/app:old", Credential: RegistryCredential{Username: "user", Secret: "secret"}}
	tags, err := discovery.ListTags(context.Background(), request)
	if err != nil {
		t.Fatal(err)
	}
	if len(tags) != 2 || tags[0] != "1.0.0" || tags[1] != "arm-only" {
		t.Fatalf("unexpected tag index: %v", tags)
	}
	items, err := discovery.VerifyTags(context.Background(), OCIReleaseVerificationRequest{Reference: request.Reference, PlatformOS: "linux", PlatformArch: "amd64", Credential: request.Credential, Tags: tags})
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 2 {
		t.Fatalf("got %d releases, want 2", len(items))
	}
	byTag := map[string]OCIRelease{items[0].Tag: items[0], items[1].Tag: items[1]}
	if got := byTag["1.0.0"]; !got.Compatible || got.PlatformDigest != testAMD64Digest || !registryDigestPattern.MatchString(got.IndexDigest) {
		t.Fatalf("unexpected amd64 release: %#v", got)
	}
	if got := byTag["arm-only"]; got.Compatible || got.ReasonCode != "PLATFORM_UNAVAILABLE" {
		t.Fatalf("unexpected incompatible release: %#v", got)
	}
}

func TestOCIReleaseDiscoveryUsesBearerChallengeAndVerifiesSingleManifestPlatform(t *testing.T) {
	var server *httptest.Server
	server = httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		if request.URL.Path == "/token" {
			if request.URL.Query().Get("scope") != "repository:team/app:pull" {
				t.Errorf("unexpected token scope %q", request.URL.Query().Get("scope"))
			}
			_ = json.NewEncoder(response).Encode(map[string]string{"token": "registry-token"})
			return
		}
		if request.Header.Get("Authorization") != "Bearer registry-token" {
			response.Header().Set("WWW-Authenticate", `Bearer realm="`+server.URL+`/token",service="test"`)
			response.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch request.URL.Path {
		case "/v2/team/app/tags/list":
			_ = json.NewEncoder(response).Encode(map[string]any{"tags": []string{"2.0.0"}})
		case "/v2/team/app/manifests/2.0.0":
			response.Header().Set("Content-Type", "application/vnd.oci.image.manifest.v1+json")
			_ = json.NewEncoder(response).Encode(map[string]any{"schemaVersion": 2, "config": map[string]string{"digest": testConfigDigest}})
		case "/v2/team/app/blobs/" + testConfigDigest:
			_ = json.NewEncoder(response).Encode(map[string]string{"os": "linux", "architecture": "amd64", "created": "2026-01-02T03:04:05.000Z"})
		default:
			t.Fatalf("unexpected request %s", request.URL)
		}
	}))
	t.Cleanup(server.Close)
	host := strings.TrimPrefix(server.URL, "https://")
	discovery := OCIReleaseDiscovery{Client: server.Client()}
	tags, err := discovery.ListTags(context.Background(), OCIReleaseTagsRequest{Reference: host + "/team/app"})
	if err != nil {
		t.Fatal(err)
	}
	items, err := discovery.VerifyTags(context.Background(), OCIReleaseVerificationRequest{Reference: host + "/team/app", PlatformOS: "linux", PlatformArch: "amd64", Tags: tags, ResolvePublishedAt: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || !items[0].Compatible || !registryDigestPattern.MatchString(items[0].PlatformDigest) {
		t.Fatalf("unexpected releases: %#v", items)
	}
	if items[0].PublishedAtUnixMs != time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC).UnixMilli() {
		t.Fatalf("published timestamp = %d", items[0].PublishedAtUnixMs)
	}
}

func TestOCIReleaseDiscoveryVerifiesAnExactPlatformDigest(t *testing.T) {
	manifest := []byte(`{"schemaVersion":2,"config":{"digest":"` + testConfigDigest + `"}}`)
	sum := sha256.Sum256(manifest)
	digest := "sha256:" + hex.EncodeToString(sum[:])
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/v2/team/app/manifests/" + digest:
			response.Header().Set("Content-Type", "application/vnd.oci.image.manifest.v1+json")
			_, _ = response.Write(manifest)
		case "/v2/team/app/blobs/" + testConfigDigest:
			_ = json.NewEncoder(response).Encode(map[string]string{"os": "linux", "architecture": "amd64"})
		default:
			response.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(server.Close)
	host := strings.TrimPrefix(server.URL, "https://")
	items, err := (OCIReleaseDiscovery{Client: server.Client()}).VerifyDigests(context.Background(), OCIReleaseDigestVerificationRequest{
		Reference: host + "/team/app", PlatformOS: "linux", PlatformArch: "amd64", Digests: []string{digest},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || !items[0].Compatible || !items[0].DigestVerified || items[0].PlatformDigest != digest {
		t.Fatalf("exact digest verification = %#v", items)
	}
}

func TestOCIReleaseDiscoveryKeepsUnverifiableTagVisibleButDisabled(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/v2/team/app/tags/list":
			_ = json.NewEncoder(response).Encode(map[string]any{"tags": []string{"bad", "good"}})
		case "/v2/team/app/manifests/bad":
			response.Header().Set("Content-Type", "application/vnd.oci.image.manifest.v1+json")
			_, _ = response.Write([]byte(`{"schemaVersion":2,"config":{"digest":"invalid"}}`))
		case "/v2/team/app/manifests/good":
			response.Header().Set("Content-Type", "application/vnd.oci.image.index.v1+json")
			_ = json.NewEncoder(response).Encode(map[string]any{"schemaVersion": 2, "manifests": []map[string]any{{"digest": testAMD64Digest, "platform": map[string]string{"os": "linux", "architecture": "amd64"}}}})
		default:
			t.Fatalf("unexpected request %s", request.URL)
		}
	}))
	t.Cleanup(server.Close)
	host := strings.TrimPrefix(server.URL, "https://")
	discovery := OCIReleaseDiscovery{Client: server.Client()}
	tags, err := discovery.ListTags(context.Background(), OCIReleaseTagsRequest{Reference: host + "/team/app"})
	if err != nil {
		t.Fatal(err)
	}
	items, err := discovery.VerifyTags(context.Background(), OCIReleaseVerificationRequest{Reference: host + "/team/app", PlatformOS: "linux", PlatformArch: "amd64", Tags: tags})
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 2 {
		t.Fatalf("releases = %#v", items)
	}
	byTag := map[string]OCIRelease{items[0].Tag: items[0], items[1].Tag: items[1]}
	if bad := byTag["bad"]; bad.Compatible || bad.ReasonCode != "RELEASE_IDENTITY_UNVERIFIABLE" {
		t.Fatalf("unverifiable tag = %#v", bad)
	}
	if !byTag["good"].Compatible {
		t.Fatalf("valid tag was lost: %#v", byTag["good"])
	}
}

func TestOCIReleaseDiscoveryListsWithoutResolvingManifests(t *testing.T) {
	manifestRequests := 0
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		if strings.Contains(request.URL.Path, "/manifests/") {
			manifestRequests++
			t.Fatalf("tag listing resolved a manifest: %s", request.URL)
		}
		_ = json.NewEncoder(response).Encode(map[string]any{"tags": []string{"3.0.0", "2.0.0"}})
	}))
	t.Cleanup(server.Close)
	host := strings.TrimPrefix(server.URL, "https://")
	tags, err := (OCIReleaseDiscovery{Client: server.Client()}).ListTags(context.Background(), OCIReleaseTagsRequest{Reference: host + "/team/app"})
	if err != nil || len(tags) != 2 || manifestRequests != 0 {
		t.Fatalf("tags = %#v, manifest requests = %d, error = %v", tags, manifestRequests, err)
	}
}

func TestOCIReleaseDiscoveryPreservesVerifiedSiblingsOnSourceFailure(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/v2/team/app/manifests/good":
			response.Header().Set("Content-Type", "application/vnd.oci.image.index.v1+json")
			_ = json.NewEncoder(response).Encode(map[string]any{"schemaVersion": 2, "manifests": []map[string]any{{"digest": testAMD64Digest, "platform": map[string]string{"os": "linux", "architecture": "amd64"}}}})
		case "/v2/team/app/manifests/limited":
			response.WriteHeader(http.StatusTooManyRequests)
		default:
			t.Fatalf("unexpected request %s", request.URL)
		}
	}))
	t.Cleanup(server.Close)
	host := strings.TrimPrefix(server.URL, "https://")
	items, err := (OCIReleaseDiscovery{Client: server.Client()}).VerifyTags(context.Background(), OCIReleaseVerificationRequest{
		Reference: host + "/team/app", PlatformOS: "linux", PlatformArch: "amd64", Tags: []string{"good", "limited"},
	})
	if !errors.Is(err, ErrImageRateLimited) || len(items) != 1 || items[0].Tag != "good" || !items[0].Compatible {
		t.Fatalf("partial verification = %#v, error = %v", items, err)
	}
}

func TestOCIReleaseIndexRejectsIncompleteTagScans(t *testing.T) {
	for _, scenario := range []string{"cycle", "page-budget", "page-size"} {
		t.Run(scenario, func(t *testing.T) {
			pages := 0
			server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
				pages++
				if pages > maxRegistryTagPages {
					t.Error("scan continued past its request budget")
					http.Error(response, "too many pages", http.StatusBadRequest)
					return
				}
				next := "cycle"
				tags := []string{"1.0.0"}
				switch scenario {
				case "page-budget":
					next = strconv.Itoa(pages)
				case "page-size":
					tags = make([]string, registryTagPageSize+1)
				}
				response.Header().Set("Link", "<?last="+next+">; rel=\"next\"")
				_ = json.NewEncoder(response).Encode(map[string]any{"tags": tags})
			}))
			t.Cleanup(server.Close)
			repo := strings.TrimPrefix(server.URL, "https://") + "/team/app"
			tags, err := (OCIReleaseDiscovery{Client: server.Client()}).ListTags(t.Context(), OCIReleaseTagsRequest{Reference: repo})
			if tags != nil || !errors.Is(err, ErrImageRegistryResponseInvalid) {
				t.Fatalf("incomplete scan returned tags=%v, err=%v", tags, err)
			}
		})
	}
}

func TestRegistryNextLinkRejectsCrossRegistryPagination(t *testing.T) {
	requestURL := mustParseURLForTest(t, "https://registry.example/v2/team/app/tags/list")
	reference, err := parseRegistryReference("registry.example/team/app")
	if err != nil {
		t.Fatal(err)
	}
	for _, link := range []string{
		`<https://attacker.example/v2/team/app/tags/list?last=one&n=100>; rel="next"`,
		`<https://registry.example/v2/team/app/tags/list-extra?last=one&n=100>; rel="next"`,
		`<https://user:secret@registry.example/v2/team/app/tags/list?last=one&n=100>; rel="next"`,
		`<https://registry.example/v2/team/app/tags/list?last=one&n=1001>; rel="next"`,
	} {
		if got, err := registryNextLink(requestURL, []string{link}, reference); got != "" || !errors.Is(err, ErrImageRegistryResponseInvalid) {
			t.Fatalf("accepted unsafe pagination URL %q from %q", got, link)
		}
	}
}

func TestParseRegistryReferenceRejectsURLAndRepositoryInjection(t *testing.T) {
	for _, value := range []string{
		"https://registry.example/team/app",
		"registry.example/team/../admin:latest",
		"registry.example/team/app?scope=admin",
		"registry.example/team/app@sha256:not-a-digest",
		"registry.example/team/app:bad/tag",
	} {
		if _, err := parseRegistryReference(value); err == nil {
			t.Errorf("accepted invalid reference %q", value)
		}
	}
}

func TestRegistryContentDigestRejectsMismatchedHeader(t *testing.T) {
	if _, err := registryContentDigest("sha256:"+strings.Repeat("a", 64), []byte("different")); err == nil {
		t.Fatal("accepted a Registry content digest that does not match the manifest bytes")
	}
}

func TestOCIReleaseDiscoveryPreservesRateLimitAndCancellation(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, _ *http.Request) {
		response.WriteHeader(http.StatusTooManyRequests)
	}))
	t.Cleanup(server.Close)
	host := strings.TrimPrefix(server.URL, "https://")
	discovery := OCIReleaseDiscovery{Client: server.Client()}
	if _, err := discovery.ListTags(context.Background(), OCIReleaseTagsRequest{Reference: host + "/team/app"}); !errors.Is(err, ErrImageRateLimited) {
		t.Fatalf("rate limit error = %v", err)
	}
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := discovery.ListTags(cancelled, OCIReleaseTagsRequest{Reference: host + "/team/app"}); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancellation error = %v", err)
	}
}

func mustParseURLForTest(t *testing.T, value string) *url.URL {
	t.Helper()
	parsed, err := url.Parse(value)
	if err != nil {
		t.Fatal(err)
	}
	return parsed
}
