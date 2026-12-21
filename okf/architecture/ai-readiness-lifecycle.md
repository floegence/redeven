---
type: Architecture Contract
title: AI readiness and service generation lifecycle
tags: [architecture, ai, readiness, lifecycle, floret]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

One process controller manages AI generations while other services remain available. Recover unfinished replacements, bound Floret open, migrate, activate and publish. Floret owns durable state and historical preparation. Keep Redi mounted and its generation live during background work.

# Contract

- Gate local Env management HTTP on authenticated identity and access even over connected carriers. Enforce downstream permissions. Plugin failure cannot block management. Release waiters on close, rejection or expiry.
- After activation page settings by 200, keep full media lists, resume eligible admitted queues, then review ownership. Continue past thread errors. Incomplete recovery blocks destructive work until maintenance retries. Return each waiter's attempt result.
- Track orphan degradation and retries until resolved. Cancel and join workers before storage closes.
- One async retry owner cancels long work, awaits idempotent releases and closes once before publishing the next monotonic generation.
- Readiness, retry, stop and admin snapshot/restore bypass leases. Otherwise return HTTP 503 `AI_SERVICE_UNAVAILABLE` with sanitized state when unleased. Free incomplete provider resources without signaling readiness.

# Boundaries

No Floret, SQLite or threadstore imports, owner storage inspection, Host/Backend or canonical Agent DTOs. History grants no recovery rights. [Startup presentation](flower-startup-presentation.md) owns admission, focus and drafts.

# Evidence

- `redeven:internal/codeapp/ai_readiness.go:1` - Source.
