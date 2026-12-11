package pluginmarket

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/releaseprojection"
)

const validCatalogResponse = `{
  "data": [{
    "app_id": "github.repo.1289352675.metrics",
    "publisher_id": "github.repo.1289352675",
    "source_kind": "official",
    "presentation": {
      "default_locale": "en-US",
      "icon": {
        "url": "/v1/apps/github.repo.1289352675.metrics/icon?sha256=949adb221cd3e990ebe350947cc17d1b415d6175f99df98aeb5c47d70fb3cce1",
        "media_type": "image/png",
        "width": 512,
        "height": 512,
        "sha256": "949adb221cd3e990ebe350947cc17d1b415d6175f99df98aeb5c47d70fb3cce1"
      },
      "locales": [
        {"locale": "en-US", "app_name": "Metrics", "publisher_name": "Redeven Official", "summary": "Collect and display service metrics.", "keywords": ["metrics", "monitoring"]},
        {"locale": "zh-CN", "app_name": "指标", "publisher_name": "Redeven 官方", "summary": "收集并展示服务指标。", "keywords": ["指标", "监控"]}
      ]
    },
    "categories": ["infrastructure"],
    "channels": ["stable"],
    "latest": {"channel": "stable", "version": "4.0.0", "availability_status": "visible"}
  }],
  "meta": {"request_id": "req_catalog", "generation": 7, "stale": false}
}`

const validLatestResponse = `{
  "data": {
    "app_id": "github.repo.1289352675.metrics",
    "channel": "stable",
    "version": "4.0.0",
    "source": {
      "provider": "github",
      "repository_id": 1289352675,
      "repository_owner": "floegence",
      "repository_name": "redeven-official-plugins",
      "release_id": 363464766,
      "tag": "metrics-v4.0.0",
      "target_commit": "6c446e9a72986a52ed57fe52ac0f52423a201edb"
    },
    "asset": {
      "asset_id": 497702097,
      "name": "metrics-4.0.0.redevplugin",
      "url": "https://github.com/floegence/redeven-official-plugins/releases/download/metrics-v4.0.0/metrics-4.0.0.redevplugin",
      "size": 409266,
      "sha256": "3dd8cc3fc30c347d6276b88ece0913ad8f15cd762704e7902ba6290351bb5e3c"
    },
    "release_identity_digest": "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "publisher_id": "github.repo.1289352675",
    "package_sha256": "8bc0bf9dc43c2f183e532e3f0d4d5921d3d103d40d6aca918958b3337563359a",
    "manifest_sha256": "79a512b3749024e1306cdb4ecc14c77684f180c07fdc32c2bbe59589c617767a",
    "entries_sha256": "5b5b5a0c16196cae96bed838aa22ebbacf09b14c9462d1dac1abffe56f27d639"
  },
  "meta": {
    "request_id": "req_latest",
    "generation": 7,
    "stale": false
  }
}`

const validDetailResponse = `{
  "data": {
    "app_id": "github.repo.1289352675.metrics",
    "publisher_id": "github.repo.1289352675",
    "source_kind": "official",
    "presentation": {
      "default_locale": "en-US",
      "icon": {
        "url": "/v1/apps/github.repo.1289352675.metrics/icon?sha256=949adb221cd3e990ebe350947cc17d1b415d6175f99df98aeb5c47d70fb3cce1",
        "media_type": "image/png",
        "width": 512,
        "height": 512,
        "sha256": "949adb221cd3e990ebe350947cc17d1b415d6175f99df98aeb5c47d70fb3cce1"
      },
      "locales": [{"locale": "en-US", "app_name": "Metrics", "publisher_name": "Redeven Official", "summary": "Collect and display service metrics.", "description": ["Display endpoint metrics."], "highlights": ["Compare metric history."], "keywords": ["metrics"]}]
    },
    "categories": ["infrastructure"],
    "channels": ["stable"],
    "repository": {"provider": "github", "repository_id": 1289352675, "owner": "floegence", "name": "redeven-official-plugins", "url": "https://github.com/floegence/redeven-official-plugins"},
    "status": "active",
    "latest": [{"channel": "stable", "version": "4.1.0", "availability_status": "visible"}]
  },
  "meta": {"request_id": "req_detail", "generation": 41, "stale": false}
}`

type roundTripFunc func(*http.Request) (*http.Response, error)

func (fn roundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) { return fn(request) }

