import { Button, Checkbox, DirectoryPicker, Select, type PickerPanelProps } from '@floegence/floe-webapp-core/ui';
import { FolderOpen } from '@floegence/floe-webapp-core/icons';
import { Show, createEffect, createMemo, createSignal, createUniqueId } from 'solid-js';

import type { TerminalGroup, TerminalGroupLauncher, TerminalShellInventory } from '../protocol/redeven_v1/sdk/terminal';
import { supportsTerminalGroupLabels, terminalGroupLaunchers } from '../protocol/redeven_v1/terminalGroupLaunchers';
import { useI18n } from '../i18n';
import { ConfirmDialog, Dialog } from '../primitives/EnvAppModal';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { TerminalAgentGlyph } from './TerminalAgentGlyph';
import { TerminalShellGlyph } from './TerminalShellGlyph';
import { groupProgramName, shellDisplayName } from './terminalGroupNaming';
import { terminalGroupNameMatcher } from '../protocol/redeven_v1/terminalGroupNames';

const agentOptions = terminalGroupLaunchers.filter(value => value !== '').map(value => ({
  value, label: groupProgramName(value),
}));

const optionRow = 'min-h-9 w-full min-w-0 rounded-md px-2 py-1.5 text-start hover:bg-accent/50 focus-within:bg-accent/50 pointer-coarse:min-h-11';

