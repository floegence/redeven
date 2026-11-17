package managedwebservice

import (
	"context"
	"github.com/floegence/redeven/internal/storagecontract"
)

func (m *Manager) StorageLocations(ctx context.Context, after, environment string) (storagecontract.BindingPage, error) {
	records, err := m.registry.ManagedWorkspaceLocations(ctx, after, 51)
	out := storagecontract.BindingPage{Entries: []storagecontract.Binding{}}
	if err != nil {
		return out, err
	}
	for index, record := range records {
		if index == 50 {
			out.NextCursor = records[index-1].ServiceID
			break
		}
		if storagecontract.External(record.WorkspacePath, environment) {
			out.Entries = append(out.Entries, storagecontract.Binding{ID: record.ServiceID, Owner: "services", Path: record.WorkspacePath, Role: "project", Backup: "external"})
		}
	}
	return out, nil
}
