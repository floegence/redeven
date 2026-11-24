import { Button, Checkbox, DirectoryPicker, Select, type PickerPanelProps } from '@floegence/floe-webapp-core/ui';
import { FolderOpen, Terminal } from '@floegence/floe-webapp-core/icons';
import { Show, createEffect, createMemo, createSignal, createUniqueId } from 'solid-js';

import type { TerminalGroup, TerminalGroupLauncher } from '../protocol/redeven_v1/sdk/terminal';
import { supportsTerminalGroupLabels, terminalGroupLaunchers } from '../protocol/redeven_v1/terminalGroupLaunchers';
import { useI18n } from '../i18n';
import { ConfirmDialog, Dialog } from '../primitives/EnvAppModal';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { TerminalAgentGlyph } from './TerminalAgentGlyph';
import { TERMINAL_AGENT_CLI_PRESENTATIONS } from './terminalAgentSessionPresentation';

const launcherOptions = terminalGroupLaunchers.map(value => ({
  value, label: value === '' ? 'Shell' : value === 'pi' ? 'Pi' : TERMINAL_AGENT_CLI_PRESENTATIONS[value].label,
}));

const optionRow = 'min-h-9 w-full min-w-0 rounded-md px-2 py-1.5 text-start hover:bg-accent/50 focus-within:bg-accent/50 pointer-coarse:min-h-11';

function LauncherIcon(props: { value: TerminalGroupLauncher }) {
  return <Show when={props.value || null} fallback={<Terminal class="size-4 shrink-0" aria-hidden="true" />}>
    {agent => <TerminalAgentGlyph identity={agent()} class="size-4" />}
  </Show>;
}

export function defaultTerminalGroupNameFromPath(path: string): string {
  const raw = String(path ?? '').trim();
  const normalized = raw.replace(/[\\/]+$/u, '');
  if (!normalized) return raw ? '/' : '';
  const segments = normalized.split(/[\\/]/u).filter(Boolean);
  return segments.at(-1) ?? normalized;
}

