---
type: Runtime Contract
title: Personal service templates and pinned source derivation
tags: [architecture, templates, managed-services, persistence]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Copy a service template to customize its definition without changing the source library or any installed service. Each copy has independent template and family IDs and a new workspace, but keeps the verified original files and their provenance. It inherits neither application data nor secrets.

# Contract

**Create my template** takes official/community sources through owner-scoped pinned review, naming and edit in My templates. Accepted Git and personal sources can also be copied. Cancel releases the preview; fence Environment changes without cleaning a different target. Allocate independent template/family IDs; no secrets or application data transfer.

v7→v8 adds a foreign-keyed personal base. Commit definition, retained source version, reference and request receipt atomically; exact replay reads the receipt even after review expiry. Preserve originals, modes, notices/locales, icons, access defaults and runtime-file identity through restart, library changes and recursive copies. User display overrides translations. Verify immutable auxiliary bytes on every load; GC only after final reference is gone.

Interactive-desktop copies retain the exact audited runtime definition; only name/description are editable. Instance settings remain separate; edited images/scripts cannot inherit privilege. Other editors preserve undisplayed fields (startup rules, multi-argument entrypoints, resource identities). Plain script Hosts need no npm fields.

# Boundaries

Redeven owns personal definitions and references. Published readers and runtime policy determine what a verified source can execute; copying grants no new capability.

# Evidence

`TestPersonalCopyNativeLifecycle` exercises copy through uninstall for Host/Container/Compose, including Chromium reopen. Set `REDEVEN_TEMPLATE_MARKET_NATIVE_TEST=1`, verified BusyBox 1.36.1 `REDEVEN_TEMPLATE_MARKET_IMAGE_DIGEST` and optional `REDEVEN_PERSONAL_TEMPLATE_EVIDENCE`. Add `REDEVEN_OFFICIAL_TEMPLATE_PERSONAL=1` to [official qualification](managed-web-service-templates.md#evidence) for real applications; Desktop needs painted evidence.

- `redeven:internal/managedwebservice/template_personal_copy_test.go` - Ownership, pins, replay and isolation.
- `redeven:internal/portforward/registry/template_bases_test.go` - Migration and atomic refs.
- `redeven:internal/envapp/ui_src/src/ui/pages/EnvPortForwardsPage.browser.test.tsx` - Responsive review/edit/reopen.
