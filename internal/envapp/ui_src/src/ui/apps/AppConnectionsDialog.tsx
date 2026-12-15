import { SettingsSelect } from '../pages/settings/SettingsSelect';
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from 'solid-js';
import { Button, Input, Checkbox, SettingsList, SettingRow } from '@floegence/floe-webapp-core/ui';
import { pluginMutationOutcome } from '@floegence/redevplugin-ui';
import { PLUGIN_MOBILE_TOUCH_TARGET_CLASS } from './appPresentation';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import type { AppLifecycleAPI } from './appApi';
import type { AppInventoryItem } from './appTypes';

export type AppConnectionsAPI = Pick<AppLifecycleAPI,
  'listConnections' | 'reviewConnection' | 'approveConnection' | 'cancelConnectionReview' | 'revokeConnection'>;
type Connection = Awaited<ReturnType<AppConnectionsAPI['listConnections']>>['connections'][number];
type Review = Awaited<ReturnType<AppConnectionsAPI['reviewConnection']>>['review'];

type ConnectionDraft = { revision: number; destination: string; prefixes: string; methods: string[] };

type Props = {
  visible?: boolean;
  embedded?: boolean;
  refreshRevision?: number;
  authorityKey?: unknown;
  open: boolean; item?: AppInventoryItem; ownerScope?: object | false; canManage: boolean;
  api: AppConnectionsAPI; onOpenChange: (open: boolean) => void;
};

