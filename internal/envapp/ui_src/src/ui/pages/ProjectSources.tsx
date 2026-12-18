import { createSignal, createUniqueId, For, type JSX, onCleanup, Show } from 'solid-js';
import { Button, Input, SegmentedControl, Textarea } from '@floegence/floe-webapp-core/ui';
import { FileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import { ProjectDirectoryPicker, ProjectFilePicker } from './ProjectPicker';
import { CheckCircle, ChevronDown, Cloud, Database, FileText, FolderOpen, GitBranch, Layers, Link, Pencil, Plus, Upload, X, Zap } from '@floegence/floe-webapp-core/icons';
import { Cable, PanelRight, Puzzle } from 'lucide-solid';
import { formatStorageBytes } from './settings/storageOverview';
import { MaterialTransfer } from './projectMaterialTransfer';
import { extensionGroups, type ExtensionGroup } from './ProjectRoleExtensions';
import type { AccessKind } from './projectAccess';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ActivityBarTerminalIcon } from '../icons/ActivityBarDockIcons';
import { Dialog } from '../primitives/EnvAppModal';
import { useEnvFilesystemPicker } from '../services/filesystemPicker';
import { ProjectMaterialsIcon, ProjectSelect, type Feature } from './ProjectChrome';
import type { ProjectMaterial } from './ProjectMaterials';

const cloudKinds = ['server', 'database', 'middleware', 'cdn', 'dns', 'storage', 'kubernetes', 'other'] as const;
function uploadName(file?: File) {
  const characters = Array.from(file?.name.trim() ?? '');
  return characters.length > 160 ? `${characters.slice(0, 135).join('')}…${characters.slice(-24).join('')}` : characters.join('');
}
function UploadFileLabel(props: {file:File; size:string}) {
  const name = () => props.file.name;
  const split = () => {
    const index = name().lastIndexOf('.');
    return index > 0 && name().length - index <= 12 ? index : name().length;
  };
  return <>
    <FileItemIcon item={{name:name(),type:'file'}} size={22} />
    <div class="min-w-0">
      <strong title={name()}><span>{name().slice(0,split())}</span>{name().slice(split())}</strong>
      <small>{props.size}</small>
    </div>
  </>;
}
export type CloudResource = { id: string; name: string; kind: typeof cloudKinds[number] | 'account'; provider: string; region: string; console_url: string; instructions?: string; revision: number; connection?: {driver:string;target:string;verified_at_ms:number} };
export const cloudKindKey = (kind: CloudResource['kind']) => kind === 'account' ? 'projectAccess.account' : `projectSources.${kind === 'other' ? 'miscellaneous' : kind}` as const;
export type SourceTarget = { kind: 'extensions'; group: ExtensionGroup } | { kind: 'access'; access: AccessKind; resource?: CloudResource } | { kind: 'cloud'; resource?: CloudResource } | { kind: 'remote'; saved?: {id:string; name:string; url:string} } | { kind: ProjectMaterial['kind'] };
export type SourceActions = {
  canConnect: boolean;
  add: (target: SourceTarget, trigger: HTMLButtonElement) => void;
  manage: (feature: Feature) => void;
  count: (feature: Feature) => number | undefined;
  preview: (feature: Feature) => string;
  link: (trigger: HTMLButtonElement) => void;
  channels?: () => void;
};

const sourceGroups = {
  repositories: ['repository', 'remote'],
  materials: ['file', 'directory', 'upload', 'link', 'document'],
} as const;
const sourceIcons = {repository: FolderOpen, remote: Link, file: FileText, directory: FolderOpen, upload: Upload, link: Link, document: Pencil};