function LauncherIcon(props: { value: string; defaultShell?: string }) {
  const agent = () => agentOptions.find(option => option.value === props.value)?.value;
  return <Show when={agent()} fallback={<TerminalShellGlyph name={props.value.startsWith('shell:') ? props.value.slice(6) : props.defaultShell} />}>
    {identity => <TerminalAgentGlyph identity={identity()} class="size-4" />}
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
  groups?: readonly TerminalGroup[];
  inventory?: TerminalShellInventory;
  saving?: boolean;
  defaultWorkingDir: string;
  pickerProps?: PickerPanelProps;
  onCancel: () => void;
  onSubmit: (name: string, defaultWorkingDir: string, launcher: TerminalGroupLauncher, agentLabels: boolean, agentPreview: boolean, claudeNaming: boolean, shell: string) => void;
}) {
  const i18n = useI18n();
  const launcherId = createUniqueId();
  const [explicitName, setExplicitName] = createSignal<string | null>(null);
  const [workingDir, setWorkingDir] = createSignal('');
  const [launcher, setLauncher] = createSignal<TerminalGroupLauncher>('');
  const [shell, setShell] = createSignal('');
  const program = () => shell() ? `shell:${shell()}` : launcher();
  const launcherOptions = createMemo(() => {
    const inventory = props.inventory;
    const current = inventory?.default;
    const choices = (inventory?.choices ?? []).map(item => ({value: `shell:${item.name}`, label: shellDisplayName(item.name), disabled: false}));
    const saved = props.group?.shell;
    if (saved && !choices.some(item => item.value === `shell:${saved}`)) {
      choices.push({value: `shell:${saved}`, label: inventory ? i18n.t('terminal.unavailableShell', {shell: shellDisplayName(saved)}) : shellDisplayName(saved), disabled: true});
    }
    return [{value: '', label: current ? i18n.t('terminal.currentDefaultShell', {shell: shellDisplayName(current)}) : i18n.t('terminal.defaultShell')}, ...agentOptions, ...choices];
  });
  const [agentLabels, setAgentLabels] = createSignal(true);
  const [agentPreview, setAgentPreview] = createSignal(false);
  const [claudeNaming, setClaudeNaming] = createSignal(false);
  const supportsClaudeNaming = () => launcher() === 'claude';
  const nameHintId = createUniqueId();
  const scopedGroups = createMemo(() => (props.groups ?? []).filter(group => group.id !== props.group?.id && (group.isDefault || ((group.launcher ?? '') === launcher() && (group.shell ?? '') === shell()))));
  const findConflict = (value: string) => {
    const matches = terminalGroupNameMatcher(value);
    return scopedGroups().find(group => matches(group.name));
  };
  const unavailable = (value: string) => (!props.group?.isDefault && value.toLowerCase() === 'default') || Boolean(findConflict(value));
  const directoryName = () => Array.from(defaultTerminalGroupNameFromPath(workingDir())).slice(0, 64).join('');
  const name = createMemo(() => {
    const explicit = explicitName();
    if (explicit !== null) return explicit;
    const base = Array.from(directoryName());
    const candidate = (suffix: string) => base.slice(0, 64 - suffix.length).join('') + suffix;
    let index = 1;
    let result = candidate('');
    while (unavailable(result)) result = candidate(` ${++index}`);
    return result;
  });
  const validatingName = () => props.open && !props.saving;
  const conflict = () => validatingName() && unavailable(name().trim());
  const nameHint = () => {
    if (!validatingName()) return '';
    const other = findConflict(explicitName() === null ? directoryName() : name().trim());
    if (conflict() && name().trim().toLowerCase() === 'default') return i18n.t('terminal.groupNameReserved');
    if (!other || (!conflict() && other.defaultWorkingDir === workingDir().trim())) return '';
    return i18n.t('terminal.groupNameInUse', { name: other.name, program: groupProgramName(other.launcher, other.shell), path: other.defaultWorkingDir });
  };
  const [pickerOpen, setPickerOpen] = createSignal(false);
  createEffect(() => {
    if (!props.open) return;
    const initialWorkingDir = props.group?.defaultWorkingDir ?? props.defaultWorkingDir;
    setWorkingDir(initialWorkingDir);
    setLauncher(props.group?.launcher ?? '');
    setShell(props.group?.shell ?? '');
    setAgentLabels(!props.group || props.group.agentLabels === true);
    setClaudeNaming(props.group?.claudeNaming === true);
    setAgentPreview(props.group?.launcher === 'pi' && (!props.group.agentLabels || props.group.agentPreview === true));
    setExplicitName(props.group?.name ?? null);
    setPickerOpen(false);
  });
  const chooseLauncher = (value: string) => {
    setShell(value.startsWith('shell:') ? value.slice(6) : '');
    const next = shell() ? '' : value as TerminalGroupLauncher;
    if (next === launcher()) return;
    setLauncher(next);
    setClaudeNaming(next === 'claude');
    if (next) setAgentLabels(true);
    setAgentPreview(next === 'pi');
  };
  const submit = () => {
    if (props.saving || !name().trim() || !workingDir().trim() || conflict()) return;
    const submittedName = name().trim();
    props.onSubmit(submittedName, workingDir().trim(), launcher(), supportsTerminalGroupLabels(launcher()) && agentLabels(), launcher() === 'pi' && agentLabels() && agentPreview(), supportsClaudeNaming() && agentLabels() && claudeNaming(), shell());
    if (props.saving) setExplicitName(submittedName);
  };
  return (
    <>
      <Dialog
        open={props.open && !pickerOpen()}
        escapeKeyPhase="bubble"
        onOpenChange={(open) => { if (!open && !pickerOpen() && !props.saving) props.onCancel(); }}
        title={props.group ? i18n.t('terminal.editGroup') : i18n.t('terminal.newGroup')}
        footer={(
          <div class="flex justify-end gap-2">
            <Button class="cursor-pointer" size="sm" variant="outline" disabled={props.saving} onClick={props.onCancel}>{i18n.t('common.actions.cancel')}</Button>
            <Button class="cursor-pointer disabled:cursor-not-allowed" size="sm" disabled={props.saving || !name().trim() || !workingDir().trim() || conflict()} onClick={submit}>{i18n.t('common.actions.confirm')}</Button>
          </div>
        )}
      >
        <fieldset disabled={props.saving} aria-busy={props.saving} class="min-w-0 space-y-3">
          <label class="block text-xs font-medium text-foreground">
            {i18n.t('terminal.groupName')}
            <input data-floe-control="input"
              class="mt-1 h-9 w-full rounded-md border border-border bg-background px-3 text-[length:var(--floe-type-control)] outline-none disabled:opacity-60"
              value={name()}
              aria-invalid={conflict() || undefined}
              aria-describedby={nameHint() ? nameHintId : undefined}
              maxlength={64}
              disabled={props.group?.isDefault}
              onInput={(event) => setExplicitName(event.currentTarget.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') submit(); }}
              autofocus={!props.group?.isDefault}
            />
          </label>
          <Show when={nameHint()}>{hint => <p id={nameHintId} aria-live="polite" class="break-words text-xs text-muted-foreground">{hint()}</p>}</Show>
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
                value={program()} options={launcherOptions()} zIndex={ENV_APP_FLOATING_LAYER.productModal + 1}
                onChange={chooseLauncher}
                renderOption={option => <><LauncherIcon value={option.value} defaultShell={props.inventory?.default} /><span title={props.inventory?.choices.find(item => `shell:${item.name}` === option.value)?.path}>{option.label}</span></>}
              />
              <span aria-hidden="true" class="pointer-events-none absolute inset-y-0 start-3 flex items-center text-foreground">
                <LauncherIcon value={program()} defaultShell={props.inventory?.default} />
              </span>
            </div>
            <Show when={supportsTerminalGroupLabels(launcher())}>
              <div class="mt-2 grid min-w-0 gap-0.5" data-terminal-title-options>
                <Checkbox class={optionRow} checked={agentLabels()} onChange={setAgentLabels} label={i18n.t('terminal.agentLabels')} />
                <Show when={supportsClaudeNaming()}>
                  <div class="ms-4 min-w-0 border-s border-border ps-2">
                    <Checkbox class={optionRow} disabled={!agentLabels()} checked={agentLabels() && claudeNaming()} onChange={setClaudeNaming} label={i18n.t('terminal.claudeNaming')} />
                  </div>
                </Show>
                <Show when={launcher() === 'pi'}>
                  <div class="ms-4 min-w-0 border-s border-border ps-2">
                    <Checkbox class={optionRow} disabled={!agentLabels()} checked={agentLabels() && agentPreview()} onChange={setAgentPreview} label={i18n.t('terminal.agentPreview')} />
                  </div>
                </Show>
              </div>
            </Show>
          </div>
        </fieldset>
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
  displayName?: string;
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
        group: props.displayName ?? props.group?.name ?? '',
        count: props.sessionCount,
      })}</p>
    </ConfirmDialog>
  );
}
