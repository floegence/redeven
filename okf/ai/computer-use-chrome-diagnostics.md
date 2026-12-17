---
type: Runtime and Product Contract
title: Chrome connection diagnostics and recovery
tags: [ai, browser-use, chrome, diagnostics]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Runtime owns readiness/handshakes; both carriers provide host-specific recovery. Installed Chrome/accepted launch proves neither control nor continuation. Browser target selection belongs to Redi; no separate browser source preference or product database is read during startup.

# Contract

## Readiness and diagnostics
`extension/status` reports hostname/platform, available Runtime version, installations, live profiles, prior preparation and bounded per-install diagnostics.

Setup shows the Redi folder. At startup restore the same native registration for a previous profile only when its unpacked package matches the shipped key. Chrome retains its original path until the user loads the new folder. Refresh packaged files there, preserve unrelated files and never create a previous folder. An already running browser may need an extension reload. Preparation grants no connection.

## Recovery on the environment host
Overview and guide share `environment.chrome` diagnostics. Show specific blockers. Observe only in the open guide. Connect or copying the manual link renews observation after install, timeout or failure.

# Boundaries

Keep unreadable status distinct. Launch and installation ACKs cannot resume work.

# Evidence

- `redeven:internal/ai/computer_extension_diagnostics.go` - Source.
- `redeven:internal/ai/computer_extension_diagnostics_test.go` - Tests.

Preserve failure stage, reason or unknown, elapsed time, available binding and tab lookup/restoration/debugger/validation facts. Distinguish removal, owner close, disconnect and shutdown from read failure. Floret PreparationError exposes `execution.started:false` and typed error before handler/authorization. Retired targets return `TARGET_UNAVAILABLE`. Never infer replay safety.
