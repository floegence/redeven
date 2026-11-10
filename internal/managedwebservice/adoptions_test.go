package managedwebservice

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	template "github.com/floegence/redeven-service-templates/template"
	"github.com/floegence/redeven/internal/marketstats"
	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
)

func TestAdoptionCapturesOnlySuccessfulOriginalAcrossDeployments(t *testing.T) {
	for _, kind := range []Deployment{DeploymentHost, DeploymentContainer, DeploymentCompose} {
		t.Run(string(kind), func(t *testing.T) {
			m := sourceManager(t)
			ctx := context.Background()
			spec := TemplateSpec{SchemaVersion: templateSpecSchemaVersion, Kind: kind, Endpoint: WebEndpointSpec{Scheme: "http", ContainerPort: 8080}}
			switch kind {
			case DeploymentHost:
				spec.Host = &HostTemplateSpec{StartScript: "exec service"}
			case DeploymentContainer:
				spec.Container = &ContainerTemplateSpec{Image: "example/service:1@sha256:" + strings.Repeat("a", 64)}
			case DeploymentCompose:
				spec.Compose = &ComposeTemplateSpec{MainService: "web", YAML: "services:\n  web:\n    image: example/service:1\n"}
			}
			snapshot := snapshotWithSpec(t, spec, 1)
			var doc template.Document
			json.Unmarshal(snapshot.Files[0].Content, &doc)
			doc.SchemaVersion = 4
			snapshot.Files[0].Content, _ = json.Marshal(doc)
			snapshot.SHA256, _ = template.Digest(snapshot.Files)
			preview, err := m.InspectTemplateSource(ctx, "owner", TemplateSourceInspectRequest{Snapshot: &snapshot})
			if err != nil {
				t.Fatal(err)
			}
			accepted, err := m.ConfirmTemplateSource(ctx, "owner", TemplateSourceConfirmRequest{RequestID: "adoption-import", CandidateID: preview.CandidateID, SHA256: preview.SHA256})
			if err != nil {
				t.Fatal(err)
			}
			req := CreateRequest{RequestID: "adoption-install", TemplateID: accepted.TemplateID, Deployment: kind}
			plan, err := m.PreflightInstall(ctx, req)
			if err != nil {
				t.Fatal(err)
			}
			req.PlanDigest = plan.PlanDigest
			req.WorkspacePath = plan.WorkspacePath
			created, err := m.Create(ctx, req)
			if err != nil {
				t.Fatal(err)
			}
			records := func() map[string]int64 {
				out := map[string]int64{}
				if err := m.registry.CollectTemplateAdoptions(ctx, func(_ context.Context, _ string, id string, at int64) error { out[id] = at; return nil }); err != nil {
					t.Fatal(err)
				}
				return out
			}
			if len(records()) != 0 {
				t.Fatal("admitted install counted before success")
			}
			op := created.Operation
			op.FinishedAtUnixMs = time.Now().UnixMilli()
			for _, state := range []string{"failed", "cancelled", "interrupted"} {
				op.State = state
				m.finalizeAndPublish(&op, pfregistry.ManagedServicePatch{})
				if len(records()) != 0 {
					t.Fatal("unsuccessful installation counted", state)
				}
			}
			op.State = "succeeded"
			op.Action = "update"
			m.finalizeAndPublish(&op, pfregistry.ManagedServicePatch{})
			if len(records()) != 0 {
				t.Fatal("update counted as adoption")
			}
			op.Action = "retry_install"
			m.finalizeAndPublish(&op, pfregistry.ManagedServicePatch{})
			original := records()
			if len(original) != 1 || original[req.TemplateID] != op.FinishedAtUnixMs {
				t.Fatal("missing retry success", original)
			}
			op.Action = "install"
			op.FinishedAtUnixMs++
			m.finalizeAndPublish(&op, pfregistry.ManagedServicePatch{})
			if records()[req.TemplateID] != original[req.TemplateID] {
				t.Fatal("duplicate replaced first success")
			}
			copy, err := m.DuplicateTemplate(ctx, req.TemplateID, TemplateDuplicateRequest{RequestID: "adoption-copy", Name: "Personal copy"})
			if err != nil {
				t.Fatal(err)
			}
			copyReq := CreateRequest{RequestID: "copy-install", TemplateID: copy.TemplateID, Deployment: kind}
			copyPlan, err := m.PreflightInstall(ctx, copyReq)
			if err != nil {
				t.Fatal(err)
			}
			copyReq.PlanDigest = copyPlan.PlanDigest
			copyReq.WorkspacePath = copyPlan.WorkspacePath
			copied, err := m.Create(ctx, copyReq)
			if err != nil {
				t.Fatal(err)
			}
			copyOp := copied.Operation
			copyOp.State = "succeeded"
			copyOp.FinishedAtUnixMs = time.Now().UnixMilli()
			m.finalizeAndPublish(&copyOp, pfregistry.ManagedServicePatch{})
			if len(records()) != 1 {
				t.Fatal("personal copy attributed to market")
			}
			if err := m.registry.DeleteManagedService(ctx, created.Service.ServiceID); err != nil {
				t.Fatal(err)
			}
			if records()[req.TemplateID] != original[req.TemplateID] {
				t.Fatal("uninstall removed adoption evidence")
			}
			store, err := marketstats.Open(filepath.Join(t.TempDir(), "recovered.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()
			if err = m.registry.CollectTemplateAdoptions(ctx, store.Record); err != nil {
				t.Fatal("retained evidence cannot be collected after uninstall", err)
			}
		})
	}
}
