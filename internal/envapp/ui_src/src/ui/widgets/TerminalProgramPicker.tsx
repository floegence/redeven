import { Check, ChevronDown, ExternalLink } from '@floegence/floe-webapp-core/icons';
import { Popover } from '@floegence/floe-webapp-core/ui';
import { For, Show, createMemo, createSignal } from 'solid-js';
import { useI18n } from '../i18n';
import { terminalGroupLaunchers } from '../protocol/redeven_v1/terminalGroupLaunchers';
import { TerminalAgentGlyph } from './TerminalAgentGlyph';
import { TerminalShellGlyph } from './TerminalShellGlyph';

export type TerminalProgramChoice = Readonly<{
  value: string; label: string; disabled: boolean; description?: string; guide?: string; path?: string;
}>;

const agents = terminalGroupLaunchers.filter(value => value !== '');

function ProgramIcon(props: {value: string; defaultShell?: string}) {
  const agent = () => agents.find(value => value === props.value);
  return <Show when={agent()} fallback={<TerminalShellGlyph name={props.value.startsWith('shell:') ? props.value.slice(6) : props.defaultShell} />}>
    {identity => <TerminalAgentGlyph identity={identity()} class="size-4" />}
  </Show>;
}

export function TerminalProgramPicker(props: {
  id: string; label: string; value: string; defaultShell?: string; options: readonly TerminalProgramChoice[]; onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  const [open, setOpen] = createSignal(false);
  const [width, setWidth] = createSignal<number>();
  const [active, setActive] = createSignal('');
  let trigger: HTMLButtonElement | undefined;
  let panel: HTMLDivElement | undefined;
  const choices = createMemo(() => new Map(props.options.map(option => [option.value, option])));
  const keys = createMemo(() => [...choices().keys()]);
  const enabled = () => props.options.filter(option => !option.disabled);
  const focusOption = (value: string) => {
    setActive(value);
    panel?.querySelectorAll<HTMLButtonElement>('[role="option"]')[keys().indexOf(value)]?.focus();
  };
  const changeOpen = (next: boolean) => {
    if (next) setWidth(trigger?.getBoundingClientRect().width);
    setOpen(next);
    if (next) queueMicrotask(() => { if (open()) focusOption(choices().get(props.value)?.disabled ? '' : props.value); });
  };
  const close = () => { setOpen(false); trigger?.focus({preventScroll:true}); };
  const select = (value: string) => {
    if (!choices().has(value) || choices().get(value)?.disabled) return;
    props.onChange(value);
    close();
  };
  const keydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open()) { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === 'Tab' && open() && panel?.contains(event.target as Node)) {
      const stops = panel.querySelectorAll('button[tabindex="0"]:enabled, a[href]');
      if (event.target === stops[event.shiftKey ? 0 : stops.length - 1]) close();
      return;
    }
    if (event.target instanceof Element && event.target.closest('a')) return;
    if (!open()) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); changeOpen(true); }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(active()); return; }
    const options = enabled();
    const index = options.findIndex(option => option.value === active());
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : event.key === 'ArrowDown' ? Math.min(index + 1, options.length - 1) : event.key === 'ArrowUp' ? Math.max(0, index - 1) : -1;
    if (next >= 0) { event.preventDefault(); focusOption(options[next]!.value); }
  };
  return <div class="mt-1 [&>div]:flex [&_[data-floe-popover-trigger]]:w-full">
    <Popover open={open()} onOpenChange={changeOpen} width={width()} ariaLabel={props.label} class="z-[4001] p-1" trigger={binding => (
      <button {...binding} ref={trigger} type="button" role="combobox" id={props.id} aria-label={props.label} onKeyDown={keydown}
        class="floe-field flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-start text-[length:var(--floe-type-control)]">
        <ProgramIcon value={props.value} defaultShell={props.defaultShell} /><span class="min-w-0 flex-1 truncate">{choices().get(props.value)?.label}</span><ChevronDown class="size-3.5 shrink-0" />
      </button>)}>
      <Show when={open()}>
        <div ref={panel} class="grid max-h-[min(18rem,50dvh)] grid-cols-[minmax(0,1fr)_auto] overflow-y-auto overscroll-contain" onKeyDown={keydown}>
          <div role="listbox" aria-label={props.label} class="contents">
            <For each={keys()}>{(value, index) => {
              const option = () => choices().get(value)!;
              return <button type="button" role="option" aria-label={option().label} aria-description={option().description}
                aria-selected={value === props.value} disabled={option().disabled} aria-disabled={option().disabled || undefined} tabindex={active() === value ? 0 : -1}
                style={{'grid-row':index() + 1, 'grid-column': option().guide ? '1' : '1 / -1'}} onFocus={() => setActive(value)} onClick={() => select(value)}
                class="flex min-h-9 min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-start text-[length:var(--floe-type-control)] enabled:hover:bg-accent enabled:focus-visible:bg-accent disabled:cursor-not-allowed disabled:text-muted-foreground pointer-coarse:min-h-11">
                <span class="size-3.5 shrink-0"><Show when={value === props.value}><Check class="size-full" /></Show></span><ProgramIcon value={value} defaultShell={props.defaultShell} />
                <span data-program-label class="min-w-0 flex-1 break-words" title={option().path}>{option().label}</span>
                <Show when={option().description}>{description => <span aria-hidden="true" class="text-end text-xs text-muted-foreground">{description()}</span>}</Show>
              </button>;
            }}</For>
          </div>
          <For each={keys()}>{(value, index) => <Show when={choices().get(value)?.guide}>{guide =>
            <a href={guide()} target="_blank" rel="noopener noreferrer" style={{'grid-row':index() + 1, 'grid-column':2}}
              aria-label={i18n.t('terminal.agentInstallGuide', {agent: choices().get(value)!.label})}
              class="inline-flex items-center justify-center gap-1 rounded-md px-2 text-xs font-medium text-primary underline-offset-2 hover:bg-accent hover:underline focus-visible:bg-accent">
              {i18n.t('terminal.programInstall')}<ExternalLink aria-hidden="true" class="size-3 shrink-0" />
            </a>}
          </Show>}</For>
        </div>
      </Show>
    </Popover>
  </div>;
}
