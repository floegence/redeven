//go:build live_release_e2e

package redevpluginintegration

import (
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/pluginmarket"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"golang.org/x/mod/semver"
)

type liveAppRecord struct {
	AppID              string `json:"app_id"`
	Instance           string `json:"plugin_instance_id"`
	Version            string `json:"version"`
	PackageHash        string `json:"package_hash"`
	ManagementRevision uint64 `json:"management_revision"`
	PolicyRevision     uint64 `json:"policy_revision"`
	RevokeEpoch        uint64 `json:"revoke_epoch"`
}

type liveAppGrant struct {
	Instance     string `json:"plugin_instance_id"`
	PermissionID string `json:"permission_id"`
	Effect       string `json:"effect"`
}

func liveAppPost[Result any](t *testing.T, integration *Integration, channel, route string, input any) Result {
	t.Helper()
	body, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	response := httptest.NewRecorder()
	integration.Handler().ServeHTTP(response, liveReleaseRequest(t, http.MethodPost, "/_redevplugin/api/plugins/"+route, channel, body))
	var envelope struct {
		OK   bool   `json:"ok"`
		Code string `json:"code"`
		Data Result `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil || response.Code != http.StatusOK || !envelope.OK {
		t.Fatalf("%s: HTTP %d code=%s decode=%v", route, response.Code, envelope.Code, err)
	}
	return envelope.Data
}

func liveAppCatalog(t *testing.T, integration *Integration, channel string) []liveAppRecord {
	t.Helper()
	return liveAppPost[struct {
		Plugins []liveAppRecord `json:"plugins"`
	}](t, integration, channel, "catalog/query", struct{}{}).Plugins
}

func liveAppPermissions(t *testing.T, integration *Integration, channel string) []liveAppGrant {
	t.Helper()
	return liveAppPost[struct {
		Permissions []liveAppGrant `json:"permissions"`
	}](t, integration, channel, "permissions/query", map[string]bool{"active_only": true}).Permissions
}

func liveAppApprovals(t *testing.T, inspection host.ExternalPackageInspection) []string {
	t.Helper()
	var approved []string
	switch inspection.AppID {
	case "github.repo.1289352675.weather":
		approved = []string{"network.client"}
	case "github.repo.1289352675.mind-map":
	default:
		t.Fatalf("no reviewed live acceptance profile for %s", inspection.AppID)
	}
	if !slices.Equal(inspection.GrantablePermissions, approved) {
		t.Fatalf("%s requests different grants from the reviewed official App: %v", inspection.AppID, inspection.GrantablePermissions)
	}
	return approved
}

func installPriorLiveApp(t *testing.T, integration *Integration, channel, appID string, release pluginmarket.LatestRelease, tag string) liveAppRecord {
	t.Helper()
	digest := os.Getenv("REDEVEN_LIVE_APP_PREVIOUS_SHA256")
	decoded, err := hex.DecodeString(digest)
	if err != nil || len(decoded) != 32 || digest != strings.ToLower(digest) || digest == release.PackageSHA256 || tag == release.Source.Tag {
		t.Fatal("an independently verified digest and a distinct previous release tag are required")
	}
	inspection := liveAppPost[host.ExternalPackageInspection](t, integration, channel, "external-packages/inspect", host.InspectExternalPackageRequest{
		Intent: host.ExternalPackageIntent{Action: "install"}, ExpectedAppID: appID, ExpectedPublisherID: release.PublisherID, ExpectedPackageSHA256: "sha256:" + digest,
		Source: host.ExternalPackageSource{Kind: "github_repository", Host: "redeven", AppID: appID, Tag: tag, RepositoryID: strconv.FormatInt(release.Source.RepositoryID, 10), URL: "https://github.com/" + release.Source.RepositoryOwner + "/" + release.Source.RepositoryName},
	})
	if inspection.AppID != appID || inspection.SourceProvenance.ReleaseTag != tag || inspection.InspectedHashes.PackageSHA256 != "sha256:"+digest || !semver.IsValid("v"+inspection.Version) || semver.Compare("v"+inspection.Version, "v"+release.Version) >= 0 {
		t.Fatal("the inspected previous release is not a distinct earlier version of this App")
	}
	const requestID = "00000000-0000-4000-8000-000000000002"
	operation := liveAppPost[host.InspectedInstallOperation](t, integration, channel, "external-packages/install-operations", host.StartInspectedInstallRequest{RequestID: requestID, InspectionID: inspection.InspectionID, ExpectedPackageSHA256: inspection.InspectedHashes.PackageSHA256, ApprovedPermissions: liveAppApprovals(t, inspection)})
	deadline := time.Now().Add(3 * time.Minute)
	for operation.Execution.TerminalAt == nil && time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
		operation = liveAppPost[host.InspectedInstallOperation](t, integration, channel, "external-packages/install-operations/query", map[string]string{"request_id": requestID})
	}
	records := liveAppCatalog(t, integration, channel)
	if operation.MutationOutcome != "committed" || len(records) != 1 || records[0].AppID != appID || records[0].PackageHash != inspection.InspectedHashes.PackageSHA256 || records[0].Instance != operation.Execution.PluginInstanceID || records[0].Version != inspection.Version {
		t.Fatalf("previous release not installed: outcome=%s failure=%s", operation.MutationOutcome, operation.Execution.FailureCode)
	}
	t.Logf("verified previous official release %s version=%s asset=%s package=%s instance=%s", tag, inspection.Version, inspection.SourceProvenance.AssetID, records[0].PackageHash, records[0].Instance)
	return records[0]
}

func verifyLiveAppLifecycle(t *testing.T, integration *Integration, channel string, inspection host.ExternalPackageInspection, instance string, approved []string) {
	t.Helper()
	current := func() liveAppRecord {
		records := liveAppCatalog(t, integration, channel)
		if len(records) != 1 || records[0].Instance != instance || records[0].AppID != inspection.AppID {
			t.Fatal("expected exactly the inspected App instance")
		}
		return records[0]
	}
	grants := liveAppPermissions(t, integration, channel)
	if len(grants) != len(approved) {
		t.Fatalf("unexpected active grants: %v", grants)
	}
	for _, grant := range grants {
		if grant.Instance != instance || !slices.Contains(approved, grant.PermissionID) {
			t.Fatal("unreviewed grant in fresh installation")
		}
	}
	if reports := os.Getenv("REDEVEN_LIVE_APP_BROWSER_REPORTS"); reports != "" {
		qualifyLiveAppBrowser(t, integration, channel, current(), inspection, reports)
	}
	for _, permission := range approved {
		record := current()
		liveAppPost[struct{}](t, integration, channel, "permissions/revoke", map[string]any{"permission_id": permission, "plugin_instance_id": instance, "expected_policy_revision": record.PolicyRevision, "expected_management_revision": record.ManagementRevision, "expected_revoke_epoch": record.RevokeEpoch})
	}
	if len(liveAppPermissions(t, integration, channel)) != 0 {
		t.Fatal("active grants remain after revocation")
	}
	liveAppPost[struct{}](t, integration, channel, "uninstall", map[string]any{"plugin_instance_id": instance, "delete_data": true, "expected_management_revision": current().ManagementRevision})
	if len(liveAppCatalog(t, integration, channel)) != 0 || len(liveAppPermissions(t, integration, channel)) != 0 {
		t.Fatal("uninstall retained an active installation or grant")
	}
}
