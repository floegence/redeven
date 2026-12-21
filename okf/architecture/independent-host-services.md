---
type: Runtime Contract
title: Independent Host service lifecycle
tags: [architecture, managed-services, host, recovery, security]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Apps own execution. Redeven authorizes lifecycle, verifies native identity, records launches and opens services without a resident supervisor or extra binary. Restart retains PID/generation. Only confirmed absence permits launch. Opening failure leaves apps running.

# Contract

## Independent execution
Run foreground in a dedicated session/process group. No double fork, backgrounding or permanent wrapper.

## Native identity and recovery
`host:v3` binds service ID, nonce, PID and native digest. Exclude formatted dates, timezone, commands and `kern.boottime`. Distinguish mismatch from failed inspection. Only explicit restart replaces inherited output descriptors.

## Opening and presentation
Once healthy, [prepare](managed-web-service-opening.md) with verified launch identity and authorized applied hooks. Retry separately. Store only launch facts and after-start completion.

# Boundaries

Check endpoint separately. Imported templates use active original as `REDEVEN_TEMPLATE_DIR`. [Git review](managed-web-service-templates.md#github-sources) protects operations and opening.

# Evidence

- `redeven:internal/managedwebservice/custom_host.go` - Source.
