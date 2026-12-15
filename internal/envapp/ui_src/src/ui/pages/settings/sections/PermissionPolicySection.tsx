import { For, Show, batch, createSignal, createEffect, createMemo, createUniqueId, onCleanup, untrack } from 'solid-js';
import { createStore, produce, type SetStoreFunction } from 'solid-js/store';
import { Shield, Trash } from '@floegence/floe-webapp-core/icons';
import { Button, Input, Checkbox } from '@floegence/floe-webapp-core/ui';
import { useSettingsPresentation } from '../../../../../../../settings_ui/src/SettingsPanelHost';
import { useEnvSettingsPage } from '../EnvSettingsPageContext';
import { SettingsSection, SettingsList, AutoSaveIndicator, SubSectionHeader, SettingRow } from '../SettingsPrimitives';
import { buildPermissionPolicyValue, permissionRuleErrors } from '../permissionPolicy';
import { formatUnknownError } from '../../../maintenance/shared';
import { useI18n } from '../../../i18n';
import type { PermissionRow, PermissionSet } from '../types';

const AUTO_SAVE_DELAY_MS = 700;

function mapToPermissionRows(m: Record<string, PermissionSet> | undefined): PermissionRow[] {
  if (!m) return [];
  const keys = Object.keys(m);
  keys.sort();
  return keys.map((k) => ({ key: k, read: !!m[k]?.read, write: !!m[k]?.write, execute: !!m[k]?.execute }));
}

