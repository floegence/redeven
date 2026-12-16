---
type: Architecture Contract
title: Flower browser Linux preparation
tags: [architecture, browser, flower, applications]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Runtime discovers installed browsers and registers Native Messaging. Host Applications manages graphics. Clients use opaque IDs. Keep personal profiles intact. Require authenticated read, write and execute for `POST /_redeven_proxy/api/browser/extension/remote`.

# Contract

Reject missing, unsafe or unsupported sources and linked or cross-user-readable profiles before launch.

# Boundaries

Link only Native Messaging registration. Offer remote Linux preparation if the desktop cannot launch the selection. Closing the guide aborts pending reveal and fences redirects.

# Evidence

- `redeven:internal/codeapp/appserver/browser_connection_api.go` - Source.
- `redeven:internal/codeapp/appserver/browser_connection_api_test.go` - Tests.
