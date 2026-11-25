/// <reference lib="dom" />

import { ipcRenderer } from 'electron';
import { createDocumentThemeProjection } from './documentTheme';

import {
  DESKTOP_WEB_SERVICE_BROWSER_ACTION_CHANNEL,
  DESKTOP_WEB_SERVICE_BROWSER_GET_STATE_CHANNEL,
  DESKTOP_WEB_SERVICE_BROWSER_STATE_UPDATED_CHANNEL,
  normalizeDesktopWebServiceBrowserActionResponse,
  normalizeDesktopWebServiceBrowserState,
  type DesktopWebServiceBrowserAction,
  type DesktopWebServiceBrowserState,
} from '../shared/desktopWebServiceBrowserIPC';

import {
  DESKTOP_THEME_GET_SNAPSHOT_CHANNEL,
  DESKTOP_THEME_UPDATED_CHANNEL,
  normalizeDesktopThemeSnapshot,
} from '../shared/desktopThemeIPC';
import {
  DESKTOP_WINDOW_CHROME_GET_SNAPSHOT_CHANNEL,
  DESKTOP_WINDOW_CHROME_UPDATED_CHANNEL,
} from '../shared/windowChromeIPC';
import {
  desktopWindowChromeCSSVariables,
  normalizeDesktopWindowChromeSnapshot,
} from '../shared/windowChromeContract';

// The trusted toolbar observes Desktop appearance without exposing a page bridge.
function installAppearanceSubscription(): void {
  const project = createDocumentThemeProjection();
  const applyTheme = (value: unknown): void => {
    const snapshot = normalizeDesktopThemeSnapshot(value);
    if (!snapshot || !document.documentElement) return;
    const root = document.documentElement;
    project(root, snapshot);
    root.style.setProperty('--chrome', snapshot.window.backgroundColor);
  };
  const applyChrome = (value: unknown): void => {
    const snapshot = normalizeDesktopWindowChromeSnapshot(value);
    const root = document.documentElement;
    if (!snapshot || !root) return;
    root.dataset.redevenDesktopWindowChromeMode = snapshot.mode;
    root.dataset.redevenDesktopWindowControlsSide = snapshot.controlsSide;
    for (const [name, value] of Object.entries(desktopWindowChromeCSSVariables(snapshot))) {
      root.style.setProperty(name, value);
    }
  };
  const readAppearance = (): void => {
    applyTheme(ipcRenderer.sendSync(DESKTOP_THEME_GET_SNAPSHOT_CHANNEL));
    applyChrome(ipcRenderer.sendSync(DESKTOP_WINDOW_CHROME_GET_SNAPSHOT_CHANNEL));
  };
  ipcRenderer.on(DESKTOP_THEME_UPDATED_CHANNEL, (_event, value) => applyTheme(value));
  ipcRenderer.on(DESKTOP_WINDOW_CHROME_UPDATED_CHANNEL, (_event, value) => applyChrome(value));
  readAppearance();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', readAppearance, { once: true });
  }
}

function elementByID<T extends HTMLElement>(id: string): T | null {
  const element = document.getElementById(id);
  return element instanceof HTMLElement ? element as T : null;
}

