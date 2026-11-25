package managedwebservice

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestOCIReleaseOpenRanksAcrossRegistryPagesBeforeLimitingCandidates(t *testing.T) {
	const total = 15003
	var reads atomic.Int32
	var failNextPage atomic.Bool
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v2/team/app/tags/list" {
			t.Errorf("catalog requested more than tag names: %s", request.URL)
			http.NotFound(response, request)
			return
		}
		reads.Add(1)
		start, _ := strconv.Atoi(request.URL.Query().Get("last"))
		if start > 0 && failNextPage.Load() {
			response.WriteHeader(http.StatusTooManyRequests)
			return
		}
		count, err := strconv.Atoi(request.URL.Query().Get("n"))
		if err != nil || count < 1 {
			t.Errorf("unbounded tag request: %s", request.URL)
			return
		}
		end := min(start+count, total)
		if end < total {
			response.Header().Set("Link", "<?last="+strconv.Itoa(end)+"&n="+strconv.Itoa(count)+">; rel=\"next\"")
		}
		tags := make([]string, 0, end-start)
		for index := start; index < end; index++ {
			tags = append(tags, "0.1."+strconv.Itoa(index))
		}
		_ = json.NewEncoder(response).Encode(map[string]any{"tags": tags})
	}))
	t.Cleanup(server.Close)
	repo := strings.TrimPrefix(server.URL, "https://") + "/team/app"
	manager := &Manager{releaseClient: server.Client()}
	browse := releaseBrowseContext{Scope: "service:large", Spec: TemplateSpec{Kind: DeploymentContainer, Container: &ContainerTemplateSpec{Image: repo}}, Current: &ReleaseIdentity{Kind: "oci", Source: repo, Tag: "0.1.12"}}
	result, err := manager.browseReleaseCandidates(t.Context(), browse, ReleaseCandidateRequest{Action: "open"})
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Candidates) < 3 {
		t.Fatalf("too few candidates: %d", len(result.Candidates))
	}
	if result.Candidates[0].Tag != "0.1.15002" || result.Candidates[1].Tag != "0.1.15001" || result.Candidates[2].Tag != "0.1.15000" {
		t.Fatalf("cold open did not return the highest versions: first=%s, loaded=%d", result.Candidates[0].Tag, result.LoadedCount)
	}
	if !result.HasMore || result.CatalogStatus != "partial" || result.LoadedCount != 101 || !slices.ContainsFunc(result.Candidates, func(row ReleaseCandidate) bool { return row.IsCurrent && row.Tag == "0.1.12" }) {
		t.Fatal("expected the first 100 versions and the installed tag")
	}
	openedReads := reads.Load()
	continued, err := manager.browseReleaseCandidates(context.Background(), browse, ReleaseCandidateRequest{Action: "continue", CursorID: result.CursorID})
	if err != nil || continued.Candidates[100].Tag != "0.1.14902" || continued.Candidates[0] != result.Candidates[0] || reads.Load() != openedReads {
		t.Fatalf("continuation did not reuse the ranked names: registry reads %d -> %d, err=%v", openedReads, reads.Load(), err)
	}
	if _, err := manager.browseReleaseCandidates(t.Context(), browse, ReleaseCandidateRequest{Action: "continue", CursorID: result.CursorID}); managedErrorCode(err) != "RELEASE_CURSOR_EXPIRED" {
		t.Fatalf("reused consumed cursor: %v", err)
	}
	failNextPage.Store(true)
	stale, err := manager.browseReleaseCandidates(t.Context(), browse, ReleaseCandidateRequest{Action: "refresh"})
	if err != nil || stale.CheckStatus != "stale" || stale.Candidates[0] != result.Candidates[0] || stale.CursorID != continued.CursorID {
		t.Fatalf("failed scan replaced the ranked index: %v", err)
	}
	stale, err = manager.browseReleaseCandidates(t.Context(), browse, ReleaseCandidateRequest{Action: "continue", CursorID: stale.CursorID})
	if err != nil || stale.CheckStatus != "stale" || stale.LastErrorCode != "RELEASE_SOURCE_RATE_LIMITED" {
		t.Fatalf("local continuation hid the registry failure: %v", err)
	}
}

func TestOCIReleaseOpenIgnoresLegacyRegistryOrderSnapshot(t *testing.T) {
	fixture := newUpdatePlanFixture(t)
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		_ = json.NewEncoder(response).Encode(map[string]any{"tags": []string{"1.0.0", "2.0.0"}})
	}))
	t.Cleanup(server.Close)
	repo := strings.TrimPrefix(server.URL, "https://") + "/team/app"
	browse := releaseBrowseContext{Scope: "service:" + fixture.service.ServiceID, ServiceID: fixture.service.ServiceID, Spec: TemplateSpec{Kind: DeploymentContainer, Container: &ContainerTemplateSpec{Image: repo}}}
	legacy := sha256.Sum256([]byte(strings.Join([]string{string(DeploymentContainer), currentPlatformKey(), repo}, "\x00")))
	manager := fixture.manager
	manager.releaseClient = server.Client()
	now := time.Now().UnixMilli()
	err := manager.persistReleaseCheck(t.Context(), browse.ServiceID, hex.EncodeToString(legacy[:]), ReleaseCandidateResult{Candidates: []ReleaseCandidate{{SourceKind: "oci", Source: repo, Tag: "1.0.0"}}, CatalogStatus: "loading", CheckedAtUnixMs: now, NextCheckAtUnixMs: now + 1000})
	if err != nil {
		t.Fatal(err)
	}
	result, err := manager.browseReleaseCandidates(t.Context(), browse, ReleaseCandidateRequest{Action: "open"})
	if err != nil || result.CheckStatus != "fresh" || len(result.Candidates) != 2 || result.Candidates[0].Tag != "2.0.0" {
		t.Fatalf("open restored an unranked snapshot: %+v, %v", result, err)
	}
	if restored, ok := manager.restoreReleaseView(t.Context(), browse); !ok || restored.CheckStatus != "stale" || restored.Candidates[0].Tag != "2.0.0" {
		t.Fatal("ranked snapshot should remain available during revalidation")
	}
}

func TestPublicOCIReleaseIndexFirstPage(t *testing.T) {
	repo := os.Getenv("REDEVEN_OCI_INDEX_REPOSITORY")
	if repo == "" {
		t.Skip("explicit read-only registry qualification")
	}
	want := strings.Fields(os.Getenv("REDEVEN_OCI_INDEX_EXPECTED_HEAD"))
	if len(want) < 3 {
		t.Fatal("qualification requires at least three independently ranked tags")
	}
	browse := releaseBrowseContext{Scope: "service:qualification", Spec: TemplateSpec{Kind: DeploymentContainer, Container: &ContainerTemplateSpec{Image: repo}}}
	manager := &Manager{releaseClient: &http.Client{Transport: newReleaseMetadataTransport(nil), CheckRedirect: releaseMetadataRedirectPolicy, Timeout: 45 * time.Second}}
	start := time.Now()
	result, err := manager.browseReleaseCandidates(t.Context(), browse, ReleaseCandidateRequest{Action: "open"})
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, row := range result.Candidates[:min(len(want), len(result.Candidates))] {
		got = append(got, row.Tag)
	}
	if !slices.Equal(got, want) {
		t.Fatalf("first visible tags=%v, want %v", got, want)
	}
	t.Logf("%s cold open in %s: %v, loaded=%d, has_more=%t", repo, time.Since(start).Round(time.Millisecond), got, result.LoadedCount, result.HasMore)
}
