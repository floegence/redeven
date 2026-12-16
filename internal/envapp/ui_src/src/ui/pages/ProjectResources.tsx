import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, Cloud, Database, ExternalLink, FileText, Layers, Link, Minus, Pencil, Plus, Settings } from '@floegence/floe-webapp-core/icons';
import type { AccessKind } from './projectAccess';
import { cloudKindKey, type CloudResource } from './ProjectSources';
import { ActivityBarProjectsIcon, ActivityBarTerminalIcon } from '../icons/ActivityBarDockIcons';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';

export type ProjectResourceBinding = { resource_owner: string; resource_id: string; added_at_ms: number };
type Resource = { resource_owner: 'managed_web_service' | 'container_service' | 'cloud'; resource_id: string; name: string; cloud?: CloudResource };
type ProjectReference = { id: string; name: string; archived: boolean };
const api = '/_redeven_proxy/api/projects';
const accessKinds = [
  {kind:'account',icon:Cloud,detail:'cloudHint'},
  {kind:'ssh',icon:ActivityBarTerminalIcon,detail:'sshHint'},
  {kind:'database',icon:Database,detail:'dbHint'},
] as const;
const accessKind = (record:CloudResource) => record.kind==='server' ? 'ssh' : record.kind==='database' ? 'database' : 'account';

