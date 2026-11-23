import { For, Show, createEffect, createMemo, createSignal, onMount } from 'solid-js';
import { Button, Popover } from '@floegence/floe-webapp-core/ui';
import { Grid, Plus } from '@floegence/floe-webapp-core/icons';
import { measureSplitWorkspace, presetSplitWorkspace, type SplitWorkspaceArrangement, type SplitWorkspaceLayout } from '@floegence/floe-webapp-core/layout';
import { useI18n } from '../i18n';
import { TerminalLayoutPreview } from './TerminalLayoutPreview';
import './terminal-workspace.css';

function geometry(layout: SplitWorkspaceLayout) {
  return JSON.stringify([...measureSplitWorkspace(layout).panes.values()]
    .map(rect => [rect.x, rect.y, rect.width, rect.height].map(value => Math.round(value * 1000))).sort((a, b) => a[1] - b[1] || a[0] - b[0]));
}

const presetLabels = {
  single: 'terminalWorkspace.single', columns: 'terminalWorkspace.columns', rows: 'terminalWorkspace.rows',
  'three-columns': 'terminalWorkspace.threeColumns', 'main-left': 'terminalWorkspace.mainLeft', grid: 'terminalWorkspace.grid',
} as const;
const viewPresets = (Object.keys(presetLabels) as (keyof typeof presetLabels)[]).map(id => {
  let split = 0;
  return { id, layout: presetSplitWorkspace(id, ['first', 'second', 'third', 'fourth'], () => `split-${++split}`)!, labelKey: presetLabels[id] };
});

export function TerminalNewViewPicker(props: { disabled: boolean; onSelect: (template: SplitWorkspaceLayout) => void }) {
  const i18n = useI18n();
  return <LayoutPicker create layout={null} choices={viewPresets.map(preset => ({ ...preset, label: i18n.t(preset.labelKey) }))}
    label={i18n.t('terminalWorkspace.newView')} disabled={props.disabled} onSelect={choice => props.onSelect(choice.layout)} />;
}

export function TerminalLayoutPicker(props: {
  layout: SplitWorkspaceLayout | null;
  choices: readonly SplitWorkspaceArrangement[];
  onSelect: (id: string) => void;
  disabled?: boolean;
  label?: string;
  viewId?: string;
  compact?: boolean;
}) {
  const i18n = useI18n();
  const names = () => ({
    rows: i18n.t('terminalWorkspace.arrangementRows'), columns: i18n.t('terminalWorkspace.arrangementColumns'),
    grid: i18n.t('terminalWorkspace.grid'), 'main-left': i18n.t('terminalWorkspace.mainLeft'),
    'main-right': i18n.t('terminalWorkspace.mainRight'), 'main-top': i18n.t('terminalWorkspace.mainTop'), 'main-bottom': i18n.t('terminalWorkspace.mainBottom'),
  });
  const choices = createMemo(() => props.choices.map((choice, index) => ({ ...choice, label: i18n.t('terminalWorkspace.arrangementChoice', { name: names()[choice.kind], index: index + 1 }) })));
  return <LayoutPicker {...props} choices={choices()} label={props.label ?? i18n.t('terminalWorkspace.adjustLayout')} onSelect={choice => props.onSelect(choice.id)} />;
}

type LayoutChoice = { id: string; layout: SplitWorkspaceLayout; label: string };

function LayoutPicker(props: {
  layout: SplitWorkspaceLayout | null; choices: readonly LayoutChoice[]; label: string;
  onSelect: (choice: LayoutChoice) => void; disabled?: boolean; viewId?: string; compact?: boolean; create?: boolean;
}) {
  const i18n = useI18n();
  const [open, setOpen] = createSignal(false);
  let trigger: HTMLButtonElement | undefined;
  const disabled = () => props.disabled || !props.choices.length;
  const selectedGeometry = createMemo(() => props.layout ? geometry(props.layout) : '');
  createEffect(() => { if (disabled()) setOpen(false); });
  const close = () => { setOpen(false); trigger?.focus({ preventScroll: true }); };
  const Gallery = () => {
    let grid: HTMLDivElement | undefined;
    onMount(() => queueMicrotask(() => { if (open()) (grid?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? grid?.querySelector<HTMLButtonElement>('button'))?.focus({ preventScroll: true }); }));
    return <div class="terminal-layout-gallery" data-terminal-layout-gallery={props.create ? 'new' : props.viewId ?? 'current'}>
      <div class="terminal-layout-heading">{props.create ? props.label : i18n.t('terminalWorkspace.adjustLayout')}</div>
      <div ref={grid} class="terminal-layout-options" onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (index < 0) return;
        const columns = props.create ? 3 : 4;
        const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowDown' ? columns : event.key === 'ArrowUp' ? -columns : 0;
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : offset ? Math.max(0, Math.min(buttons.length - 1, index + offset)) : -1;
        if (next >= 0) { event.preventDefault(); buttons[next]?.focus(); }
      }}>
        <For each={props.choices.map(choice => choice.id)}>{(id, index) => { const choice = () => props.choices[index()]; return <button type="button" class="terminal-layout-option" data-terminal-layout-option={id}
          aria-label={choice().label} title={choice().label}
          aria-pressed={props.create ? undefined : geometry(choice().layout) === selectedGeometry()}
          onClick={() => { const selected = choice(); close(); if (!disabled() && (props.create || geometry(selected.layout) !== selectedGeometry())) props.onSelect(selected); }}>
          <TerminalLayoutPreview layout={choice().layout} />
          <Show when={props.create}><span>{choice().label}</span></Show>
        </button>; }}</For>
      </div>
    </div>;
  };
  return <Popover open={open()} onOpenChange={next => { if (!disabled()) setOpen(next); }} placement="bottom-end" ariaLabel={props.label} class="terminal-layout-popover"
    trigger={binding => <Button {...binding} ref={trigger} size="sm" variant="ghost" class={props.create ? 'terminal-new-view-trigger' : props.compact ? 'terminal-view-layout-action' : 'terminal-layout-trigger'}
      data-testid={props.viewId || props.create ? undefined : 'terminal-workspace-layout'} data-terminal-view-layout={props.viewId}
      aria-label={props.label} title={props.label} disabled={disabled()}>
      <Show when={props.layout} fallback={props.create ? <Plus class="h-3.5 w-3.5" /> : <Grid class="h-3.5 w-3.5" />}>{layout => <TerminalLayoutPreview layout={layout()} />}</Show>
    </Button>}>
    <Show when={open()}><Gallery /></Show>
  </Popover>;
}
