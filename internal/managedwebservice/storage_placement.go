package managedwebservice

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
)

func checkServiceDataPlacement(root string, registry *pfregistry.Registry) error {
	journal := filepath.Join(root, "data-relocation.json")
	if info, err := os.Lstat(journal); err == nil {
		if !info.Mode().IsRegular() {
			return errors.New("invalid service relocation journal")
		}
		raw, err := os.ReadFile(journal)
		var record struct {
			Version int    `json:"version"`
			Status  string `json:"status"`
		}
		if err != nil || json.Unmarshal(raw, &record) != nil || record.Version != 1 || record.Status != "complete" {
			return errors.New("service data relocation is incomplete; resume scripts/relocate_service_data.py before startup")
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	services, err := registry.ListManagedServices(context.Background())
	if err != nil {
		return err
	}
	for _, service := range services {
		if _, err := decodeRuntimeBinding(&service); err != nil {
			return fmt.Errorf("service %s requires offline directory relocation with scripts/relocate_service_data.py: %w", service.ServiceID, err)
		}
	}
	return nil
}