export function ProjectResources(props: {
  project: string;
  onOpenProject: (id: string) => void;
  items: ProjectResourceBinding[];
  cloud: CloudResource[];
  canConnect: boolean;
  connect: (kind: AccessKind,trigger: HTMLButtonElement,resource?:CloudResource) => void;
  editCloud: (resource: CloudResource | undefined, trigger: HTMLButtonElement) => void;
  writable: boolean;
  busy: boolean;
  add: (values: { resource_owner: string; resource_id: string }) => Promise<boolean>;
  remove: (values: { resource_owner: string; resource_id: string }) => Promise<boolean>;
}) {
  const i18n = useI18n();
  const [services, setServices] = createSignal<Resource[]>([]);
  const catalog = createMemo<Resource[]>(() => [...props.cloud.map(cloud => ({ resource_owner:'cloud' as const, resource_id:cloud.id, name:cloud.name, cloud })), ...services()]);
  const [catalogState, setCatalogState] = createSignal<'loading' | 'ready' | 'error'>('loading');
  const [revision, refresh] = createSignal(0);
  const projectID = createMemo(() => props.project);
  const [linking, setLinking] = createSignal(false);
  const [projectLists, setProjectLists] = createSignal<Record<string, ProjectReference[]>>({});
  const [guides, setGuides] = createSignal<ReadonlySet<string>>(new Set());
  const [loadingLookups, setLoadingLookups] = createSignal<ReadonlySet<string>>(new Set());
  const [actionError, setActionError] = createSignal(false);
  const [lookupError, setLookupError] = createSignal(false);
  let sequence = 0;
  const resourceKey = (owner: string, id: string) => `${owner}\n${id}`;
  const toggleGuide = (key: string) => setGuides(current => {
    const next = new Set(current);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  createEffect(() => {
    projectID();
    setLinking(false); setProjectLists({}); setLoadingLookups(new Set<string>()); setGuides(new Set<string>());
    setServices([]);
    setActionError(false);
    setLookupError(false);
  });

  createEffect(() => {
    const project = projectID();
    revision();
    const current = ++sequence;
    setCatalogState('loading');
    void fetchSessionJSON<Resource[]>(`${api}/${project}/resources/catalog`, {}).then(items => {
      if (current !== sequence) return;
      setServices(items);
      setCatalogState('ready');
    }).catch(() => {
      if (current === sequence) setCatalogState('error');
    });
  });

  createEffect(() => {
    const current = new Set(props.items.map(item => resourceKey(item.resource_owner, item.resource_id)));
    setProjectLists(value => Object.fromEntries(Object.entries(value).filter(([key]) => current.has(key))));
    setLoadingLookups(value => new Set([...value].filter(key => current.has(key))));
    setGuides(value => new Set([...value].filter(key => current.has(key))));
  });

  const lookupPath = (item: ProjectResourceBinding) => `${api}/resources/${encodeURIComponent(item.resource_owner)}/${encodeURIComponent(item.resource_id)}/projects`;
  const bound = createMemo(() => new Set(props.items.map(item => resourceKey(item.resource_owner, item.resource_id))));
  const available = () => catalog().filter(item => !bound().has(resourceKey(item.resource_owner, item.resource_id)));
  const label = (item?: Resource) => item?.cloud?.connection ? `${item.cloud.provider} · ${item.cloud.connection.target}` : item?.cloud ? [i18n.t(cloudKindKey(item.cloud.kind)), item.cloud.provider, item.cloud.region,i18n.t(item.cloud.instructions ? 'projectSetup.custom' : 'projectAccess.record')].filter(Boolean).join(' · ')
    : !item ? '' : i18n.t(item.resource_owner === 'managed_web_service' ? 'projectInfrastructure.managedService' : 'projectInfrastructure.containerService');
  const submit = async (item: Resource) => {
    if (props.busy) return;
    const generation = sequence;
    setActionError(false);
    const saved = await props.add({ resource_owner: item.resource_owner, resource_id: item.resource_id });
    if (generation !== sequence) return;
    if (saved) setLinking(false);
    else setActionError(true);
  };
  const showProjects = async (item: ProjectResourceBinding) => {
    const key = resourceKey(item.resource_owner, item.resource_id);
    if (loadingLookups().has(key)) return;
    if (projectLists()[key]) {
      setProjectLists(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== key)));
      return;
    }
    const generation = sequence;
    setLoadingLookups(current => new Set([...current, key]));
    setLookupError(false);
    try {
      const result = await fetchSessionJSON<{ projects: ProjectReference[] }>(lookupPath(item), {});
      if (generation === sequence && bound().has(key)) setProjectLists(current => ({ ...current, [key]: result.projects.filter(project => project.id !== props.project) }));
    } catch {
      if (generation === sequence) setLookupError(true);
    } finally {
      if (generation === sequence) setLoadingLookups(current => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  };

  return <section class="pr-inventory pr-enter">
    <header class="flex-wrap"><h1>{i18n.t('projectInfrastructure.title')}</h1>
      <Show when={props.writable}><div class="flex flex-wrap items-center gap-2" classList={{invisible:!available().length}}>
        <Button size="sm" variant="outline" disabled={props.busy || catalogState() === 'loading' || !available().length} onClick={()=>{setActionError(false);setLinking(true);}}><Link size={14}/>{i18n.t('projectAccess.reuse')}</Button>
      </div></Show>
    </header>
    <Show when={props.writable}><div class="pr-access-kinds">
      <Show when={props.canConnect}><For each={accessKinds}>{entry=><button type="button" disabled={props.busy} aria-label={i18n.t(`projectAccess.${entry.kind}`)} onClick={event=>props.connect(entry.kind,event.currentTarget)}>
        <entry.icon size={19}/><span><strong>{i18n.t(`projectAccess.${entry.kind}`)}</strong><small>{i18n.t(`projectAccess.${entry.detail}`)}</small></span><ChevronRight size={14}/>
      </button>}</For></Show>
      <button type="button" disabled={props.busy} aria-label={i18n.t('projectSetup.custom')} onClick={event => props.editCloud(undefined,event.currentTarget)}>
        <FileText size={19}/><span><strong>{i18n.t('projectSetup.custom')}</strong><small>{i18n.t('projectSetup.customHint')}</small></span><ChevronRight size={14}/>
      </button>
    </div></Show>
    <Show when={lookupError()}><p role="alert" class="mb-3 text-sm text-destructive">{i18n.t('projectResourceProjectLookupFailed')}</p></Show>
    <Show when={props.writable && linking()}>
      <Dialog open title={i18n.t('projectAccess.reuse')} class="max-w-md" closeLabel={i18n.t('common.actions.close')} onOpenChange={open=>{if (!props.busy) setLinking(open);}}>
        <div class="pr-brief"><For each={available()} fallback={<p>{i18n.t('projectInfrastructure.allResourcesBound')}</p>}>{item=><button type="button" class="pr-reuse-row" disabled={props.busy} onClick={()=>void submit(item)}>
          <span>{item.name}<small>{label(item)}</small></span><Plus size={16}/>
        </button>}</For>
        <Show when={actionError()}><p role="alert">{i18n.t('projectInfrastructure.resourceActionFailed')}</p></Show></div>
      </Dialog>
    </Show>
    <For each={props.items} fallback={<p class="border-t border-border py-4 text-sm text-muted-foreground">{i18n.t('projectInfrastructure.noProjectResources')}</p>}>
      {item => {
        const key = () => resourceKey(item.resource_owner, item.resource_id);
        const resource = () => catalog().find(candidate => resourceKey(candidate.resource_owner, candidate.resource_id) === key());
        return <article>
          <div class="pr-asset">
            <Show when={resource()?.cloud?.connection} fallback={<Layers size={18}/>}>{connection => connection().driver==='ssh' ? <ActivityBarTerminalIcon size={18}/> : resource()?.cloud?.kind==='database' ? <Database size={18}/> : <Cloud size={18}/>}</Show>
            <div><strong>{resource()?.name ?? item.resource_id}</strong><small>{label(resource())}</small>
              <Show when={resource()?.cloud?.connection}>{connection=><small>{i18n.t('projectAccess.verified')} · {new Date(connection().verified_at_ms).toLocaleString(i18n.locale())}</small>}</Show>
            </div>
            <Show when={resource()?.cloud}>{record => <>
              <Show when={record().console_url}>{url => <a href={url()} title={i18n.t('projectSources.console')} aria-label={i18n.t('projectSources.console')} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /></a>}</Show>
              <Show when={record().connection && props.canConnect}><Button size="sm" variant="ghost" disabled={props.busy} title={i18n.t('projectAccess.manage')} aria-label={i18n.t('projectAccess.manage')} onClick={event => props.connect(accessKind(record()),event.currentTarget,record())}><Settings size={15}/></Button></Show>
              <Show when={props.writable && !record().connection}><Button size="sm" variant="ghost" disabled={props.busy} title={i18n.t('projectSetup.edit')} aria-label={i18n.t('projectSetup.edit')} onClick={event => props.editCloud(record(),event.currentTarget)}><Pencil size={15} /></Button></Show>
            </>}</Show>
            <Button size="sm" variant="ghost" title={i18n.t('projectInfrastructure.showProjects')} aria-label={i18n.t('projectInfrastructure.showProjects')} aria-expanded={!!projectLists()[key()]} aria-busy={loadingLookups().has(key())} disabled={loadingLookups().has(key())} onClick={() => void showProjects(item)}><ActivityBarProjectsIcon class="h-4 w-4" /></Button>
            <Show when={props.writable}><Button size="sm" variant="ghost" title={i18n.t('projectInfrastructure.removeResource')} aria-label={i18n.t('projectInfrastructure.removeResource')} disabled={props.busy} onClick={() => void props.remove({ resource_owner: item.resource_owner, resource_id: item.resource_id })}><Minus class="h-4 w-4" /></Button></Show>
          </div>
          <Show when={resource()?.cloud?.instructions}>{guide => <div class="pr-guide ml-7">
            <button type="button" aria-expanded={guides().has(key())} onClick={() => toggleGuide(key())}><ChevronRight size={14}/>{i18n.t('projectSetup.guide')}</button>
            <Show when={guides().has(key())}><p>{guide()}</p></Show>
          </div>}</Show>
          <Show when={loadingLookups().has(key())}><p role="status" class="ml-7 mt-2 text-xs text-muted-foreground">{i18n.t('common.status.loading')}</p></Show>
          <Show when={projectLists()[key()]}>{projects => <div class="ml-7 mt-2 flex flex-wrap gap-x-2 text-xs text-muted-foreground"><span>{i18n.t('projectInfrastructure.sharedWith')}:</span><Show when={projects().length > 0} fallback={<span>{i18n.t('projectInfrastructure.noSharedProjects')}</span>}><For each={projects()}>{project => <button type="button" class="text-foreground underline-offset-2 hover:underline" onClick={() => props.onOpenProject(project.id)}>{project.name}{project.archived ? ` (${i18n.t('projects.archived')})` : ''}</button>}</For></Show></div>}</Show>
        </article>;
      }}
    </For>
    <Show when={catalogState() === 'loading'}><p role="status" class="mt-3 text-sm text-muted-foreground">{i18n.t('common.status.loading')}</p></Show>
    <Show when={catalogState() === 'error'}><p role="alert" class="mt-3 text-sm text-destructive">{i18n.t('projectInfrastructure.resourceCatalogUnavailable')} <Button size="sm" variant="ghost" onClick={() => refresh(value => value+1)}>{i18n.t('common.actions.retry')}</Button></p></Show>
  </section>;
}
