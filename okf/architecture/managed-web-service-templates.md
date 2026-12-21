---
type: Runtime Contract
title: Managed service template publication, acquisition and formats
tags: [architecture, templates, managed-services, localization, supply-chain]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Published templates own definitions, formats and passive resources. Redeven validates offline bundles and authorizes imported originals. Strict decoding, consecutive in-memory transformations, current validation and passive checks feed one executor. Release upstream first.

# Contract

## Published templates
Embed verified `redeven-service-templates` only. Before Registry/Manager check manifest, supported version, digest, unique IDs/families, schema, strict TemplateSpec, deployment/source/platform, ten locales, notices and SVG safety/digest. Match `recommended_version` to npm default or platform tags. Upstream owns releases, locales, icons, licenses and provenance. Product notices cover dependencies and generic Host.

Run `start_script` foreground. Repeatable optional `after_start_script` shares deadline and cannot launch services. See [opening](managed-web-service-opening.md). [Catalog automation](../release/service-template-updates.md) owns discovery/checksums.

### GitHub sources

[Marketplace](service-template-marketplace.md) governs discovery, acquisition and qualification. Hold reviewed sources through operations and opening hooks.

## Instance source versions

Keep originals in `<managed-state>/template-sources/source_<opaque-id>/`. Registry holds metadata only. Pin digest per instance across library updates. v6→v7 leaves old rows unverified. Require applied evidence to execute. Offer explicit repair in passive settings.

Review notices/digest while stopped. Keep release/overrides. Commit binding and revision together. Journal old/target Container/Compose digests. Next matching Host hooks use `REDEVEN_TEMPLATE_DIR`. Exclude bound, current, journaled and active sources from GC. Reject missing/tampered originals. [Updates](managed-service-release-discovery.md#release-discovery) bind image/source per instance. See [derivation](personal-service-templates.md).

## Formats
Require `redeven-service-template.json` with `kind: redeven.service-template`, `schema_version` 4, `template_id`, `service_family_id`, positive revision, `default_locale`, locales and full display/execution.

- template.json v1→TemplateSpec3→7.
- template.json v2→TemplateSpec4/5/6→7.
- branded v3→TemplateSpec6→7 and v4→7→7.

SDK owns types, schemas and acquisition only. No legacy privileges. Never rename, rewrite scripts/locales, change mode/digest/commit or insert normalized rows on read/upgrade.

# Boundaries

Keep Registry lifecycle, release choice, permission and resources outside catalogs. Never copy upstream adapters, fingerprints, legacy paths, process/volume rules or assets. Reject unknown formats and migration drift unchanged.

# Evidence

- `redeven:go.mod` - Published pins.
- `redeven:internal/portforward/registry/template_versions_test.go` - Atomic migration, retention.
- `redeven:internal/managedwebservice/template_source_profile_test.go` - Reserved desktop profile bytes/modes.
