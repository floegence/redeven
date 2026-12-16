---
type: UI Contract
title: Runtime settings
tags: [ui, runtime, settings]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

One global Settings dialog retains work surfaces and exact resource drafts. Env owns destinations/adapters, Floe owns layout/navigation/presence/focus. Opening or switching categories never starts Runtime or navigates the underlying workspace. Scope-bound authorization and revision checks fence stale reads/writes.

# Contract

## Host and destinations

Place dialog beside retained work/Flower portals. Preserve plugin route, search, scroll, draft and preview until actual departure triggers close/save. Placement context defines owner. Fix breadcrumb/mobile picker, close and scoped refresh in header. Category activation returns root. Preserve resource identity across ancestry/picker. Hide retires actions. Resize retains drafts. Search/Retry read only. Welcome shares focus/Escape and popup lifetime.

Share AI and [Browser and desktop settings](../ai/computer-use-environment-settings.md) across hosts. Configure installed Apps under Plugins, manage installations in Center. Separate authoring and Welcome setup. Resolve `settings/settings_resource` exactly or show unavailable. Keep closed sessions retired. Allow language before access.

Share groups, icons, selection and independent focus. Reveal current sidebar/picker item. Search localized categories and fields. Escape clears filter first. Focus matching field owner or request exact resource. Close retires tab trail and returns to work unless superseded. Back/Forward use live targets.

Env `extensions` selects `skills`, `mcp` or `plugins` even while mounted. Show unavailable over retained draft for unknown resources. Restore pending [Projects](../architecture/project-interaction.md) selection and refresh enabled choices on return.

## Authority and durable owners

Authority change fences reads; current admin/connection gates writes. Provider save ACKs once without a parent read; Flower visibility covers exit. Install binds environment/incarnation and rejects stopped/replaced Runtime. Use existing preference stores. Opening only reads; Terminal never attaches or takes over, and font writes read/CAS the exact widget. Reconnect preserves draft but invalidates confirmation. Container save needs explicit preflight; refresh cannot rebase an edited revision. Reconcile exact operations without replay; only pre-admission rejection unlocks, storage admission clears its marker.

Author preview binds workspace/preview without installed grant/resume/replacement. Identity gates writes/portals. Viewers use authenticated preference/native opener; forwarded windows cannot switch environment.

## Controls and stable interaction

Floe owns focus, responsive slots and nested Escape. Dismiss without save or underlying activation. Resolve slots once and scroll category only. ThemePicker renders, host fences unadmitted writes and reconciles admitted ones. Keep model feedback local.

Read current UI and permissions in callbacks without allocating reactive work. Define predicates in component body to avoid Solid computations from JSX prop getters outside render owner.

Permissions preserve ordered checkbox identity, dirty drafts and focus across ceilings, resize and ACK; append sorted additions. Invalid JSON remains editable and blocks preflight. Confirm named Host feature Off; show success only when observed. Retire intent on hide/access change. Sharing, Wayland unattended and forget stay owner-gated. Collapse hides portals/retires restart intent; expansion grants nothing. Preserve state in forced colors.

Bind edits to selected workspace/instance/version/fingerprint/revision. Distinguish failed read from absence, disambiguate same names, omit unsupported controls. Refresh retains dirty revision/tab; preview metadata is read-only. Lifecycle editors and stale callbacks honor admitted read-only state. Serialize full picture records preserving unrelated fields; equal writes don't retrigger feedback. Pause failed writes for Retry, retire on scope loss without replay. Leaving retires preflight, not admitted work.

Serialize logging, shell and port saves. Confirm submitted revision only. Retain later edits and pause failures for retry. Preview affected rules before ceiling changes. Keep exact member visible through approval. Scope service drafts/reset by instance and section. Stop retains edits for fresh preflight. Show server change scope, rebuild and risks before apply.

Keep connector drafts and original revisions separate. Renew expired approvals explicitly. Share Docker JSON or Podman TOML across proxy/advanced edits. Preserve unrelated fields. Require valid unique registry names before preflight. Distinguish loading, empty, unavailable and failure. Confirm conversation deletion and report copy failures locally.

## Browser Editor and configuration

One heading/status/refresh; embedded install omits duplication. Primary action exposes actual stages/progress/cancel/diagnostics and Retry on failure. Ready version/source/update/path/remove/copy retain install authority. Show actual ports (including disabled default) and normalization ranges; existing autosave/restart handles config via flat PUT. Diagnostics retain permissions/narrow geometry; obsolete full-backup restore stays retired. [Storage](../architecture/storage-ownership.md#storage-inspection) owns async snapshots and inline statistics; [extensions](flower-extensions.md) owns Skills/MCP.

# Boundaries

Read access cannot mutate admin settings; maintenance uses its existing explicit owner confirmation.

# Evidence

config_update tests/settings_ui define source contracts. EnvSettingsDialog/UnifiedSettings/category/container/plugin/service/HostAccess browser suites cover resources,drafts,portals,history,authority,geometry/locales. check-unified-settings-design qualifies actual Welcome focus/themes/widths; source and acceptance scripts verify ownership.
