import { Activity, CodeXml, File, Folder, FolderOpen, GitFork, Link2, List, MessageCircle, Monitor, Paperclip, Plus, Quote, RotateCw, Settings2, Terminal, Undo2, X } from 'lucide-solid';
import { Dynamic } from 'solid-js/web';
import { Match, Switch } from 'solid-js';
import type { FlowerTurnLauncherContextTone } from '../flowerTurnLauncherCopy';

type IslandGlyphKind = 'threads' | 'list' | 'compose' | 'agents' | 'settings' | 'folder' | 'connections' | 'monitor' | 'quote' | 'terminal' | 'activity' | 'selection' | 'attach' | 'file';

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
  return <svg viewBox="0 0 24 24" width={props.size ?? 18} height={props.size ?? 18} class="flower-island-glyph" data-island-glyph={props.kind} aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <Switch>
      <Match when={props.kind === 'threads' || props.kind === 'compose'}>
        <g transform="translate(24 2) scale(-.77 .77)"><MessageCircle fill="#468eaf" color="#468eaf" /></g>
        <g transform="translate(.4 5) scale(.76)"><MessageCircle fill="#92e6c6" color="#121416" strokeWidth={2.5} />
          <Switch fallback={<path d="M7.8 11h8.4m-8.4 4h4.7" stroke="#256951" stroke-width="2.1"/>}>
            <Match when={props.kind === 'compose'}><Plus color="#205f4e" strokeWidth={2.8} x="4" y="4" size={16}/></Match>
          </Switch>
        </g>
      </Match>
      <Match when={props.kind === 'agents'}>
        <GitFork color="#a798c4" strokeWidth={2.1}/>
        <circle cx="6" cy="6" r="3.6" fill="#dabafa"/><circle cx="18" cy="6" r="3.6" fill="#8bcafa"/><circle cx="12" cy="18" r="3.9" fill="#9ee3d0"/>
      </Match>
      <Match when={props.kind === 'settings'}>
        <Settings2 color="#809098" strokeWidth={3}/>
        <circle cx="7" cy="7" r="3.8" fill="#eac69a"/><circle cx="17" cy="17" r="3.8" fill="#bdd3e2"/>
      </Match>
      <Match when={props.kind === 'file'}>
        <File fill={paper() === 'code' ? '#ccb8ed' : paper() === 'image' ? '#a4dfc5' : '#9ecbf7'} color="#e1edff" strokeWidth={1}/>
        <path d="M14 2.2 20 8.1h-4.6A1.4 1.4 0 0 1 14 6.7Z" fill="#eaf3ff"/>
        <Switch fallback={<path d="M8 12h8m-8 3h8m-8 3h5" stroke="#375978" stroke-width="1.8"/>}>
          <Match when={paper() === 'markdown'}><path d="M6.8 16.5v-4.9l2.5 2.6 2.5-2.6v4.9m3.6-5v5.2m-1.7-1.8 1.7 1.8 1.7-1.8" stroke="#20476c" stroke-width="1.5"/></Match>
          <Match when={paper() === 'code'}><CodeXml x="5" y="8" size={14} color="#4e356e" strokeWidth={2.5}/></Match>
          <Match when={paper() === 'image'}><circle cx="9" cy="11" r="1.7" fill="#fff3ba"/><path d="m5 19 4.5-5 2.5 2 3.5-4 4 5v2.4H5Z" fill="#458775"/></Match>
        </Switch>
      </Match>
      <Match when={props.kind === 'folder'}><Folder fill="#c48750" color="#c48750"/><path d="M2.6 10.2h18.8v7.4a2.4 2.4 0 0 1-2.4 2.4H5a2.4 2.4 0 0 1-2.4-2.4Z" fill="#f1c689"/></Match>
      <Match when={props.kind === 'quote'}><Quote fill="#97dfc2" color="none"/><path d="M14 4.3c0-.7.6-1.3 1.3-1.3h4.4c.7 0 1.3.6 1.3 1.3v6.2h-7Z" fill="#62acc3"/></Match>
      <Match when={props.kind === 'terminal'}><Terminal color="#96e6c4" strokeWidth={3.2}/><path d="M12 19h8" stroke="#89baf4" stroke-width="3.2"/></Match>
      <Match when={props.kind === 'connections'}><Link2 color="#86b9eb" strokeWidth={3.4}/><path d="M9 17H7A5 5 0 0 1 7 7h2" stroke="#97dfc2" stroke-width="3.4"/></Match>
      <Match when={props.kind === 'monitor'}><Monitor fill="#94c4ea" color="#b7c3cc"/><path d="m9 8 7 3-3.2 1.2L11 15Z" fill="#304e78"/></Match>
      <Match when={props.kind === 'selection'}><CodeXml color="#a9b2f1" strokeWidth={2.8}/><path d="m14.5 4-5 16" stroke="#8ce0c5" stroke-width="2.8"/></Match>
      <Match when={props.kind === 'list'}><List color="#b8c8df" strokeWidth={2.5}/><g fill="#86d8bb"><circle cx="3" cy="6" r="1.6"/><circle cx="3" cy="12" r="1.6"/><circle cx="3" cy="18" r="1.6"/></g></Match>
      <Match when={props.kind === 'activity'}><Activity color="#88ddc0" strokeWidth={2.4}/><circle cx="20.5" cy="12" r="2.3" fill="#a4c6ff"/></Match>
      <Match when={props.kind === 'attach'}><Paperclip color="#a2b3ca" strokeWidth={2.4}/><path d="m16 6-8.4 8.6a2 2 0 0 0 2.8 2.8l5.8-5.9" stroke="#a0ddce" stroke-width="2.4"/></Match>
    </Switch>
  </svg>;
}
