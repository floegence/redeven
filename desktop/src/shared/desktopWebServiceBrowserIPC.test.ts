import { describe, expect, it } from 'vitest';

import {
  normalizeDesktopWebServiceBrowserAction,
  normalizeDesktopWebServiceBrowserActionResponse,
  normalizeDesktopWebServiceBrowserState,
} from './desktopWebServiceBrowserIPC';

describe('desktopWebServiceBrowserIPC', () => {
  it('accepts only an explicit decision for a specific offer and never projects credential values', () => {
    const id = '91b1c777-c83a-4bf0-8fcc-420565d12018';
    const action = { action: 'service_login_consent', id, choice: 'remember' };
    expect(normalizeDesktopWebServiceBrowserAction(action)).toEqual(action);
    expect(normalizeDesktopWebServiceBrowserAction({ ...action, id: '' })).toBeNull();
    expect(normalizeDesktopWebServiceBrowserAction({ ...action, choice: 'yes' })).toBeNull();
    const state = { login_consent: { id, can_save: false, password: 'fixture' } };
    expect(normalizeDesktopWebServiceBrowserState(state).login_consent).toBeUndefined();
    expect(normalizeDesktopWebServiceBrowserState({ ...state, login_available: true }).login_consent).toEqual({ id, can_save: false });
  });
  it('normalizes navigation and toolbar actions', () => {
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'navigate', address: '  /docs?q=1  ' })).toEqual({
      action: 'navigate',
      address: '/docs?q=1',
    });
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'back' })).toEqual({ action: 'back' });
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'forward' })).toEqual({ action: 'forward' });
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'reload' })).toEqual({ action: 'reload' });
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'stop' })).toEqual({ action: 'stop' });
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'toggle_devtools' })).toEqual({
      action: 'toggle_devtools',
    });
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'open_external' })).toEqual({
      action: 'open_external',
    });
  });

  it('rejects malformed or oversized actions', () => {
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'navigate', address: '' })).toBeNull();
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'navigate', address: 'x'.repeat(8_193) })).toBeNull();
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'open-external' })).toBeNull();
  });

  it('does not expose Ask Flower as a browser toolbar action', () => {
    expect(normalizeDesktopWebServiceBrowserAction({ action: 'ask_flower' })).toBeNull();
  });

  it('normalizes renderer-facing state and closed failures', () => {
    expect(normalizeDesktopWebServiceBrowserState({
      address: ' https://example.test/app ',
      title: ' App ',
      loading: true,
      can_go_back: true,
      can_go_forward: false,
      devtools_open: true,
      error_message: ' ',
    })).toEqual({
      address: 'https://example.test/app',
      title: 'App',
      loading: true,
      can_go_back: true,
      can_go_forward: false,
      devtools_open: true,
      open_external_available: true,
    });
    expect(normalizeDesktopWebServiceBrowserActionResponse(null)).toEqual({
      ok: false,
      message: 'Desktop could not complete the browser action.',
    });
  });
});