func response(status int, body string, headers http.Header) *http.Response {
	return &http.Response{
		StatusCode: status,
		Body:       io.NopCloser(strings.NewReader(body)),
		Header:     headers,
	}
}

func catalogResponseWithInstallPreview(t *testing.T) string {
	t.Helper()
	var catalog CatalogResponse
	if err := json.Unmarshal([]byte(validCatalogResponse), &catalog); err != nil {
		t.Fatalf("decode catalog fixture: %v", err)
	}
	var latest LatestReleaseResponse
	if err := json.Unmarshal([]byte(validLatestResponse), &latest); err != nil {
		t.Fatalf("decode release fixture: %v", err)
	}
	preview := InstallPreview{
		Release:               latest.Data,
		SecuritySummary:       host.ExternalPackageSecuritySummary{SummarySHA256: "sha256:" + strings.Repeat("a", 64)},
		ReleaseIdentityDigest: latest.Data.ReleaseIdentityDigest,
		ManifestSHA256:        "sha256:79a512b3749024e1306cdb4ecc14c77684f180c07fdc32c2bbe59589c617767a",
		ContractSetSHA256:     "sha256:" + strings.Repeat("c", 64),
		SummarySHA256:         "sha256:" + strings.Repeat("a", 64),
	}
	bindPreviewSummary(t, &preview)
	catalog.Data[0].Latest.InstallPreview = &preview
	raw, err := json.Marshal(catalog)
	if err != nil {
		t.Fatalf("encode catalog fixture: %v", err)
	}
	return string(raw)
}

func bindPreviewSummary(t *testing.T, preview *InstallPreview) {
	t.Helper()
	digest, err := releaseprojection.SecuritySummarySHA256(preview.SecuritySummary)
	if err != nil {
		t.Fatal(err)
	}
	preview.SummarySHA256 = digest
	preview.SecuritySummary.SummarySHA256 = digest
}

func TestSnapshotInstallOptionsExcludeResourceCeilingsAndIgnoreStoredSuggestions(t *testing.T) {
	preview := InstallPreview{SecuritySummary: host.ExternalPackageSecuritySummary{Permissions: []host.ExternalPackagePermissionSummary{
		{PermissionID: "fs.selected.read"}, {PermissionID: "network.client"},
	}}}
	plugin := CatalogApp{Latest: LatestPointer{InstallPreview: &preview}, InstallPermissionOptions: []string{"unexpected"}}
	snapshot := Snapshot{Apps: []CatalogApp{plugin}}
	options := snapshot.Clone().Apps[0].InstallPermissionOptions
	if len(options) != 1 || options[0] != "network.client" {
		t.Fatalf("unexpected install permission options: %v", options)
	}
}

func TestValidateLatestReleaseAcceptsInstallPreviewEvidence(t *testing.T) {
	var release LatestRelease
	if err := json.Unmarshal([]byte(validLatestResponse), &struct {
		Data *LatestRelease `json:"data"`
	}{Data: &release}); err != nil {
		t.Fatalf("decode fixture: %v", err)
	}
	preview := InstallPreview{
		Release:               release,
		SecuritySummary:       host.ExternalPackageSecuritySummary{SummarySHA256: "sha256:" + strings.Repeat("a", 64)},
		ReleaseIdentityDigest: release.ReleaseIdentityDigest,
		ManifestSHA256:        "sha256:79a512b3749024e1306cdb4ecc14c77684f180c07fdc32c2bbe59589c617767a",
		ContractSetSHA256:     "sha256:" + strings.Repeat("c", 64),
		SummarySHA256:         "sha256:" + strings.Repeat("a", 64),
	}
	bindPreviewSummary(t, &preview)
	release.InstallPreview = &preview
	if err := validateLatestRelease(release); err != nil {
		t.Fatalf("validateLatestRelease() error = %v", err)
	}
	altered := preview
	altered.SecuritySummary.Permissions = append(altered.SecuritySummary.Permissions, host.ExternalPackagePermissionSummary{PermissionID: "network.client"})
	release.InstallPreview = &altered
	if err := validateLatestRelease(release); err == nil {
		t.Fatal("accepted changed access declarations with the original digest")
	}

	preview.ReleaseIdentityDigest = "sha256:" + strings.Repeat("d", 64)
	release.InstallPreview = &preview
	if err := validateLatestRelease(release); err == nil {
		t.Fatal("validateLatestRelease() accepted mismatched preview identity")
	}
}

