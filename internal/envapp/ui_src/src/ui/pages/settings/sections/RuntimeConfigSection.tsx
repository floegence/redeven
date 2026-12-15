import { useSettingsPresentation } from '../../../../../../../settings_ui/src/SettingsPanelHost';
import { For, Show, createSignal, createEffect } from 'solid-js';
import { Terminal, Plus, Trash, Home, MonitorPointer, Folder, Pencil } from '@floegence/floe-webapp-core/icons';
import { Button, Input, Switch } from '@floegence/floe-webapp-core/ui';
import { ConfirmDialog, Dialog } from '../../../primitives/EnvAppModal';
import { useEnvSettingsPage } from '../EnvSettingsPageContext';
import { SettingsSection, SettingsList, AutoSaveIndicator, SettingRow, SubSectionHeader } from '../SettingsPrimitives';
import { createSettingsAutosave } from '../createSettingsAutosave';
import { useI18n } from '../../../i18n';
import type { FilesystemRootPolicy } from '../types';
import { normalizeFilesystemScopeDraft } from '../../../services/filesystemScopeSettings';

function nextCustomRootID(roots: readonly FilesystemRootPolicy[]): string {
  const ids = new Set(roots.map((r) => String(r.id ?? '').trim()).filter(Boolean));
  for (let i = 1; i < 1000; i++) { const c = i === 1 ? 'custom' : `custom-${i}`; if (!ids.has(c)) return c; }
  return `custom-${Date.now()}`;
}

