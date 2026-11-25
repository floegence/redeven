package managedwebservice

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
)

type sourceReleaseDriver struct {
	recordingContainerRollbackDriver
}

func (*sourceReleaseDriver) PrepareUpdateArtifact(_ context.Context, spec TemplateSpec, _ operationProgress) (string, error) {
	return spec.Container.Image, nil
}

func TestReleaseSourceAdmissionAndRecovery(t *testing.T) {
	for _, name := range []string{"commit", "rollback", "stop-and-switch", "interrupted"} {
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()
			fixture := sourceManager(t)
			manager, err := New(ManagerOptions{StateDir: fixture.stateDir, Scope: fixture.scope, Registry: fixture.registry})
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { manager.Close() })
			digest := testReleaseDigest("b")
			server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
				if request.URL.Path != "/v2/sample/app/manifests/2.0.0" {
					http.NotFound(response, request)
					return
				}
				response.Header().Set("Content-Type", "application/vnd.oci.image.index.v1+json")
				_ = json.NewEncoder(response).Encode(map[string]any{"manifests": []any{map[string]any{"digest": digest, "platform": map[string]string{"os": "linux", "architecture": runtime.GOARCH}}}})
			}))
			defer server.Close()
			manager.releaseClient = server.Client()
			manager.container = &sourceReleaseDriver{}
			repo := strings.TrimPrefix(server.URL, "https://") + "/sample/app"
			oldTag := "1.0.0"
			if name == "stop-and-switch" {
				oldTag = "3.0.0"
			}
			spec := TemplateSpec{SchemaVersion: 6, Kind: DeploymentContainer, Endpoint: WebEndpointSpec{Scheme: "http", ContainerPort: 8080}, Container: &ContainerTemplateSpec{Image: repo + ":" + oldTag + "@" + testReleaseDigest("a"), Command: []string{"old"}}}
			first := snapshotWithSpec(t, spec, 1)
			preview, err := manager.InspectTemplateSource(ctx, "owner", TemplateSourceInspectRequest{Snapshot: &first})
			if err != nil {
				t.Fatal(err)
			}
			old, err := manager.ConfirmTemplateSource(ctx, "owner", TemplateSourceConfirmRequest{RequestID: "source-update-initial", CandidateID: preview.CandidateID, SHA256: first.SHA256})
			if err != nil {
				t.Fatal(err)
			}
			config := newServiceConfiguration(nil, nil)
			limit := int64(16777216)
			config.Container = &containerSettingsOverride{MemoryBytes: &limit}
			cfg, hash, _ := canonicalServiceConfiguration(config)
			rel, relHash, _ := canonicalReleaseIdentity(defaultReleaseIdentity(*old))
			service := pfregistry.ManagedService{ServiceID: "mws_unified", TemplateID: old.TemplateID, WorkspacePath: filepath.Dir(fixture.stateDir), WorkspaceOwnership: "user_selected", ConfigurationJSON: cfg, ConfigurationSHA256: hash, ConfigurationRevision: 1, ReleaseIdentityJSON: rel, ReleaseIdentitySHA256: relHash, ForwardID: "pf-unified", RuntimePort: 39091, RuntimeIdentity: "old-id", ArtifactReference: spec.Container.Image, DesiredState: "running", ObservedState: "running", RuntimeManifestJSON: "{}"}
			setTestRuntimeBinding(t, &service, old.ServiceFamilyID, DeploymentContainer)
			if err = manager.registry.CreateManagedService(ctx, service, pfregistry.Forward{ForwardID: service.ForwardID, TargetURL: "http://127.0.0.1:39091"}); err != nil {
				t.Fatal(err)
			}
			spec.Container.Image = repo + ":2.0.0@" + digest
			spec.Container.Command = []string{"new"}
			spec.Parameters = []TemplateParameter{{Name: "TOKEN", Label: "Token", Type: "secret", Required: true}}
			spec.Container.Mounts = []ContainerMountSpec{{Type: "bind", ResourceID: "workspace", Source: service.WorkspacePath, Target: "/workspace"}}
			next := snapshotWithSpec(t, spec, 2)
			browse := sourceSnapshotRecommendation(releaseBrowseContext{Scope: "service:" + service.ServiceID, TemplateID: old.TemplateID, Spec: *old.Spec, GitSource: old.GitSource, Current: old.RecommendedRelease, TemplateSource: "git"}, next)
			if browse.sourceSnapshot == nil {
				t.Fatal("source recommendation not captured")
			}
			items, err := manager.verifyOCIReleaseTags(ctx, browse.Spec, []string{"2.0.0"})
			if err != nil || len(items) != 1 {
				t.Fatal(err, items)
			}
			candidate := verifiedOCIReleaseCandidate(browse, pendingOCIReleaseCandidate(browse, "2.0.0"), items[0])
			view, err := manager.replaceReleaseView(ctx, browse, []cachedReleaseCandidate{candidate}, "complete", nil, "")
			if err != nil {
				t.Fatal(err)
			}
			mismatched := candidate.Identity
			mismatched.Digest = testReleaseDigest("c")
			if source, err := manager.matchingUpdateSource(ctx, *old, *view, mismatched); err != nil || source != nil {
				t.Fatal("unmatched image received the new source", err)
			}
			plan, err := manager.CreateUpdatePlan(ctx, service.ServiceID, UpdatePlanRequest{TargetCandidateID: view.Candidates[0].CandidateID})
			if err != nil {
				t.Fatal(err)
			}
			if !plan.RequiresRuntimeConsent || len(plan.MissingParameters) != 1 {
				t.Fatalf("incomplete plan: %+v", plan)
			}
			req := OperationRequest{Action: ActionUpdate, RequestID: "submit-unified-update", UpdatePlanID: plan.UpdatePlanID}
			if name == "stop-and-switch" {
				if _, err = manager.Operate(ctx, service.ServiceID, req); managedErrorCode(err) != "UPDATE_REQUIRES_STOPPED" {
					t.Fatal(err)
				}
				req.StopForUpdate = true
			}
			if _, err = manager.Operate(ctx, service.ServiceID, req); managedErrorCode(err) != "ADMIN_REQUIRED" {
				t.Fatal(err)
			}
			req.Administrator = true
			if _, err = manager.Operate(ctx, service.ServiceID, req); managedErrorCode(err) != "RISK_ACKNOWLEDGEMENT_REQUIRED" {
				t.Fatal(err)
			}
			req.AcceptRuntimeChanges = true
			if _, err = manager.Operate(ctx, service.ServiceID, req); managedErrorCode(err) != "TEMPLATE_PARAMETER_REQUIRED" {
				t.Fatal(err)
			}
			if op, _ := manager.registry.GetManagedOperationByRequestID(ctx, req.RequestID); op != nil {
				t.Fatal("failed admission created an operation")
			}
			manager.healthCheck = func(ctx context.Context, svc *pfregistry.ManagedService) error {
				resolved, err := manager.resolveCurrentRuntime(ctx, svc)
				if err != nil {
					return err
				}
				if svc.TemplateSourceSHA256 == next.SHA256 {
					if resolved.Parameters["TOKEN"] != "fixture-only" || resolved.Spec.Container.Command[0] != "new" || resolved.Spec.Container.MemoryBytes != limit {
						return errors.New("target lost inputs or override")
					}
					if name == "interrupted" {
						manager.mu.Lock()
						manager.closed = true
						manager.mu.Unlock()
						return context.Canceled
					}
					if name == "rollback" {
						return errors.New("injected readiness failure")
					}
				}
				return nil
			}
			req.UpdateParameters = map[string]string{"TOKEN": "fixture-only"}
			op, err := manager.Operate(ctx, service.ServiceID, req)
			if err != nil {
				t.Fatal(err)
			}
			manager.workers.Wait()
			op, err = manager.registry.GetManagedOperation(ctx, op.OperationID)
			if err != nil {
				t.Fatal(err)
			}
			wantSource, wantState, wantSecret := next.SHA256, "succeeded", "fixture-only"
			if name == "rollback" || name == "interrupted" {
				wantSource, wantState, wantSecret = first.SHA256, "failed", ""
			}
			if name == "interrupted" {
				wantState = "interrupted"
				pending, err := manager.registry.GetManagedService(ctx, service.ServiceID)
				if err != nil || strings.Contains(pending.RuntimeManifestJSON, "fixture-only") {
					t.Fatal("invalid recovery manifest", err)
				}
				if err = manager.cleanupTemplateSourceOrphans(ctx); err != nil {
					t.Fatal(err)
				}
				if err = manager.recoverInterruptedContainerUpdate(pending, op, manager.container.(*sourceReleaseDriver)); err != nil {
					t.Fatal(err)
				}
			}
			if op.State != wantState {
				t.Fatalf("%+v", op)
			}
			stored, _ := manager.registry.GetManagedService(ctx, service.ServiceID)
			bound, verified, err := manager.registry.GetServiceTemplateSource(ctx, service.ServiceID)
			if err != nil || !verified || bound.SHA256 != wantSource {
				t.Fatalf("source after %s: %+v, %v", name, bound, err)
			}
			wantDesired := "running"
			if name == "stop-and-switch" {
				wantDesired = "stopped"
			}
			if stored.RuntimeManifestJSON != "{}" || stored.WorkspacePath != service.WorkspacePath || stored.DesiredState != wantDesired || strings.Contains(stored.ConfigurationJSON, "fixture-only") {
				t.Fatal("invalid committed state", stored)
			}
			secrets, err := manager.serviceSecretDocument(service.ServiceID)
			if err != nil || secrets.Parameters["TOKEN"] != wantSecret {
				t.Fatal("unexpected committed secret", err)
			}
			lib, _ := manager.registry.GetManagedTemplateSource(ctx, old.TemplateID)
			if lib.SHA256 != first.SHA256 {
				t.Fatal("operation mutated the template library")
			}
		})
	}
}