export function TerminalGroupEditorDialog(props: {
  open: boolean;
  group: TerminalGroup | null;
  existingNames?: readonly string[];
  defaultWorkingDir: string;
  pickerProps?: PickerPanelProps;
  onCancel: () => void;
  onSubmit: (name: string, defaultWorkingDir: string, launcher: TerminalGroupLauncher, agentLabels: boolean, agentPreview: boolean) => void;
}) {
  const i18n = useI18n();
  const launcherId = createUniqueId();
  const [explicitName, setExplicitName] = createSignal<string | null>(null);
  const [workingDir, setWorkingDir] = createSignal('');
  const [launcher, setLauncher] = createSignal<TerminalGroupLauncher>('');
  const [agentLabels, setAgentLabels] = createSignal(true);
  const [agentPreview, setAgentPreview] = createSignal(false);
  const name = createMemo(() => {
    const explicit = explicitName();
    if (explicit !== null) return explicit;
    const program = launcherOptions.find(option => option.value === launcher());
    const base = Array.from(program?.value ? program.label : defaultTerminalGroupNameFromPath(workingDir()));
    const used = new Set(props.existingNames?.map(value => value.toLowerCase()));
    const candidate = (suffix: string) => base.slice(0, 64 - suffix.length).join('') + suffix;
    let index = 1;
    let result = candidate('');
    while (used.has(result.toLowerCase())) result = candidate(` ${++index}`);
    return result;
  });
  const [pickerOpen, setPickerOpen] = createSignal(false);
  createEffect(() => {
    if (!props.open) return;
    const initialWorkingDir = props.group?.defaultWorkingDir ?? props.defaultWorkingDir;
    setWorkingDir(initialWorkingDir);
    setLauncher(props.group?.launcher ?? '');
    setAgentLabels(!props.group || props.group.agentLabels === true);
    setAgentPreview(props.group?.launcher === 'pi' && (!props.group.agentLabels || props.group.agentPreview === true));
    setExplicitName(props.group?.name ?? null);
    setPickerOpen(false);
  });
  const chooseLauncher = (next: TerminalGroupLauncher) => {
    if (next === launcher()) return;
    setLauncher(next);
    if (next) setAgentLabels(true);
    setAgentPreview(next === 'pi');
  };
  const submit = () => {
    if (!name().trim() || !workingDir().trim()) return;
    props.onSubmit(name().trim(), workingDir().trim(), launcher(), supportsTerminalGroupLabels(launcher()) && agentLabels(), launcher() === 'pi' && agentLabels() && agentPreview());
  };
  return (
    <>
      <Dialog
        open={props.open && !pickerOpen()}
        escapeKeyPhase="bubble"
        onOpenChange={(open) => { if (!open && !pickerOpen()) props.onCancel(); }}
        title={props.group ? i18n.t('terminal.editGroup') : i18n.t('terminal.newGroup')}
        footer={(
          <div class="flex justify-end gap-2">
            <Button class="cursor-pointer" size="sm" variant="outline" onClick={props.onCancel}>{i18n.t('common.actions.cancel')}</Button>
            <Button class="cursor-pointer disabled:cursor-not-allowed" size="sm" disabled={!name().trim() || !workingDir().trim()} onClick={submit}>{i18n.t('common.actions.confirm')}</Button>
          </div>
        )}
      >
        <div class="space-y-3">
          <label class="block text-xs font-medium text-foreground">
            {i18n.t('terminal.groupName')}
            <input data-floe-control="input"
              class="mt-1 h-9 w-full rounded-md border border-border bg-background px-3 text-[length:var(--floe-type-control)] outline-none disabled:opacity-60"
              value={name()}
              maxlength={64}
              disabled={props.group?.isDefault}
              onInput={(event) => setExplicitName(event.currentTarget.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') submit(); }}
              autofocus={!props.group?.isDefault}
            />
          </label>
          <label class="block text-xs font-medium text-foreground">
            {i18n.t('terminal.groupDefaultPath')}
            <span class="mt-1 flex items-stretch gap-1.5">
              <input data-floe-control="input"
                class="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-3 font-mono text-[length:var(--floe-type-control)] outline-none"
                value={workingDir()}
                onInput={(event) => setWorkingDir(event.currentTarget.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') submit(); }}
                autofocus={props.group?.isDefault}
                data-testid="terminal-group-path-input"
              />
              <Button
                type="button"
                variant="outline"
                size="lg" class="cursor-pointer gap-1.5 px-2.5 text-[length:var(--floe-type-caption)]"
                title={i18n.t('terminal.browseGroupPath')}
                aria-label={i18n.t('terminal.browseGroupPath')}
                data-testid="terminal-group-path-picker-trigger"
                onClick={() => {
                  setPickerOpen(true);
                }}
              >
                <FolderOpen class="h-3.5 w-3.5" />
                <span>{i18n.t('terminal.browseGroupPath')}</span>
              </Button>
            </span>
          </label>
          <p class="text-[11px] leading-4 text-muted-foreground">{i18n.t('terminal.groupDefaultPathHint')}</p>
          <div>
            <label for={launcherId} class="block text-xs font-medium text-foreground">{i18n.t('terminal.groupLauncher')}</label>
            <div class="relative mt-1">
              <Select id={launcherId} ariaLabel={i18n.t('terminal.groupLauncher')} class="h-9 cursor-pointer ps-9"
                value={launcher()} options={launcherOptions} zIndex={ENV_APP_FLOATING_LAYER.productModal + 1}
                onChange={value => chooseLauncher(value as TerminalGroupLauncher)}
                renderOption={option => <><LauncherIcon value={option.value as TerminalGroupLauncher} /><span>{option.label}</span></>}
              />
              <span aria-hidden="true" class="pointer-events-none absolute inset-y-0 start-3 flex items-center text-foreground">
                <LauncherIcon value={launcher()} />
              </span>
            </div>
            <Show when={supportsTerminalGroupLabels(launcher())}>
              <div class="mt-2 grid min-w-0 gap-0.5" data-terminal-title-options>
                <Checkbox class={optionRow} checked={agentLabels()} onChange={setAgentLabels} label={i18n.t('terminal.agentLabels')} />
                <Show when={launcher() === 'pi'}>
                  <div class="ms-4 min-w-0 border-s border-border ps-2">
                    <Checkbox class={optionRow} disabled={!agentLabels()} checked={agentLabels() && agentPreview()} onChange={setAgentPreview} label={i18n.t('terminal.agentPreview')} />
                  </div>
                </Show>
              </div>
            </Show>
          </div>
        </div>
      </Dialog>
      <DirectoryPicker
        open={props.open && pickerOpen()}
        onOpenChange={setPickerOpen}
        {...props.pickerProps}
        initialPath={workingDir()}
        title={i18n.t('terminal.selectGroupPath')}
        confirmText={i18n.t('common.actions.confirm')}
        cancelText={i18n.t('common.actions.cancel')}
        onSelect={setWorkingDir}
      />
    </>
  );
}

export function TerminalGroupDeleteDialog(props: {
  open: boolean;
  group: TerminalGroup | null;
  sessionCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const i18n = useI18n();
  return (
    <ConfirmDialog
      open={props.open}
      onOpenChange={(open) => { if (!open) props.onCancel(); }}
      title={i18n.t('terminal.deleteGroup')}
      confirmText={i18n.t('terminal.deleteGroupConfirm')}
      cancelText={i18n.t('common.actions.cancel')}
      variant="destructive"
      onConfirm={props.onConfirm}
    >
      <p class="text-[length:var(--floe-type-body)] leading-5">{i18n.t('terminal.deleteGroupDescription', {
        group: props.group?.name ?? '',
        count: props.sessionCount,
      })}</p>
    </ConfirmDialog>
  );
}
