// @vitest-environment jsdom

import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppIcon } from './AppPresentationPrimitives';
import type { AppInventoryItem } from './appTypes';

const iconLoaderMocks = vi.hoisted(() => ({
  acquireCachedAppIcon: vi.fn(),
  loadAppIcon: vi.fn(),
}));

vi.mock('./appIconLoader', () => iconLoaderMocks);

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
});

describe('AppIcon', () => {
  it('renders a preloaded installed icon on the first frame without a fallback', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const item: AppInventoryItem = {
      inventoryKey: 'instance:metrics',
      appID: 'com.example.metrics',
      appInstanceID: 'metrics',
      displayName: 'Metrics',
      description: 'Metrics',
      iconURL: '/_redevplugin/api/plugins/metrics/icon/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      iconFallback: 'generic',
      category: 'infrastructure',
      searchKeywords: [],
      publisher: 'Redeven',
      lifecycleState: 'enabled',
      sourceKind: 'official',
      pinned: false,
    };

    iconLoaderMocks.acquireCachedAppIcon.mockReturnValue({ url: 'blob:redeven-installed-icon', release: vi.fn() });
    dispose = render(() => <AppIcon item={item} />, root);

    expect(root.querySelector('img')?.getAttribute('src')).toBe('blob:redeven-installed-icon');
    expect(root.querySelector('svg')).toBeNull();
    expect(root.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('keeps a real icon placeholder while a network request is in flight', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const item: AppInventoryItem = {
      inventoryKey: 'instance:metrics',
      appID: 'com.example.metrics',
      appInstanceID: 'metrics',
      displayName: 'Metrics',
      description: 'Metrics',
      iconURL: '/_redeven_proxy/api/app-market/apps/com.example.metrics/icon?sha256=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      iconFallback: 'generic',
      category: 'infrastructure',
      searchKeywords: [],
      publisher: 'Redeven',
      lifecycleState: 'enabled',
      sourceKind: 'official',
      pinned: false,
    };
    iconLoaderMocks.acquireCachedAppIcon.mockReturnValue(undefined);
    iconLoaderMocks.loadAppIcon.mockReturnValue(new Promise<string>(() => {}));

    dispose = render(() => <AppIcon item={item} />, root);

    expect(root.querySelector('svg')).toBeNull();
    expect(root.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('shows the fallback only after icon loading fails', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const item: AppInventoryItem = {
      inventoryKey: 'instance:metrics',
      appID: 'com.example.metrics',
      appInstanceID: 'metrics',
      displayName: 'Metrics',
      description: 'Metrics',
      iconURL: '/_redeven_proxy/api/app-market/apps/com.example.metrics/icon?sha256=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      iconFallback: 'generic',
      category: 'infrastructure',
      searchKeywords: [],
      publisher: 'Redeven',
      lifecycleState: 'enabled',
      sourceKind: 'official',
      pinned: false,
    };
    iconLoaderMocks.acquireCachedAppIcon.mockReturnValue(undefined);
    iconLoaderMocks.loadAppIcon.mockRejectedValue(new Error('not found'));

    dispose = render(() => <AppIcon item={item} />, root);
    await Promise.resolve();
    await Promise.resolve();

    expect(root.querySelector('svg')).not.toBeNull();
    expect(root.querySelector('[aria-busy="true"]')).toBeNull();
  });
});