export function ProjectSourceActions(props: Pick<SourceActions,'add'|'link'> & {
  group: keyof typeof sourceGroups;
  repositoryLabel?: 'projectKickoff.link' | 'projects.addRepo';
  disabled?: boolean;
}) {
  const i18n = useI18n();
  return <For each={sourceGroups[props.group]}>{action => {
    const Icon = sourceIcons[action];
    return <button type="button" disabled={props.disabled} onClick={event => action === 'repository' ? props.link(event.currentTarget) : props.add({kind:action}, event.currentTarget)}>
      <Icon size={15} /><span>{i18n.t(action === 'repository' ? props.repositoryLabel ?? 'projectKickoff.link' : action === 'document' ? 'projectAssets.document' : `projectSources.${action}`)}</span>
    </button>;
  }}</For>;
}

export function ProjectSources(props: SourceActions & {starter?: JSX.Element}) {
  const i18n = useI18n();
  const [expanded, setExpanded] = createSignal('');
  const panel = createUniqueId();
  let trigger: HTMLButtonElement | undefined;
  function manage(feature: Feature) {
    trigger?.focus({preventScroll:true});
    setExpanded('');
    props.manage(feature);
  }
  const closePanel = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !expanded()) return;
    event.preventDefault();
    event.stopPropagation();
    setExpanded('');
    trigger?.focus();
  };
  const choices = [
    { id: 'repositories', icon: GitBranch, label: 'projectReview.repositories' },
    { id: 'materials', icon: ProjectMaterialsIcon, label: 'projectAssets.add' },
    { id: 'resources', icon: Layers, label: 'projectReview.services' },
  ] as const;
  const rows = [
    { id: 'repositories', title: 'projects.repositoryContext' },
    { id: 'materials', title: 'projects.materials' },
    { id: 'resources', title: 'projectInfrastructure.title' },
    { id: 'extensions', title: 'projectSetup.extensions' },
  ] as const;
  const extensions = {skills: Zap, mcp_connections: Cable, agent_plugins: Puzzle};
  const accessChoices = [{kind:'account',icon:Cloud}, {kind:'ssh',icon:ActivityBarTerminalIcon}, {kind:'database',icon:Database}] as const;
  return <div class="pr-sources" onKeyDown={closePanel}>
    <div class="pr-source-choices">{props.starter}<For each={choices}>{choice => {
      const count = () => choice.id === 'resources'
        ? (props.count('resources') ?? 0) + (props.count('extensions') ?? 0) + (props.count('apps') ?? 0)
        : props.count(choice.id);
      return <button type="button" data-source={choice.id} aria-controls={panel} aria-expanded={expanded() === choice.id}
        onClick={event => {
          trigger = event.currentTarget;
          setExpanded(current => current === choice.id ? '' : choice.id);
        }}>
        <choice.icon size={15} />{i18n.t(choice.label)}<Show when={count()}><span class="pr-source-count" aria-hidden="true">{count()}</span></Show><ChevronDown size={12} />
      </button>;
    }}</For></div>
    <div id={panel} class="pr-source-panel" hidden={!expanded()}>
    <For each={rows}>{row => <Show when={expanded() === (row.id === 'extensions' ? 'resources' : row.id)}><div class="pr-source-row">
      <button type="button" class="pr-source-title" title={i18n.t('projectPanels.show')} onClick={() => manage(row.id)}>
        {i18n.t(row.title)}<Show when={props.count(row.id)}><span aria-live="polite">{props.count(row.id)}</span></Show>
        <Show when={props.preview(row.id)}>{names => <small class="truncate" title={names()}>{names()}</small>}</Show>
        <PanelRight size={14} />
      </button>
      <div class="pr-source-actions">
        <Show when={row.id === 'resources'}>
          <Show when={props.canConnect}><For each={accessChoices}>{choice => <button type="button" onClick={event => props.add({kind:'access',access:choice.kind},event.currentTarget)}>
            <choice.icon size={15} />{i18n.t(`projectAccess.${choice.kind}`)}
          </button>}</For></Show>
          <button type="button" onClick={event=>props.add({kind:'cloud'},event.currentTarget)}><Plus size={15} />{i18n.t('projectSetup.custom')}</button>
        </Show>
        <Show when={row.id === 'extensions' && props.canConnect}><For each={extensionGroups}>{group => {
          const Icon = extensions[group.key];
          return <button type="button" onClick={event => props.add({kind:'extensions',group:group.key},event.currentTarget)}><Icon size={15} />{i18n.t(group.label)}</button>;
        }}</For></Show>
        {(row.id === 'repositories' || row.id === 'materials') && <ProjectSourceActions group={row.id} link={props.link} add={props.add} />}
      </div>
    </div></Show>}</For>
    <Show when={expanded() === 'resources'}><div class="pr-source-actions pr-source-more">
      <button type="button" onClick={() => manage('apps')}>{i18n.t('projectApps.title')}<PanelRight size={14} /></button>
      <Show when={props.channels}><button type="button" onClick={() => props.channels?.()}>{i18n.t('projectChannels.title')}</button></Show>
    </div></Show>
    </div>
  </div>;
}

