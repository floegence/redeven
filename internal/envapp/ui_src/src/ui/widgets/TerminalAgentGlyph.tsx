import type { TerminalAgentCliIdentity } from '@floegence/floeterm-terminal-web/sessions';
import { Show } from 'solid-js';
import { TERMINAL_AGENT_CLI_PRESENTATIONS } from './terminalAgentSessionPresentation';

export function TerminalAgentGlyph(props: { identity: TerminalAgentCliIdentity; class?: string }) {
  const mark = () => TERMINAL_AGENT_CLI_PRESENTATIONS[props.identity];
  return (
    <span aria-hidden="true" data-terminal-agent-glyph={props.identity}
      class={`inline-flex shrink-0 ${props.class ?? ''}`}
      style={props.class ? undefined : { width: `${mark().opticalSizePx}px`, height: `${mark().opticalSizePx}px` }}>
      <Show when={mark().render === 'mask'} fallback={
        <Show when={mark().lightIconPath && mark().darkIconPath} fallback={
          <img class="size-full object-contain" src={mark().iconPath} alt="" draggable={false} />
        }>
          <img class="size-full object-contain dark:hidden" src={mark().lightIconPath} alt="" draggable={false} />
          <img class="hidden size-full object-contain dark:block" src={mark().darkIconPath} alt="" draggable={false} />
        </Show>
      }>
        <span class="size-full bg-current" style={{ mask: `url(${mark().iconPath}) center / contain no-repeat` }} />
      </Show>
    </span>
  );
}
