---
type: Runtime Contract
title: Personal service templates and pinned source derivation
tags: [architecture, templates, managed-services, persistence]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Customize copies without changing source library or installed services. Assign independent template and family IDs and a new workspace. Keep verified originals and provenance. Inherit no app data, secrets or privilege. Redeven owns definitions and references.

# Contract

**Create my template** opens owner-scoped pinned review for official/community sources, then naming and editing in My templates. Accept Git and personal copies. Release canceled previews. Fence cleanup on Environment switch.

v7→v8 adds a foreign-keyed personal base. Commit definition, source version, reference and receipt atomically. Replay exactly after review expiry. Keep originals, modes, notices/locales, icons, access defaults and runtime-file identity across restart, updates and recursive copies. User display overrides translations. Verify auxiliary bytes per load. GC after last reference only.

Interactive-desktop copies allow name/description edits only. Separate instance settings. Changed images/scripts inherit no privilege. Preserve hidden fields including startup rules, multi-argument entrypoints and resource IDs. Script Hosts need no npm fields.

# Boundaries

Published readers and runtime policy govern execution.

# Evidence

`TestPersonalCopyNativeLifecycle` covers Host/Container/Compose copy through uninstall and Chromium reopen. Set `REDEVEN_TEMPLATE_MARKET_NATIVE_TEST=1`, verified BusyBox 1.36.1 `REDEVEN_TEMPLATE_MARKET_IMAGE_DIGEST` and optional `REDEVEN_PERSONAL_TEMPLATE_EVIDENCE`. Add `REDEVEN_OFFICIAL_TEMPLATE_PERSONAL=1` to [official qualification](managed-web-service-templates.md#evidence) for real apps. Require painted Desktop evidence.

- `redeven:internal/managedwebservice/template_personal_copy_test.go` - Pins, owner, replay, isolation.
- `redeven:internal/portforward/registry/template_bases_test.go` - Migration, atomic refs.
- `redeven:internal/envapp/ui_src/src/ui/pages/EnvPortForwardsPage.browser.test.tsx` - Responsive review/edit/reopen.
