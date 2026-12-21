---
type: Authentication Contract
title: Local ChatGPT admission and account lifecycle
tags: [ai, flower, authentication, openai, runtime, security]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Authenticated local capability and verified account facts govern local ChatGPT registration, renewal and requests. Merge model_directory.changed updates independently of drafts. Complete interrupted logout at startup. Maintenance never clears live logout.

# Contract

## Account lifecycle
### Sign-in and registration
One `chatgpt.Client` owns bounded five-minute in-memory attempts.

### Renewal and credential coordination
[Maintenance](../../internal/chatgpt/lifecycle.go) follows Runtime independently of AI, connections or windows. Shutdown cancels without logout or OS scheduling.

### Logout and connection changes
Record sign-out intent before immediate Floret Cancel including descendants. Desktop’s private model source samples accounts each second and forwards confirmed stop reasons to Runtime.

## Local admission
### Local host admission
Only authenticated Runtime `auth_capabilities.openai_chatgpt` establishes availability, disabled reason and binding. Ignore Desktop identity, loopback, headers and client claims. Execute against local store. Remote settings expose no sign-in, credentials or email.

### Account lifecycle
[Account lifecycle](#account-lifecycle) owns verified sign-in persistence, issued-client retry, saved-account selection, renewal and logout independently of connection saves.

### Model and request contracts
Intersect listed models with reviewed capabilities in server order. Reject custom endpoints/models and API credentials. Never switch auth or billing implicitly.

# Boundaries

Connections store bindings only. Preserve legacy API-key saves. Cancellation may retain verified signed-out registration. Report remote revocation failure. Floret owns execution, history and opaque provider state.

# Evidence

- `redeven:internal/chatgpt/client.go` - Source.
- `redeven:internal/chatgpt/account_lifecycle_contract_test.go` - Tests.
