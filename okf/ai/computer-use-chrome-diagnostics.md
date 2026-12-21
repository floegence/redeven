---
type: Runtime and Product Contract
title: Chrome connection diagnostics and recovery
tags: [ai, browser-use, chrome, diagnostics]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Runtime owns readiness and handshakes. Both carriers guide host recovery. Redi selects targets without startup reads of browser preferences or product databases. Preparation, installation and launch ACKs cannot establish control, resume work or authorize replay.

# Contract

## Readiness and diagnostics
`extension/status` reports hostname/platform, available Runtime version, installations, live profiles, prior preparation and bounded installation diagnostics.

Show the Redi folder. Restore prior native registration at startup only for unpacked packages matching the shipped key. Refresh packaged files in Chrome’s existing folder until the user loads the new one. Preserve unrelated files. Never recreate old folders. Running Chrome may need extension reload.

Keep stage, reason or unknown, elapsed time, binding and tab lookup/restoration/debugger/validation facts. Separate read failure from removal, owner close, disconnect and shutdown. Floret PreparationError reports `execution.started:false` and typed error before handler/authorization. Retired targets return `TARGET_UNAVAILABLE`.

## Recovery on the environment host
Overview and guide share `environment.chrome` blockers. Observe only in open guide. Connect or copying the manual link resumes observation after installation, timeout or failure.

# Boundaries

Keep unreadable status distinct.

# Evidence

- `redeven:internal/ai/computer_extension_diagnostics.go` - Source.
- `redeven:internal/ai/computer_extension_diagnostics_test.go` - Tests.
