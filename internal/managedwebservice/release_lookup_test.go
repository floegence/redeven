package managedwebservice

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	templatecontract "github.com/floegence/redeven-service-templates/template"
	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
)

func TestExactOCIReleaseLookupPreservesCatalogAndRequiresExplicitSelection(t *testing.T) {
	digest := testReleaseDigest("b")
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/v2/team/app/manifests/2.0.0":
			response.Header().Set("Content-Type", "application/vnd.oci.image.index.v1+json")
			_ = json.NewEncoder(response).Encode(map[string]any{"manifests": []any{map[string]any{"digest": digest, "platform": map[string]string{"os": "linux", "architecture": runtime.GOARCH}}}})
		case "/v2/team/app/manifests/missing", "/v2/team/app/manifests/" + digest:
			http.NotFound(response, request)
		default:
			t.Errorf("lookup accessed %s", request.URL.Path)
			http.NotFound(response, request)
		}
	}))
	defer server.Close()
	repository := strings.TrimPrefix(server.URL, "https://") + "/team/app"
	manager := &Manager{releaseClient: server.Client()}
	browse := releaseBrowseContext{Scope: "service:one", Spec: TemplateSpec{Kind: DeploymentContainer, Container: &ContainerTemplateSpec{Image: repository + ":1.0.0@" + testReleaseDigest("a")}}}
	ctx := context.Background()
	catalog, err := manager.replaceReleaseView(ctx, browse, []cachedReleaseCandidate{pendingOCIReleaseCandidate(browse, "1.0.0")}, "loading", []string{"0.1.0"}, "")
	if err != nil {
		t.Fatal(err)
	}
	result, err := manager.browseReleaseCandidates(ctx, browse, ReleaseCandidateRequest{Action: "lookup", Tag: "2.0.0"})
	if err != nil {
		t.Fatal(err)
	}
	item := result.LookupCandidate
	if result.CursorID != catalog.CursorID || result.LoadedCount != 1 || item == nil || !item.Selectable || item.IsRecommended || item.Tag != "2.0.0" || item.Digest != digest {
		t.Fatalf("unexpected lookup: %+v", result)
	}
	if _, err := manager.resolveReleaseCandidate(ctx, browse.Scope, item.CandidateID, nil, nil, "git"); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.reviewedReleaseCandidate("service:two", item.CandidateID); err == nil {
		t.Fatal("another scope received an exact lookup")
	}
	for tag, want := range map[string]string{"../other": "RELEASE_TAG_INVALID", "missing": "RELEASE_NOT_FOUND"} {
		_, err := manager.browseReleaseCandidates(ctx, browse, ReleaseCandidateRequest{Action: "lookup", Tag: tag})
		if code, _, _, _ := ErrorDetails(err); code != want {
			t.Fatalf("lookup %q = %v", tag, err)
		}
	}
	view, ok := manager.activeReleaseBrowseView(browse.Scope)
	if !ok || view.LookupCandidate != nil || view.CursorID != catalog.CursorID || view.Candidates[0] != catalog.Candidates[0] {
		t.Fatal("exact lookup changed the browse catalog")
	}
}

func TestSourceSnapshotRecommendationAdmitsOnlySameLineageAndImage(t *testing.T) {
	spec := TemplateSpec{SchemaVersion: 6, Kind: DeploymentContainer, Endpoint: WebEndpointSpec{Scheme: "http", ContainerPort: 8080}, Container: &ContainerTemplateSpec{Image: "example/app:1@" + testReleaseDigest("a"), Command: []string{"original"}}}
	old := snapshotWithSpec(t, spec, 1)
	parsed, err := templatecontract.Read(old.Files)
	if err != nil {
		t.Fatal(err)
	}
	source := sourceRecord(old, parsed)
	current := recommendedReleaseForTemplate(Template{Spec: &spec})
	browse := releaseBrowseContext{Spec: spec, GitSource: &source, Current: current, Recommended: current, RecommendationUnchecked: true}
	next := cloneTemplateSpec(spec)
	next.Container.Command = []string{"not-authorized"}
	for _, tc := range []struct {
		name, image string
		revision    int64
		accepted    bool
	}{{"new", "example/app:2", 2, true}, {"other-image", "example/other:2", 2, false}, {"same-revision", "example/app:2", 1, false}, {"other-repo-id", "example/app:2", 2, false}, {"other-ref", "example/app:2", 2, false}, {"invalid-bytes", "example/app:2", 2, false}} {
		t.Run(tc.name, func(t *testing.T) {
			next.Container.Image = tc.image + "@" + testReleaseDigest("b")
			snapshot := snapshotWithSpec(t, next, tc.revision)
			switch tc.name {
			case "other-repo-id":
				snapshot.Source.RepositoryID++
			case "other-ref":
				snapshot.Source.Ref = "elsewhere"
			case "invalid-bytes":
				snapshot.SHA256 = old.SHA256
			}
			result := sourceSnapshotRecommendation(browse, snapshot)
			if result.RecommendationUnchecked == tc.accepted || (result.Recommended.Tag == "2") != tc.accepted || result.Current.Tag != "1" || !slices.Equal(result.Spec.Container.Command, []string{"original"}) {
				t.Fatalf("result = %+v", result)
			}
		})
	}
}

