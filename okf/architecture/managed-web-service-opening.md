---
type: Runtime Contract
title: Managed Web Service opening
tags: [architecture, managed-services, security, desktop, recovery]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Templates parse entrances; Runtime verifies/persists preparation; Desktop navigates and Env App presents. HTTP401 proves availability only; failures offer recovery and never stop healthy apps. Missing or rotated output and an absent verified record require an explicitly chosen restart to produce a new entrance.

# Contract

## Sources and launch identity
TemplateSpec 7 selects one fixed path, Host hook or `startup_url.line_prefix`. Container and Compose cannot run Host scripts.

## One preparation owner
Only `open-session` prepares the applied entrance. Probe availability and recheck generation, applied identity, Forward and management before handoff. Lists and inspection stay passive. Review script/settings changes through normal lifecycle.

## Browser outcome and recovery
`ready` permits handoff. Accept bounded trusted IPC replies only from the same live main frame. See [progress](web-services-interface.md).

# Boundaries

[Managed services](managed-web-services.md) and [Desktop routes](web-service-browser-sessions.md#desktop-loopback) govern execution, access mode and Forward authority.

## Qualification ownership
`scripts/qualify_managed_web_opening.sh` checks real services. Report Electron preflight failures without changing macOS trust or signing dependencies.

# Evidence

- `redeven:internal/managedwebservice/opening_prepare.go` - Source.
