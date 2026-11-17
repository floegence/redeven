package redevpluginintegration

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/host"
)

// The released handler alone authenticates and validates recovery plans. Before
// returning its successful receipt, project the same exchange onto Flower. This
// also repairs an unknown audit outcome through the platform's exact readback;
// neither a repeated commit nor a guessed installation identity is needed.
func flowerRecoveryHandler(next http.Handler, store *pluginflower.Store, wake func()) http.Handler {
	if store == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		const prefix = "/_redevplugin/api/plugins/retained-data/recovery/"
		if r.Method != http.MethodPost || (r.URL.Path != prefix+"status" && r.URL.Path != prefix+"commit") {
			next.ServeHTTP(w, r)
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		if err != nil {
			http.Error(w, "invalid recovery request", http.StatusBadRequest)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		captured := &flowerRecoveryResponse{header: make(http.Header)}
		next.ServeHTTP(captured, r)
		var receipt struct {
			OK   bool `json:"ok"`
			Data struct {
				State string `json:"state"`
			} `json:"data"`
		}
		if captured.status == http.StatusOK && json.Unmarshal(captured.body.Bytes(), &receipt) == nil && receipt.OK && (r.URL.Path == prefix+"commit" || receipt.Data.State == "applied") {
			var plan host.RetainedRecoveryRequest
			if err = json.Unmarshal(body, &plan); err == nil {
				err = store.ApplyInstallationLifecycle(r.Context(), pluginflower.InstallationLifecycle{
					EventID: "recovery-readback:" + plan.PlanHash, PlanHash: plan.PlanHash,
					Installation: plan.Plan.Target.PluginInstanceID, SourceInstallation: plan.Plan.Source.PluginInstanceID,
					Operation: "retained_recovered", Outcome: "committed", RecoveryState: "applied",
				})
			}
			if err != nil {
				// The upstream exchange may already be committed. Keep the original
				// plan available for status readback, never report not_committed.
				w.Header().Set("Content-Type", "application/json")
				w.Header().Set("Cache-Control", "no-store")
				w.WriteHeader(http.StatusServiceUnavailable)
				_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "code": "PLUGIN_INTERNAL_ERROR", "message": "Flower recovery could not be reconciled. Check the original recovery status again.", "mutation_outcome": "unknown"})
				return
			}
			if wake != nil {
				wake()
			}
		}
		for key, values := range captured.header {
			w.Header()[key] = values
		}
		w.WriteHeader(captured.status)
		_, _ = w.Write(captured.body.Bytes())
	})
}

type flowerRecoveryResponse struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (w *flowerRecoveryResponse) Header() http.Header { return w.header }
func (w *flowerRecoveryResponse) WriteHeader(status int) {
	if w.status == 0 {
		w.status = status
	}
}
func (w *flowerRecoveryResponse) Write(p []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.body.Write(p)
}
