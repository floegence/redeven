import { describe, expect, it, vi } from 'vitest';
import manifest from '../../../../../assets/flower_source_icons.json';
import { bundledFlowerSourceIcon, createFlowerSourceIconResolver, flowerLinkIconAttributes, flowerSourceIconPlaceholder, type FlowerSourceIcon } from './flowerSourceIcons';

const icon = (): FlowerSourceIcon => ({ expires_at: new Date(Date.now() + 90 * 86400000).toISOString(), data_url: 'data:image/png;base64,aW1hZ2U=' });

describe('Flower source icons', () => {
  it('escapes origin text inside generated icon attributes', () => {
    const placeholder = flowerSourceIconPlaceholder(new URL('https://x"y.example/article'));
    expect(placeholder).toContain('data-flower-source-origin="https://x&quot;y.example"');
    expect(placeholder).not.toContain('https://x"y.example');
  });

  it('resolves every registered brand, alias and subdomain to its own bundled artwork', () => {
    const sources = new Set<string>();
    for (const { domains, monochrome } of manifest.assets) {
      const icon = bundledFlowerSourceIcon(domains[0]);
      expect(icon?.src, domains[0]).toBeTruthy();
      expect(icon?.monochrome).toBe(monochrome);
      sources.add(icon!.src);
      for (const domain of domains) {
        expect(bundledFlowerSourceIcon(domain), domain).toBe(icon);
        expect(bundledFlowerSourceIcon(`docs.${domain.toUpperCase()}.`), domain).toBe(icon);
      }
    }
    expect(sources.size).toBe(200);
  });

  it('prefers the most specific brand and rejects domains that only look similar', () => {
    expect(bundledFlowerSourceIcon('console.cloud.google.com')).toBe(bundledFlowerSourceIcon('cloud.google.com'));
    expect(bundledFlowerSourceIcon('cloud.google.com')).not.toBe(bundledFlowerSourceIcon('google.com'));
    expect(bundledFlowerSourceIcon('developer.mozilla.org')).not.toBe(bundledFlowerSourceIcon('mozilla.org'));
    for (const host of ['github.com.evil.example', 'fakegithub.com', 'unknown.example', 'notdocker.com', 'cloud.google.com.example']) expect(bundledFlowerSourceIcon(host)).toBeUndefined();
  });

  it('only decorates complete credential-free web destinations with a bundled mark', () => {
    expect(flowerLinkIconAttributes('HTTPS://Docs.GitHub.com/en')).toContain('data-flower-link-icon="mono"');
    expect(flowerLinkIconAttributes('http://youtu.be/video')).toContain('data-flower-link-icon="color"');
    for (const href of ['https://', 'https:github.com', '//github.com', 'https://user@github.com', 'https://github.com@unknown.example',
      'https://unknown.example/github.com', 'mailto:hello@github.com', './github.com', '#github', 'javascript:alert(1)']) {
      expect(flowerLinkIconAttributes(href)).toBe('');
    }
  });

  it('deduplicates pending loads and reuses the same bytes until expiry', async () => {
    let release!: (value: FlowerSourceIcon) => void;
    const request = vi.fn(() => new Promise<FlowerSourceIcon>(resolve => { release = resolve; }));
    const resolve = createFlowerSourceIconResolver(request);
    const first = resolve('https://example.com');
    expect(resolve('https://example.com')).toBe(first);
    await Promise.resolve();
    release(icon());
    const result = await first;
    expect(await resolve('https://example.com')).toBe(result);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('limits background concurrency and continues after failure', async () => {
    const releases: Array<() => void> = [];
    const request = vi.fn(() => new Promise<FlowerSourceIcon>(resolve => releases.push(() => resolve(icon()))));
    const resolve = createFlowerSourceIconResolver(request);
    const pending = Array.from({ length: 7 }, (_, index) => resolve('https://example' + index + '.com'));
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(4);
    while (releases.length) { releases.shift()!(); await new Promise(r => setTimeout(r, 0)); }
    await Promise.all(pending);
    expect(request).toHaveBeenCalledTimes(7);
    const failing = vi.fn().mockRejectedValue(new Error('offline'));
    const fallback = createFlowerSourceIconResolver(failing);
    expect((await fallback('https://offline.example')).data_url).toBeUndefined();
    await fallback('https://offline.example');
    expect(failing).toHaveBeenCalledTimes(1);
  });

  it('refreshes expired resources without extending a backend expiry', async () => {
    const request = vi.fn().mockResolvedValueOnce({ expires_at: new Date(0).toISOString() }).mockResolvedValueOnce(icon());
    const resolve = createFlowerSourceIconResolver(request);
    await resolve('https://example.com');
    await resolve('https://example.com');
    expect(request).toHaveBeenCalledTimes(2);
  });
});
