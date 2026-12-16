import { createSignal, onCleanup } from 'solid-js';

export const SETTINGS_DESTINATIONS = ['appearance', 'storage', 'flower_recovery', 'terminal', 'browser', 'extensions', 'applications', 'containers', 'services', 'apps', 'config', 'connection', 'agent', 'runtime', 'logging', 'debug_console', 'codespaces', 'permission_policy', 'ai', 'flower_providers', 'flower_permissions'] as const;
export type SettingsSection = typeof SETTINGS_DESTINATIONS[number];
export type SettingsTarget = Readonly<{ section: SettingsSection; resource?: string }>;

export type FlowerSettingsPage = 'models' | 'providers' | 'permissions';
export function flowerSettingsPage(section: SettingsSection | undefined): FlowerSettingsPage {
  if (section === 'flower_providers') return 'providers';
  if (section === 'flower_permissions') return 'permissions';
  return 'models';
}

// All Flower profile destinations use the same retained snapshot and save controller.
export function settingsPanelOwner<T extends SettingsSection | undefined>(section: T) {
  return section === 'flower_providers' || section === 'flower_permissions' ? 'ai' : section;
}

export function settingsProviderFocus(resource: string | undefined, sequence: number) {
  if (!resource) return undefined;
  try {
    const value = JSON.parse(resource);
    if (!value || typeof value.providerID !== 'string' || !value.providerID.trim() || typeof value.modelName !== 'string') return undefined;
    return { providerID: value.providerID, modelName: value.modelName, sequence };
  } catch { return undefined; }
}

// Older links attached a provider editor to Models. Only migrate validated
// targets so an unknown resource still gets the unavailable presentation.
function normalizeTarget(target: SettingsTarget): SettingsTarget {
  return target.section === 'ai' && settingsProviderFocus(target.resource, 0)
    ? { ...target, section: 'flower_providers' } : target;
}

export function settingsExtensionTab(target: SettingsTarget | null) {
  if (target?.section !== 'extensions') return undefined;
  const tab = target.resource;
  return tab === 'skills' || tab === 'mcp' || tab === 'plugins' ? tab : undefined;
}

export function settingsTargetSupported(target: SettingsTarget) {
  return !target.resource || ['terminal', 'browser', 'apps', 'containers', 'services', 'connection'].includes(target.section)
    || !!settingsExtensionTab(target)
    || target.section === 'flower_providers' && !!settingsProviderFocus(target.resource, 0);
}

export function readSettingsTarget(url: URL): SettingsTarget | null {
  const section = url.searchParams.get('settings');
  const resource = url.searchParams.get('settings_resource') ?? undefined;
  if (!SETTINGS_DESTINATIONS.includes(section as SettingsSection) || (resource?.length ?? 0) > 2048) return null;
  return normalizeTarget({ section: section as SettingsSection, ...(resource ? { resource } : {}) });
}

type SettingsTrail = { id: string; depth: number; originalState?: unknown };

// Only live trails need a tab-scoped marker. A retired entry can be visited
// again via Forward, including after reloading the work page.
const volatileTrails = new Set<string>();
function startTrail() {
  const id = `redeven.settings.${crypto.getRandomValues(new Uint32Array(4)).join('-')}`;
  try { sessionStorage.setItem(id, 'open'); }
  catch { volatileTrails.add(id); }
  return id;
}
function trailIsOpen(id: string) {
  if (volatileTrails.has(id)) return true;
  try { return sessionStorage.getItem(id) === 'open'; }
  catch { return false; }
}
function retireTrail(id: string) {
  volatileTrails.delete(id);
  try { sessionStorage.removeItem(id); } catch { /* Storage may be disabled. */ }
}

function workURL() {
  const url = new URL(window.location.href);
  // Do not re-encode unrelated query parameters (including signed values).
  url.search = url.search.slice(1).split('&').filter(pair => {
    const params = new URLSearchParams(pair);
    return !params.has('settings') && !params.has('settings_resource');
  }).join('&');
  return url;
}

function workState() {
  const state = window.history.state;
  if (!state?.redevenSettingsTrail) return state;
  const { redevenSettingsTrail, ...rest } = state;
  return Object.hasOwn(redevenSettingsTrail, 'originalState') && !Object.keys(rest).length ? redevenSettingsTrail.originalState : rest;
}

