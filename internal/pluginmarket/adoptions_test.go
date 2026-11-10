package pluginmarket

import (
	"context"
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"
	"time"
)

func TestOptionalAdoptionEvidencePreservesCatalogAndLastGoodCounts(t *testing.T) {
	catalog := catalogResponseWithInstallPreview(t)
	status := 200
	body := map[string]any{"data": []any{map[string]any{"item_id": "github.repo.1289352675.metrics", "total": 12, "recent": 3}}, "meta": map[string]any{"started_at": 1, "sampled_at": time.Now().UnixMilli(), "window_days": 30}}
	s, err := NewService(ServiceOptions{CachePath: filepath.Join(t.TempDir(), "market.json"), HTTPClient: &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path == "/v1/adoptions" {
			raw, _ := json.Marshal(body)
			return response(status, string(raw), nil), nil
		}
		return response(200, catalog, nil), nil
	})}})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	first, err := s.Refresh(context.Background())
	if err != nil || first.Plugins[0].Adoption == nil || first.Plugins[0].Adoption.Total != 12 {
		t.Fatal(first, err)
	}
	first.Plugins[0].Adoption.Total = 999
	status = 503
	second, err := s.Refresh(context.Background())
	if err != nil || second.Plugins[0].Adoption.Total != 12 {
		t.Fatal("optional failure lost evidence", second, err)
	}
	cached, ok := s.CachedSnapshot()
	if !ok || cached.Plugins[0].Adoption.Total != 12 {
		t.Fatal(cached, ok)
	}
	status = 200
	body["data"] = []any{}
	empty, err := s.Refresh(context.Background())
	if err != nil || empty.Plugins[0].Adoption != nil {
		t.Fatal("unknown fabricated", empty, err)
	}
}