func TestValidateLatestReleaseAcceptsReviewedPluginTag(t *testing.T) {
	var response LatestReleaseResponse
	if err := json.Unmarshal([]byte(validLatestResponse), &response); err != nil {
		t.Fatal(err)
	}
	release := response.Data
	release.Source.Tag = "weather-v" + release.Version
	release.Asset.URL = strings.Replace(release.Asset.URL, "metrics-v4.0.0", release.Source.Tag, 1)
	if err := validateLatestReleaseWithPreview(release, false); err != nil {
		t.Fatalf("prefixed tag rejected: %v", err)
	}
	for _, tag := range []string{"../v" + release.Version, "weather/v" + release.Version, "weather v" + release.Version, ""} {
		release.Source.Tag = tag
		if err := validateLatestReleaseWithPreview(release, false); err == nil {
			t.Fatalf("accepted unsafe tag %q", tag)
		}
	}
}

func TestMarketAcceptsCommunityWithoutClientNegotiation(t *testing.T) {
	var catalog CatalogResponse
	if err := json.Unmarshal([]byte(validCatalogResponse), &catalog); err != nil {
		t.Fatal(err)
	}
	catalog.Data[0].SourceKind = "community"
	catalog.Data[0].Categories = []string{"other"}
	if err := validateAppSummary(catalog.Data[0]); err != nil {
		t.Fatal(err)
	}
}

func TestServiceRefreshesAndKeepsValidatedCacheSeparate(t *testing.T) {
	t.Parallel()
	cachePath := filepath.Join(t.TempDir(), "plugin-market-lkg.json")
	now := time.Date(2026, 8, 1, 8, 30, 0, 0, time.UTC)
	transport := roundTripFunc(func(request *http.Request) (*http.Response, error) {
		switch request.URL.Path {
		case "/v1/catalog":
			if request.URL.Query().Has("redeven_version") || request.URL.Query().Has("redevplugin_version") || request.Header.Get("X-Redeven-Market-Capabilities") != "" {
				t.Fatalf("catalog compatibility query = %q", request.URL.RawQuery)
			}
			return response(http.StatusOK, catalogResponseWithInstallPreview(t), http.Header{"Etag": {`"catalog-g7"`}}), nil
		default:
			return response(http.StatusNotFound, `{}`, nil), nil
		}
	})
	service, err := NewService(ServiceOptions{
		Origin:     "https://apps.redeven.com",
		CachePath:  cachePath,
		HTTPClient: &http.Client{Transport: transport},
		Now:        func() time.Time { return now },
	})
	if err != nil {
		t.Fatalf("NewService() error = %v", err)
	}

	snapshot, err := service.Refresh(context.Background())
	if err != nil {
		t.Fatalf("Refresh() error = %v", err)
	}
	if snapshot.Stale || snapshot.Generation != 7 || snapshot.ETag != `"catalog-g7"` || len(snapshot.Apps) != 1 {
		t.Fatalf("unexpected live snapshot: %#v", snapshot)
	}
	if snapshot.Apps[0].Release == nil || snapshot.Apps[0].Release.Version != "4.0.0" {
		t.Fatalf("missing exact latest release: %#v", snapshot.Apps[0])
	}
	if snapshot.Apps[0].Presentation.Icon == nil || snapshot.Apps[0].Presentation.Icon.SHA256 != "949adb221cd3e990ebe350947cc17d1b415d6175f99df98aeb5c47d70fb3cce1" {
		t.Fatalf("missing verified market icon: %#v", snapshot.Apps[0].Presentation.Icon)
	}

	offline, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: cachePath,
		HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
			return nil, errors.New("offline")
		})},
		Now: func() time.Time { return now.Add(time.Hour) },
	})
	if err != nil {
		t.Fatalf("NewService(offline) error = %v", err)
	}
	if local, ok := offline.CachedSnapshot(); !ok || !local.Stale || local.Source != SnapshotSourceCache {
		t.Fatalf("CachedSnapshot() = %#v, %v", local, ok)
	}
	if _, err := offline.Refresh(context.Background()); err == nil || !strings.Contains(err.Error(), "offline") {
		t.Fatalf("offline Refresh() error = %v", err)
	}
}

