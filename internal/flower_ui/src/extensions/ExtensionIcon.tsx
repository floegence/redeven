import { createMemo, createSignal, Show } from 'solid-js';
import { Globe, Terminal } from '@floegence/floe-webapp-core/icons';
import { useTheme } from '@floegence/floe-webapp-core';
import type { ExtensionIconSource } from './types';

// Product identity stays stable through search, sorting, theme changes, and reloads.
export function extensionMonogram(name: string): string {
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').match(/[\p{L}\p{N}]+/gu) ?? [];
  const letters = words.length > 1
    ? words.slice(0, 2).map(word => Array.from(word)[0])
    : Array.from(words[0] ?? '').slice(0, 2);
  return letters.join('').toLocaleUpperCase('en-US').slice(0, 4) || '·';
}

type Glyph = 'apps' | 'automation' | 'environment' | 'tessiven' | 'cli' | 'http' | 'stdio';

function CatalogGlyph(props: { glyph: Glyph }) {
  switch (props.glyph) {
    case 'apps': return <svg viewBox="0 0 24 24" fill="currentColor">
      <rect x="2" y="3" width="9" height="9" rx="2.5" /><rect x="13" y="3" width="9" height="9" rx="2.5" opacity=".7" />
      <rect x="2" y="14" width="9" height="7" rx="2.5" opacity=".7" /><path d="M17.5 14v7M14 17.5h7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
    </svg>;
    case 'automation': return <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M5 7v9q0 3 3 3h9M6 5h10q3 0 3 3v9" fill="none" stroke="currentColor" stroke-width="2" opacity=".65" />
      <rect x="1" y="1" width="8" height="8" rx="2.5" /><circle cx="19" cy="19" r="4" /><path d="M14.4 6 8 13h3l-1 5 6-7h-3z" />
    </svg>;
    case 'environment': return <svg viewBox="0 0 24 24" fill="currentColor">
      <path fill-rule="evenodd" d="M4 3h16a3 3 0 0 1 3 3v3a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V6a3 3 0 0 1 3-3Zm1.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z" />
      <path fill-rule="evenodd" opacity=".75" d="M3 13h18a2 2 0 0 1 2 2v3a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3v-3a2 2 0 0 1 2-2Zm2.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z" />
    </svg>;
    case 'tessiven': return <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="m12 1 11 6-11 6L1 7z" /><path d="m1 12 3-1.6 8 4.4 8-4.4 3 1.6-11 6z" opacity=".78" />
      <path d="m1 17 3-1.6 8 4.4 8-4.4 3 1.6-11 6z" opacity=".55" />
    </svg>;
    case 'http': return <Globe />;
    case 'cli': case 'stdio': return <Terminal />;
  }
}

export function ExtensionIcon(props: { glyph?: Glyph; identity: string; name: string; icons?: readonly ExtensionIconSource[] }) {
  const theme = useTheme();
  const [failed, setFailed] = createSignal<ReadonlySet<string>>(new Set());
  const accent = createMemo(() => {
    let hash = 2166136261;
    for (const character of props.identity) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
    return ['var(--primary)', 'var(--info)', 'var(--success)', 'var(--warning)'][(hash >>> 0) % 4];
  });
  const source = createMemo(() => {
    const candidates = (props.icons ?? []).filter(icon =>
      (!icon.theme || icon.theme === theme.resolvedTheme()) && !failed().has(icon.src)
      && icon.src.length <= 88_000 && /^data:image\/(?:png|jpeg|gif|svg\+xml);base64,[A-Za-z0-9+/]+=*$/.test(icon.src));
    return (candidates.find(icon => icon.theme === theme.resolvedTheme()) ?? candidates[0])?.src;
  });
  return <span class="flower-extension-icon" aria-hidden="true" style={{ '--extension-icon-accent': accent() }} data-supplied={!!source()} data-glyph={source() ? undefined : props.glyph}>
    <Show when={source()} keyed fallback={<Show when={props.glyph} keyed fallback={<span>{extensionMonogram(props.name)}</span>}>{glyph => <CatalogGlyph glyph={glyph} />}</Show>}>
      {src => <img src={src} alt="" width="32" height="32" decoding="async" draggable={false}
        onError={() => setFailed(previous => new Set([...previous, src]))} />}
    </Show>
  </span>;
}
