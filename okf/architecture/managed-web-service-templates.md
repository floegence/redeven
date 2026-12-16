---
type: Runtime Contract
title: Managed service template publication, acquisition and formats
tags: [architecture, templates, managed-services, localization, supply-chain]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Published templates own definitions, formats and passive resources; Redeven validates offline bundles and authorizes imported original directories. Strict decoding, consecutive in-memory transformations, current validation and passive checks feed one executor.

# Contract

## Published templates
Embed digest-verified published `redeven-service-templates`. Before Registry/Manager reject absent, malformed or future bundles. Check manifest, version, digest, unique IDs/families, schema, strict TemplateSpec, deployment/source/platform, ten locales, notices and passive SVG safety/digest. `recommended_version` matches default npm version or each platform tag. Upstream owns definitions, releases, locales, icons, service licensing and provenance. Product notices cover dependencies and generic Host.

`start_script` runs foreground. Optional repeatable `after_start_script` shares deadline and cannot launch another service. See [opening](managed-web-service-opening.md). Release upstream first and consume published modules only. [Catalog automation](../release/service-template-updates.md) owns discovery/checksums.

### GitHub sources

[Marketplace](service-template-marketplace.md) governs discovery, acquisition and qualification. Hold reviewed sources through operations and opening hooks.

## Instance source versions

Keep originals in `<managed-state>/template-sources/source_<opaque-id>/`. Registry binds instances to accepted digest independently of library updates. Store metadata only. v6→v7 keeps historical rows unverified. Require matching applied evidence for execution. Offer explicit repair from passive settings.

Review notices and digest at stopped preflight. Preserve release and overrides. Commit binding and config revision together. Journal old/target digests for container/Compose recovery. Host hooks use `REDEVEN_TEMPLATE_DIR` on next matching action. Protect bound, current, journaled and active sources from GC. Block missing/tampered originals. [Container updates](managed-service-release-discovery.md#release-discovery) can bind exact image and source per instance. See [derivation](personal-service-templates.md).

## Formats
Use `redeven-service-template.json` with matching `kind: redeven.service-template`, `schema_version` 4, `template_id`, `service_family_id`, positive revision, `default_locale`, locales and full display/execution. Source → input → effective versions
- template.json v1→TemplateSpec3→7.
- template.json v2→TemplateSpec4/5/6→7.
- branded v3→TemplateSpec6→7 and v4→7→7.

SDK owns types, schemas and acquisition only. Grant no legacy privileges. Never rename, rewrite scripts/locales, change mode/digest/commit or insert normalized rows on read/upgrade.

# Boundaries

Keep Registry lifecycle, release choice, permission and resource checks outside catalogs. Never copy upstream adapters, fingerprints, legacy paths, process/volume rules or assets. Reject unknown formats and migration drift unchanged.

# Evidence

- `redeven:go.mod` - published package boundary.
- `redeven:internal/portforward/registry/template_versions_test.go` - atomic migration and source-version retention.
- `redeven:internal/managedwebservice/template_source_profile_test.go` - complete original-byte and mode authorization for the reserved desktop profile.
