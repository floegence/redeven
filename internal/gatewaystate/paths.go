package gatewaystate

import (
	"os"
	"path/filepath"
	"strings"
)

// DefaultRoot is shared by the service, CLI and host client. The dedicated
// Gateway override wins; otherwise placement follows Redeven's device root.
func DefaultRoot() string {
	if value := strings.TrimSpace(os.Getenv("REDEVEN_GATEWAY_STATE_ROOT")); value != "" {
		return value
	}
	root := strings.TrimSpace(os.Getenv("REDEVEN_STATE_ROOT"))
	if root == "" {
		home, err := os.UserHomeDir()
		if err != nil || strings.TrimSpace(home) == "" {
			return ""
		}
		root = filepath.Join(home, ".redeven")
	}
	return filepath.Join(root, "gateways", "default", "state")
}
