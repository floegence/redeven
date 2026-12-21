---
type: Architecture Contract
title: Redi browser Linux preparation
tags: [architecture, browser, flower, applications]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Runtime discovers browsers and registers Native Messaging. Host Applications manages graphics. Clients use opaque IDs. Preserve personal profiles. Require authenticated read, write and execute for `POST /_redeven_proxy/api/browser/extension/remote`. Link only Native Messaging registration.

# Contract

Before launch reject missing, unsafe or unsupported sources and linked or cross-user-readable profiles.

# Boundaries

Offer remote Linux preparation if Desktop cannot launch the selection. Closing aborts reveal and fences redirects.

# Evidence

- `redeven:internal/codeapp/appserver/browser_connection_api.go` - Source.
- `redeven:internal/codeapp/appserver/browser_connection_api_test.go` - Tests.
