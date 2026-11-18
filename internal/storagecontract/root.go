package storagecontract

import (
	"errors"
	"fmt"
	"path/filepath"
	"strings"
)

var ErrHomeDirUnavailable = errors.New("user home directory is unavailable")

// ResolveStateRoot is the shared device-root contract for Runtime and Gateway.
func ResolveStateRoot(override string, lookup func(string) (string, bool), home func() (string, error)) (string, error) {
	value := strings.TrimSpace(override)
	if value == "" {
		value, _ = lookup("REDEVEN_STATE_ROOT")
		value = strings.TrimSpace(value)
	}
	if value != "" {
		return filepath.Abs(value)
	}
	value, err := home()
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrHomeDirUnavailable, err)
	}
	if strings.TrimSpace(value) == "" {
		return "", ErrHomeDirUnavailable
	}
	return filepath.Abs(filepath.Join(strings.TrimSpace(value), ".redeven"))
}
