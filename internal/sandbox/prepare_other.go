//go:build !darwin && !linux

package sandbox

import "errors"

func prepare(Policy, string, []string, []string, connectDialer) (*Launch, error) {
	return nil, errors.New("unsupported operating system")
}