export function AppConnectionsDialog(props: Props): JSX.Element {
  const i18n = useI18n();
  const [connections, setConnections] = createSignal<Connection[]>([]);
  const [connectorID, setConnectorID] = createSignal('');
  const [drafts, setDrafts] = createSignal(new Map<string, ConnectionDraft>());
  const dirty = () => drafts().has(connectorID());
  const [review, setReview] = createSignal<Review>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();
  const [loaded, setLoaded] = createSignal(false);
  const [reviewExpired, setReviewExpired] = createSignal(false);
  createEffect(() => {
    const pending = review();
    setReviewExpired(Boolean(pending && Date.parse(pending.review_expires_at) <= Date.now()));
    if (!pending) return;
    const timeout = setTimeout(() => setReviewExpired(true), Math.min(2147483647, Math.max(0, Date.parse(pending.review_expires_at) - Date.now())));
    onCleanup(() => clearTimeout(timeout));
  });
  let controller: AbortController | undefined;
  let generation = 0;
  const selected = () => connections().find((connection) => connection.connector_id === connectorID());
  const declaration = () => props.item?.networkConnectors?.find((connector) => connector.connectorID === connectorID());
  const editable = () => !!selected() && props.authorityKey !== false && props.visible !== false && props.open && !!props.ownerScope && props.canManage && declaration()?.configurable && loaded() && !busy();
  const statusLabel = (status: Connection['status']) => i18n.t(({
    fixed: 'uiCopy.app.connections.fixed', unconfigured: 'uiCopy.app.connections.unconfigured',
    active: 'uiCopy.app.connections.active', expired: 'uiCopy.app.connections.expired',
    revoked: 'uiCopy.app.connections.revoked', stale: 'uiCopy.app.connections.stale',
  } as const)[status]);
  const date = (value: string) => i18n.formatDateTime(value, { dateStyle: 'medium', timeStyle: 'short' });

  const draft = createMemo<ConnectionDraft>(() => {
    const connection = selected();
    return drafts().get(connectorID()) ?? {
      revision: connection?.revision ?? 0,
      destination: connection?.destination ?? '',
      prefixes: connection?.private_prefixes?.join(', ') ?? '',
      methods: connection?.http_methods ?? [],
    };
  });
  function edit(change: Partial<ConnectionDraft>) {
    if (editable()) setDrafts(new Map(drafts()).set(connectorID(), { ...draft(), ...change }));
  }
  const connectorOptions = createMemo(() => [
    ...[...drafts().keys()].filter(id => !connections().some(entry => entry.connector_id === id))
      .map(id => ({ value: id, label: `${id} · ${i18n.t('settings.targetUnavailable')}` })),
    ...connections().map(connection => ({ value: connection.connector_id, label: `${connection.connector_id} · ${statusLabel(connection.status)}` })),
  ]);
  async function refresh(signal: AbortSignal, id: string, current: () => boolean, preserveDraft = true) {
    setLoaded(false);
    const result = await props.api.listConnections({ plugin_instance_id: id }, { signal });
    if (!current()) return;
    setConnections(result.connections);
    // IMPORTANT: A refreshed authority revision cannot be paired with old draft
    // content. Retain both the draft and its original CAS revision until save.
    if (!preserveDraft) {
      const retained = new Map(drafts());
      retained.delete(connectorID());
      setDrafts(retained);
    }
    if (!dirty() && !selected()) setConnectorID(connectorOptions()[0]?.value ?? '');
    setLoaded(true);
  }
  async function run(action: (signal: AbortSignal, id: string, current: () => boolean) => Promise<void>) {
    const id = props.item?.appInstanceID;
    if (props.authorityKey === false || !props.open || !props.ownerScope || !id || busy()) return;
    const currentGeneration = generation;
    const operation = new AbortController();
    controller = operation;
    const current = () => currentGeneration === generation && !operation.signal.aborted;
    setBusy(true); setError(undefined);
    try { await action(operation.signal, id, current); }
    catch (cause) {
      if (current()) setError(i18n.t(pluginMutationOutcome(cause) === 'unknown'
        ? 'uiCopy.app.connections.unknown' : 'uiCopy.app.connections.failed'));
    } finally { if (current()) { setBusy(false); controller = undefined; } }
  }
  async function cancelReview(closeAfter = false) {
    const pending = review();
    setReview(undefined);
    const currentGeneration = generation;
    if (pending && props.ownerScope && props.canManage) {
      await run(async (signal) => { await props.api.cancelConnectionReview({ plugin_instance_id: pending.plugin_instance_id, review_id: pending.review_id }, { signal }); });
    }
    if (closeAfter && currentGeneration === generation) props.onOpenChange(false);
  }
  createEffect(on(() => [props.open, props.ownerScope, props.item?.appInstanceID,
    props.authorityKey, props.item?.recoveryIdentity?.active_fingerprint, props.item?.managementRevision, props.canManage] as const,
  ([open, scope, id], previous) => {
    const sameOwner = previous && previous[0] === open && previous[1] === scope && previous[2] === id;
    generation += 1; controller?.abort(); controller = undefined;
    setReview(undefined); setBusy(false); setLoaded(false); setError(undefined);
    // IMPORTANT: Owner replacement discards a draft. Temporary permission or
    // transport loss only invalidates the review and current write admission.
    if (!sameOwner) { setConnections([]); setDrafts(new Map()); setConnectorID(''); }
    if (open && (!scope || !id)) { props.onOpenChange(false); return; }
    if (open && scope && id && props.authorityKey !== false) void run((signal, target, current) => refresh(signal, target, current, Boolean(sameOwner)));
  }));
  createEffect(on(() => props.refreshRevision, () => {
    // Review is a deliberate user decision; a header refresh cannot replace it.
    if (props.visible !== false && !review()) void run((signal, id, current) => refresh(signal, id, current));
  }, { defer: true }));
  onCleanup(() => { generation += 1; controller?.abort(); });

  function prepareReview() {
    if (!editable() || !selected() || !draft().destination.trim()) return;
    const connection = selected()!;
    const privatePrefixes = draft().prefixes.split(/[\s,]+/u).filter(Boolean);
    void run(async (signal, id, current) => {
      const result = await props.api.reviewConnection({
        plugin_instance_id: id, connector_id: connection.connector_id, destination: draft().destination.trim(),
        expected_revision: draft().revision,
        ...(draft().methods.length ? { http_methods: draft().methods as NonNullable<Review['http_methods']> } : {}),
        ...(privatePrefixes.length ? { private_prefixes: privatePrefixes } : {}),
        ...(connection.secret_ref ? { secret_ref: connection.secret_ref } : {}),
      }, { signal });
      if (!current()) return;
      const pending = result.review;
      if (pending.plugin_instance_id !== id || pending.connector_id !== connectorID() || pending.expected_revision !== draft().revision) {
        setError(i18n.t('uiCopy.app.connections.failed'));
        return;
      }
      setReview(pending);
    });
  }
  function mutate(kind: 'approve' | 'revoke') {
    const pending = review(); const connection = selected();
    if (!editable() || (kind === 'approve' ? !pending || reviewExpired() || !(Date.parse(pending.review_expires_at) > Date.now()) : !connection)) return;
    // A review is one-use even if the response is lost. Reconcile by listing;
    // never keep an approval button that can replay an uncertain write.
    setReview(undefined);
    void run(async (signal, id, current) => {
      let failure: unknown;
      try {
        if (kind === 'approve') await props.api.approveConnection({ plugin_instance_id: id, review_id: pending!.review_id }, { signal });
        else await props.api.revokeConnection({ plugin_instance_id: id, connector_id: connection!.connector_id, expected_revision: connection!.revision }, { signal });
      } catch (cause) { failure = cause; }
      if (current()) await refresh(signal, id, current, Boolean(failure));
      if (failure) throw failure;
    });
  }

  const body = () => <div class="space-y-4" data-app-connections aria-busy={busy()}>
      <Show when={busy() && !loaded()}><p role="status" class="text-sm text-muted-foreground">{i18n.t('common.status.loading')}</p></Show>
      <Show when={error()}>{(message) => <p role="alert" class="text-sm text-error">{message()}</p>}</Show>
      <Show when={!review()} fallback={<Show when={review()}>{(pending) => <>
        <dl class="grid min-w-0 gap-x-5 gap-y-1 text-sm [overflow-wrap:anywhere] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-y-3 [&_dt]:text-muted-foreground [&_dd]:mb-2 sm:[&_dd]:mb-0" data-connection-review>
          <dt>{i18n.t('uiCopy.app.connections.application')}</dt><dd>{props.item?.displayName} · {pending().plugin_instance_id}</dd>
          <dt>{i18n.t('uiCopy.app.connections.connector')}</dt><dd>{pending().connector_id}</dd>
          <dt>{i18n.t('uiCopy.app.connections.destination')}</dt><dd>{pending().destination}</dd>
          <dt>{i18n.t('uiCopy.app.connections.scope')}</dt><dd>{i18n.t(pending().scope === 'environment' ? 'uiCopy.app.connections.environment' : 'uiCopy.app.connections.user')}</dd>
          <Show when={pending().http_methods?.length}><dt>{i18n.t('uiCopy.app.connections.methods')}</dt><dd>{pending().http_methods?.join(', ')}</dd></Show>
          <Show when={pending().private_prefixes?.length}><dt>{i18n.t('uiCopy.app.connections.privatePrefixes')}</dt><dd>{pending().private_prefixes?.join(', ')}</dd></Show>
          <Show when={pending().secret_ref}><dt>{i18n.t('uiCopy.app.external.secretRefs')}</dt><dd>{pending().secret_ref}</dd></Show>
          <dt>{i18n.t('uiCopy.app.connections.expires')}</dt><dd>{date(pending().expires_at)}</dd>
          <dt>{i18n.t('uiCopy.app.connections.reviewExpires')}</dt><dd>{date(pending().review_expires_at)}</dd>
        </dl>
        <Show when={reviewExpired()}><p role="alert" class="text-sm text-destructive">{i18n.t('uiCopy.app.connections.reviewExpired')}</p></Show>
        <div class="flex flex-wrap justify-end gap-2">
          <Button class={PLUGIN_MOBILE_TOUCH_TARGET_CLASS} variant="outline" disabled={busy()} onClick={() => void cancelReview()}>{i18n.t('common.actions.cancel')}</Button>
          <Show when={!reviewExpired()} fallback={<Button class={PLUGIN_MOBILE_TOUCH_TARGET_CLASS} disabled={!editable()} onClick={() => { setReview(undefined); prepareReview(); }}>{i18n.t('uiCopy.app.connections.review')}</Button>}>
            <Button class={PLUGIN_MOBILE_TOUCH_TARGET_CLASS} disabled={!editable()} onClick={() => mutate('approve')}>{i18n.t('uiCopy.app.connections.approve')}</Button>
          </Show>
        </div>
      </>}</Show>}>
        <Show when={connectorOptions().length} fallback={<Show when={loaded() && !error()}><p class="text-sm text-muted-foreground">{i18n.t('uiCopy.app.connections.empty')}</p></Show>}>
          <SettingsList>
            <SettingRow title={i18n.t('uiCopy.app.connections.connector')} control={<SettingsSelect section="apps" active={props.visible !== false && props.open} class="w-full sm:w-64" ariaLabel={i18n.t('uiCopy.app.connections.connector')} value={connectorID()} disabled={busy()} onChange={id => setConnectorID(id)}
              options={connectorOptions()} />} />
            <SettingRow title={i18n.t('uiCopy.app.connections.destination')} control={<Input class="w-full sm:w-64" aria-label={i18n.t('uiCopy.app.connections.destination')} value={draft().destination} disabled={!editable()} onInput={(event) => edit({ destination: event.currentTarget.value })} />} />
            <SettingRow title={i18n.t('uiCopy.app.connections.privatePrefixes')} description={i18n.t('uiCopy.app.connections.privateHelp')} control={<Input class="w-full sm:w-64" aria-label={i18n.t('uiCopy.app.connections.privatePrefixes')} value={draft().prefixes} disabled={!editable()} onInput={(event) => edit({ prefixes: event.currentTarget.value })} />} />
            <Show when={declaration()?.httpMethods.length}><SettingRow title={i18n.t('uiCopy.app.connections.methods')} control={<div class="flex flex-wrap gap-3">
              <For each={declaration()?.httpMethods}>{method => <Checkbox label={method} disabled={!editable()} checked={draft().methods.includes(method)} onChange={checked => edit({ methods: checked ? [...draft().methods, method] : draft().methods.filter(entry => entry !== method) })} />}</For>
            </div>} /></Show>
          </SettingsList>
          <Show when={selected()?.expires_at}>{(expires) => <p class="text-xs text-muted-foreground">{i18n.t('uiCopy.app.connections.expires')}: {date(expires())}</p>}</Show>
        </Show>
        <div class="flex flex-wrap justify-end gap-2">
          <Show when={dirty()}><Button class={PLUGIN_MOBILE_TOUCH_TARGET_CLASS} variant="ghost" disabled={busy() || props.authorityKey === false} onClick={() => void run((signal, id, current) => refresh(signal, id, current, false))}>{i18n.t('filePreview.discardChanges')}</Button></Show>
          <Show when={!props.embedded || props.refreshRevision === undefined}><Button class={PLUGIN_MOBILE_TOUCH_TARGET_CLASS} variant="outline" loading={busy()} disabled={busy() || props.authorityKey === false} onClick={() => void run((signal, id, current) => refresh(signal, id, current))}>{i18n.t('common.actions.refresh')}</Button></Show>
          <Show when={selected()?.status === 'active'}><Button class={PLUGIN_MOBILE_TOUCH_TARGET_CLASS} variant="outline" disabled={!editable()} onClick={() => mutate('revoke')}>{i18n.t('uiCopy.app.connections.revoke')}</Button></Show>
          <Show when={declaration()?.configurable}><Button class={PLUGIN_MOBILE_TOUCH_TARGET_CLASS} disabled={!editable() || !selected() || !draft().destination.trim() || (declaration()?.transport === 'http' && !draft().methods.length)} onClick={prepareReview}>{i18n.t('uiCopy.app.connections.review')}</Button></Show>
        </div>
      </Show>
    </div>;
  // IMPORTANT: The author preview editor lives in the global Settings dialog.
  // This presentation reuses the same owner and review protocol, never a second store.
  if (props.embedded) return <section aria-label={i18n.t('uiCopy.app.connections.title')} hidden={!props.open || props.visible === false}>{body()}</section>;
  return <Dialog open={props.open && props.visible !== false} title={i18n.t('uiCopy.app.connections.title')}
    onOpenChange={(open) => { if (!open && !busy()) { void cancelReview(true); } }}>{body()}</Dialog>;
}