/** Product navigation only. The published Floe Dialog owns modal mechanics. */
export function createSettingsSession(options: { history?: boolean } = {}) {
  let trail: SettingsTrail | undefined;
  let entryURL = '';
  let pendingReturn: SettingsTrail | undefined;
  const writeEntry = (url: URL, next: SettingsTrail, replace: boolean) => {
    const state = workState();
    const plain = state && Object.getPrototypeOf(state) === Object.prototype;
    trail = plain ? next : { ...next, originalState: state };
    entryURL = url.href;
    window.history[replace ? 'replaceState' : 'pushState']({ ...(plain ? state : {}), redevenSettingsTrail: trail }, '', url);
  };
  const restore = () => {
    const url = new URL(window.location.href);
    const next = readSettingsTarget(url);
    const saved = window.history.state?.redevenSettingsTrail;
    pendingReturn = undefined;
    entryURL = url.href;
    trail = undefined;
    if (!next) return null;
    if (typeof saved?.id !== 'string' || !saved.id.startsWith('redeven.settings.') || !Number.isSafeInteger(saved.depth) || saved.depth < 0) {
      // A direct link owns its current position, never the preceding work entry.
      writeEntry(url, { id: startTrail(), depth: 0 }, true);
    } else if (trailIsOpen(saved.id)) {
      trail = saved;
    } else {
      window.history.replaceState(workState(), '', workURL());
      return null;
    }
    return next;
  };
  const closeHistory = (closed: SettingsTrail) => {
    retireTrail(closed.id);
    trail = undefined;
    if (window.history.state?.redevenSettingsTrail?.id !== closed.id) return;
    // A work navigation can copy both the dialog parameters and history.state.
    // Remove the inherited settings fields without stepping out of that route.
    const owned = entryURL === window.location.href;
    const destination = readSettingsTarget(new URL(window.location.href));
    const previous = readSettingsTarget(new URL(entryURL));
    if (destination && (destination.section !== previous?.section || destination.resource !== previous.resource)) {
      window.history.replaceState(workState(), '');
      return;
    }
    const url = workURL();
    window.history.replaceState(workState(), '', url);
    entryURL = url.href;
    if (!owned || !closed.depth) return;
    pendingReturn = closed;
    const state = window.history.state;
    // A handoff or reopen in this turn takes precedence over a browser traversal.
    window.setTimeout(() => {
      if (pendingReturn !== closed) return;
      pendingReturn = undefined;
      if (window.location.href === url.href && window.history.state === state) window.history.go(-closed.depth);
    }, 0);
  };
  const [target, setTarget] = createSignal<SettingsTarget | null>(options.history ? restore() : null);
  const [present, setPresent] = createSignal(false);
  const [revision, setRevision] = createSignal(target() ? 1 : 0);
  if (options.history) {
    const pop = () => {
      setTarget(restore());
      setRevision(value => value + 1);
    };
    window.addEventListener('popstate', pop);
    onCleanup(() => {
      pendingReturn = undefined;
      window.removeEventListener('popstate', pop);
    });
  }
  return {
    target, present, revision,
    // IMPORTANT: Settings never changes work navigation, starts a runtime, or
    // substitutes an environment. A host's authority lifetime owns this session.
    open(destination: SettingsTarget) {
      const next = normalizeTarget(destination);
      if (!SETTINGS_DESTINATIONS.includes(next.section)) throw new Error('Unknown settings destination.');
      if (options.history) {
        const url = workURL();
        const params = new URLSearchParams({ settings: next.section });
        if (next.resource) params.set('settings_resource', next.resource);
        url.search += `${url.search ? '&' : '?'}${params}`;
        if (url.href !== window.location.href) {
          const reuse = pendingReturn && entryURL === window.location.href ? pendingReturn : undefined;
          const current = entryURL === window.location.href ? trail : undefined;
          writeEntry(url, { id: current?.id ?? startTrail(), depth: reuse?.depth ?? (current?.depth ?? 0) + 1 }, !!reuse);
        }
        pendingReturn = undefined;
      }
      setTarget(next);
      setRevision(value => value + 1);
    },
    close() {
      if (!target()) return;
      if (trail) closeHistory(trail);
      setTarget(null);
    },
    // IMPORTANT: Floe alone restores focus. A second restoration races the
    // next overlay's admission and can dismiss a save/restart handoff.
    setPresent,
  };
}