export function LocalSourcePicker(props: { directory: boolean; path: string; choose: (path: string) => void; label?: string }) {
  const i18n = useI18n();
  const picker = useEnvFilesystemPicker();
  const [open, setOpen] = createSignal(false);
  const title = () => i18n.t(props.directory ? 'containers.run.chooseHostFolder' : 'containers.run.chooseHostFile');
  const select = (path: string) => { if (path) props.choose(path); setOpen(false); };
  const options = { get open() { return open(); }, onOpenChange: setOpen, get title() { return title(); },
    confirmText: i18n.t('common.actions.confirm'), cancelText: i18n.t('common.actions.cancel') };
  return <div class="grid min-w-0 gap-1.5">
    <span>{props.label ?? title()}</span>
    <div class="flex min-w-0 items-center gap-2">
      <div class="min-w-0 flex-1"><Input size="sm" required aria-label={props.label ?? title()} value={props.path} onInput={event => props.choose(event.currentTarget.value)} /></div>
      <Button type="button" variant="outline" size="sm" title={title()} aria-label={title()} onClick={() => setOpen(true)}><FolderOpen size={16} /></Button>
    </div>
    <Show when={props.directory} fallback={<ProjectFilePicker {...picker} {...options} selectionMode="single" initialSelectedPaths={[]} onSelect={paths => select(paths[0])} />}>
      <ProjectDirectoryPicker {...picker} {...options} initialPath={props.path || undefined} onSelect={select} />
    </Show>
  </div>;
}