func TestServiceRefreshUsesCatalogInstallPreviewWithoutLatestRequest(t *testing.T) {
	t.Parallel()
	var requestedPaths []string
	transport := roundTripFunc(func(request *http.Request) (*http.Response, error) {
		requestedPaths = append(requestedPaths, request.URL.Path)
		return response(http.StatusOK, catalogResponseWithInstallPreview(t), nil), nil
	})
	service, err := NewService(ServiceOptions{
		Origin: "https://apps.redeven.com", CachePath: filepath.Join(t.TempDir(), "market.json"),
		HTTPClient: &http.Client{Transport: transport},
	})
	if err != nil {
		t.Fatal(err)
	}
	snapshot, err := service.Refresh(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(requestedPaths, []string{"/v1/catalog", "/v1/adoptions"}) {
		t.Fatalf("requested paths = %v", requestedPaths)
	}
	if len(snapshot.Apps) != 1 || snapshot.Apps[0].Release == nil || snapshot.Apps[0].Release.Version != "4.0.0" {
		t.Fatalf("snapshot release = %#v", snapshot.Apps)
	}
}

func TestServiceRefreshRejectsVisibleReleaseWithoutInstallPreview(t *testing.T) {
	t.Parallel()
	service, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: filepath.Join(t.TempDir(), "market.json"),
		HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
			return response(http.StatusOK, validCatalogResponse, nil), nil
		})},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Refresh(context.Background()); !errors.Is(err, ErrInvalidResponse) || !strings.Contains(err.Error(), "install preview") {
		t.Fatalf("Refresh() error = %v", err)
	}
}

func TestServiceRefreshDoesNotReplaceCacheWithOlderGeneration(t *testing.T) {
	t.Parallel()
	cachePath := filepath.Join(t.TempDir(), "market.json")
	requestCount := 0
	service, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: cachePath,
		HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
			requestCount++
			body := catalogResponseWithInstallPreview(t)
			if requestCount == 1 {
				body = strings.Replace(body, `"generation":7`, `"generation":9`, 1)
			}
			return response(http.StatusOK, body, nil), nil
		})},
	})
	if err != nil {
		t.Fatal(err)
	}
	first, err := service.Refresh(context.Background())
	if err != nil || first.Generation != 9 {
		t.Fatalf("first Refresh() = %#v, %v", first, err)
	}
	if _, err := service.Refresh(context.Background()); !errors.Is(err, ErrInvalidResponse) || !strings.Contains(err.Error(), "moved backwards") {
		t.Fatalf("older Refresh() error = %v", err)
	}

	reloaded, err := NewService(ServiceOptions{Origin: "https://apps.redeven.com", CachePath: cachePath})
	if err != nil {
		t.Fatal(err)
	}
	cached, ok := reloaded.CachedSnapshot()
	if !ok || cached.Generation != 9 {
		t.Fatalf("CachedSnapshot() = %#v, %t", cached, ok)
	}
}

func TestServiceDetailReturnsMarketGeneration(t *testing.T) {
	t.Parallel()
	service, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: filepath.Join(t.TempDir(), "plugin-market-lkg.json"),
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			if request.URL.Path != "/v1/apps/github.repo.1289352675.metrics" {
				return response(http.StatusNotFound, `{}`, nil), nil
			}
			return response(http.StatusOK, validDetailResponse, nil), nil
		})},
	})
	if err != nil {
		t.Fatalf("NewService() error = %v", err)
	}
	detail, generation, err := service.Detail(context.Background(), "github.repo.1289352675.metrics")
	if err != nil {
		t.Fatalf("Detail() error = %v", err)
	}
	if generation != 41 || detail.AppID != "github.repo.1289352675.metrics" {
		t.Fatalf("detail = %#v, generation = %d", detail, generation)
	}
	if detail.Presentation.Icon == nil || detail.Presentation.Icon.SHA256 != "949adb221cd3e990ebe350947cc17d1b415d6175f99df98aeb5c47d70fb3cce1" {
		t.Fatalf("detail icon = %#v", detail.Presentation.Icon)
	}
}

