import { createContext, createEffect, createSignal, onCleanup, useContext } from 'solid-js';
import type { SettingsSection } from './settingsSession';

export type SettingsField = 'font' | 'theme' | 'history' | 'model' | 'provider' | 'permissions' | 'proxy' | 'skills' | 'mcp' | 'plugins';
type SearchTarget = { section: SettingsSection; field: SettingsField };

export function createSettingsSearch(activeSection: () => SettingsSection | undefined) {
  const [request, setRequest] = createSignal<SearchTarget>();
  return { request, setRequest, activeSection };
}

export const SettingsSearchContext = createContext<ReturnType<typeof createSettingsSearch>>();

// Each panel knows when its controls have actually mounted, including after
// lazy loading. A later navigation or focus change cancels pending delivery.
export function useSettingsSearchTarget(section: SettingsSection, field: SettingsField, resolve: () => HTMLElement | undefined | null) {
  const search = useContext(SettingsSearchContext);
  if (!search) return;
  createEffect(() => {
    const request = search.request();
    if (request?.section !== section || request.field !== field || search.activeSection() !== section) return;
    const element = resolve();
    if (!element) return;
    const frame = requestAnimationFrame(() => {
      if (!element.isConnected || element.closest('[hidden], [inert]') || !element.getClientRects().length) return;
      search.setRequest(undefined);
      if (element instanceof HTMLDetailsElement) element.open = true;
      const target = element.querySelector<HTMLElement>(':scope > summary') ?? element;
      if (target.tabIndex < 0) target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: field === 'provider' ? 'start' : 'center', inline: 'nearest' });
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
}
