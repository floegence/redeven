---
type: Runtime Contract
title: Independent Host service lifecycle
tags: [architecture, managed-services, host, recovery, security]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Apps own execution; Redeven owns authorized lifecycle/native identity/launch records/opening. Restart preserves PID/generation. Distinguish absent/mismatched/uninspectable: only absence permits launch; opening failure never stops app. This is not a resident service supervisor or another binary.

# Contract

## Independent execution
Run foreground in a dedicated session/process group. Forbid double forks, backgrounding and permanent wrappers.

## Native identity and recovery
`host:v3` binds service ID, nonce, PID and native digest, excluding formatted dates, timezone, commands and `kern.boottime`. Only explicit restart replaces inherited output descriptors.

## Opening and presentation
After healthy startup, [prepare](managed-web-service-opening.md) with verified launch identity and applied authorized hooks. Retry independently. Store only launch facts and after-start completion.

# Boundaries

Check endpoint separately. Imported templates get the active original as `REDEVEN_TEMPLATE_DIR`. [Git review](managed-web-service-templates.md#github-sources) protects it during operations and opening.

# Evidence

- `redeven:internal/managedwebservice/custom_host.go` - Source.
