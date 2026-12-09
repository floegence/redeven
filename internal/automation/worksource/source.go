// Package worksource describes the optional origin of an externally submitted workflow.
package worksource

import (
	"context"
	"encoding/json"
	"time"
)

type Identity struct {
	Instance, Fingerprint, User, Environment string
	ExpiresAt                                time.Time
}

// Policy interprets private delegation evidence on behalf of its issuer.
// Ordinary workflows do not need a policy.
type Policy interface {
	Identity(json.RawMessage) (Identity, error)
	ValidateContinuation(context.Context, json.RawMessage) error
	ValidateResult(json.RawMessage) error
}