func TestServiceDetailCategoryContract(t *testing.T) {
	for _, categories := range [][]string{{"utilities"}, {"other"}, {}, {"weather"}, {"data", "utilities"}} {
		raw, err := json.Marshal(categories)
		if err != nil {
			t.Fatal(err)
		}
		body := strings.Replace(validDetailResponse, `"categories": ["infrastructure"]`, `"categories": `+string(raw), 1)
		service, err := NewService(ServiceOptions{
			Origin: "https://apps.redeven.com", CachePath: filepath.Join(t.TempDir(), "market.json"),
			HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
				return response(http.StatusOK, body, nil), nil
			})},
		})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = service.Close() })
		detail, _, err := service.Detail(context.Background(), "github.repo.1289352675.metrics")
		valid := len(categories) == 1 && (categories[0] == "utilities" || categories[0] == "other")
		if valid && (err != nil || !slices.Equal(detail.Categories, categories)) {
			t.Fatalf("category %v: detail=%+v err=%v", categories, detail, err)
		}
		if !valid && !errors.Is(err, ErrInvalidResponse) {
			t.Fatalf("accepted detail categories %v: %v", categories, err)
		}
	}
}

func TestServiceDetailRejectsStaleGeneration(t *testing.T) {
	t.Parallel()
	stale := strings.Replace(validDetailResponse, `"stale": false`, `"stale": true`, 1)
	service, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: filepath.Join(t.TempDir(), "plugin-market-lkg.json"),
		HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
			return response(http.StatusOK, stale, nil), nil
		})},
	})
	if err != nil {
		t.Fatalf("NewService() error = %v", err)
	}
	if _, generation, err := service.Detail(context.Background(), "github.repo.1289352675.metrics"); !errors.Is(err, ErrInvalidResponse) || generation != -1 {
		t.Fatalf("Detail() error = %v, generation = %d", err, generation)
	}
}

func TestServiceIconReturnsEvidenceBoundBytes(t *testing.T) {
	t.Parallel()
	data := []byte("verified market icon")
	digest := fmt.Sprintf("%x", sha256.Sum256(data))
	icon := PresentationIcon{
		URL:       "/v1/apps/github.repo.1289352675.metrics/icon?sha256=" + digest,
		MediaType: "image/png",
		Width:     128,
		Height:    128,
		SHA256:    digest,
	}
	service, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: filepath.Join(t.TempDir(), "plugin-market-lkg.json"),
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			if request.URL.Path != "/v1/apps/github.repo.1289352675.metrics/icon" || request.URL.Query().Get("sha256") != digest {
				t.Fatalf("request URL = %s", request.URL)
			}
			return response(http.StatusOK, string(data), http.Header{"Content-Type": {"image/png"}}), nil
		})},
	})
	if err != nil {
		t.Fatal(err)
	}
	asset, err := service.Icon(context.Background(), "github.repo.1289352675.metrics", icon)
	if err != nil {
		t.Fatalf("Icon() error = %v", err)
	}
	if string(asset.Data) != string(data) || asset.MediaType != icon.MediaType || asset.SHA256 != digest {
		t.Fatalf("asset = %#v", asset)
	}
}

func TestServiceIconRejectsUnverifiedResponses(t *testing.T) {
	t.Parallel()
	data := []byte("verified market icon")
	digest := fmt.Sprintf("%x", sha256.Sum256(data))
	icon := PresentationIcon{
		URL:       "/v1/apps/github.repo.1289352675.metrics/icon?sha256=" + digest,
		MediaType: "image/png",
		Width:     128,
		Height:    128,
		SHA256:    digest,
	}
	tests := []struct {
		name     string
		response func(*http.Request) *http.Response
	}{
		{name: "digest mismatch", response: func(*http.Request) *http.Response {
			return response(http.StatusOK, "different bytes", http.Header{"Content-Type": {"image/png"}})
		}},
		{name: "oversized body", response: func(*http.Request) *http.Response {
			return response(http.StatusOK, strings.Repeat("x", maxMarketIcon+1), http.Header{"Content-Type": {"image/png"}})
		}},
		{name: "wrong content type", response: func(*http.Request) *http.Response {
			return response(http.StatusOK, string(data), http.Header{"Content-Type": {"image/webp"}})
		}},
		{name: "redirected response", response: func(*http.Request) *http.Response {
			result := response(http.StatusOK, string(data), http.Header{"Content-Type": {"image/png"}})
			result.Request = &http.Request{URL: &url.URL{Scheme: "https", Host: "other.invalid", Path: "/icon"}}
			return result
		}},
	}
	for _, testCase := range tests {
		t.Run(testCase.name, func(t *testing.T) {
			service, err := NewService(ServiceOptions{
				Origin:    "https://apps.redeven.com",
				CachePath: filepath.Join(t.TempDir(), "plugin-market-lkg.json"),
				HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
					return testCase.response(request), nil
				})},
			})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := service.Icon(context.Background(), "github.repo.1289352675.metrics", icon); !errors.Is(err, ErrInvalidResponse) {
				t.Fatalf("Icon() error = %v, want ErrInvalidResponse", err)
			}
		})
	}
}