func TestPublicOCIReleaseDiscovery(t *testing.T) {
	raw := os.Getenv("REDEVEN_PUBLIC_OCI_RELEASE_CHECK")
	if raw == "" {
		t.Skip("explicit read-only community source and registry qualification")
	}
	var fixture struct {
		Source   templatecontract.GitSource
		Expected templatecontract.SourceExpectation
		Tag      string
	}
	if err := json.Unmarshal([]byte(raw), &fixture); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	client := templatecontract.GitHubClient{}
	snapshot, err := client.CapturePinned(ctx, fixture.Source, fixture.Expected, "")
	if err != nil {
		t.Fatal(err)
	}
	m := sourceManager(t)
	m.updatePlans = map[string]cachedUpdatePlan{}
	preview, err := m.InspectTemplateSource(ctx, "qualification", TemplateSourceInspectRequest{Snapshot: &snapshot})
	if err != nil {
		t.Fatal(err)
	}
	template, err := m.ConfirmTemplateSource(ctx, "qualification", TemplateSourceConfirmRequest{RequestID: "accept-source", CandidateID: preview.CandidateID, SHA256: snapshot.SHA256})
	if err != nil {
		t.Fatal(err)
	}
	installed := template.RecommendedRelease
	inputs := map[string]string{}
	for _, param := range template.Spec.Parameters {
		if param.Required && param.Type == "secret" {
			inputs[param.Name] = "test-only-placeholder"
		}
	}
	notices := map[string]int64{}
	for _, notice := range template.Notices {
		notices[notice.ID] = notice.Revision
	}
	config, secrets, err := resolveTemplateInputs(*template.Spec, inputs, notices)
	if err != nil {
		t.Fatal(err)
	}
	service := pfregistry.ManagedService{ServiceID: "mws_qualification", TemplateID: template.TemplateID, TemplateSourceSHA256: snapshot.SHA256, WorkspacePath: filepath.Join(m.stateDir, "workspace"), WorkspaceOwnership: "user_selected", ConfigurationRevision: 1, DesiredState: "stopped", ObservedState: "stopped", ForwardID: "pf-qualification", RuntimeManifestJSON: "{}", RuntimePort: 39090}
	service.ConfigurationJSON, service.ConfigurationSHA256, err = canonicalServiceConfiguration(config)
	if err != nil {
		t.Fatal(err)
	}
	service.ReleaseIdentityJSON, service.ReleaseIdentitySHA256, err = canonicalReleaseIdentity(*installed)
	if err != nil {
		t.Fatal(err)
	}
	setTestRuntimeBinding(t, &service, template.ServiceFamilyID, DeploymentContainer)
	if err := m.registry.CreateManagedService(ctx, service, pfregistry.Forward{ForwardID: service.ForwardID, TargetURL: "http://127.0.0.1:39090"}); err != nil {
		t.Fatal(err)
	}
	if err := m.writeServiceSecrets(service.ServiceID, secrets); err != nil {
		t.Fatal(err)
	}
	before, err := m.registry.GetManagedService(ctx, service.ServiceID)
	if err != nil {
		t.Fatal(err)
	}
	result, err := m.ServiceReleaseCandidates(ctx, service.ServiceID, ReleaseCandidateRequest{Action: "open"})
	if err != nil {
		t.Fatal(err)
	}
	if result.RecommendationUnchecked || installed.Tag == fixture.Tag || result.RecommendedRelease.Tag != fixture.Tag {
		t.Fatalf("installed=%s recommendation=%+v unchecked=%t", installed.Tag, result.RecommendedRelease, result.RecommendationUnchecked)
	}
	if !slices.ContainsFunc(result.Candidates, func(candidate ReleaseCandidate) bool {
		return candidate.Tag == fixture.Tag && candidate.RecommendationStatus == "pending"
	}) {
		t.Fatal("new recommendation absent from the first page")
	}
	result, err = m.ServiceReleaseCandidates(ctx, service.ServiceID, ReleaseCandidateRequest{Action: "lookup", Tag: fixture.Tag})
	if err != nil {
		t.Fatal(err)
	}
	if item := result.LookupCandidate; item == nil || !item.IsRecommended || !item.Selectable || item.Digest != result.RecommendedRelease.Digest {
		t.Fatalf("unexpected registry verification: %+v", item)
	}
	plan, err := m.CreateUpdatePlan(ctx, service.ServiceID, UpdatePlanRequest{TargetCandidateID: result.LookupCandidate.CandidateID})
	if err != nil {
		t.Fatal(err)
	}
	if plan.TargetRelease.Digest != result.LookupCandidate.Digest || plan.CurrentRelease.Tag != installed.Tag || slices.Contains(plan.RiskIDs, "non_default_release") {
		t.Fatalf("unexpected plan: %+v", plan)
	}
	after, err := m.registry.GetManagedService(ctx, service.ServiceID)
	if err != nil || before.ReleaseIdentityJSON != after.ReleaseIdentityJSON || before.ConfigurationJSON != after.ConfigurationJSON || before.TemplateSourceSHA256 != after.TemplateSourceSHA256 || before.RuntimeBindingSHA256 != after.RuntimeBindingSHA256 {
		t.Fatal("discovery or planning changed the installed instance", err)
	}
	t.Logf("installed=%s recommended=%s platform=%s verified=%s", installed.Tag, fixture.Tag, result.LookupCandidate.Platform, result.LookupCandidate.Digest)
}
