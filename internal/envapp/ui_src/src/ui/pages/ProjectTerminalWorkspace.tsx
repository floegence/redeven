import { createEffect, createSignal, onCleanup, Show, untrack } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Plus } from '@floegence/floe-webapp-core/icons';
import { ActivityBarTerminalIcon } from '../icons/ActivityBarDockIcons';
import { ProjectSelect } from './ProjectChrome';
import { TerminalPanel } from '../widgets/TerminalPanel';
import { TerminalSessionCatalogProvider, useTerminalSessionCatalog } from '../services/terminalSessionCatalog';
import { useI18n } from '../i18n';
import { useEnvContext } from './EnvContext';

type ProjectTerminalProps = {
  useProjectChat?: import('../widgets/TerminalRediPane').ProjectChatDestination;
  projectID: string;
  projectName: string;
  repositories: readonly { id: string; name: string; path: string }[];
  writable: boolean;
  onAddRepository: () => void;
  openRepository?: string;
  openSession?: string;
  onOpenHandled?: () => void;
};

function ProjectTerminalContent(props: ProjectTerminalProps) {
  const catalog = useTerminalSessionCatalog();
  const env = useEnvContext();
  const i18n = useI18n();
  const [repositoryID, setRepositoryID] = createSignal(props.repositories[0]?.id ?? '');
  const [missingSession, setMissingSession] = createSignal(false);
  const [creating, setCreating] = createSignal(false);
  const [error, setError] = createSignal(false);
  const [session, setSession] = createSignal<{requestId:string; workingDir:string; groupId:string; preferredName:string}>();
  let mounted = true;
  onCleanup(() => {mounted = false;});
  const widgetId = 'project-' + props.projectID;
  const terminalWidgets = () => [{ id: widgetId, title: props.projectName, sessionIds: catalog?.sessions().map(session => session.id) ?? [] }];
  const groups = () => catalog?.groups() ?? [];
  const hasSavedGroup = () => groups().some(group => !group.pending);
  const failed = () => !!catalog?.error?.() && !catalog.loading();
  const ready = () => catalog?.hydrated() === true && !catalog.loading() && !failed();
  const canCreate = () => props.writable && !!env.env()?.permissions?.can_execute && !creating() && !!repositoryID();
  createEffect(() => {
    if (!props.repositories.some(repo => repo.id === repositoryID())) setRepositoryID(props.repositories[0]?.id ?? '');
  });
  const initializeGroup = async (launch = false) => {
    const repository = props.repositories.find(item => item.id === repositoryID());
    if (!repository || !catalog || !canCreate()) {setError(true); return;}
    const project = props.projectID;
    setCreating(true);
    setError(false);
    try {
      const base = `${repository.name} · ${i18n.t('terminal.sessions')}`;
      let name = Array.from(base).slice(0,64).join('');
      for (let index = 2; name.toLowerCase() === 'default' || groups().some(group => group.name.toLowerCase() === name.toLowerCase()); index++) {
        const suffix = ` (${index})`;
        name = Array.from(base).slice(0,64 - suffix.length).join('') + suffix;
      }
      const group = groups().find(item => !item.pending && !item.launcher && !item.shell && item.projectId === project && item.defaultWorkingDir === repository.path)
        ?? await catalog.createGroup({name, defaultWorkingDir:repository.path});
      if (!mounted || props.projectID !== project || !launch) return;
      if (!props.writable || !env.env()?.permissions?.can_execute || !props.repositories.some(item => item.id === repository.id && item.path === repository.path) || group.projectId !== project || group.defaultWorkingDir !== repository.path || group.pending || group.launcher || group.shell) throw new Error('Invalid project terminal group');
      setSession({requestId:crypto.randomUUID(), workingDir:repository.path, preferredName:repository.name, groupId:group.id});
    } catch {
      setError(true);
    } finally {
      setCreating(false);
    }
  };
  createEffect(() => {
    const id = props.openSession;
    if (!id || !catalog || !ready()) return;
    untrack(() => {
      props.onOpenHandled?.();
      const available = !!catalog.navigation && catalog.sessions().some(item => item.id === id);
      setMissingSession(!available);
      if (available) catalog.navigation?.open({ sessionId: id, widgetId });
    });
  });
  createEffect(() => {
    const target = props.openRepository;
    if (!target || !ready() || creating()) return;
    untrack(() => {
      props.onOpenHandled?.();
      setMissingSession(false);
      setRepositoryID(target);
      void initializeGroup(true);
    });
  });
  return <>
    <Show when={missingSession()}><div role="alert" class="absolute z-10 rounded-md bg-background p-2 text-sm text-destructive">{i18n.t('terminalPlacement.unavailable')}<Button size="sm" variant="ghost" onClick={() => setMissingSession(false)}>{i18n.t('common.actions.close')}</Button></div></Show>
    <Show when={ready() && !hasSavedGroup()}>
      <section class="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] place-items-center overflow-auto p-6">
        <div class="flex w-full max-w-sm flex-col items-center gap-3 text-center">
          <ActivityBarTerminalIcon class="h-8 w-8 text-muted-foreground" />
          <h1 class="text-base font-medium">{i18n.t('shell.nav.terminal')}</h1>
          <Show when={props.repositories.length > 0} fallback={<>
            <p class="text-sm text-muted-foreground">{i18n.t('projects.noRepositories')}</p>
            <Button size="sm" variant="outline" disabled={!props.writable} onClick={props.onAddRepository}><Plus class="mr-1.5 h-4 w-4" />{i18n.t('projects.addRepo')}</Button>
          </>}>
            <div class="grid w-full grid-cols-[minmax(0,1fr)] gap-1 text-start text-sm"><span class="text-muted-foreground">{i18n.t('projects.repositories')}</span>
              <ProjectSelect ariaLabel={i18n.t('projects.repositories')} value={repositoryID()} onChange={setRepositoryID}
                options={props.repositories.map(repository => ({ value: repository.id, label: repository.name, description: repository.path }))} />
            </div>
            <Show when={error()}><p role="alert" class="text-sm text-destructive">{i18n.t('projects.writeFailed')}</p></Show>
            <Button size="sm" disabled={!canCreate()} loading={creating()} onClick={() => void initializeGroup()}><Plus class="mr-1.5 h-4 w-4" />{i18n.t('terminal.newGroup')}</Button>
          </Show>
        </div>
      </section>
    </Show>
    <Show when={hasSavedGroup()}>
      <div class="flex h-full min-h-0 flex-col overflow-hidden">
        <Show when={error()}><div role="alert" class="flex items-center justify-center gap-2 p-2 text-sm text-destructive">{i18n.t('projects.writeFailed')}<Button size="sm" variant="outline" disabled={!canCreate()} onClick={() => void initializeGroup(true)}>{i18n.t('common.actions.retry')}</Button></div></Show>
        <div class="min-h-0 flex-1"><TerminalPanel useProjectChat={props.useProjectChat} variant="panel" projectID={props.projectID} widgetId={widgetId} terminalWidgets={terminalWidgets}
          openSessionRequest={session()} onOpenSessionRequestHandled={id => {if (session()?.requestId === id) setSession(undefined);}} /></div>
      </div>
    </Show>
    <Show when={!hasSavedGroup() && !ready()}><div class="grid h-full min-h-0 place-items-center p-6 text-sm text-muted-foreground">
      <Show when={!catalog?.permissionDenied()} fallback={<p role="alert">{i18n.t('shell.notifications.rwxPermissionRequired')}</p>}>
        <Show when={failed()} fallback={<span role="status">{i18n.t('common.status.loading')}</span>}>
          <div role="alert" class="flex flex-col items-center gap-3 text-center"><ActivityBarTerminalIcon size={28} />{i18n.t('terminalPlacement.unavailable')}
            <Button size="sm" variant="outline" onClick={() => void catalog?.refresh().catch(() => setError(true))}>{i18n.t('common.actions.retry')}</Button>
          </div>
        </Show>
      </Show>
    </div></Show>
  </>;
}

export function ProjectTerminalWorkspace(props: ProjectTerminalProps) {
  const env = useEnvContext();
  return <Show when={props.projectID} keyed>{projectID =>
    <TerminalSessionCatalogProvider accessReady={env.resourceCacheAccess?.().phase === 'ready'} projectID={projectID}>
      <div class="h-full min-h-0 overflow-hidden" aria-label={props.projectName}>
        <ProjectTerminalContent {...props} projectID={projectID} />
      </div>
    </TerminalSessionCatalogProvider>
  }</Show>;
}