func TestServiceIconRejectsInvalidEvidenceBeforeRequest(t *testing.T) {
	t.Parallel()
	called := false
	service, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: filepath.Join(t.TempDir(), "plugin-market-lkg.json"),
		HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
			called = true
			return response(http.StatusOK, "icon", http.Header{"Content-Type": {"image/png"}}), nil
		})},
	})
	if err != nil {
		t.Fatal(err)
	}
	invalid := PresentationIcon{URL: "/v1/apps/com.example.plugin/icon?sha256=abc", MediaType: "image/png", Width: 128, Height: 128, SHA256: "abc"}
	if _, err := service.Icon(context.Background(), "BadPlugin", invalid); !errors.Is(err, ErrInvalidResponse) || called {
		t.Fatalf("Icon() error = %v, request called = %t", err, called)
	}
}

func TestServiceRejectsUnknownFieldsWithoutReplacingCache(t *testing.T) {
	t.Parallel()
	invalid := strings.Replace(validCatalogResponse, `"generation": 7`, `"generation": 7, "unexpected": true`, 1)
	service, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: filepath.Join(t.TempDir(), "plugin-market-lkg.json"),
		HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
			return response(http.StatusOK, invalid, nil), nil
		})},
	})
	if err != nil {
		t.Fatalf("NewService() error = %v", err)
	}
	if _, err := service.Refresh(context.Background()); !errors.Is(err, ErrInvalidResponse) {
		t.Fatalf("Refresh() error = %v, want ErrInvalidResponse", err)
	}
}

func TestMarketRefreshRejectsLegacyAppFieldsAndKeepsAcceptedGeneration(t *testing.T) {
	valid := catalogResponseWithInstallPreview(t)
	for _, alias := range []struct{ current, retired string }{{`"app_id":`, `"plugin_id":`}, {`"app_name":`, `"name":`}} {
		t.Run(alias.retired, func(t *testing.T) {
			body := valid
			service, err := NewService(ServiceOptions{CachePath: filepath.Join(t.TempDir(), "catalog.json"), HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
				return response(http.StatusOK, body, nil), nil
			})}})
			if err != nil {
				t.Fatal(err)
			}
			accepted, err := service.Refresh(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			for _, replacement := range []string{alias.retired, alias.retired + `"old",` + alias.current} {
				body = strings.Replace(valid, alias.current, replacement, 1)
				if _, err := service.Refresh(t.Context()); !errors.Is(err, ErrInvalidResponse) {
					t.Fatalf("expected invalid catalog field, got %v", err)
				}
				cached, ok := service.CachedSnapshot()
				if !ok || cached.Generation != accepted.Generation || len(cached.Apps) != 1 || cached.Apps[0].AppID != accepted.Apps[0].AppID {
					t.Fatalf("accepted catalog changed: %#v", cached)
				}
			}
		})
	}
}

func TestServiceRejectsNonCanonicalOrDuplicatePresentation(t *testing.T) {
	t.Parallel()
	invalid := strings.ReplaceAll(validCatalogResponse, `"en-US"`, `"en-us"`)
	invalid = strings.Replace(invalid, `"keywords": ["metrics", "monitoring"]`, `"keywords": ["metrics", "METRICS"]`, 1)
	service, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: filepath.Join(t.TempDir(), "plugin-market-lkg.json"),
		HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
			return response(http.StatusOK, invalid, nil), nil
		})},
	})
	if err != nil {
		t.Fatalf("NewService() error = %v", err)
	}
	if _, err := service.Refresh(context.Background()); !errors.Is(err, ErrInvalidResponse) {
		t.Fatalf("Refresh() error = %v, want ErrInvalidResponse", err)
	}
}