export function ProjectSourceDialog(props: {
  target: Exclude<SourceTarget,{kind:'access'|'extensions'}>; busy: boolean; close: () => void;
  project: string; revision: number; canExecute: boolean; refresh: () => void;
  openTerminal: (id:string) => void; registered: (id:string) => boolean;
  save: (action: string, values: Record<string, unknown>, method?: string) => Promise<boolean>;
}) {
  const i18n = useI18n();
  const initial = props.target;
  const remote = initial.kind === 'remote';
  const savedLink = initial.kind === 'remote' ? initial.saved : undefined;
  const [mode, setMode] = createSignal(remote && props.canExecute ? 'clone' : 'link');
  const switchMode = (value:string) => {
    if (busy() || value === mode()) return;
    setMode(value);
    setError(false);
    setCloneError();
  };
  const cloning = () => remote && mode() === 'clone';
  const [parent, setParent] = createSignal('');
  const [folder, setFolder] = createSignal<string>();
  const [cloned, setCloned] = createSignal<{id:string; name:string; path:string}>();
  const [cloneError, setCloneError] = createSignal<EnvAppTranslationKey>();
  let pending: AbortController | undefined;
  let request: {key:string; id:string} | undefined;
  const cloud = initial.kind === 'cloud';
  const resource = initial.kind === 'cloud' ? initial.resource : undefined;
  const formID = createUniqueId();
  const [kind, setKind] = createSignal<ProjectMaterial['kind']>(initial.kind === 'cloud' || initial.kind === 'remote' ? 'document' : initial.kind);
  const [category, setCategory] = createSignal<CloudResource['kind']>(resource?.kind ?? 'other');
  const [guide, setGuide] = createSignal(resource?.instructions ?? '');
  const [provider, setProvider] = createSignal(resource?.provider ?? '');
  const [region, setRegion] = createSignal(resource?.region ?? '');
  const [name, setName] = createSignal(resource?.name ?? '');
  const [address, setAddress] = createSignal(savedLink?.url ?? resource?.console_url ?? '');
  const [file, setFile] = createSignal<File>();
  const [dragging, setDragging] = createSignal(false);
  const [multiple, setMultiple] = createSignal(false);
  const [received, setReceived] = createSignal(0);
  const [confirming, setConfirming] = createSignal(false);
  const [uncertain, setUncertain] = createSignal(false);
  let fileInput!: HTMLInputElement;
  let transfer: MaterialTransfer | undefined;
  const uploading = () => kind() === 'upload';
  const progress = () => Math.min(100,Math.floor(100 * received() / (file()?.size || 1)));
  const formatSize = (bytes:number) => formatStorageBytes(bytes,i18n.locale());
  const [error, setError] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  const local = () => kind() === 'file' || kind() === 'directory';
  const busy = () => props.busy || submitting();
  const title = () => i18n.t(remote ? 'projectSources.remote' : resource ? 'projectSetup.edit' : cloud ? 'projectSetup.custom' : initial.kind === 'upload' ? 'projectSources.upload' : 'projectAssets.add');
  const suggestedName = () => {
    if (cloud) {
      const firstLine = Array.from(guide().trim().split(/\r?\n/, 1)[0] ?? '');
      return firstLine.length > 56 ? `${firstLine.slice(0, 55).join('')}…` : firstLine.join('');
    }
    if (kind() === 'upload') return uploadName(file());
    if (local()) return address().trim().split('/').filter(Boolean).at(-1);
    if (remote || kind() === 'link') {
      try {
        const url = new URL(address().trim());
        return remote ? decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? '').replace(/\.git$/, '') : url.hostname;
      } catch { return ''; }
    }
    return '';
  };
  const directory = () => folder() ?? suggestedName() ?? '';
  const displayName = () => cloning() ? savedLink?.name ?? directory().trim() : name().trim() || suggestedName()?.trim();
  const destination = () => parent().trim().replace(/\/+$/, '') + '/' + directory();
  const invalidDirectory = () => !directory().trim() || directory().trim() !== directory() || /[/\\:]|\p{Cc}/u.test(directory()) || ['.', '..', '.git'].includes(directory().toLowerCase()) || Array.from(directory()).length > 160 || new TextEncoder().encode(directory()).length > 255;
  const invalidURL = () => {
    const raw = address().trim();
    if (!raw || !(cloud || remote || kind() === 'link')) return false;
    try {
      const url = new URL(raw);
      if (url.username || url.password || /[\\\s]/.test(raw)) return true;
      if (!cloud && !remote) return !['https:', 'http:'].includes(url.protocol);
      return url.protocol !== 'https:' || raw.includes('?') || (remote && (!raw.startsWith('https://') || raw.includes('#') || url.pathname === '/'));
    } catch { return true; }
  };
  const valid = () => displayName() && !invalidURL() && (!cloning() || (props.canExecute && parent().trim() && !invalidDirectory())) && (cloud || (uploading() ? file() && !multiple() && !!name().trim() : !!address().trim()));
  let mounted = true;
  onCleanup(() => { mounted = false; pending?.abort(); });
  function chooseFile(files?:FileList | null) {
    if (busy() || uncertain()) return;
    setMultiple(!!files && files.length !== 1);
    if (files && files.length !== 1) return;
    const selected = files?.[0];
    if (!selected || !name().trim() || name() === uploadName(file())) setName(uploadName(selected));
    setFile(selected);
    setReceived(0);
    setError(false);
  }
  async function upload() {
    const selected = file();
    if (!selected) return;
    transfer ??= new MaterialTransfer(props.project,selected,name().trim(),props.revision);
    const attempt = transfer;
    const controller = new AbortController();
    pending = controller;
    setConfirming(attempt.confirming);
    try {
      await attempt.send(controller.signal,offset => {setReceived(offset);setConfirming(offset === selected.size);});
      if (mounted) { props.refresh(); props.close(); }
    } catch (cause) {
      const status = (cause as {status?:number}).status;
      const unknown = attempt.confirming && (!status || status < 400 || status >= 500);
      if (!unknown) { void attempt.discard(); transfer = undefined; }
      if (!mounted) return;
      if (controller.signal.aborted && !attempt.confirming) { props.close(); return; }
      setUncertain(unknown);
      setError(true);
      if (unknown || status === 409) props.refresh();
      if (!unknown) setReceived(0);
    } finally { pending = undefined; setConfirming(false); }
  }
  function cancel() {
    if (!busy()) props.close();
    else if (!confirming()) pending?.abort();
  }
  async function clone() {
    const body = {remote_url:address().trim(), remote_id:savedLink?.id, name:displayName(), parent:parent().trim(), folder:directory(), revision:props.revision};
    const key = JSON.stringify(body);
    if (request?.key !== key) request = {key,id:crypto.randomUUID()};
    pending = new AbortController();
    setCloneError();
    try {
      const repo = await fetchSessionJSON<{id:string; name:string; path:string}>(`/_redeven_proxy/api/projects/${props.project}/clone`, {
        method:'POST', headers:{'X-Redeven-Project-ID':props.project}, signal:pending.signal, body:JSON.stringify({...body, request_id:request.id}),
      });
      if (mounted) { setCloned(repo); props.refresh(); }
    } catch (cause) {
      if (!mounted) return;
      const status = (cause as {status?:number})?.status;
      const reasons: Record<number,EnvAppTranslationKey> = {400:'projectClone.invalid',403:'projectClone.denied',409:'projectClone.exists',412:'projectClone.changed',422:'projectClone.overlap',424:'projectClone.failed',504:'projectClone.failed'};
      const reason = status && reasons[status] || 'projectClone.unknown';
      setCloneError(reason);
      if (reason === 'projectClone.unknown' || status === 412) props.refresh();
    } finally { pending = undefined; }
  }
  async function save() {
    if (busy() || !valid()) return;
    setSubmitting(true); setError(false);
    try {
      if (cloning()) { await clone(); return; }
      if (uploading()) { await upload(); return; }
      const values: Record<string, unknown> = {name:displayName()};
      if (remote) values.remote_url = address().trim();
      else if (cloud) values.cloud = {kind:category(), instructions:guide().trim(), provider:provider().trim(), region:region().trim(), console_url:address().trim(), revision:resource?.revision ?? 0};
      else values.material = {kind:kind(), [local() ? 'path' : kind() === 'link' ? 'url' : 'text']:kind() === 'document' ? address() : address().trim()};
      if (!mounted) return;
      const saved = await props.save(remote ? 'remotes' : resource ? `cloud/${resource.id}` : cloud ? 'cloud' : 'materials', values, resource ? 'PATCH' : 'POST');
      if (mounted) { if (saved) props.close(); else setError(true); }
    } catch { if (mounted) setError(true); } finally { if (mounted) setSubmitting(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open) cancel(); }} title={cloned() ? i18n.t('projectClone.ready') : title()} closeLabel={i18n.t('common.actions.close')} class="max-w-md" footer={<Show when={cloned()} fallback={<>
    <Button variant="outline" size="sm" disabled={busy() && ((!uploading() && !cloning()) || confirming())} onClick={cancel}>{i18n.t(uncertain() ? 'common.actions.close' : 'common.actions.cancel')}</Button>
    <Button type="submit" form={formID} size="sm" disabled={busy() || !valid()} loading={busy()}>{i18n.t(cloning() ? busy() ? 'projectClone.running' : 'projectClone.confirm' : uploading() ? error() ? 'common.actions.retry' : 'projectAssets.send' : 'common.actions.save')}</Button>
  </>}>{repo => <>
    <Button variant="outline" size="sm" onClick={props.close}>{i18n.t('common.actions.close')}</Button>
    <Button size="sm" disabled={!props.canExecute || !props.registered(repo().id)} onClick={() => props.openTerminal(repo().id)}><ActivityBarTerminalIcon size={15} />{i18n.t('git.changes.openInTerminal')}</Button>
  </>}</Show>}>
    <Show when={cloned()}>{repo => <div class="pr-brief" role="status"><div class="flex min-w-0 items-center gap-2 font-medium"><CheckCircle size={16} /><span class="break-all">{repo().name}</span></div><code class="pr-brief-path">{repo().path}</code><p>{i18n.t('projectClone.next')}</p></div>}</Show>
    <Show when={!cloned()}><form id={formID} onSubmit={event => {event.preventDefault(); void save();}} onInput={() => setCloneError()}><fieldset class="pr-brief" disabled={busy()}>
    <Show when={remote && props.canExecute && !savedLink}>
      <SegmentedControl class="pr-clone-mode" aria-label={title()} role="radiogroup" size="md" value={mode()} disabled={busy()} onChange={switchMode}
        onKeyDown={event => {
          if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
          event.preventDefault();
          switchMode(event.key === 'Home' ? 'clone' : event.key === 'End' || cloning() ? 'link' : 'clone');
          event.currentTarget.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus();
        }}
        options={[{value:'clone',label:i18n.t('projectClone.clone'),icon:GitBranch},{value:'link',label:i18n.t('projectClone.link'),icon:Link}]} />
    </Show>
    <Show when={!remote && !cloud && initial.kind !== 'upload'}>
      <ProjectSelect value={kind()} ariaLabel={i18n.t('projectAssets.materials')} disabled={busy() || uncertain()}
        options={(['document','link','upload','file','directory'] as const).map(type => ({value:type,label:i18n.t(type === 'file' || type === 'directory' ? `projectSources.${type}` : `projectAssets.${type}`)}))}
        onChange={value => {if (uploading() || value === 'upload') setName(''); setKind(value as ProjectMaterial['kind']); setAddress(''); setFile(); setMultiple(false); setError(false);}} />
    </Show>
    <Show when={uploading()}>
      <input type="file" hidden ref={fileInput} onChange={event => {if (event.currentTarget.files?.length) chooseFile(event.currentTarget.files); event.currentTarget.value='';}} />
      <div class="pr-upload" classList={{'is-dragging':dragging()}} onDragOver={event => { event.preventDefault(); if (!busy() && !uncertain()) setDragging(true); }}
        onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
        onDrop={event => {event.preventDefault();setDragging(false);chooseFile(event.dataTransfer?.files);}}>
        <Show when={file()} fallback={<button class="pr-upload-drop" type="button" data-floe-autofocus onClick={() => fileInput.click()}>
          <Upload size={23} /><strong>{i18n.t('projectAssets.choose')}</strong><span>{i18n.t('projectAssets.drop')}</span>
        </button>}>{selected => <div class="pr-upload-selection">
          <UploadFileLabel file={selected()} size={formatSize(selected().size)} />
          <Show when={!busy() && !uncertain()}>
            <Button type="button" size="sm" variant="ghost" onClick={() => fileInput.click()}>{i18n.t('projectAssets.replace')}</Button>
            <Button type="button" size="sm" variant="ghost" aria-label={i18n.t('projectAssets.remove')} title={i18n.t('projectAssets.remove')} onClick={() => chooseFile()}><X size={15} /></Button>
          </Show>
        </div>}</Show>
      </div>
      <Show when={multiple()}><p role="alert">{i18n.t('projectAssets.single')}</p></Show>
      <Show when={submitting()}><div class="pr-upload-progress">
        <progress max="100" value={confirming() ? 100 : progress()} aria-label={i18n.t('projectSources.upload')} />
        <span role="status">{confirming() ? i18n.t('projectAssets.verifying') : `${formatSize(received())} / ${formatSize(file()!.size)}`}</span><span>{confirming() ? 100 : progress()}%</span>
      </div></Show>
    </Show>
    <Show when={local()}><LocalSourcePicker directory={kind() === 'directory'} path={address()} choose={setAddress} /></Show>
    <Show when={remote || kind() === 'link'}><label>{i18n.t('projectAssets.link')}<Input type="url" data-floe-autofocus required size="sm" readOnly={!!savedLink} placeholder={remote ? 'https://github.com/owner/repo.git' : undefined} value={address()} onInput={event => setAddress(event.currentTarget.value)} /></label></Show>
    <Show when={cloud}>
      <label>{i18n.t('projectSetup.guide')}<Textarea data-floe-autofocus rows={4} maxlength={4096} placeholder={i18n.t('projectSetup.example')} value={guide()} onInput={event => setGuide(event.currentTarget.value)} /></label>
      <p class="text-muted-foreground">{i18n.t('projectSetup.privacy')}</p>
    </Show>
    <Show when={cloning()} fallback={<Show when={!uploading() || file()}><label>{i18n.t('projects.name')}<Input size="sm" maxlength={160} readOnly={uncertain()} required={!suggestedName() || uploading()} placeholder={suggestedName()} value={name()} onInput={event => setName(event.currentTarget.value)} /></label></Show>}>
      <LocalSourcePicker directory label={i18n.t('projectClone.parent')} path={parent()} choose={path => {setParent(path);setCloneError();}} />
      <label>{i18n.t('projectClone.folder')}<Input size="sm" required maxlength={160} value={directory()} onInput={event => setFolder(event.currentTarget.value)} /></label>
      <Show when={directory() && invalidDirectory()}><p role="alert">{i18n.t('projectClone.invalid')}</p></Show>
      <Show when={parent().trim() && !invalidDirectory()}><div class="pr-brief-path pr-clone-path"><GitBranch size={14} /><code>{destination()}</code></div></Show>
      <p class="leading-relaxed text-muted-foreground" role="status">{i18n.t(busy() ? 'projectClone.running' : 'projectClone.hint')}</p>
      <Show when={cloneError()}>{reason => <p role="alert">{i18n.t(reason())}</p>}</Show>
    </Show>
    <Show when={cloud}>
      <details class="pr-guide" open={!!(resource?.provider || resource?.region || resource?.console_url || resource && category() !== 'other')}>
        <summary>{i18n.t('projectSetup.details')}</summary>
        <div class="pr-brief"><ProjectSelect value={category()} ariaLabel={i18n.t('projectInfrastructure.title')} disabled={busy()}
          options={cloudKinds.map(type => ({value:type,label:i18n.t(cloudKindKey(type))}))} onChange={value => setCategory(value as CloudResource['kind'])} />
      <div class="pr-brief-selects"><label>{i18n.t('projectSources.provider')}<Input size="sm" value={provider()} onInput={event => setProvider(event.currentTarget.value)} /></label>
        <label>{i18n.t('projectSources.region')}<Input size="sm" value={region()} onInput={event => setRegion(event.currentTarget.value)} /></label></div>
      <label>{i18n.t('projectSources.console')}<Input size="sm" type="url" value={address()} onInput={event => setAddress(event.currentTarget.value)} /></label></div>
      </details>
    </Show>
    <Show when={!remote && !cloud && kind() === 'document'}><label>{i18n.t('projectAssets.document')}<Textarea rows={5} required value={address()} onInput={event => setAddress(event.currentTarget.value)} /></label></Show>
    <Show when={(remote && !cloning()) || cloud || local()}><p class="leading-relaxed text-muted-foreground">{i18n.t(remote ? 'projectSources.reference' : cloud ? 'projectSources.shared' : 'projectSources.local')}</p></Show>
    <Show when={invalidURL()}><p role="alert">{i18n.t(remote || cloud ? 'projectSources.invalid' : 'projectAssets.failed')}</p></Show>
    <Show when={error()}><p role="alert">{i18n.t(uncertain() ? 'projectAssets.unknown' : remote || cloud ? 'projects.writeFailed' : 'projectAssets.failed')}</p></Show>
  </fieldset></form></Show></Dialog>;
}
