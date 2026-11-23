import { Activity, CodeXml, File, Folder, FolderOpen, GitFork, Link2, List, MessageSquare, Monitor, Paperclip, Play, Quote, RotateCw, Settings2, SquarePen, Terminal, Undo2, X } from 'lucide-solid';
import { Dynamic } from 'solid-js/web';
import { Match, Switch } from 'solid-js';
import type { FlowerTurnLauncherContextTone } from '../flowerTurnLauncherCopy';

const glyphTones = {
  threads: '--island-blue', list: '--warning', resume: '--island-mint', compose: '--island-coral',
  agents: '--island-iris', settings: '--muted-foreground', folder: '--warning',
  connections: '--island-mint', monitor: '--island-blue', quote: '--island-iris',
  terminal: '--island-mint', activity: '--island-coral', selection: '--island-iris', attach: '--muted-foreground', file: '--island-blue',
} as const;
type IslandGlyphKind = keyof typeof glyphTones;

const badgeActions = { remove: X, retry: RotateCw, restore: Undo2, reselect: FolderOpen };
export function IslandBadgeActionGlyph(props: { action: keyof typeof badgeActions }) {
  const cross = () => props.action === 'remove';
  return <Dynamic component={badgeActions[props.action]} size={15} viewBox={cross() ? '4.5 4.5 15 15' : '1 1 22 22'} strokeWidth={cross() ? 1.55 : 2.25} aria-hidden="true"/>;
}

export function islandReferenceKind(tone: FlowerTurnLauncherContextTone | 'page_context'): IslandGlyphKind {
  switch (tone) {
    case 'directory': return 'folder';
    case 'selection': case 'terminal': return tone;
    case 'environment': case 'process': return 'activity';
    case 'thread': return 'threads';
    case 'page_context': case 'snapshot': return 'quote';
    default: return 'file';
  }
}

function fileMark(name: string) {
  const extension = name.split('.').pop()?.toLowerCase();
  if (extension === 'md' || extension === 'markdown' || extension === 'mdx') return 'markdown';
  if (/^(?:tsx?|jsx?|json|py|go|rs|sh|ya?ml|xml|css|html)$/.test(extension ?? '')) return 'code';
  if (/^(?:png|jpe?g|svg|gif|webp|avif)$/.test(extension ?? '')) return 'image';
  return 'text';
}

export function IslandGlyph(props: { kind: IslandGlyphKind; name?: string; size?: number }) {
  const paper = () => fileMark(props.name ?? '');
  const wash = 'var(--island-glyph-wash)';
  const cutout = 'var(--island-paper)';
  return <svg viewBox="0 0 24 24" width={props.size ?? 18} height={props.size ?? 18} class="flower-island-glyph" data-island-glyph={props.kind} aria-hidden="true" fill="none" style={{ color: `var(${glyphTones[props.kind]})` }} stroke-linecap="round" stroke-linejoin="round">
    <Switch>
      <Match when={props.kind === 'threads'}><MessageSquare fill="currentColor"/><path d="M7 8h10m-10 4h6" stroke={cutout} stroke-width="2"/></Match>
      <Match when={props.kind === 'resume'}><path d="M7.5 3.5a9.5 9.5 0 1 0 9 0" stroke={wash} stroke-width="3"/><Play x="5" y="4" size={15} fill="currentColor"/></Match>
      <Match when={props.kind === 'compose'}><SquarePen fill={wash} strokeWidth={2.3}/></Match>
      <Match when={props.kind === 'agents'}>
        <GitFork strokeWidth={2.4}/>
        <circle cx="6" cy="6" r="3" fill={wash}/><circle cx="18" cy="6" r="3" fill={wash}/><circle cx="12" cy="18" r="3.4" fill="currentColor"/>
      </Match>
      <Match when={props.kind === 'settings'}>
        <Settings2 strokeWidth={2.6}/>
        <circle cx="7" cy="7" r="2.7" fill={wash}/><circle cx="17" cy="17" r="2.7" fill={wash}/>
      </Match>
      <Match when={props.kind === 'file'}>
        <File fill={wash} strokeWidth={1.6}/>
        <path d="M14 2.2 20 8.1h-4.6A1.4 1.4 0 0 1 14 6.7Z" fill="currentColor"/>
        <Switch fallback={<path d="M8 12h8m-8 3h8m-8 3h5" stroke="currentColor" stroke-width="1.8"/>}>
          <Match when={paper() === 'markdown'}><path d="M6.8 16.5v-4.9l2.5 2.6 2.5-2.6v4.9m3.6-5v5.2m-1.7-1.8 1.7 1.8 1.7-1.8" stroke="currentColor" stroke-width="1.5"/></Match>
          <Match when={paper() === 'code'}><CodeXml x="5" y="8" size={14} strokeWidth={2.5}/></Match>
          <Match when={paper() === 'image'}><circle cx="9" cy="11" r="1.7" fill="currentColor"/><path d="m5 19 4.5-5 2.5 2 3.5-4 4 5v2.4H5Z" fill="currentColor"/></Match>
        </Switch>
      </Match>
      <Match when={props.kind === 'folder'}><Folder fill={wash}/><path d="M2.6 10.2h18.8v7.4a2.4 2.4 0 0 1-2.4 2.4H5a2.4 2.4 0 0 1-2.4-2.4Z" fill="currentColor"/></Match>
      <Match when={props.kind === 'quote'}><Quote fill={wash} strokeWidth={2.3}/></Match>
      <Match when={props.kind === 'terminal'}><Terminal strokeWidth={3.2}/><path d="M12 19h8" stroke={wash} stroke-width="3.2"/></Match>
      <Match when={props.kind === 'connections'}><Link2 strokeWidth={3.4}/><path d="M9 17H7A5 5 0 0 1 7 7h2" stroke={wash} stroke-width="2"/></Match>
      <Match when={props.kind === 'monitor'}><Monitor fill={wash}/><path d="m9 8 7 3-3.2 1.2L11 15Z" fill="currentColor"/></Match>
      <Match when={props.kind === 'selection'}><CodeXml strokeWidth={2.8}/><path d="m14.5 4-5 16" stroke={wash} stroke-width="2.8"/></Match>
      <Match when={props.kind === 'list'}><List strokeWidth={2.5}/><g fill="currentColor"><circle cx="3" cy="6" r="1.6"/><circle cx="3" cy="12" r="1.6"/><circle cx="3" cy="18" r="1.6"/></g></Match>
      <Match when={props.kind === 'activity'}><Activity strokeWidth={2.4}/><circle cx="20.5" cy="12" r="2.3" fill={wash}/></Match>
      <Match when={props.kind === 'attach'}><Paperclip strokeWidth={2.4}/><path d="m16 6-8.4 8.6a2 2 0 0 0 2.8 2.8l5.8-5.9" stroke={wash} stroke-width="1.6"/></Match>
    </Switch>
  </svg>;
}
