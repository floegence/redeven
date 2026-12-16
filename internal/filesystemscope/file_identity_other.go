//go:build !linux && !darwin

package filesystemscope

import (
	"errors"
	"os"
)

// StableFileIdentity identifies a pinned file across reopens on the same volume.
func StableFileIdentity(_ os.FileInfo) (string, error) {
	return "", errors.New("stable filesystem identity unavailable")
}
