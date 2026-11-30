package gatewaymembership

import (
	"crypto/sha256"
	"time"

	gp "github.com/floegence/redeven/internal/runtimegateway/protocol"
)

const (
	gatewayOfferLifetime = 2 * time.Minute
	gatewaySpendWindow   = gatewayOfferLifetime + time.Minute
)

type SpendHistory struct {
	LastCheckUnixMS int64            `json:"last_check_unix_ms,omitempty"`
	Entries         map[string]int64 `json:"entries,omitempty"`
}

func (history SpendHistory) WithSpend(lookupKey string, expiresAtUnixMS int64, now time.Time) (SpendHistory, error) {
	at := now.UnixMilli()
	if _, err := decodeKey(lookupKey, sha256.Size); err != nil {
		return SpendHistory{}, ErrDenied
	}
	retainUntil := now.Add(gatewaySpendWindow).UnixMilli()
	if at < history.LastCheckUnixMS || expiresAtUnixMS <= at || expiresAtUnixMS > retainUntil || history.Entries[lookupKey] > at {
		return SpendHistory{}, ErrDenied
	}
	next := SpendHistory{LastCheckUnixMS: at, Entries: make(map[string]int64, len(history.Entries)+1)}
	for spentKey, expiration := range history.Entries {
		if expiration > at {
			next.Entries[spentKey] = expiration
		}
	}
	if len(next.Entries) >= 2*gp.MaxGatewayConnections {
		return SpendHistory{}, ErrCapacity
	}
	next.Entries[lookupKey] = retainUntil
	return next, nil
}
