import '../index.css';
import './flower-feature.css';

import { page } from 'vitest/browser';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  adapter,
  renderSurfaceWithAdapter,
  renderSurfaceWithAdapterProps,
  settingsSnapshot,
  waitFor,
} from './FlowerSurface.navigation.testHarness';

afterEach(() => {
  document.documentElement.classList.remove('dark');
});

describe('Redi setup browser presentation', () => {
  it('makes platform models ready without local setup or a provider key', async () => {
    const runtime = renderSurfaceWithAdapter({ ...adapter(), listThreads: async () => [],
      loadSettings: async () => ({ defaults: { permission_type: 'approval_required' }, model_profile: null, provider_secrets: [],
        platform_model_source: { current_model_id: 'platform/available', models: [{ id: 'platform/available', label: 'Redeven AI / Available' }] },
      }),
    });
    await waitFor(() => runtime.textContent?.includes('Redeven AI / Available') === true);
    expect(runtime.querySelector('.flower-setup-welcome')).toBeNull();
    expect(runtime.querySelector('.flower-empty-hero [data-redi-scene="hello"]')).toBeTruthy();
    expect(runtime.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(false);
  });
  it('keeps both setup destinations readable inside the expanded companion', async () => {
    await page.viewport(1440, 900);
    const runtime = renderSurfaceWithAdapterProps({
      ...adapter(false),
      loadSettings: async () => ({
        defaults: { permission_type: 'approval_required' },
        model_profile: null,
        provider_secrets: [],
      }),
      modelSourceRecovery: {
        describe: () => '',
        localSettings: { label: 'Configure in Desktop Redi settings', run: async () => undefined },
        remoteSettings: { label: 'Configure in this remote environment’s Redi settings', run: async () => undefined },
        runtimeSettings: { label: 'Runtime settings', run: async () => undefined },
        connectionCenter: { label: 'Connection center', run: async () => undefined },
      },
    }, { presentation: 'companion', companionOpen: true, engaged: true, transcriptVisible: true });
    Object.assign(runtime.style, { width: '544px', height: '544px' });
    await waitFor(() => Boolean(runtime.querySelector('.flower-setup-welcome [data-model-source-action]')));
    const status = runtime.querySelector<HTMLElement>('.flower-setup-welcome')!;
    const message = status.querySelector<HTMLElement>('.flower-setup-description')!;
    expect(message.getBoundingClientRect().width).toBeGreaterThan(200);
    for (const action of status.querySelectorAll<HTMLElement>('[data-model-source-action]')) {
      expect(action.getBoundingClientRect().right).toBeLessThanOrEqual(status.getBoundingClientRect().right + 1);
    }
  });

  it.each(['light', 'dark'])('uses the same quiet Floe action for local setup routes in %s theme', async (theme) => {
    await page.viewport(1440, 900);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const surfaceAdapter = { ...adapter(), modelSourceRecovery: undefined, listThreads: async () => [],
      loadSettings: async () => ({ ...settingsSnapshot(), model_profile: null }),
    };
    const reference = renderSurfaceWithAdapter({ ...surfaceAdapter,
      modelSourceRecovery: {
        describe: () => '',
        localSettings: { label: 'Configure in Desktop Redi settings', run: async () => undefined },
        runtimeSettings: { label: 'Runtime settings', run: async () => undefined },
        connectionCenter: { label: 'Connection center', run: async () => undefined },
      },
    });
    reference.hidden = true;
    await waitFor(() => Boolean(reference.querySelector('[data-model-source-action="local_settings"]')));
    const originalCard = reference.querySelector<HTMLElement>('[data-model-source-action="local_settings"]')!;
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);
    await waitFor(() => Boolean(runtime.querySelector('.flower-setup-welcome')));
    const action = runtime.querySelector<HTMLButtonElement>('.flower-setup-action')!;
    const actionStyle = getComputedStyle(action);
    const originalStyle = getComputedStyle(originalCard);
    for (const property of ['backgroundColor', 'borderTopColor', 'color', 'borderRadius', 'padding', 'fontWeight'] as const) {
      expect(actionStyle[property], property).toBe(originalStyle[property]);
    }
    expect(getComputedStyle(action.querySelector('.flower-setup-action-arrow')!).color)
      .toBe(getComputedStyle(originalCard.querySelector('.flower-setup-action-arrow')!).color);
    expect(actionStyle.cursor).toBe('pointer');
    action.click();
    await waitFor(() => Boolean(document.querySelector('.flower-settings-providers-section')));
    const add = [...document.querySelectorAll<HTMLButtonElement>('.flower-settings-providers-section button')]
      .find(button => button.textContent?.includes('Add provider'))!;
    add.click();
    await waitFor(() => Boolean(document.querySelector('.flower-provider-dialog')));
    expect(document.querySelector('.flower-provider-dialog')?.textContent).toContain('Provider type');
  });

  it('returns to the existing composer draft when saved settings complete setup', async () => {
    let snapshot = { ...settingsSnapshot(), model_profile: null } as ReturnType<typeof settingsSnapshot>;
    const [revision, setRevision] = createSignal(0);
    const runtime = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [], loadSettings: async () => snapshot }, { settingsRevision: revision });
    await waitFor(() => Boolean(runtime.querySelector('.flower-setup-welcome')));
    const editor = runtime.querySelector<HTMLTextAreaElement>('textarea')!;
    editor.value = 'Keep my workspace review draft';
    editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
    snapshot = settingsSnapshot();
    setRevision(1);
    await waitFor(() => !runtime.querySelector('.flower-setup-welcome'));
    expect(runtime.querySelector('textarea')).toBe(editor);
    expect(editor.value).toBe('Keep my workspace review draft');
    expect(getComputedStyle(runtime.querySelector('.flower-chat-bottom-dock')!).display).not.toBe('none');
    expect(runtime.querySelector('.flower-empty-suggestions')).toBeTruthy();
  });

  it('keeps model selection available without displaying search capabilities', async () => {
    await page.viewport(1000, 760);
    const snapshot = settingsSnapshot();
    let modelID = 'search/vision';
    const loadSettings = async (): Promise<ReturnType<typeof settingsSnapshot>> => ({ ...snapshot, model_profile: {
        schema_version: 1, current_model_id: modelID, providers: [
          { id: 'search', type: 'openai', models: [{ model_name: 'vision', wire_model_name: 'gpt-5.5', web_search: { status: 'available', reason: 'catalog_supported' } }] },
          { id: 'deepseek', type: 'deepseek', models: [{ model_name: 'deepseek-v4-flash-vision-exp', web_search: { status: 'available', reason: 'catalog_supported' } }] },
          { id: 'brave', type: 'openai_compatible', web_search: { enabled: true, source: 'brave' }, models: [{ model_name: 'custom', web_search: { status: 'unavailable', reason: 'needs_credentials' } }] },
        ],
      }, provider_secrets: [
        { provider_id: 'search', provider_api_key_configured: true, web_search_api_key_configured: false },
        { provider_id: 'deepseek', provider_api_key_configured: true, web_search_api_key_configured: false },
        { provider_id: 'brave', provider_api_key_configured: true, web_search_api_key_configured: false },
      ] });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(), listThreads: async () => [], loadSettings,
      persistDefaultModel: async (next) => { modelID = next; return loadSettings(); },
    });
    const trigger = () => runtime.querySelector<HTMLButtonElement>('button.flower-model-reasoning-model-trigger:not(:disabled)');
    await waitFor(() => Boolean(trigger()));
    trigger()!.click();
    await waitFor(() => document.querySelectorAll('.flower-model-menu-item').length === 3);
    expect(document.querySelector('.flower-model-menu [data-web-search]')).toBeNull();
    const option = [...document.querySelectorAll<HTMLButtonElement>('.flower-model-menu-item')]
      .find(item => item.querySelector('.flower-model-menu-name')?.textContent === 'custom')!;
    expect(option.disabled).toBe(false);
    option.click();
    await waitFor(() => trigger()?.textContent?.includes('custom') === true);
  });

  it('keeps the ordinary empty state with unavailable-model guidance confined to the composer footer', async () => {
    await page.viewport(1440, 900);
    document.documentElement.classList.add('dark');

    const runtime = renderSurfaceWithAdapter(adapter(false));
    await waitFor(() => Boolean(runtime.querySelector('.flower-empty-state') && runtime.querySelector('.flower-setup-inline')));

    const emptyState = runtime.querySelector('.flower-empty-state') as HTMLElement;
    const setupInline = runtime.querySelector('.flower-setup-inline') as HTMLElement;
    const icon = emptyState.querySelector<SVGElement>('.flower-empty-hero-badge .redeven-redi-icon')!;
    const iconStyle = getComputedStyle(icon);

    expect(runtime.querySelector('.flower-setup-guide')).toBeNull();
    expect(setupInline.textContent).toContain('This model provider has no credentials configured. Add credentials in settings.');
    expect(emptyState.querySelector('.redeven-redi-soft-aura-glow')).toBeNull();
    expect(iconStyle.filter).toBe('none');
    expect(iconStyle.animationName).toBe('none');
  });

  it('shows both provider setup destinations clearly at narrow widths', async () => {
    await page.viewport(360, 760);
    const openDesktopSettings = vi.fn(async () => undefined);
    const openRemoteSettings = vi.fn(async () => undefined);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(false),
      loadSettings: async () => ({
        defaults: { permission_type: 'approval_required' as const },
        model_profile: null,
        provider_secrets: [],
        model_source: {
          kind: 'desktop_model_source' as const,
          state: 'empty' as const,
          label: 'Desktop' as const,
        },
      }),
      listThreads: async () => [],
      modelSourceRecovery: {
        describe: () => 'Desktop is connected, but no usable model is available yet.',
        localSettings: { label: 'Configure in Desktop Redi settings', run: openDesktopSettings },
        remoteSettings: { label: 'Configure in this remote environment’s Redi settings', run: openRemoteSettings },
        runtimeSettings: { label: 'Runtime settings', run: async () => undefined },
        connectionCenter: { label: 'Connection center', run: async () => undefined },
      },
    });
    await waitFor(() => Boolean(runtime.querySelector('.flower-setup-welcome')));

    const status = runtime.querySelector('.flower-setup-welcome') as HTMLElement;
    const message = status.querySelector('.flower-setup-description') as HTMLElement;
    const actions = status.querySelector('.flower-setup-actions') as HTMLElement;
    const messageStyle = getComputedStyle(message);

    expect(messageStyle.overflow).toBe('visible');
    expect(messageStyle.whiteSpace).toBe('normal');
    expect(actions.scrollWidth).toBeLessThanOrEqual(actions.clientWidth);
    expect(getComputedStyle(runtime.querySelector('.flower-chat-bottom-dock')!).display).toBe('none');
    const setupActions = [...status.querySelectorAll<HTMLElement>('[data-model-source-action]')];
    expect(setupActions.map((item) => item.getAttribute('data-model-source-action'))).toEqual(['local_settings', 'remote_settings']);
    for (const action of setupActions) {
      expect(action.scrollWidth).toBeLessThanOrEqual(action.clientWidth);
      expect(action.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
    setupActions[0]?.click();
    setupActions[1]?.click();
    await waitFor(() => openDesktopSettings.mock.calls.length === 1 && openRemoteSettings.mock.calls.length === 1);
    expect(runtime.querySelector('.flower-setup-guide')).toBeNull();
  });
});
