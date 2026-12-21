---
type: Runtime Contract
title: Managed Web Service opening
tags: [architecture, managed-services, security, desktop, recovery]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Templates parse entrances. Runtime verifies and stores preparation. Desktop navigates. Env App presents. HTTP 401 proves availability only. Failures leave healthy apps running. Missing or rotated output without a verified record requires explicit restart for a new entrance.

# Contract

## Sources and launch identity
TemplateSpec 7 selects fixed path, Host hook or `startup_url.line_prefix`. No Host scripts for Container/Compose.

## One preparation owner
Only `open-session` prepares the applied entrance. Probe availability. Recheck generation, applied identity, Forward and management before handoff. Lists/inspection stay passive. Review script/settings changes through lifecycle.

## Browser outcome and recovery
`ready` permits handoff. Require bounded trusted IPC replies from same live main frame. See [progress](web-services-interface.md).

# Boundaries

[Services](managed-web-services.md) and [routes](web-service-browser-sessions.md#desktop-loopback) govern execution, access mode and Forward authority.

## Qualification ownership
`scripts/qualify_managed_web_opening.sh` checks real services. Report Electron preflight failures without changing macOS trust or signing dependencies.

# Evidence

- `redeven:internal/managedwebservice/opening_prepare.go` - Source.
