import { Terminal } from '@floegence/floe-webapp-core/icons';
import { Fish } from 'lucide-solid';
import { Match, Switch } from 'solid-js';
import bash from './shell-icons/bash.svg';
import nu from './shell-icons/nu.svg';
import pwsh from './shell-icons/pwsh.svg';
import zsh from './shell-icons/zsh.svg';
import './terminal-glyphs.css';

const masks = new Map(Object.entries({ bash, nu, zsh }));

export function TerminalShellGlyph(props: { name?: string }) {
  const name = () => props.name ?? '';
  return (
    <span aria-hidden="true" data-terminal-shell-glyph={name()} class="inline-grid size-4 shrink-0 place-items-center">
      <Switch fallback={<span class="terminal-shell-initials" data-initials={Array.from(name()).slice(0, 2).join('').toUpperCase()} />}>
        <Match when={!name()}><Terminal class="size-3.5" /></Match>
        <Match when={masks.get(name())}>{url => <span class="terminal-shell-mask size-3.5" style={{ 'mask-image': `url("${url()}")` }} />}</Match>
        <Match when={name() === 'pwsh'}><img class="size-3.5 object-contain" alt="" src={pwsh} draggable={false} /></Match>
        <Match when={name() === 'fish'}><Fish class="size-3.5" /></Match>
      </Switch>
    </span>
  );
}
