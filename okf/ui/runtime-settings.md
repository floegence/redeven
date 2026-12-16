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

Place global dialog beside retained work/Flower portals. Preserve plugin route, search, scroll, draft and preview; only actual departure triggers close/save. Owners originate in placement context, not DOM moves. Fixed header carries breadcrumb/mobile picker, close and scoped refresh. Category/reselect returns root; resource ancestry and picker retain exact identity. Hide retires actions, resize keeps drafts. Search and Retry only read. Welcome shares focus/Escape and retires popups with triggers.

Env/Desktop share AI configuration and [Browser and desktop settings](../ai/computer-use-environment-settings.md). Installed configuration belongs under Plugins, install/update/remove only in Center; authoring and Welcome setup are distinct. Restore `settings/settings_resource` to exact target or unavailable, never substitute or revive closed sessions. Language works before access.

Both hosts use the same grouped navigation, icons, selection tokens and separate keyboard focus. Keep the current item visible in the sidebar and compact picker. Search localized categories and fields. Escape clears a pending filter before dismissal. A field result focuses its owner or asks for a resource when identity is required. Explicit close retires the tab’s settings trail and returns to its work entry. A new work navigation takes precedence. Back and Forward traverse live targets.

In the Env App, `extensions` accepts `skills`, `mcp` or `plugins` as the requested tab. Apply it even when the Extensions panel is already mounted. An unknown resource leaves the retained draft intact behind the unavailable view. Returning to [Projects](../architecture/project-interaction.md) restores the pending selection and refreshes its enabled choices.

## Authority and durable owners

Authority change fences reads; current admin/connection gates writes. Provider save ACKs once without a parent read; Flower visibility covers exit. Install binds environment/incarnation and rejects stopped/replaced Runtime. Use existing preference stores. Opening only reads; Terminal never attaches or takes over, and font writes read/CAS the exact widget. Reconnect preserves draft but invalidates confirmation. Container save needs explicit preflight; refresh cannot rebase an edited revision. Reconcile exact operations without replay; only pre-admission rejection unlocks, storage admission clears its marker.

Author preview binds workspace/preview without installed grant/resume/replacement. Identity gates writes/portals. Viewers use authenticated preference/native opener; forwarded windows cannot switch environment.

## Controls and stable interaction

Floe owns dialog focus, responsive slots and nested Escape. Dismiss without saving or activating underlying work. Resolve category slots once and scroll only the category. ThemePicker renders; host fences unadmitted writes and reconciles admitted ones. Keep model feedback local.

Event handlers and async continuations must read current presentation and permissions without allocating reactive work. Define predicates in the component body. Inline JSX conditions can compile to prop getters that create Solid computations outside the render owner.

Permissions preserve ordered checkbox identity, dirty drafts and focus across ceilings, resize and ACK; append sorted additions. Invalid JSON remains editable and blocks preflight. Confirm named Host feature Off; show success only when observed. Retire intent on hide/access change. Sharing, Wayland unattended and forget stay owner-gated. Collapse hides portals/retires restart intent; expansion grants nothing. Preserve state in forced colors.

Bind edits to selected workspace/instance/version/fingerprint/revision. Distinguish failed read from absence, disambiguate same names, omit unsupported controls. Refresh retains dirty revision/tab; preview metadata is read-only. Lifecycle editors and stale callbacks honor admitted read-only state. Serialize full picture records preserving unrelated fields; equal writes don't retrigger feedback. Pause failed writes for Retry, retire on scope loss without replay. Leaving retires preflight, not admitted work.

Serialize logging, shell and port saves. Acknowledgements only confirm the submitted revision. Keep later edits, pause after failures and provide retry. Preview affected permission rules before a ceiling change. Show the exact member under review through approval. Keep service drafts per instance and section. Reset only the requested section. Stopping preserves edits for a fresh preflight. Show the server’s change scope, rebuild requirement and risks before applying.

Each connector owns its draft and original revision. Expired approvals require fresh review. The proxy form and advanced editor share one Docker JSON or Podman TOML draft. Preserve unrelated settings and require valid, unique registry names before preflight. Separate loading, empty, unavailable and failed reads. Confirm conversation deletion and surface copy failure at the affected control.

## Browser Editor and configuration

One heading/status/refresh; embedded install omits duplication. Primary action exposes actual stages/progress/cancel/diagnostics and Retry on failure. Ready version/source/update/path/remove/copy retain install authority. Show actual ports (including disabled default) and normalization ranges; existing autosave/restart handles config via flat PUT. Diagnostics retain permissions/narrow geometry; obsolete full-backup restore stays retired. [Storage](../architecture/storage-ownership.md#storage-inspection) owns async snapshots and inline statistics; [extensions](flower-extensions.md) owns Skills/MCP.

# Boundaries

Read access cannot mutate admin settings; maintenance uses its existing explicit owner confirmation.

# Evidence

config_update tests/settings_ui define source contracts. EnvSettingsDialog/UnifiedSettings/category/container/plugin/service/HostAccess browser suites cover resources,drafts,portals,history,authority,geometry/locales. check-unified-settings-design qualifies actual Welcome focus/themes/widths; source and acceptance scripts verify ownership.
