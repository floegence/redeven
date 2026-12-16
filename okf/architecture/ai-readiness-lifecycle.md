---
type: Architecture Contract
title: AI readiness and service generation lifecycle
tags: [architecture, ai, readiness, lifecycle, floret]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

One process-local controller manages AI startup, retry, publication, leases, drain and close. Keep non-AI surfaces available. Recover unfinished replacements, bound Floret open, migrate product data, activate and publish. Floret owns durable facts and historical thread preparation.

# Contract

- Local Env management HTTP waits for authenticated identity and access gate even over connected carriers. Plugin failure cannot block management. Release waiters on close, rejection or expiry. Enforce downstream identity and permissions.
- After activation page settings by 200, retain full media inventories, resume eligible admitted queues then review ownership. Continue past thread errors. Incomplete recovery blocks destructive work and retries next maintenance. Return each waiter’s own attempt result.
- Preserve published generation and mounted Flower through background work. Track orphan degradation/retry until reconciliation or repair. Cancel and join workers before closing storage.
- Admit one asynchronous retry owner. Replacement cancels long-lived work, waits for idempotent releases and closes once before publishing next monotonic generation.
- Without lease return HTTP 503 `AI_SERVICE_UNAVAILABLE` with sanitized state. Readiness/retry/stop and admin snapshot/restore bypass acquisition. Release incomplete provider resources without reporting ready.

# Boundaries

The controller imports no Floret/SQLite/threadstore packages, holds no Host/Backend or canonical Agent DTOs, and inspects no owner storage. Readiness history grants no recovery authority. [Startup presentation](flower-startup-presentation.md) owns UI admission, focus and drafts.

# Evidence

- `redeven:internal/codeapp/ai_readiness.go:1` - Source.