export function RuntimeConfigSection() {
  const presented = useSettingsPresentation('runtime');
  const ctx = useEnvSettingsPage();
  const canEdit = () => ctx.canInteract() && ctx.canAdmin();
  const i18n = useI18n();

  const [agentHomeDir, setAgentHomeDir] = createSignal('');
  const [shell, setShell] = createSignal('');
  const [roots, setRoots] = createSignal<FilesystemRootPolicy[]>([]);
  const { dirty, saving, savedAt, error, changed, retry } = createSettingsAutosave(
    canEdit,
    () => ctx.saveSettings({
      agent_home_dir: agentHomeDir().trim(), shell: shell().trim(),
      filesystem_scope: {
        ...normalizeFilesystemScopeDraft(agentHomeDir(), ctx.settings()?.runtime.filesystem_scope),
        roots: roots().map((root) => ({ ...root, path: root.kind === 'home' ? agentHomeDir().trim() || '~' : root.path })),
      },
    }),
    () => i18n.t('runtimeConfig.saveFailed'),
  );
  const [rootEditor, setRootEditor] = createSignal<{ id: string; label: string; path: string; isNew: boolean } | null>(null);
  const [writeConfirmTarget, setWriteConfirmTarget] = createSignal<{ original: FilesystemRootPolicy; root: FilesystemRootPolicy } | null>(null);

  createEffect(() => {
    const s = ctx.settings();
    if (!s) return;
    if (!dirty()) {
      setAgentHomeDir(String(s.runtime?.agent_home_dir ?? ''));
      setShell(String(s.runtime?.shell ?? ''));
      setRoots([...normalizeFilesystemScopeDraft(String(s.runtime?.agent_home_dir ?? ''), s.runtime?.filesystem_scope).roots]);
    }
  });

  const editingRoot = () => roots().find(root => root.id === rootEditor()?.id && !root.system);
  const replaceRoot = (root: FilesystemRootPolicy) => {
    setRoots(previous => previous.map(entry => entry.id === root.id ? root : entry));
    changed();
  };
  const addRoot = () => setRootEditor({ id: nextCustomRootID(roots()), label: '', path: '', isNew: true });
  const saveRoot = () => {
    const draft = rootEditor();
    if (!draft || !canEdit() || !draft.path.trim()) return;
    const label = draft.label.trim();
    const path = draft.path.trim();
    if (draft.isNew) {
      setRoots(previous => [...previous, { id: nextCustomRootID(previous), label, path, kind: 'custom', permissions: { read: true, write: false }, system: false }]);
      changed();
    } else {
      const original = editingRoot();
      if (!original) return;
      const root = { ...original, label, path };
      if (original.permissions.write && original.path !== path) setWriteConfirmTarget({ original, root });
      else replaceRoot(root);
    }
    setRootEditor(null);
  };
  const removeRoot = (id: string) => {
    if (!canEdit()) return;
    setRoots(previous => previous.filter(root => root.id !== id || root.system));
    changed();
  };
  const requestWriteChange = (original: FilesystemRootPolicy, enable: boolean) => {
    if (!canEdit() || original.system) return;
    const root = { ...original, permissions: { ...original.permissions, write: enable } };
    if (enable) setWriteConfirmTarget({ original, root });
    else replaceRoot(root);
  };
  const confirmWriteAccess = () => {
    const target = writeConfirmTarget();
    setWriteConfirmTarget(null);
    if (!target || !canEdit()) return;
    const current = roots().find(root => root.id === target.original.id);
    if (!current || current.system || current.path !== target.original.path || current.label !== target.original.label
      || current.permissions.write !== target.original.permissions.write || current.permissions.read !== target.original.permissions.read) return;
    replaceRoot(target.root);
  };

  return (
    <>
      <SettingsSection
      variant="page"
        icon={Terminal}
        title={i18n.t('runtimeConfig.title')}
        badge={i18n.t('runtimeConfig.manualRestartRequired')}
        badgeVariant="warning"
        feedback={error() ? [{ id: 'save', severity: 'error', summary: error()!, actions: <Button size="sm" variant="outline" disabled={!canEdit() || saving()} onClick={retry}>{i18n.t('common.actions.retry')}</Button> }] : []}
        actions={
          <AutoSaveIndicator dirty={dirty()} saving={saving()} error={error()} savedAt={savedAt()} enabled={canEdit()} />
        }
      >
        {/* Shell environment card */}
        <SettingsList>
          <SettingRow
            title={i18n.t('settingsDesign.homeDirectory')}
            description={i18n.t('uiCopy.runtime.homeDirectoryDescription')}
            control={
              <Input aria-label={i18n.t('settingsDesign.homeDirectory')} value={agentHomeDir()} onInput={(e) => { setAgentHomeDir(e.currentTarget.value); changed(); }}
                placeholder="/home/user" size="sm" class="w-full min-w-0 font-mono text-xs sm:w-64" disabled={!canEdit()} />
            }
          />
          <SettingRow
            title={i18n.t('settingsDesign.defaultShell')}
            control={
              <Input aria-label={i18n.t('settingsDesign.defaultShell')} value={shell()} onInput={(e) => { setShell(e.currentTarget.value); changed(); }}
                placeholder="/bin/bash" size="sm" class="w-full min-w-0 font-mono text-xs sm:w-64" disabled={!canEdit()} />
            }
          />
        </SettingsList>

        {/* Filesystem roots */}
        <div class="space-y-3">
          <SubSectionHeader title={i18n.t('runtimeConfig.filesystemRootsTitle')}
            actions={<Button size="sm" variant="ghost" icon={Plus} onClick={addRoot} disabled={!canEdit()}>{i18n.t('runtimeConfig.addRoot')}</Button>} />
          <SettingsList>
            <For each={roots()}>
              {root => (
                <SettingRow class="runtime-filesystem-root" resourceIcon={root.kind === 'home' ? Home : root.kind === 'computer' ? MonitorPointer : Folder}
                  title={root.kind === 'home' ? i18n.t('settingsDesign.homeDirectory') : root.kind === 'computer' ? i18n.t('settingsDesign.computerRoot') : root.label || i18n.t('runtimeConfig.customRoot')}
                  description={root.kind === 'home' ? agentHomeDir() || '~' : root.path}
                  control={<div class="settings-row-actions">
                    <Show when={root.system} fallback={
                      <Switch label={i18n.t('runtimeConfig.allowWrites')} labelPosition="left"
                        checked={Boolean(root.permissions?.write)} disabled={!canEdit()}
                        onChange={(value) => requestWriteChange(root, value)} />
                    }>
                      <span class="text-xs text-muted-foreground">{i18n.t(root.permissions?.write ? 'runtimeConfig.readWrite' : 'runtimeConfig.readOnly')}</span>
                    </Show>
                    <Show when={!root.system}>
                      <Button size="icon" variant="ghost" icon={Pencil} disabled={!canEdit()} aria-label={i18n.t('settingsDesign.editDirectory')}
                        onClick={() => setRootEditor({ id: root.id, label: root.label, path: root.path, isNew: false })} />
                      <Button size="icon" variant="ghost" icon={Trash} class="text-muted-foreground hover:text-destructive"
                      onClick={() => removeRoot(root.id)} disabled={!canEdit()} aria-label={i18n.t('runtimeConfig.removeRoot')} /></Show>
                  </div>}
                />
              )}
            </For>
          </SettingsList>
          <p class="mt-2 text-[11px] text-muted-foreground">{i18n.t('runtimeConfig.systemRootsNote')}</p>
        </div>
      </SettingsSection>

      <Dialog open={presented() && Boolean(rootEditor())} onOpenChange={(open) => { if (!open) setRootEditor(null); }}
        title={i18n.t(rootEditor()?.isNew ? 'runtimeConfig.addRoot' : 'settingsDesign.editDirectory')}
        class="redeven-settings-dialog w-[min(30rem,94vw)]"
        footer={<div class="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setRootEditor(null)}>{i18n.t('common.actions.cancel')}</Button>
          <Button disabled={!canEdit() || !rootEditor()?.path.trim()} onClick={saveRoot}>{i18n.t('common.actions.save')}</Button>
        </div>}>
        <div class="space-y-4">
          <label class="block space-y-2 text-xs"><span>{i18n.t('runtimeConfig.rootLabel')}</span>
            <Input value={rootEditor()?.label ?? ''} disabled={!canEdit()} class="w-full"
              onInput={e => setRootEditor(value => value ? { ...value, label: e.currentTarget.value } : null)} />
          </label>
          <label class="block space-y-2 text-xs"><span>{i18n.t('runtimeConfig.pathHeader')}</span>
            <Input value={rootEditor()?.path ?? ''} disabled={!canEdit()} class="w-full font-mono" placeholder="/path/to/folder"
              onInput={e => setRootEditor(value => value ? { ...value, path: e.currentTarget.value } : null)} />
          </label>
          <p class="text-xs text-muted-foreground">{i18n.t(editingRoot()?.permissions.write ? 'runtimeConfig.readWrite' : 'runtimeConfig.readOnly')}</p>
        </div>
      </Dialog>

      <ConfirmDialog
        open={presented() && Boolean(writeConfirmTarget())}
        onOpenChange={(open) => { if (!open) setWriteConfirmTarget(null); }}
        title={i18n.t('runtimeConfig.allowWritesDialogTitle')}
        confirmText={i18n.t('runtimeConfig.allowWrites')}
        variant="destructive"
        onConfirm={confirmWriteAccess}
      >
        <div class="space-y-3">
          <p class="text-[length:var(--floe-type-body)]">{i18n.t('runtimeConfig.allowWritesDialogDescription')}</p>
          <p class="text-xs text-muted-foreground break-all">{i18n.t('runtimeConfig.rootLabel')}: {writeConfirmTarget()?.root.label || writeConfirmTarget()?.root.id || i18n.t('runtimeConfig.customRoot')}</p>
          <p class="text-xs text-muted-foreground break-all">{i18n.t('runtimeConfig.pathHeader')}: <span class="font-mono">{writeConfirmTarget()?.root.path || '-'}</span></p>
        </div>
      </ConfirmDialog>
    </>
  );
}
