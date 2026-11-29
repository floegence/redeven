package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type environmentCatalogCloudBinding struct {
	CloudOrigin            string `json:"cloud_origin"`
	CloudID                string `json:"cloud_id"`
	EnvPublicID            string `json:"env_public_id"`
	AccessPointOrigin      string `json:"access_point_origin"`
	RemoteWebSupported     bool   `json:"remote_web_supported"`
	RemoteDesktopSupported bool   `json:"remote_desktop_supported"`
}

type EnvironmentCatalogAccess struct {
	LocalUIBind               string `json:"local_ui_bind"`
	LocalUIProtocol           string `json:"local_ui_protocol"`
	LocalUIPasswordConfigured bool   `json:"local_ui_password_configured"`
}

const (
	LocalUIProtocolHTTP  = "http"
	LocalUIProtocolHTTPS = "https"
)

func ValidateLocalUIProtocol(protocol string) error {
	if protocol != LocalUIProtocolHTTP && protocol != LocalUIProtocolHTTPS {
		return fmt.Errorf("choose the Local UI connection protocol explicitly: http or https")
	}
	return nil
}

type environmentCatalogFile struct {
	SchemaVersion int    `json:"schema_version"`
	RecordKind    string `json:"record_kind"`
	ID            string `json:"id"`
	Label         string `json:"label"`
	Pinned        bool   `json:"pinned"`
	CreatedAtMS   int64  `json:"created_at_ms"`
	UpdatedAtMS   int64  `json:"updated_at_ms"`
	LastUsedAtMS  int64  `json:"last_used_at_ms"`
	PreferredOpen string `json:"preferred_open_route,omitempty"`
	LocalHosting  struct {
		StateDir string `json:"state_dir"`
		Owner    string `json:"owner"`
		Access   struct {
			LocalUIBind               string `json:"local_ui_bind"`
			LocalUIProtocol           string `json:"local_ui_protocol,omitempty"`
			LocalUIPasswordConfigured bool   `json:"local_ui_password_configured"`
		} `json:"access"`
	} `json:"local_hosting"`
	CurrentCloudBinding *environmentCatalogCloudBinding `json:"current_cloud_binding,omitempty"`
}

func catalogRootForLayout(layout StateLayout) (string, error) {
	root := strings.TrimSpace(layout.StateRoot)
	if root == "" {
		var err error
		root, err = ResolveStateRoot("")
		if err != nil {
			return "", err
		}
	}
	return filepath.Join(root, "catalog"), nil
}

func localEnvironmentCatalogPath(catalogRoot string) string {
	return filepath.Join(catalogRoot, "local-environment.json")
}

