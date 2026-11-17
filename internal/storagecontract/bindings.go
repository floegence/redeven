package storagecontract

import (
	"path/filepath"
	"slices"
	"strings"
)

// Bindings are owner-reported references, not size measurements or file grants.
// A directory can be shared by many records; it is never added to inventory totals.
type Binding struct {
	ID     string `json:"id"`
	Owner  string `json:"owner"`
	Path   string `json:"path"`
	Role   string `json:"role"`
	Backup string `json:"backup"`
}
type BindingPage struct {
	Entries    []Binding `json:"entries"`
	NextCursor string    `json:"next_cursor"`
}

func External(path, stateDir string) bool {
	if !filepath.IsAbs(path) {
		return false
	}
	relative, err := filepath.Rel(stateDir, path)
	return err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator))
}
func PageBindings(values []Binding, after string, limit int) BindingPage {
	slices.SortFunc(values, func(a, b Binding) int { return strings.Compare(a.ID, b.ID) })
	result := BindingPage{Entries: []Binding{}}
	for _, value := range values {
		if value.ID <= after {
			continue
		}
		if len(result.Entries) == limit {
			result.NextCursor = result.Entries[len(result.Entries)-1].ID
			break
		}
		result.Entries = append(result.Entries, value)
	}
	return result
}