function bootstrap(): void {
  const title = elementByID<HTMLParagraphElement>('browser-title');
  const form = elementByID<HTMLFormElement>('browser-form');
  const address = elementByID<HTMLInputElement>('browser-address');
  const back = elementByID<HTMLButtonElement>('browser-back');
  const forward = elementByID<HTMLButtonElement>('browser-forward');
  const reload = elementByID<HTMLButtonElement>('browser-reload');
  const developerTools = elementByID<HTMLButtonElement>('browser-devtools');
  const openExternal = elementByID<HTMLButtonElement>('browser-open-external');
  const login = elementByID<HTMLButtonElement>('browser-login');
  const consent = elementByID('login-consent');
  const credential = elementByID<HTMLInputElement>('login-save-credential');
  const status = elementByID<HTMLDivElement>('browser-status');
  const progress = elementByID<HTMLDivElement>('browser-progress');
  const reloadIcon = reload?.querySelector<SVGElement>('.reload-icon') ?? null;
  const stopIcon = reload?.querySelector<SVGElement>('.stop-icon') ?? null;
  if (!title || !form || !address || !back || !forward || !reload || !developerTools || !openExternal || !status || !progress) return;

  let state = normalizeDesktopWebServiceBrowserState(null);
  let editingAddress = false;
  const browserTitle = document.title;

  const render = (next: DesktopWebServiceBrowserState): void => {
    if (consent && credential) {
      consent.hidden = !next.login_consent;
      credential.disabled = !next.login_consent?.can_save;
      if (credential.disabled || state.login_consent?.id !== next.login_consent?.id) credential.checked = false;
    }
    state = next;
    if (!editingAddress) address.value = next.address;
    back.disabled = !next.can_go_back;
    forward.disabled = !next.can_go_forward;
    reload.title = next.loading ? reload.dataset.stopLabel ?? '' : reload.dataset.reloadLabel ?? '';
    reload.setAttribute('aria-label', reload.title);
    reloadIcon?.toggleAttribute('hidden', next.loading);
    stopIcon?.toggleAttribute('hidden', !next.loading);
    progress.dataset.loading = String(next.loading);
    developerTools.setAttribute('aria-pressed', String(next.devtools_open));
    openExternal.disabled = !next.open_external_available;
    if (login) {
      login.hidden = !next.login_available;
      login.dataset.remembered = String(!!next.login_remembered);
      login.dataset.offer = String(!!next.login_offer);
      login.title = (next.login_offer ? login.dataset.offerLabel : login.dataset.loginLabel) ?? '';
      login.setAttribute('aria-label', login.title);
    }
    openExternal.title = next.open_external_unavailable_reason || openExternal.dataset.availableLabel || '';
    openExternal.setAttribute('aria-label', openExternal.dataset.availableLabel || '');
    status.textContent = next.error_message ?? '';
    status.dataset.visible = String(Boolean(next.error_message));
    document.title = next.title ? `${next.title} - ${browserTitle}` : browserTitle;
    title.textContent = document.title;
    title.title = document.title;
  };

  reload.dataset.reloadLabel = reload.getAttribute('title') ?? '';
  reload.dataset.stopLabel = reload.getAttribute('data-stop-label') ?? '';
  openExternal.dataset.availableLabel = openExternal.getAttribute('title') ?? '';

  const perform = async (action: DesktopWebServiceBrowserAction, showFailure = true): Promise<boolean> => {
    const response = normalizeDesktopWebServiceBrowserActionResponse(
      await ipcRenderer.invoke(DESKTOP_WEB_SERVICE_BROWSER_ACTION_CHANNEL, action),
    );
    if (showFailure && !response.ok && response.message) {
      render({ ...state, error_message: response.message });
    }
    return response.ok;
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    editingAddress = false;
    void perform({ action: 'navigate', address: address.value }, false).then((ok) => {
      if (!ok) address.value = state.address;
      address.blur();
    });
  });
  address.addEventListener('focus', () => {
    editingAddress = true;
    address.select();
  });
  address.addEventListener('blur', () => {
    // An unfinished address remains a draft while the user visits another window.
    if (address.value.trim() === '' || address.value === state.address) {
      editingAddress = false;
      address.value = state.address;
    }
  });
  address.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      address.value = state.address;
      address.blur();
    }
  });
  back.addEventListener('click', () => void perform({ action: 'back' }));
  forward.addEventListener('click', () => void perform({ action: 'forward' }));
  reload.addEventListener('click', () => void perform({ action: state.loading ? 'stop' : 'reload' }));
  developerTools.addEventListener('click', () => void perform({ action: 'toggle_devtools' }));
  openExternal.addEventListener('click', () => void perform({ action: 'open_external' }));
  login?.addEventListener('click', event => { if (event.isTrusted) void perform({ action: 'service_login' }); });
  const decide = (dismiss: boolean) => (event: Event) => {
    if (!event.isTrusted || !state.login_consent) return;
    void perform({ action: 'service_login_consent', id: state.login_consent.id, choice: dismiss ? 'dismiss' : credential?.checked ? 'remember_with_credential' : 'remember' });
  };
  elementByID('login-not-now')?.addEventListener('click', decide(true));
  elementByID('login-remember')?.addEventListener('click', decide(false));

  ipcRenderer.on(DESKTOP_WEB_SERVICE_BROWSER_STATE_UPDATED_CHANNEL, (_event, value) => {
    render(normalizeDesktopWebServiceBrowserState(value));
  });
  void ipcRenderer.invoke(DESKTOP_WEB_SERVICE_BROWSER_GET_STATE_CHANNEL).then((value) => {
    render(normalizeDesktopWebServiceBrowserState(value));
  });
}

installAppearanceSubscription();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