func readLocalEnvironmentCatalogRecord(path string) (*environmentCatalogFile, error) {
	body, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var file environmentCatalogFile
	if err := json.Unmarshal(body, &file); err != nil {
		return nil, err
	}
	if file.SchemaVersion != 1 || strings.TrimSpace(file.RecordKind) != "local_environment" {
		return nil, fmt.Errorf("unsupported environment catalog; configuration was left unchanged")
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(body, &fields); err != nil {
		return nil, err
	}
	if previous, found := fields["current_provider_binding"]; found {
		if _, conflict := fields["current_cloud_binding"]; conflict || file.LocalHosting.Owner != "agent" || file.ID != DefaultLocalEnvironmentID || file.RecordKind != "local_environment" {
			return nil, fmt.Errorf("unsupported or ambiguous local catalog Cloud binding")
		}
		binding, err := decodePreviousCatalogCloudBinding(previous)
		if err != nil {
			return nil, err
		}
		file.CurrentCloudBinding = binding
	}
	return &file, nil
}

func decodePreviousCatalogCloudBinding(raw json.RawMessage) (*environmentCatalogCloudBinding, error) {
	var fields map[string]json.RawMessage
	var binding environmentCatalogCloudBinding
	invalid := fmt.Errorf("unsupported previous Runtime catalog Cloud binding")
	if json.Unmarshal(raw, &fields) != nil || json.Unmarshal(raw, &binding) != nil || len(fields) != 6 {
		return nil, invalid
	}
	for _, name := range []string{"cloud_origin", "cloud_id", "env_public_id", "access_point_origin", "remote_web_supported", "remote_desktop_supported"} {
		if _, ok := fields[name]; !ok {
			return nil, invalid
		}
	}
	for _, origin := range []string{binding.CloudOrigin, binding.AccessPointOrigin} {
		if normalized, err := normalizeAccessPointOrigin(origin); err != nil || normalized != origin {
			return nil, invalid
		}
	}
	if strings.TrimSpace(binding.CloudID) == "" || strings.TrimSpace(binding.EnvPublicID) == "" || !binding.RemoteWebSupported || !binding.RemoteDesktopSupported {
		return nil, invalid
	}
	return &binding, nil
}

func defaultCatalogEnvironmentLabel(layout StateLayout) string {
	_ = layout
	return "Local Environment"
}

// ReadEnvironmentCatalogAccess defaults a missing protocol to HTTP while
// preserving explicit choices. Reading never rewrites user configuration.
func ReadEnvironmentCatalogAccess(layout StateLayout) (*EnvironmentCatalogAccess, error) {
	root, err := catalogRootForLayout(layout)
	if err != nil {
		return nil, err
	}
	record, err := readLocalEnvironmentCatalogRecord(localEnvironmentCatalogPath(root))
	if err != nil || record == nil {
		return nil, err
	}
	access := record.LocalHosting.Access
	if access.LocalUIProtocol == "" {
		access.LocalUIProtocol = LocalUIProtocolHTTP
	}
	if err := ValidateLocalUIProtocol(access.LocalUIProtocol); err != nil {
		return nil, err
	}
	return &EnvironmentCatalogAccess{
		LocalUIBind:               access.LocalUIBind,
		LocalUIProtocol:           access.LocalUIProtocol,
		LocalUIPasswordConfigured: access.LocalUIPasswordConfigured,
	}, nil
}

func bindingForConfig(cfg *Config) (*environmentCatalogCloudBinding, error) {
	if cfg == nil {
		return nil, nil
	}
	cloudOrigin := strings.TrimSpace(cfg.CloudOrigin)
	accessPointOrigin := strings.TrimSpace(cfg.AccessPointOrigin)
	envID := strings.TrimSpace(cfg.EnvironmentID)
	if cloudOrigin == "" || accessPointOrigin == "" || envID == "" {
		return nil, nil
	}
	normalizedCloudOrigin, err := normalizeAccessPointOrigin(cloudOrigin)
	if err != nil {
		return nil, err
	}
	normalizedAccessPointOrigin, err := normalizeAccessPointOrigin(accessPointOrigin)
	if err != nil {
		return nil, err
	}
	cloudID := strings.TrimSpace(cfg.CloudID)
	if cloudID == "" {
		return nil, nil
	}
	return &environmentCatalogCloudBinding{
		CloudOrigin:            normalizedCloudOrigin,
		CloudID:                cloudID,
		EnvPublicID:            envID,
		AccessPointOrigin:      normalizedAccessPointOrigin,
		RemoteWebSupported:     true,
		RemoteDesktopSupported: true,
	}, nil
}

func WriteEnvironmentCatalogRecord(layout StateLayout, cfg *Config, access *EnvironmentCatalogAccess) error {
	if access != nil {
		if err := ValidateLocalUIProtocol(access.LocalUIProtocol); err != nil {
			return err
		}
	}
	catalogRoot, err := catalogRootForLayout(layout)
	if err != nil {
		return err
	}
	recordPath := localEnvironmentCatalogPath(catalogRoot)
	existingRecord, err := readLocalEnvironmentCatalogRecord(recordPath)
	if err != nil {
		return err
	}

	binding, err := bindingForConfig(cfg)
	if err != nil {
		return err
	}
	now := time.Now().UnixMilli()

	record := environmentCatalogFile{
		SchemaVersion: 1,
		RecordKind:    "local_environment",
		ID:            DefaultLocalEnvironmentID,
		Label:         defaultCatalogEnvironmentLabel(layout),
		Pinned:        false,
		CreatedAtMS:   now,
		UpdatedAtMS:   now,
		LastUsedAtMS:  0,
		PreferredOpen: "auto",
	}
	if existingRecord != nil {
		record.Label = strings.TrimSpace(existingRecord.Label)
		if record.Label == "" {
			record.Label = defaultCatalogEnvironmentLabel(layout)
		}
		record.LocalHosting.Access = existingRecord.LocalHosting.Access
		record.Pinned = existingRecord.Pinned
		if existingRecord.CreatedAtMS > 0 {
			record.CreatedAtMS = existingRecord.CreatedAtMS
		}
		record.LastUsedAtMS = existingRecord.LastUsedAtMS
		if route := strings.TrimSpace(existingRecord.PreferredOpen); route == "local_host" || route == "remote_desktop" || route == "auto" {
			record.PreferredOpen = route
		}
	}

	record.CurrentCloudBinding = binding

	record.LocalHosting.StateDir = strings.TrimSpace(layout.StateDir)
	record.LocalHosting.Owner = "agent"
	// A remote-only start does not change saved Local UI configuration.
	if access != nil {
		record.LocalHosting.Access.LocalUIBind = strings.TrimSpace(access.LocalUIBind)
		record.LocalHosting.Access.LocalUIProtocol = access.LocalUIProtocol
		record.LocalHosting.Access.LocalUIPasswordConfigured = access.LocalUIPasswordConfigured
	}
	return writeEnvironmentCatalogFile(recordPath, record)
}

// UpdateEnvironmentCatalogAccess preserves registration and provider identity.
func UpdateEnvironmentCatalogAccess(layout StateLayout, access EnvironmentCatalogAccess) error {
	if err := ValidateLocalUIProtocol(access.LocalUIProtocol); err != nil {
		return err
	}
	root, err := catalogRootForLayout(layout)
	if err != nil {
		return err
	}
	path := localEnvironmentCatalogPath(root)
	record, err := readLocalEnvironmentCatalogRecord(path)
	if err != nil {
		return err
	}
	if record == nil {
		return WriteEnvironmentCatalogRecord(layout, nil, &access)
	}
	record.LocalHosting.Access.LocalUIBind = access.LocalUIBind
	record.LocalHosting.Access.LocalUIProtocol = access.LocalUIProtocol
	record.LocalHosting.Access.LocalUIPasswordConfigured = access.LocalUIPasswordConfigured
	record.UpdatedAtMS = time.Now().UnixMilli()
	return writeEnvironmentCatalogFile(path, *record)
}

func writeEnvironmentCatalogFile(recordPath string, record environmentCatalogFile) error {
	if err := os.MkdirAll(filepath.Dir(recordPath), 0o700); err != nil {
		return err
	}
	body, err := json.MarshalIndent(record, "", "  ")
	if err != nil {
		return err
	}
	body = append(body, '\n')

	tmpPath := recordPath + ".tmp"
	if err := os.WriteFile(tmpPath, body, 0o600); err != nil {
		return err
	}
	return os.Rename(tmpPath, recordPath)
}