func TestPresentationValidationRejectsUnsafeAndIncompleteFields(t *testing.T) {
	t.Parallel()

	compact := PresentationCompact{
		DefaultLocale: "en-US",
		Locales: []PresentationCompactLocale{
			{Locale: "en-US", AppName: "Example", PublisherName: "Publisher", Summary: "Summary", Keywords: []string{"example"}},
			{Locale: "zh-CN", AppName: "示例", PublisherName: "发布者", Summary: "摘要", Keywords: []string{"示例"}},
		},
	}
	compactCases := []struct {
		name   string
		mutate func(*PresentationCompact)
	}{
		{name: "C1 control character", mutate: func(value *PresentationCompact) { value.Locales[0].Summary = "bad\u0085text" }},
		{name: "missing localized publisher", mutate: func(value *PresentationCompact) { value.Locales[1].PublisherName = "" }},
		{name: "summary too long", mutate: func(value *PresentationCompact) { value.Locales[0].Summary = strings.Repeat("s", 241) }},
		{name: "keyword too long", mutate: func(value *PresentationCompact) { value.Locales[0].Keywords[0] = strings.Repeat("k", 65) }},
	}
	for _, testCase := range compactCases {
		t.Run(testCase.name, func(t *testing.T) {
			candidate := compact
			candidate.Locales = append([]PresentationCompactLocale(nil), compact.Locales...)
			candidate.Locales[0].Keywords = append([]string(nil), compact.Locales[0].Keywords...)
			candidate.Locales[1].Keywords = append([]string(nil), compact.Locales[1].Keywords...)
			testCase.mutate(&candidate)
			if validateCompactPresentation(candidate, "com.example.plugin") {
				t.Fatal("validateCompactPresentation accepted invalid presentation")
			}
		})
	}

	full := validFullPresentationForTest()
	full.Locales[1].PublisherName = ""
	if validateFullPresentation(full, "com.example.plugin") {
		t.Fatal("validateFullPresentation accepted incomplete publisher localization")
	}
	full = validFullPresentationForTest()
	full.Locales[0].Description[0] = strings.Repeat("d", 1001)
	if validateFullPresentation(full, "com.example.plugin") {
		t.Fatal("validateFullPresentation accepted an overlong paragraph")
	}
}

func validFullPresentationForTest() PresentationFull {
	return PresentationFull{
		DefaultLocale: "en-US",
		Locales: []PresentationFullLocale{
			{
				Locale: "en-US", AppName: "Example", PublisherName: "Publisher", Summary: "Summary",
				Description: []string{"Description"}, Highlights: []string{"Highlight"}, Keywords: []string{"example"},
				Surfaces: []PresentationSurface{{SurfaceID: "example.main", Label: "Example"}},
				Settings: []PresentationSetting{{Key: "mode", Label: "Mode", Options: []PresentationSettingOption{{Value: "safe", Label: "Safe"}}}},
			},
			{
				Locale: "zh-CN", AppName: "示例", PublisherName: "发布者", Summary: "摘要",
				Description: []string{"介绍"}, Highlights: []string{"亮点"}, Keywords: []string{"示例"},
				Surfaces: []PresentationSurface{{SurfaceID: "example.main", Label: "示例"}},
				Settings: []PresentationSetting{{Key: "mode", Label: "模式", Options: []PresentationSettingOption{{Value: "safe", Label: "安全"}}}},
			},
		},
	}
}

func TestCatalogInstallPreviewRetainsExactOrdinaryPackage(t *testing.T) {
	t.Parallel()
	service, err := NewService(ServiceOptions{
		Origin:    "https://apps.redeven.com",
		CachePath: filepath.Join(t.TempDir(), "plugin-market-lkg.json"),
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			if request.URL.Path == "/v1/catalog" {
				return response(http.StatusOK, catalogResponseWithInstallPreview(t), nil), nil
			}
			return response(http.StatusNotFound, `{}`, nil), nil
		})},
	})
	if err != nil {
		t.Fatalf("NewService() error = %v", err)
	}
	snapshot, err := service.Refresh(context.Background())
	if err != nil {
		t.Fatalf("Refresh() error = %v", err)
	}
	release, err := snapshot.LatestRelease("github.repo.1289352675.metrics", "stable")
	if err != nil {
		t.Fatalf("LatestRelease() error = %v", err)
	}
	if release.PackageSHA256 == release.Asset.SHA256 || release.Version != "4.0.0" {
		t.Fatalf("package and transport digests must remain distinct: %#v", release)
	}
}

func TestMarketReleaseRejectsRepositoryIdentityImpersonation(t *testing.T) {
	var response LatestReleaseResponse
	if err := json.Unmarshal([]byte(validLatestResponse), &response); err != nil {
		t.Fatal(err)
	}
	for _, mutate := range []func(*LatestRelease){
		func(r *LatestRelease) { r.Source.RepositoryID = 42 },
		func(r *LatestRelease) { r.PublisherID = "github.repo.42" },
		func(r *LatestRelease) { r.AppID = "github.repo.12893526750.metrics" },
	} {
		release := response.Data
		mutate(&release)
		if validateLatestReleaseWithPreview(release, false) == nil {
			t.Fatalf("accepted foreign identity: %+v", release)
		}
	}
}

