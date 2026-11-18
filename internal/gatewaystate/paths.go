package gatewaystate

import (
	"os"
	"path/filepath"
	"strings"

	"github.com/floegence/redeven/internal/storagecontract"
)

// DefaultRoot is shared by the service, CLI and host client. The dedicated
// Gateway override wins; otherwise placement follows Redeven's device root.
func DefaultRoot() string {
	if value := strings.TrimSpace(os.Getenv("REDEVEN_GATEWAY_STATE_ROOT")); value != "" {
		root, err := filepath.Abs(value)
		if err != nil {
			return ""
		}
		return root
	}
	root, err := storagecontract.ResolveStateRoot("", os.LookupEnv, os.UserHomeDir)
	if err != nil {
		return ""
	}
	return filepath.Join(root, "gateways", "default", "state")
}
