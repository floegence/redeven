import { createSignal, createUniqueId, onCleanup, Show } from 'solid-js';
import { Button, Dropdown, Input } from '@floegence/floe-webapp-core/ui';
import { ArchiveIcon, Pencil } from '@floegence/floe-webapp-core/icons';
import { Pin, PinOff, SlidersHorizontal } from 'lucide-solid';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { fetchSessionJSON } from '../services/sessionHTTP';
import type { ProjectThread } from './projectConversations';

type Preference = 'pinned' | 'archived';
export type ThreadPreferences = Record<string,Preference>;

export function ProjectThreadOptions(props: {
  project: string;
  thread: ProjectThread;
  preference?: Preference;
  canArchive: boolean;
  change: (preference?: Preference) => void;
  refresh: () => void;
}) {
  const i18n = useI18n();
  const form = createUniqueId();
  const [title, setTitle] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const pinned = () => props.preference === 'pinned';
  const archived = () => props.preference === 'archived';
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  const menu = () => [
    {id:'rename',label:i18n.t('projectConversation.rename'),icon:() => <Pencil size={14}/>},
    ...archived() ? [] : [{id:'pin',label:i18n.t(pinned() ? 'projectConversation.unpin' : 'projectConversation.pin'),icon:() => pinned() ? <PinOff size={14}/> : <Pin size={14}/>}],
    ...props.canArchive || archived() ? [{id:'archive',label:i18n.t(archived() ? 'projects.restore' : 'projectConversation.archive'),icon:() => <ArchiveIcon size={14}/>} ] : [],
  ];
  function select(id: string) {
    if (id === 'pin') props.change(pinned() ? undefined : 'pinned');
    if (id === 'archive' && (archived() || props.canArchive)) props.change(archived() ? undefined : 'archived');
    if (id === 'rename') { setFailed(false); setTitle(props.thread.title); }
  }
  async function save() {
    const name = title()?.trim();
    if (!name || busy()) return;
    setBusy(true);
    setFailed(false);
    try {
      await fetchSessionJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(props.thread.thread_id), {
        method:'PATCH',signal:abort.signal,headers:{'X-Redeven-Project-ID':props.project},body:JSON.stringify({title:name}),
      });
      if (abort.signal.aborted) return;
      setTitle(undefined);
      props.refresh();
    } catch {
      if (!abort.signal.aborted) setFailed(true);
    } finally { setBusy(false); }
  }
  return <>
    <span class="pr-thread-options"><Dropdown align="end" triggerClass="pr-icon" triggerAriaLabel={i18n.t('projectConversation.options')}
      trigger={pinned() ? <Pin size={13}/> : <SlidersHorizontal size={13}/>} items={menu} onSelect={select} /></span>
    <Show when={title() !== undefined}><Dialog open title={i18n.t('projectConversation.rename')} class="max-w-sm"
      closeLabel={i18n.t('common.actions.close')} onOpenChange={open => { if (!open && !busy()) setTitle(undefined); }}
      footer={<><Button size="sm" variant="outline" disabled={busy()} onClick={() => setTitle(undefined)}>{i18n.t('common.actions.cancel')}</Button>
        <Button type="submit" form={form} size="sm" disabled={!title()?.trim() || busy()} loading={busy()}>{i18n.t('common.actions.save')}</Button></>}>
      <form id={form} onSubmit={event => {event.preventDefault(); void save();}}>
        <Input size="sm" data-floe-autofocus required maxlength={120} aria-label={i18n.t('projects.name')} value={title()} onInput={event => setTitle(event.currentTarget.value)} />
        <Show when={failed()}><p role="alert">{i18n.t('projects.writeFailed')}</p></Show>
      </form>
    </Dialog></Show>
  </>;
}