func TestMarketSummaryRequiresMatchingPublisherInPreview(t *testing.T) {
	var response CatalogResponse
	if err := json.Unmarshal([]byte(catalogResponseWithInstallPreview(t)), &response); err != nil {
		t.Fatal(err)
	}
	response.Data[0].PublisherID = "github.repo.42"
	if validateAppSummary(response.Data[0]) == nil {
		t.Fatal("accepted preview for another publisher")
	}
}

func TestMarketDetailRejectsAnotherRepositoryIdentity(t *testing.T) {
	service, err := NewService(ServiceOptions{Origin: "https://plugins.example.test", CachePath: filepath.Join(t.TempDir(), "market.json"), HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
		return response(http.StatusOK, strings.ReplaceAll(validDetailResponse, `"repository_id": 1289352675`, `"repository_id": 42`), nil), nil
	})}})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := service.Detail(context.Background(), "github.repo.1289352675.metrics"); !errors.Is(err, ErrInvalidResponse) {
		t.Fatalf("accepted mismatched detail: %v", err)
	}
}

func TestRepositoryIdentityMismatchPreservesValidatedCache(t *testing.T) {
	t.Parallel()
	cachePath := filepath.Join(t.TempDir(), "market.json")
	body := catalogResponseWithInstallPreview(t)
	service, err := NewService(ServiceOptions{
		Origin: "https://plugins.example.test", CachePath: cachePath,
		HTTPClient: &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
			return response(http.StatusOK, body, nil), nil
		})},
	})
	if err != nil {
		t.Fatal(err)
	}
	valid, err := service.Refresh(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(cachePath)
	if err != nil {
		t.Fatal(err)
	}
	var forged CatalogResponse
	if err := json.Unmarshal([]byte(body), &forged); err != nil {
		t.Fatal(err)
	}
	forged.Meta.Generation++
	forged.Data[0].Latest.InstallPreview.Release.Source.RepositoryID = 42
	raw, err := json.Marshal(forged)
	if err != nil {
		t.Fatal(err)
	}
	body = string(raw)
	if _, err := service.Refresh(context.Background()); !errors.Is(err, ErrInvalidResponse) {
		t.Fatalf("foreign repository refresh: %v", err)
	}
	after, err := os.ReadFile(cachePath)
	if err != nil || string(after) != string(before) {
		t.Fatalf("invalid refresh changed the durable cache: %v", err)
	}
	if cached, ok := service.CachedSnapshot(); !ok || cached.Generation != valid.Generation ||
		cached.Apps[0].Release.Source.RepositoryID != valid.Apps[0].Release.Source.RepositoryID {
		t.Fatalf("invalid refresh changed the in-memory snapshot: %+v", cached)
	}
	valid.Apps[0].Release.Source.RepositoryID = 42
	poisoned, err := json.Marshal(valid)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(cachePath, poisoned, 0o600); err != nil {
		t.Fatal(err)
	}
	restarted, err := NewService(ServiceOptions{Origin: "https://plugins.example.test", CachePath: cachePath})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = restarted.Close() })
	if _, ok := restarted.CachedSnapshot(); ok {
		t.Fatal("accepted foreign repository identity from disk after restart")
	}
}

func TestMarketCategoryContract(t *testing.T) {
	var catalog CatalogResponse
	if err := json.Unmarshal([]byte(validCatalogResponse), &catalog); err != nil {
		t.Fatal(err)
	}
	for _, category := range []string{"development", "infrastructure", "utilities", "data", "collaboration", "productivity", "games", "lifestyle", "health", "education", "finance", "media", "other"} {
		catalog.Data[0].Categories = []string{category}
		if err := validateAppSummary(catalog.Data[0]); err != nil {
			t.Fatalf("%s: %v", category, err)
		}
	}
	for _, categories := range [][]string{{}, {"weather"}, {"Data"}, {""}, {"data", "utilities"}} {
		catalog.Data[0].Categories = categories
		if err := validateAppSummary(catalog.Data[0]); err == nil {
			t.Fatalf("accepted %v", categories)
		}
	}
}