export function PermissionPolicySection() {
  const ctx = useEnvSettingsPage();
  const presented = useSettingsPresentation('permission_policy');
  const canEdit = () => ctx.canInteract() && ctx.canAdmin();
  const i18n = useI18n();

  const [localRead, setLocalRead] = createSignal(true);
  const [localWrite, setLocalWrite] = createSignal(false);
  const [localExecute, setLocalExecute] = createSignal(true);
  // IMPORTANT: A rule owns stable input identity. Mutate its store fields rather
  // than replacing rows on every keystroke; retain surviving subjects on removal
  // and reconcile acknowledged server rows by subject, never by array position.
  const [byUser, setByUser] = createStore<PermissionRow[]>([]);
  const [byApp, setByApp] = createStore<PermissionRow[]>([]);
  const [pendingCeiling, setPendingCeiling] = createSignal<keyof PermissionSet | null>(null);
  const canEditRules = () => canEdit() && !pendingCeiling();
  const userErrors = createMemo(() => permissionRuleErrors(byUser));
  const appErrors = createMemo(() => permissionRuleErrors(byApp));
  const invalid = () => userErrors().size > 0 || appErrors().size > 0;
  const [dirty, setDirty] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [savedAt, setSavedAt] = createSignal<number | null>(null);
  const [failure, setFailure] = createSignal<string | null>(null);
  const [editRevision, setEditRevision] = createSignal(0);
  const changed = () => { setEditRevision(value => value + 1); setFailure(null); setDirty(true); };
  const localMaxDescription = () => [
    i18n.t('permissionPolicy.localMaxDescription'),
    localExecute() && !localWrite() ? i18n.t('terminal.executePermissionDescription') : '',
  ].filter(Boolean).join(' ');

  const syncRules = (rows: PermissionRow[], setRows: SetStoreFunction<PermissionRow[]>, value: Record<string, PermissionSet> | undefined) => untrack(() => {
    const remaining = new Map(mapToPermissionRows(value).map(row => [row.key, row]));
    const next: PermissionRow[] = [];
    // IMPORTANT: Acknowledgements canonicalize subjects without moving their
    // existing controls. Even moving the same focused DOM node can blur it.
    // Read local rows untracked: typing must not trigger server reconciliation
    // before the input handler marks its revision dirty.
    batch(() => {
      rows.forEach((row, index) => {
        const canonical = remaining.get(row.key.trim());
        if (!canonical) return;
        setRows(index, canonical);
        next.push(row);
        remaining.delete(canonical.key);
      });
      setRows([...next, ...remaining.values()]);
    });
  });

  createEffect(() => {
    const s = ctx.settings.error ? null : ctx.settings();
    if (!s) return;
    if (!dirty()) {
      const p = s.permission_policy;
      setLocalRead(p?.local_max?.read ?? true);
      setLocalWrite(p?.local_max?.write ?? false);
      setLocalExecute(p?.local_max?.execute ?? true);
      syncRules(byUser, setByUser, p?.by_user);
      syncRules(byApp, setByApp, p?.by_app);
    }
  });

  createEffect(() => {
    const r = localRead(), w = localWrite(), x = localExecute();
    const applyCeiling = produce<PermissionRow[]>(rows => {
      for (const row of rows) {
        if (!r) row.read = false;
        if (!w) row.write = false;
        if (!x) row.execute = false;
      }
    });
    setByUser(applyCeiling);
    setByApp(applyCeiling);
  });

  const ceilings = [
    { key: 'read' as const, value: localRead, set: setLocalRead },
    { key: 'write' as const, value: localWrite, set: setLocalWrite },
    { key: 'execute' as const, value: localExecute, set: setLocalExecute },
  ];
  const pending = () => ceilings.find(item => item.key === pendingCeiling());
  const checked = (permission: typeof ceilings[number]) => permission.value() && pendingCeiling() !== permission.key;
  const affected = (rows: PermissionRow[]) => {
    const key = pendingCeiling();
    return key ? rows.filter(row => row[key]).map(row => row.key.trim()) : [];
  };
  const applyLimit = () => {
    const limit = pending();
    if (!limit || !presented() || !canEdit() || invalid()) return;
    batch(() => {
      limit.set(false);
      setPendingCeiling(null);
      changed();
    });
  };
  createEffect(() => {
    if (!presented() || !canEdit() || ctx.activeSection() !== 'permission_policy' || !pending()?.value()) setPendingCeiling(null);
  });

  let autoSaveTimer: number | undefined;
  const clearTimer = (t: number | undefined) => { if (t != null) { window.clearTimeout(t); return undefined; } return undefined; };

  createEffect(() => {
    const savingRevision = editRevision();
    if (!dirty() || saving() || failure() || invalid() || !canEditRules()) { autoSaveTimer = clearTimer(autoSaveTimer); return; }
    autoSaveTimer = clearTimer(autoSaveTimer);
    autoSaveTimer = window.setTimeout(async () => {
      autoSaveTimer = undefined;
      if (!dirty() || saving() || failure() || invalid() || !canEditRules()) return;
      const body = buildPermissionPolicyValue(
        { read: localRead(), write: localWrite(), execute: localExecute() },
        byUser, byApp,
      );
      setSaving(true);
      try {
        await ctx.saveSettings({ permission_policy: body });
        // IMPORTANT: An admitted save may settle after further typing. Only its
        // own revision becomes clean; keep newer edits queued and controls mounted.
        batch(() => {
          setSaving(false); setSavedAt(Date.now());
          setDirty(editRevision() !== savingRevision); setFailure(null);
        });
      } catch (e) {
        batch(() => { setSaving(false); setFailure(formatUnknownError(e) || i18n.t('permissionPolicy.saveFailed')); });
      }
    }, AUTO_SAVE_DELAY_MS);
  });

  onCleanup(() => { autoSaveTimer = clearTimer(autoSaveTimer); });

  // One matrix owns the shared user/app rule interaction and permission ceiling.
  const renderRules = (kind: 'user' | 'app') => {
    const rows = kind === 'user' ? byUser : byApp;
    const setRows = kind === 'user' ? setByUser : setByApp;
    const errors = kind === 'user' ? userErrors : appErrors;
    const subjectName = () => i18n.t(kind === 'user' ? 'settingsDesign.publicUserID' : 'settingsDesign.applicationID');
    let table!: HTMLTableElement;
    const addRule = () => {
      setRows(previous => [...previous, { key: '', read: localRead(), write: localWrite(), execute: localExecute() }]);
      changed();
      table.querySelector<HTMLInputElement>('tbody tr:last-child .settings-permission-subject input')?.focus();
    };
    const permissions = ['read', 'write', 'execute'] as const;
    const ceiling = (permission: typeof permissions[number]) => ({ read: localRead(), write: localWrite(), execute: localExecute() })[permission];
    return <div class="space-y-3">
      <SubSectionHeader title={i18n.t(kind === 'user' ? 'settingsDesign.userOverrides' : 'settingsDesign.appOverrides')}
        description={i18n.t(kind === 'user' ? 'permissionPolicy.byUserDescription' : 'permissionPolicy.byAppDescription')}
        actions={<Button size="sm" variant="ghost" onClick={addRule} disabled={!canEditRules()}>{i18n.t('permissionPolicy.addRule')}</Button>} />
      <div class="settings-permission-table">
        <table ref={table}>
          <thead><tr>
            <th scope="col">{subjectName()}</th>
            <For each={permissions}>{permission => <th scope="col">{i18n.t(`permissionPolicy.permission.${permission}`)}</th>}</For>
            <th scope="col"><span class="sr-only">{i18n.t('common.actions.delete')}</span></th>
          </tr></thead>
          <tbody>
            <For each={rows}>{(row, index) => {
              const errorID = createUniqueId();
              const [touched, setTouched] = createSignal(false);
              const issue = () => touched() && errors().get(index());
              return <tr class="settings-permission-rule">
              <td class="settings-permission-subject"><Input value={row.key} size="sm" class="w-full min-w-0 font-mono text-xs" disabled={!canEditRules()}
                aria-label={i18n.t(kind === 'user' ? 'permissionPolicy.userHeader' : 'permissionPolicy.appHeader')}
                placeholder={subjectName()} aria-invalid={issue() ? true : undefined} aria-describedby={issue() ? errorID : undefined}
                onBlur={() => setTouched(true)}
                onInput={e => { setRows(index(), 'key', e.currentTarget.value); changed(); }} />
                <Show when={issue()}>{reason => <p id={errorID} role="alert" class="mt-1 text-xs text-destructive">
                  {i18n.t(reason() === 'empty' ? 'settingsDesign.subjectRequired' : 'settingsDesign.duplicateSubject')}
                </p>}</Show>
              </td>
              <For each={permissions}>{permission => <td class="settings-permission-value">
                <span class="settings-permission-name" aria-hidden="true">{i18n.t(`permissionPolicy.permission.${permission}`)}</span>
                <Checkbox checked={row[permission]} disabled={!canEditRules() || !ceiling(permission)}
                  aria-label={`${row.key || i18n.t(kind === 'user' ? 'permissionPolicy.userHeader' : 'permissionPolicy.appHeader')}: ${i18n.t(`permissionPolicy.permission.${permission}`)}`}
                  onChange={value => { setRows(index(), permission, value); changed(); }} />
              </td>}</For>
              <td class="settings-permission-remove"><Button size="icon" variant="ghost" icon={Trash} disabled={!canEditRules()}
                aria-label={i18n.t('permissionPolicy.removeRuleAria', { subject: row.key || i18n.t(kind === 'user' ? 'permissionPolicy.userHeader' : 'permissionPolicy.appHeader') })}
                onClick={() => { setRows(previous => previous.filter((_, i) => i !== index())); changed(); }} /></td>
            </tr>;
            }}</For>
            <Show when={!rows.length}><tr><td colSpan={5} class="settings-permission-empty">{i18n.t(kind === 'user' ? 'permissionPolicy.noUserOverrides' : 'permissionPolicy.noAppOverrides')}</td></tr></Show>
          </tbody>
        </table>
      </div>
    </div>;
  };

  return (
    <SettingsSection variant="page" icon={Shield} title={i18n.t('permissionPolicy.title')} description={i18n.t('permissionPolicy.description')}
      feedback={failure() ? [{ id: 'save', severity: 'error', summary: failure()!, actions: <Button size="sm" variant="outline" disabled={!canEditRules() || saving()} onClick={() => setFailure(null)}>{i18n.t('common.actions.retry')}</Button> }] : []}
      actions={<AutoSaveIndicator dirty={dirty()} saving={saving()} savedAt={savedAt()} enabled={canEditRules() && !invalid()} />}>
      <SettingsList>
        <SettingRow title={i18n.t('settingsDesign.permissionCeiling')} description={localMaxDescription()}
          control={<div class="settings-permission-ceiling">
            <For each={ceilings}>{permission => <Checkbox label={i18n.t(`permissionPolicy.permission.${permission.key}`)}
              checked={checked(permission)}
              disabled={!canEdit() || invalid() || saving() || (!!pendingCeiling() && pendingCeiling() !== permission.key)}
              onChange={value => {
                if (pendingCeiling() === permission.key) setPendingCeiling(null);
                else if (!value) setPendingCeiling(permission.key);
                else { permission.set(true); changed(); }
              }} />}</For>
          </div>}>
          <Show when={pending()}>{limit => <div class="mt-3 grid min-w-0 gap-2 border-t border-border pt-3 text-xs" data-permission-preview>
            <div role="status" class="grid gap-2 [overflow-wrap:anywhere]">
              <strong>{i18n.t('settingsDesign.lowerPermission', { permission: i18n.t(`permissionPolicy.permission.${limit().key}`) })}</strong>
              <Show when={affected(byUser).length}><p>{i18n.t('settingsDesign.userOverrides')} · <code>{affected(byUser).join(', ')}</code></p></Show>
              <Show when={affected(byApp).length}><p>{i18n.t('settingsDesign.appOverrides')} · <code>{affected(byApp).join(', ')}</code></p></Show>
              <p class="text-muted-foreground">{i18n.t('settingsDesign.limitImpact')}</p>
            </div>
            <div class="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPendingCeiling(null)}>{i18n.t('common.actions.cancel')}</Button>
              <Button variant="primary" size="sm" onClick={applyLimit}>{i18n.t('settingsDesign.applyLimit')}</Button>
            </div>
          </div>}</Show>
        </SettingRow>
      </SettingsList>
      {renderRules('user')}
      {renderRules('app')}
    </SettingsSection>
  );
}
