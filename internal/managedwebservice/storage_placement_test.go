package managedwebservice

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
)

func TestServiceRejectsRetiredDataBindingAndPendingRelocation(t *testing.T) {
	m, registry, service, _ := newRuntimeResolutionTestService(t, TemplateSpec{SchemaVersion: templateSpecSchemaVersion, Kind: DeploymentHost, Endpoint: WebEndpointSpec{Scheme: "http"}, Host: &HostTemplateSpec{StartScript: "exec sleep 60"}}, ReleaseIdentity{Kind: "none"}, "stopped")
	binding, err := decodeRuntimeBinding(service)
	if err != nil {
		t.Fatal(err)
	}
	binding.Host.DataRoot = "families/" + binding.ServiceFamilyID + "/data"
	raw, _ := json.Marshal(binding)
	sum := sha256.Sum256(raw)
	body, digest := string(raw), hex.EncodeToString(sum[:])
	if err := registry.UpdateManagedService(context.Background(), service.ServiceID, pfregistry.ManagedServicePatch{RuntimeBindingJSON: &body, RuntimeBindingSHA256: &digest}); err != nil {
		t.Fatal(err)
	}
	if err := checkServiceDataPlacement(m.stateDir, registry); err == nil || !strings.Contains(err.Error(), "relocate_service_data.py") {
		t.Fatalf("retired data placement admitted: %v", err)
	}
	if err := os.WriteFile(filepath.Join(m.stateDir, "data-relocation.json"), []byte(`{"version":1,"status":"pending"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if err := checkServiceDataPlacement(m.stateDir, registry); err == nil || !strings.Contains(err.Error(), "incomplete") {
		t.Fatalf("pending relocation admitted: %v", err)
	}
}
