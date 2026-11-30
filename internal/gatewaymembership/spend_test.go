package gatewaymembership

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func TestSpendHistoryPreservesDistinctLiveCredentialsAndClock(t *testing.T) {
	key := func(label string) string {
		digest := sha256.Sum256([]byte(label))
		return base64.RawURLEncoding.EncodeToString(digest[:])
	}
	now := time.Unix(2_000_000_000, 0)
	var history SpendHistory
	first, err := history.WithSpend(key("first"), now.Add(time.Minute).UnixMilli(), now)
	if err != nil {
		t.Fatal(err)
	}
	second, err := first.WithSpend(key("second"), now.Add(2*time.Minute).UnixMilli(), now)
	if err != nil || len(first.Entries) != 1 {
		t.Fatal("cannot build independent next history", err)
	}
	if _, err := second.WithSpend(key("first"), now.Add(time.Minute).UnixMilli(), now); !errors.Is(err, ErrDenied) {
		t.Fatal("live credential was not fenced", err)
	}
	if _, err := second.WithSpend(key("first"), now.Add(2*time.Minute).UnixMilli(), now.Add(time.Minute)); !errors.Is(err, ErrDenied) {
		t.Fatal("short envelope expiry released a live SDK credential", err)
	}
	advanced, err := second.WithSpend(key("third"), now.Add(gatewaySpendWindow+time.Minute).UnixMilli(), now.Add(gatewaySpendWindow))
	if err != nil || len(advanced.Entries) != 1 {
		t.Fatal("expired credential not pruned", err)
	}
	if _, err := advanced.WithSpend(key("first"), now.Add(time.Minute).UnixMilli(), now); !errors.Is(err, ErrDenied) {
		t.Fatal("clock rollback reopened a retired credential", err)
	}
}

func TestRetiredGatewayChannelMigratesOnceWithoutLosingMembership(t *testing.T) {
	var member RuntimeConfig
	before := time.Now()
	if err := json.Unmarshal([]byte(`{"attachment_id":"member","last_spent_channel_id":"old"}`), &member); err != nil {
		t.Fatal(err)
	}
	if member.Spends.LastCheckUnixMS < before.Add(gatewayOfferLifetime).UnixMilli() || !member.retiredSpend {
		t.Fatal("incomplete previous spend identity was silently discarded")
	}
	raw, err := json.Marshal(member)
	if err != nil || bytes.Contains(raw, []byte("last_spent_channel_id")) {
		t.Fatal("retired channel was written back", err)
	}
	var reopened RuntimeConfig
	if err := json.Unmarshal(raw, &reopened); err != nil || reopened.AttachmentID != "member" || reopened.retiredSpend || reopened.Spends.LastCheckUnixMS != member.Spends.LastCheckUnixMS {
		t.Fatal("reopening the migrated membership changed its fence", err)
	}
}
