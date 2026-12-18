import { createSignal, For, onCleanup, Show } from 'solid-js';
import { Button, Textarea } from '@floegence/floe-webapp-core/ui';
import { editDocument, projectExecution } from '../i18n/locales/projectExecution';
import { Download, ExternalLink, FileText, Files, FolderOpen, Link, Minus, Plus } from '@floegence/floe-webapp-core/icons';
import { Dialog } from '../primitives/EnvAppModal';
import { ProjectEmpty, ProjectMaterialsIcon } from './ProjectChrome';
import { useEnvContext } from './EnvContext';
import { useI18n } from '../i18n';
import { fetchSessionHTTP } from '../services/sessionHTTP';
import { downloadMaterial } from './projectMaterialTransfer';
import { formatStorageBytes } from './settings/storageOverview';

export type ProjectMaterial = { id: string; kind: 'document' | 'link' | 'upload' | 'file' | 'directory'; name: string; url?: string; path?: string; size: number; sha256?: string };

export function ProjectMaterials(props: {
  project: string; items: ProjectMaterial[]; writable: boolean; busy: boolean; add?: (trigger: HTMLButtonElement) => void; remove: (id: string) => Promise<boolean>; revise:(item:ProjectMaterial,text:string)=>Promise<boolean>;
}) {
  const i18n = useI18n();
  const env = useEnvContext();
  const [error, setError] = createSignal(false);
  const labels=()=>projectExecution[i18n.locale()];
  const [preview, setPreview] = createSignal<{ item: ProjectMaterial; text: string }>();
  const [draft,setDraft]=createSignal<string>();
  const [removing,setRemoving]=createSignal<ProjectMaterial>();
  const [saveFailed,setSaveFailed]=createSignal(false);
  const [reading, setReading] = createSignal('');
  let live = true;
  let readSequence = 0;
  let download: AbortController | undefined;
  onCleanup(() => { live = false; readSequence++; download?.abort(); });
  async function open(item: ProjectMaterial) {
    const sequence = ++readSequence;
    download?.abort();
    setReading(item.id);
    setError(false);
    if (item.kind === 'document') setPreview({item, text:''});
    try {
      if (item.path) {
        if (item.kind === 'directory') await env.openFileBrowserAtPath(item.path, {title:item.name});
        else await env.openFilePreview({id:item.path, name:item.path.split('/').at(-1) || item.name, path:item.path, type:'file'});
        return;
      }
      if (item.kind === 'document') {
        const response = await fetchSessionHTTP(`/_redeven_proxy/api/projects/${props.project}/materials/${item.id}`);
        if (!response.ok) throw new Error();
        const body = await response.text();
        if (live && sequence === readSequence) setPreview({ item, text: body });
      } else {
        download = new AbortController();
        const blob = await downloadMaterial(props.project,item,download.signal);
        if (!live || sequence !== readSequence) return;
        const target = document.createElement('a');
        const url = URL.createObjectURL(blob);
        target.href = url; target.download = item.name; target.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch { if (live && sequence === readSequence) setError(true); }
    finally { if (live && sequence === readSequence) setReading(''); }
  }
  function closePreview() { readSequence++; setReading(''); setError(false); setPreview(); setDraft(); setSaveFailed(false); }
  async function save() {
    const current=preview();
    const text=draft();
    if(!current || text===undefined || props.busy || !props.writable) return;
    if(await props.revise(current.item,text)) closePreview(); else setSaveFailed(true);
  }
  function downloadDocument() {
    const current=preview();
    if(!current) return;
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([current.text],{type:'text/plain;charset=utf-8'}));
    link.download=current.item.name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  return <section class="pr-inventory pr-files pr-enter">
    <header><h1>{i18n.t('projectAssets.materials')}</h1><Show when={props.writable && props.add}><div class="pr-file-actions"><Button size="sm" variant="outline" onClick={event => {closePreview(); props.add?.(event.currentTarget);}}><Plus size={14} />{i18n.t('projectAssets.add')}</Button></div></Show></header>
    <Show when={!props.items.length}><ProjectEmpty title={i18n.t('projectAssets.empty')} icon={<ProjectMaterialsIcon size={26} />} /></Show>
    <Show when={error() && !preview()}><p role="alert">{i18n.t('projectAssets.failed')}</p></Show>
    <For each={props.items}>{item => <div class="pr-asset">
      {item.kind === 'link' ? <Link size={18} /> : item.kind === 'directory' ? <FolderOpen size={18} /> : item.kind === 'document' ? <FileText size={18} /> : <Files size={18} />}
      <div><strong>{item.name}</strong><small class="truncate" title={item.url || item.path}>
        <Show when={item.path} fallback={item.url || (item.kind === 'upload' ? formatStorageBytes(item.size,i18n.locale()) : i18n.t(item.kind === 'file' || item.kind === 'directory' ? `projectSources.${item.kind}` : `projectAssets.${item.kind}`))}>
          <bdi dir="ltr">{item.path}</bdi>
        </Show>
      </small></div>
      <Show when={item.kind === 'link'} fallback={
        <Button size="sm" variant="ghost" class="pr-file-icon" title={i18n.t(item.kind === 'upload' ? 'uiCopy.chat.download' : 'common.actions.open')}
          loading={item.kind === 'upload' && reading() === item.id} onClick={event => {event.currentTarget.focus(); void open(item);}}>
          <Show when={item.kind === 'upload'} fallback={<ExternalLink size={15} />}><Download size={15} /></Show>
          <span>{i18n.t(item.kind === 'upload' ? 'uiCopy.chat.download' : 'common.actions.open')}</span>
        </Button>
      }><a class="pr-file-icon" href={item.url} title={i18n.t('common.actions.open')} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /><span>{i18n.t('common.actions.open')}</span></a></Show>
      <Show when={props.writable}><Button variant="ghost" class="pr-file-icon" size="sm" disabled={props.busy} aria-label={i18n.t('projectInfrastructure.removeResource')} title={i18n.t('projectInfrastructure.removeResource')} onClick={() => setRemoving(item)}><Minus size={15} /></Button></Show>
    </div>}</For>
    <Dialog open={!!removing()} onOpenChange={visible=>{if(!visible && !props.busy)setRemoving();}} title={removing()?.name ?? ''} closeLabel={i18n.t('common.actions.close')} class="max-w-sm"
      footer={<><Button size="sm" variant="ghost" disabled={props.busy} onClick={()=>setRemoving()}>{i18n.t('common.actions.cancel')}</Button><Button size="sm" loading={props.busy} onClick={async()=>{const row=removing();if(row && await props.remove(row.id))setRemoving();}}>{i18n.t('common.actions.confirm')}</Button></>}>
      <p>{labels().remove}</p>
    </Dialog>
    <Dialog open={!!preview()} onOpenChange={visible => {if (!visible && !props.busy) closePreview();}} title={preview()?.item.name ?? ''} closeLabel={i18n.t('common.actions.close')} class="max-w-2xl"
      footer={<Show when={!reading() && !error()}><Show when={draft()===undefined} fallback={<>
        <Button size="sm" variant="ghost" disabled={props.busy} onClick={()=>{setDraft();setSaveFailed(false);}}>{i18n.t('common.actions.cancel')}</Button>
        <Button size="sm" loading={props.busy} disabled={draft()===preview()?.text} onClick={()=>void save()}>{i18n.t('common.actions.save')}</Button>
      </>}><Button size="sm" variant="ghost" onClick={downloadDocument}><Download size={14}/>{i18n.t('uiCopy.chat.download')}</Button><Show when={props.writable && preview()?.item.sha256}><Button size="sm" onClick={()=>setDraft(preview()?.text)}>{editDocument[i18n.locale()]}</Button></Show></Show></Show>}>
      <Show when={!reading()} fallback={<p role="status">{i18n.t('common.status.loading')}</p>}>
        <Show when={!error()} fallback={<p role="alert">{i18n.t('projectAssets.failed')}</p>}>
          <code class="text-xs text-muted-foreground" title={preview()?.item.sha256}>{preview()?.item.sha256?.slice(0,12)}</code>
          <Show when={draft()===undefined} fallback={<Textarea class="mt-2" rows={14} aria-label={preview()?.item.name} value={draft() ?? ''} disabled={props.busy} onInput={event=>setDraft(event.currentTarget.value)} />}><div class="pr-document">{preview()?.text}</div></Show>
          <Show when={saveFailed()}><p role="alert">{labels().saveError}</p></Show>
        </Show>
      </Show>
    </Dialog>
  </section>;
}
