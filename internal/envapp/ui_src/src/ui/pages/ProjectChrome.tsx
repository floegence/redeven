import { For, Show, type JSX } from 'solid-js';
import { ActivityRailGlyph, ArchiveIcon, CheckCircle, ChevronRight, GitBranch, Layers, LayoutDashboard, Pencil, Plus, Settings, Zap, type ActivityRailIconProps, type IconProps } from '@floegence/floe-webapp-core/icons';
import { ActivityBarAutomationIcon, ActivityBarPluginsIcon, ActivityBarProjectsIcon, ActivityBarTerminalIcon } from '../icons/ActivityBarDockIcons';
import { Button, Select, type SelectProps } from '@floegence/floe-webapp-core/ui';
import { ProjectLandscape } from './ProjectIdentity';
import { useI18n, type EnvAppTranslationKey } from '../i18n';

export function ProjectMaterialsIcon(props: ActivityRailIconProps) {
  return (
    <ActivityRailGlyph
      aria-hidden="true"
      {...props}
      identity="project-materials"
      shape={() => <path d="M7 3h12a1 1 0 0 1 1 1v12q-1.5 2.5 0 5H6.5A2.5 2.5 0 0 1 4 18.5V6a3 3 0 0 1 3-3Z" />}
      detail={() => <path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20M10 3v7.5l3-2 3 2V3" fill="none" />}
    />
  );
}

export type Project = { id: string; name: string; description: string; archived: boolean; revision: number; updated_at_ms?: number };
export const projectFeatures = [
  { id: 'overview', label: 'projects.overview', icon: LayoutDashboard },
  { id: 'work', label: 'projectWork.title', icon: CheckCircle },
  { id: 'repositories', label: 'projects.repositories', icon: GitBranch, shortcut: 'actions' },
  { id: 'materials', label: 'projects.materials', icon: ProjectMaterialsIcon, shortcut: 'actions' },
  { id: 'resources', label: 'projectInfrastructure.title', icon: Layers },
  { id: 'extensions', label: 'projectSetup.extensions', icon: Zap },
  { id: 'automation', label: 'automation.title', icon: ActivityBarAutomationIcon, shortcut: 'tab' },
  { id: 'apps', label: 'projectApps.title', icon: ActivityBarPluginsIcon, shortcut: 'tab' },
  { id: 'terminals', label: 'shell.nav.terminal', icon: ActivityBarTerminalIcon, shortcut: 'actions' },
  { id: 'settings', label: 'projects.settings', icon: Settings, shortcut: 'actions' },
] as const satisfies ReadonlyArray<{id: string; label: EnvAppTranslationKey; icon: (props: IconProps) => JSX.Element; shortcut?: 'actions' | 'tab'}>;
export type Feature = typeof projectFeatures[number]['id'];

export function ProjectSelect(props: SelectProps) {
  return <Select {...props} popupClass={`pr-select-menu ${props.popupClass ?? ''}`} />;
}

export function ProjectEmpty(props: {title: string; description?: string; icon?: JSX.Element; action?: JSX.Element}) {
  return <div class="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center"><span aria-hidden="true" class="mb-1 text-muted-foreground">{props.icon ?? <ActivityBarProjectsIcon size={28} />}</span><h2 class="text-sm font-medium">{props.title}</h2><Show when={props.description}><p class="max-w-xs text-xs text-muted-foreground">{props.description}</p></Show>{props.action}</div>;
}

export function ProjectStart(props: {project?: Project; archiveCount?: number; showArchive?: (trigger: HTMLButtonElement) => void; writable: boolean; start: (trigger: HTMLButtonElement) => void; linkRepository?: (trigger: HTMLButtonElement) => void; repositories?: {name: string}[]; viewRepositories?: () => void}) {
  const i18n = useI18n();
  return <section class="pr-start"><div class="pr-start-content pr-enter">
    <ProjectLandscape />
    <h1>{props.project?.name || i18n.t(props.archiveCount ? 'projectArchive.noActive' : 'projects.empty')}</h1>
    <Show when={props.project?.description}><p class="pr-start-description">{props.project?.description}</p></Show>
    <Show when={props.project || (props.writable && !props.archiveCount)}><p>{i18n.t(props.project ? props.writable ? 'projectChrome.firstRole' : 'projects.noRoles' : 'projectChrome.intro')}</p></Show>
    <Show when={props.writable || props.archiveCount}><div class="pr-start-actions">
      <Show when={props.writable}><Button onClick={event => props.start(event.currentTarget)}><Plus size={16} />{i18n.t(props.project ? 'projects.addRole' : 'projects.create')}</Button></Show>
      <Show when={!!props.archiveCount && props.showArchive}>{show => <Button variant="outline" aria-haspopup="dialog" onClick={event => show()(event.currentTarget)}>
        <ArchiveIcon size={16}/>{i18n.t('projectArchive.title')}<span aria-hidden="true">{props.archiveCount}</span>
      </Button>}</Show>
      <Show when={props.linkRepository}>{link => <Button variant="outline" onClick={event => link()(event.currentTarget)}><GitBranch size={16} />{i18n.t('projects.addRepo')}</Button>}</Show></div></Show>
    <Show when={props.repositories?.length}><button type="button" class="pr-start-repos" onClick={props.viewRepositories}><GitBranch size={15} /><span class="truncate">{props.repositories?.map(repository => repository.name).join(' · ')}</span><ChevronRight size={14} /></button></Show>
  </div></section>;
}

export function ProjectOverview(props: { project: Project; count: (feature: Feature) => number | undefined; choose: (feature: Feature) => void; edit?: () => void; children: JSX.Element }) {
  const i18n = useI18n();
  return <section class="pr-overview pr-enter"><header class="pr-overview__header">
    <div><h1>{props.project.name}</h1><Show when={props.project.description}><p>{props.project.description}</p></Show>
      <div class="pr-overview-actions">
        <Show when={props.edit}><Button size="sm" variant="outline" onClick={props.edit}><Pencil size={14} />{i18n.t('projects.editProject')}</Button></Show>
      </div>
    </div><ProjectLandscape />
    </header>
    <ul class="pr-project-list" aria-label={i18n.t('projects.features')}>
      <For each={projectFeatures.filter(resource => resource.id !== 'overview' && resource.id !== 'settings')}>{entry => <li>
        <button class="pr-project-row" type="button" onClick={() => props.choose(entry.id)}>
          <entry.icon size={18} /><span>{i18n.t(entry.label)}</span>
          <Show when={props.count(entry.id) !== undefined}><small aria-hidden="true">{props.count(entry.id)}</small></Show><ChevronRight size={14} />
        </button>
      </li>}</For>
    </ul>
    {props.children}
  </section>;
}
