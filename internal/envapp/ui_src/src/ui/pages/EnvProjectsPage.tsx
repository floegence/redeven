import { FlowerThreadStatusIcon } from '../../../../../flower_ui/src/FlowerThreadStatus';
import { createProjectQuestions, type ProjectQuestions, type ProjectAttention } from './ProjectQuestions';
import { questionText } from '../i18n/locales/projectQuestions';
import { FlowerConversationLayout } from '../../../../../flower_ui/src/FlowerConversationLayout';
import type { RediScene } from '../../../../../flower_ui/src/icons/rediScene';
import { Mail } from 'lucide-solid';
import { batch, createEffect, createMemo, createSignal, createUniqueId, For, type JSX, Match, on, onCleanup, Show, Switch, untrack } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { useViewActivation } from '@floegence/floe-webapp-core';
import { Button, FeedbackIndicator, Input, SegmentedControl } from '@floegence/floe-webapp-core/ui';
import { ArchiveIcon, CheckCircle, ChevronDown, ChevronRight, Cpu, ExternalLink, GitBranch, Layers, Link, Minus, Pencil, Plus, Refresh, Search, Settings, Stop, Trash, User, X } from '@floegence/floe-webapp-core/icons';
import { runText } from '../i18n/locales/projectRuns';
import { conversationTitle, projectConversations, type ProjectThread } from './projectConversations';
import { ProjectRuns } from './ProjectRuns';
import { createWorkerHandoffs, ProjectWorkLink } from './ProjectWorkerHandoffs';
import { ProjectThreadOptions, type ThreadPreferences } from './ProjectThreadOptions';
import { ProjectWorkList } from './ProjectWorkList';
import { createProjectPanels, ProjectShortcuts } from './ProjectPanels';
import { ProjectArchive } from './ProjectArchive';
import { createProjectSidebar } from './ProjectSidebar';
import { ActivityBarAutomationIcon, ActivityBarPluginsIcon, ActivityBarProjectsIcon, ActivityBarTerminalIcon } from '../icons/ActivityBarDockIcons';
import { request as requestAutomation } from '../automation/api';
import { automationText } from '../automation/messages';
import { ProjectRunActivity, ProjectWorkerMark, ProjectWorkerStatusIcon, RoleMark, useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';
import { createFlowerComposerDraftCoordinator, type FlowerConversationParts, type FlowerEmbeddedConversation } from '../../../../../flower_ui/src';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { collaboration, handoffText, projectExecution, roleModelText, workProgress } from '../i18n/locales/projectExecution';
import { readUIStorageJSON, writeUIStorageJSON } from '../services/uiStorage';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { useEnvContext } from './EnvContext';
import { EnvAIPage } from './EnvAIPage';
import EnvAutomationPage from './EnvAutomationPage';
import { ProjectMaterials, type ProjectMaterial } from './ProjectMaterials';
import { ProjectSources, ProjectSourceDialog, type CloudResource, type SourceActions, type SourceTarget } from './ProjectSources';
import { ProjectResources, type ProjectResourceBinding } from './ProjectResources';
import { ProjectConnectionDialog } from './ProjectConnectionDialog';
import { ProjectTerminalWorkspace } from './ProjectTerminalWorkspace';
import { extensionGroups, ProjectExtensionDialog, ProjectExtensions, projectWorkerName, type RoleExtensions } from './ProjectRoleExtensions';
import { ProjectEditorDialog, type ProjectEditTarget } from './ProjectEditorDialog';
import { ProjectDeliveryDialog, type DeliveryBrief, type WorkItem } from './ProjectDeliveryDialog';
import { ProjectDeliveryReview, ProjectEvidence } from './ProjectDeliveryReview';
import { ProjectChannels } from './ProjectChannels';
import { WorkerModelSelect, roleModels, type RoleModels } from './ProjectWorkerCatalog';
import { ProjectExecution, type ExecutionPolicy } from './ProjectExecution';
import { CopyButton } from './settings/SettingsPrimitives';
import { ProjectEmpty, ProjectSelect, ProjectStart, ProjectOverview, projectFeatures, type Feature, type Project } from './ProjectChrome';
import './project-workspace.css';

type Role = RoleExtensions & ProjectRoleIdentity & { soul: string; version: number; models?:RoleModels };
type ActiveWorker = { work_id: string; work_item_id?: string; role_id: string; thread_id: string; worker_agent_id: string; repository_id?: string; task: string; started_at_ms?: number; status: 'accepted' | 'running'; progress?: {phase: 'worker' | 'verification'; since_ms: number} };
type Repository = { id: string; name: string; path: string };
type RoleWorkflow = { id: string; role_id: string; title: string; published: boolean };
type AppBinding = { plugin_instance_id: string; added_at_ms: number };
type Workspace = { project: Project; execution?: ExecutionPolicy; roles: Role[]; extensions?: RoleExtensions; repositories: Repository[]; remotes?: { id:string; name:string; url:string }[]; materials: ProjectMaterial[]; apps: AppBinding[]; resources: ProjectResourceBinding[]; cloud_resources?: CloudResource[]; channels_enabled?: boolean };
type ProjectThreadList = { role_homes?: Record<string,string>; threads: ProjectThread[]; next_cursor?: string };
type Position = { threadID?: string; itemID?: string; draft?: boolean; independent?: boolean };
type Selection = Position & { roleID?: string; positions?: Record<string,Position>; features?: boolean; feature?: Feature };
const api = '/_redeven_proxy/api/projects';
const activeRunStatuses = new Set(['accepted', 'running', 'waiting_approval', 'recovering', 'finalizing', 'waiting_user']);
function isFeature(value: unknown): value is Feature {
  return projectFeatures.some(entry => entry.id === value);
}

function workStatusKey(status: string): EnvAppTranslationKey {
  if (status === 'queued') return 'flowerChat.sidebar.status.queued';
  if (status === 'waiting_user' || status === 'waiting_approval') return 'projects.statusWaiting';
  if (status === 'open' || status === 'review' || status === 'verified' || status === 'interrupted' || status === 'cancelled' || status === 'failed') return `projectWork.${status}`;
  return activeRunStatuses.has(status) ? 'projects.statusRunning' : 'projects.statusUnknown';
}

function workState(item: WorkItem) {
  if (item.queued_worker) return 'queued';
  if (item.status === 'open' && (item.role_report || (item.child_count && item.child_count === item.verified_children))) return 'review';
  if (item.status === 'open' && item.delivery_status && item.delivery_status !== 'admitted') return 'unknown';
  if (item.status !== 'open' || !item.assignment_status) return item.status;
  switch (item.assignment_status) {
    case 'completed': return 'review';
    case 'attention_required': return 'review';
    case 'pending': return 'accepted';
    case 'yielded': return 'open';
    default: return item.assignment_status;
  }
}

function phaseLabel(i18n: ReturnType<typeof useI18n>, progress?: ActiveWorker['progress']) {
  if (!progress) return '';
  return collaboration[i18n.locale()][progress.phase];
}

function groupCount(item: WorkItem) {
  return `${item.verified_children ?? 0}/${item.child_count}`;
}

function workLabel(i18n: ReturnType<typeof useI18n>, item: WorkItem) {
  if (item.user_editing) return handoffText[i18n.locale()].editing;
  if (item.status === 'review' && item.last_run_id && !item.reviewed_and_acknowledged) return collaboration[i18n.locale()].pending;
  if (item.needs_coordination || item.assignment_status==='attention_required' && item.status==='open') return questionText[i18n.locale()].coordinate;
  if (item.child_count && workState(item) === 'open') {
    return `${i18n.t('projectWork.verified')} ${groupCount(item)}`;
  }
  return i18n.t(workStatusKey(workState(item)));
}

function WorkerOutcome(props: { state: string; label: string; unread?: string }) {
  return <span class="pr-outcome" data-unread={!!props.unread} role="img" aria-label={props.unread || props.label} title={props.unread || props.label}>
    <ProjectWorkerStatusIcon state={props.state} />
  </span>;
}

function ProjectWorkerTree(props: {
  direct?: boolean;
  title: string;
  work: WorkItem[];
  workers: Map<string | undefined,ActiveWorker>;
  snapshotAt: number;
  unavailable: boolean;
  selected?: string;
  inspect: (work: WorkItem) => void;
  stop: (id: string, queued: boolean) => void;
  pending: string[];
  failed: string;
  writable: boolean;
}) {
  const i18n = useI18n();
  const controls = createUniqueId();
  const [folded, setFolded] = createSignal(false);
  const branches = createMemo(() => props.work.filter(row => props.workers.has(row.work_item_id) || row.queued_worker || (row.last_run_id && row.last_worker_agent_id)));
  const runs = createMemo(() => new Set(branches().map(row => props.workers.get(row.work_item_id)?.work_id ?? row.queued_worker?.work_id ?? row.last_run_id)));
  createEffect(on(runs, (current, previous) => {
    for (const id of current) if (!previous?.has(id)) { setFolded(false); break; }
  }));
  return <Show when={branches().length}>
    <Show when={!props.direct}><button type="button" class="pr-icon pr-worker-toggle" aria-label={i18n.t('projectRole.workers')} aria-description={props.title} aria-expanded={!folded()} aria-controls={controls} onClick={() => setFolded(value => !value)}><ChevronRight size={13}/></button></Show>
    <ul class="pr-worker-tree" id={controls} hidden={folded()}>
      <For each={branches()}>{work => {
        const live = () => props.workers.get(work.work_item_id);
        const active = () => live() ?? work.queued_worker;
        const agentID = () => active()?.worker_agent_id ?? work.last_worker_agent_id ?? '';
        const agent = () => projectWorkerName(agentID());
        const state = () => (props.unavailable && active()) || (work.status === 'running' && !active()) ? 'unknown' : workState(work);
        const phase = () => state() === 'unknown' ? i18n.t('projectRole.unavailable') : phaseLabel(i18n,live()?.progress) || workLabel(i18n,work);
        const heading = createMemo(() => {
          const task = live()?.task;
          if (work.goal !== props.title || !task) return work.goal;
          return new Intl.Segmenter(i18n.locale(), {granularity:'sentence'}).segment(task).containing(0)?.segment.trim() || work.goal;
        });
        const minutes = () => {
          const start = live()?.started_at_ms;
          return !props.unavailable && start ? Math.floor((props.snapshotAt - start) / 60_000) : 0;
        };
        const duration = () => i18n.t('aiReadiness.diagnostics.elapsedMinutes', {minutes:minutes()});
        const unread = () => work.unread_update ? workProgress[i18n.locale()].unread : undefined;
        const description = () => [phase(),unread(),minutes() > 0 && i18n.t('aiReadiness.slow.elapsed',{duration:duration()})].filter(Boolean).join(' · ');
        const action = () => i18n.t(live() ? 'common.actions.stop' : 'common.actions.cancel');
        const label = () => agent() + ' · ' + heading();
        return <li class="pr-worker-row" data-state={state()} classList={{'pr-waiting':!!work.queued_worker && !live()}}>
          <button type="button" class="pr-inspect" aria-label={label()} aria-description={description()} title={[label(),description()].filter(Boolean).join(' · ')}
            aria-pressed={props.selected === work.work_item_id} onClick={() => props.inspect(work)}>
            <span class="pr-worker-icon" role="img" aria-label={agent()} title={agent()}><ProjectWorkerMark agent={agentID()} /></span>
            <span class="pr-worker-task">{heading()}</span>
            <Show when={minutes() > 0}><time aria-hidden="true" dateTime={'PT' + minutes() + 'M'}>{duration()}</time></Show>
            <Show when={live() && !props.unavailable} fallback={<WorkerOutcome state={state()} label={phase()} unread={unread()} />}><ProjectRunActivity /></Show>
          </button>
          <Show when={props.writable && active()}>{worker => <>
            <button type="button" class="pr-icon pr-stop" title={action()} aria-label={action() + ': ' + heading()} aria-disabled={props.unavailable} disabled={props.pending.includes(worker().work_id)} onClick={() => props.stop(worker().work_id,!live())}>
              <Show when={live()} fallback={<X size={13}/>}><Stop size={12}/></Show>
            </button>
            <Show when={props.failed === worker().work_id}><p role="alert" class="text-xs text-destructive">{i18n.t('projects.writeFailed')}</p></Show>
          </>}</Show>
        </li>;
      }}</For>
    </ul>
  </Show>;
}

function NewResult(props: { item: WorkItem }) {
  const i18n = useI18n();
  return <Show when={props.item.unread_update}><span class="pr-unread" role="img" aria-label={workProgress[i18n.locale()].unread} title={workProgress[i18n.locale()].unread} /></Show>;
}

function recoverableRead(reason: unknown) {
  const status = Number((reason as {status?: number} | null)?.status ?? 0);
  return status === 0 || status >= 500 || status === 429 || status === 408;
}

type TerminalTarget = import('../widgets/TerminalRediPane').TerminalProjectTarget;
function DecisionRefresh(props: {reload: () => void}) {
  const i18n = useI18n();
  return <div class="pr-decision-refresh" role="status">{i18n.t('projectRole.unavailable')}
    <Button size="sm" variant="ghost" onClick={props.reload}>{i18n.t('common.actions.refresh')}</Button>
  </div>;
}

function ScopedExecution(props: { project: string; decisionOnly?: ProjectAttention; writable: boolean; thread:string; questions:ProjectQuestions }) {
  const env = useEnvContext();
  const i18n = useI18n();
  const drafts = env.flowerDraftCoordinator ?? createFlowerComposerDraftCoordinator();
  onCleanup(() => { if (!env.flowerDraftCoordinator) drafts.dispose(); });
  const embedded: FlowerEmbeddedConversation = {
    controlledThread: true,
    decisionPlacement: 'timeline',
    get decisionOnly() { return props.decisionOnly && {run:props.decisionOnly.active_run_id}; },
    get scope() { return 'project:' + props.project + ':execution:' + props.thread; },
    get threadID() { return props.thread; },
    renderTurnAttachment: (thread,turn,run) => <props.questions.Cards thread={thread} turn={turn} run={run}/>,
    renderEmpty: ({setup}) => <div class="pr-role-start">{props.writable && setup}</div>,
    get fullAccessScope() { return props.decisionOnly ? undefined : {label:i18n.t('projectReview.itemOnly'),description:i18n.t('projectReview.scope')}; },
    allowFork: false,
    render: parts => props.decisionOnly ? <div class="flower-surface flower-surface-companion pr-decision-dock">
      {parts.conversation}{parts.actionOverlays}
      <DecisionRefresh reload={props.questions.reload}/>
    </div> : <div class="flower-surface flower-surface-companion flex h-full min-h-0 flex-col">
      <FlowerConversationLayout parts={parts} transcriptClass="pr-transcript" composerClass="pr-composer" />
      {parts.actionOverlays}
    </div>,
  };
  return <div class="pr-scoped-execution"><EnvAIPage class="min-h-0 flex-1" projectID={props.project} engaged transcriptVisible
    draftCoordinator={drafts} embeddedConversation={embedded} readOnly={!props.writable} /></div>;
}

function ProjectWorkFacts(props: {
  questions: ProjectQuestions;
  attention?: ProjectThread;
  projectID: string;
  item: WorkItem;
  items: WorkItem[];
  repositories: Repository[];
  team: Role[];
  source?: ProjectThread;
  displayedRunStatus?: string;
  writable: boolean;
  openWork: (item: WorkItem) => void;
  openSource: (thread: ProjectThread) => void;
  onContinue: () => void;
}) {
  const i18n = useI18n();
  const displayName = useProjectRoleName();
  const repository = () => props.repositories.find(repo => repo.id === props.item.repository_id);
  const criteriaID = createUniqueId();
  const [executionOpen, setExecutionOpen] = createSignal(false);
  const attentionThread = () => props.attention?.thread_id;
  createEffect(on(attentionThread, thread => {if (thread && props.item.execution_thread_id) setExecutionOpen(true);}));
  const [criteriaOpen, setCriteriaOpen] = createSignal(false);
  const [groupOpen, setGroupOpen] = createSignal(false);
  const groupID = createUniqueId();
  const parent = createMemo(() => props.item.parent_work_item_id ? props.items.find(row => row.work_item_id === props.item.parent_work_item_id) : undefined);
  const children = createMemo(() => !props.item.child_count ? [] : props.items.filter(row => row.parent_work_item_id === props.item.work_item_id));
  const [evidenceOpen, setEvidenceOpen] = createSignal(false);
  createEffect(on(() => props.item.last_run_id, () => setEvidenceOpen(false)));
  const prerequisites = createMemo(() => (props.item.depends_on ?? []).flatMap(ref => props.items.filter(row =>
    row.work_item_id === ref.work_item_id && row.status === 'verified' && row.last_run_id === ref.last_run_id)));
  const showState = () => props.item.user_editing || workState(props.item) !== props.displayedRunStatus;
  return <section class="pr-work-facts">
    <div class="pr-meta">
      <Show when={showState()}><span class="pr-status" data-state={workState(props.item)}>
        <Show when={props.item.last_run_id}>{runText[i18n.locale()].item} · </Show>{workLabel(i18n, props.item)}
      </span></Show>
      <Show when={!parent() && props.source}>{thread => <button type="button" class="pr-criteria-toggle" onClick={() => props.openSource(thread())}><ChevronRight size={14} class="rotate-180"/>{i18n.t('projectWork.source')}</button>}</Show>
      <Show when={parent()}>{root => <button type="button" class="pr-criteria-toggle" onClick={() => props.openWork(root())} title={root().goal}>
        <Layers size={14}/><span class="pr-parent-goal">{collaboration[i18n.locale()].parent} · {root().goal}</span>
      </button>}</Show>
      <Show when={children().length}><button type="button" class="pr-criteria-toggle" aria-controls={groupID} aria-expanded={groupOpen()} onClick={() => setGroupOpen(value => !value)}>
        <Layers size={14}/>{collaboration[i18n.locale()].children} · {children().length}<ChevronDown size={12}/>
      </button></Show>
      <Show when={repository()}>{repo => <div class="pr-repository"><GitBranch size={14} /><span title={repo().path}>{repo().name}</span></div>}</Show>
      <Show when={props.item.acceptance_criteria || props.item.acceptance_evidence}><button class="pr-criteria-toggle" type="button" aria-controls={criteriaID} aria-expanded={criteriaOpen()} onClick={() => setCriteriaOpen(value => !value)}><CheckCircle size={14} />{i18n.t(props.item.acceptance_evidence ? 'projectChrome.evidence' : 'projectChrome.criteria')}<ChevronDown size={12} /></button></Show>
      <Show when={props.item.has_evidence}><button class="pr-criteria-toggle" type="button" onClick={() => setEvidenceOpen(true)}><GitBranch size={14} />{i18n.t('projectReview.inspect')}</button></Show>
      <Show when={props.item.execution_thread_id}><button type="button" class="pr-criteria-toggle" aria-expanded={executionOpen()} onClick={() => setExecutionOpen(value => !value)}><User size={14}/>{i18n.t('projectReview.itemOnly')}<ChevronDown size={12}/></button></Show>
      <Show when={props.writable && !props.item.execution_thread_id}><button type="button" class="pr-criteria-toggle" onClick={props.onContinue}><Pencil size={14}/>{i18n.t('projectWork.continue')}</button></Show>
    </div>

    <div id={groupID} class="pr-related pr-children" hidden={!groupOpen()}>
      <For each={children()}>{row => {
        const member = () => props.team.find(role => role.id === row.role_id);
        return <button type="button" onClick={() => props.openWork(row)}>
          <RoleMark avatar={member()?.avatar} manager={member()?.manager}/>
          <span title={row.goal}>{displayName(member())} · {row.goal}</span><NewResult item={row}/>
          <small class="pr-status" data-state={workState(row)}>{workLabel(i18n, row)}</small><ChevronRight size={14}/>
        </button>;
      }}</For>
    </div>
    <div id={criteriaID} class="pr-criteria" hidden={!criteriaOpen()}>
      <Show when={props.item.role_report || props.item.assignment_summary}>{summary => <><strong>{collaboration[i18n.locale()].report}</strong><p>{summary()}</p></>}</Show>
      <Show when={props.item.acceptance_criteria}>{text => <><strong>{i18n.t('projectChrome.criteria')}</strong><p>{text()}</p></>}</Show>
      <Show when={props.item.acceptance_evidence}>{text => <><strong>{i18n.t('projectChrome.evidence')}</strong><p>{text()}</p></>}</Show>
      <Show when={prerequisites().length}><strong>{workProgress[i18n.locale()].prerequisites}</strong>
        <div class="pr-related"><For each={prerequisites()}>{row => <button type="button" onClick={() => props.openWork(row)}>
          <CheckCircle size={14}/><span title={row.goal}>{row.goal}</span><Show when={row.last_run_id}>{run => <code title={run()}>{run().slice(0,8)}</code>}</Show><ChevronRight size={14}/>
        </button>}</For></div>
      </Show>
    </div>
    <Show when={props.item.delivery_status && props.item.status === 'open' && props.item.delivery_status !== 'admitted'}><p role="alert" class="mt-2 text-xs">{i18n.t('projectDelivery.unknown')}</p></Show>
    <Show when={executionOpen() && props.item.execution_thread_id && props.item.latest_thread_id} keyed>{_thread =>
      <ScopedExecution project={props.projectID} thread={attentionThread() || props.item.latest_thread_id} questions={props.questions}
        writable={props.writable && !!props.item.delivery_status && props.item.status !== 'verified'} />
    }</Show>
    <Show when={evidenceOpen() && props.item.has_evidence}><ProjectEvidence project={props.projectID} item={props.item} path={repository()?.path} writable={props.writable} close={() => setEvidenceOpen(false)} /></Show>
  </section>;
}

function ProjectRoleStart(props: {
  role: ProjectRoleIdentity;
  name: string;
  scene: RediScene;
  primary: boolean;
  item?: WorkItem;
  items: WorkItem[];
  readOnly: boolean;
  setup?: JSX.Element;
  inspect: (work: WorkItem) => void;
}) {
  const i18n = useI18n();
  const label = createUniqueId();
  const greeting = () => {
    if (props.readOnly) return i18n.t('projectIntro.readOnly');
    if (props.item) return i18n.t('projectIntro.followUp');
    return props.role.greeting || i18n.t(props.role.manager ? 'projectIntro.manager' : 'projectIntro.specialist');
  };
  const attention = ['waiting_user','waiting_approval','review','failed','interrupted'];
  const priority = (item: WorkItem) => {
    const state = workState(item);
    if (item.user_editing || attention.includes(state)) return 0;
    return activeRunStatuses.has(state) || state === 'queued' ? 1 : 2;
  };
  const relevant = createMemo(() => {
    if (props.item) return [props.item];
    if (!props.primary || props.readOnly) return [];
    return props.items.filter(work => (props.role.manager || work.role_id === props.role.id)
      && work.status !== 'verified' && work.status !== 'cancelled')
      .sort((left,right) => priority(left) - priority(right)).slice(0,2);
  });
  return <section class="pr-role-start" aria-labelledby={label}>
    <div class="pr-role-start-heading">
      <RoleMark avatar={props.role.avatar} manager={props.role.manager} greeting scene={props.scene} />
      <strong id={label} dir="auto">{props.name}</strong>
    </div>
    <p dir="auto">{greeting()}</p>
    <Show when={relevant().length}>
      <div class="pr-handoffs" role="group" aria-label={i18n.t('projectWork.title')}>
        <For each={relevant()}>{work => <ProjectWorkLink goal={work.goal} state={workState(work)} status={workLabel(i18n,work)}
          agent={work.queued_worker?.worker_agent_id || work.last_worker_agent_id} open={() => props.inspect(work)} />}</For>
      </div>
    </Show>
    {!props.readOnly && props.setup}
  </section>;
}

function ProjectFlowerConversation(props: {
  primary: boolean;
  terminalTarget?: TerminalTarget;
  openProjectTerminal: (sessionID: string) => Promise<void>;
  onManagerScene: (scene: RediScene) => void;
  onCurrentModel: (model?:string) => void;
  sidebar: ReturnType<typeof createProjectSidebar>;
  revealPanel: () => JSX.Element;
  active: boolean;
  item?: WorkItem;
  workerStatus: () => JSX.Element;
  decisionTarget: (thread:string, run?:string) => HTMLElement | undefined;
  questions: ProjectQuestions;
  projectID: string;
  configure:boolean;
  saving:boolean;
  saveModels:(role:string,models:RoleModels)=>Promise<boolean>;
  projectName: string;
  description: string;
  workCount?: number;
  setup: (kind: 'role' | 'repository', trigger: HTMLButtonElement) => void;
  sources: SourceActions;
  editRole: (roleID: string, trigger: HTMLButtonElement) => void;
  role?: Role;
  team: Role[];
  channels: boolean;
  remotes: Workspace['remotes'];
  materials: ProjectMaterial[];
  items: WorkItem[];
  openWork: (work: WorkItem) => void;
  inspect: (items: WorkItem[], attempt?: string) => void;
  inspectedRun?: string;
  workerSnapshotAt: number;
  itemsFailed: boolean;
  onDelivery: (work: WorkItem, navigate?: boolean) => void;
  thread?: ProjectThread;
  repositories: Repository[];
  onThreadAccepted: (threadID: string) => void;
  onThreadSettled: () => void;
  archived: boolean;
  readOnly: boolean;
}) {
  const env = useEnvContext();
  const i18n = useI18n();
  const drafts = env.flowerDraftCoordinator ?? createFlowerComposerDraftCoordinator();
  const displayName = useProjectRoleName();
  const roleName = () => displayName(props.role);
  const [hasDraft, setHasDraft] = createSignal(false);
  const [delivery, setDelivery] = createSignal<DeliveryBrief>();
  const [suggestion, setSuggestion] = createSignal<{scope:string; nonce:number; prompt?:string}>();
  let suggestionID = 0;
  let mounted = true;
  onCleanup(() => { mounted = false; });
  const scope = createMemo(() => `project:${props.projectID}:role:${props.role?.id ?? 'none'}:thread:${props.thread?.thread_id ?? (props.item ? `draft:${props.item.work_item_id}` : props.primary ? 'draft' : 'independent')}`);
  const selection = createMemo(() => ({scope:scope()}));
  onCleanup(() => { if (!env.flowerDraftCoordinator) drafts.dispose(); });
  const prepareInitialThread = async (requestID: string, modelID: string, permissionType?: string, directories: readonly string[] = []) => {
    const source = selection();
    const activeRole = props.role;
    if (!activeRole || activeRole.disabled || props.readOnly) throw new Error(i18n.t('projects.writeFailed'));
    const mentioned = props.repositories.filter(repo => directories.includes(repo.path));
    const result = await fetchSessionJSON<{ thread: { thread_id: string } }>(`${api}/${props.projectID}/flower/threads`, {
      method: 'POST',
      body: JSON.stringify({
        client_request_id: requestID,
        role_id: activeRole.id,
        role_version: activeRole.version,
        ...(props.primary ? {primary:true} : {}),
        ...(modelID ? { model_id: modelID } : {}),
        ...(permissionType ? { permission_type: permissionType } : {}),
        ...(props.item ? { work_item_id: props.item.work_item_id } : {}),
        ...(mentioned.length === 1 ? { repository_id: mentioned[0].id } : {}),
      }),
    });
    if (mounted && source === selection()) props.onThreadAccepted(result.thread.thread_id);
    return result.thread.thread_id;
  };
  const startReady = createMemo(() => !props.primary || props.readOnly || props.workCount !== undefined || props.itemsFailed);
  const kickoff = createMemo(() => props.role?.manager && props.primary && !props.thread && !props.readOnly && props.workCount === 0);
  const brief = () => props.description.trim();
  const channelProject = () => props.active && props.channels && !props.readOnly && env.env()?.permissions?.can_execute ? props.projectID : '';
  let openChannels: (() => void) | undefined;
  const sources = (starter?: JSX.Element) => <ProjectSources {...props.sources} starter={starter} channels={channelProject() ? () => openChannels?.() : undefined} />;
  const [activeParts,setActiveParts] = createSignal<FlowerConversationParts>();
  createEffect(on(() => {
    const parts = activeParts();
    return parts?.conversationBusy?.() ? parts.threadID() : undefined;
  }, (busy, previous) => {
    if (!busy && previous && previous === props.thread?.thread_id && previous === activeParts()?.threadID()) props.onThreadSettled();
  }));
  const liveScene = createMemo(() => {
    const parts = activeParts();
    if (!props.active || !props.role?.manager || props.readOnly || !parts || parts.threadID() !== (props.thread?.thread_id ?? '')) return;
    return parts.rediScene?.() ?? 'idle';
  });
  const [celebrating, setCelebrating] = createSignal(false);
  createEffect(() => {
    const success = liveScene() === 'done';
    setCelebrating(success);
    if (!success) return;
    const timer = window.setTimeout(() => setCelebrating(false), 1800);
    onCleanup(() => window.clearTimeout(timer));
  });
  const managerScene = createMemo<RediScene>(() => {
    const scene = liveScene();
    if (!scene) return 'idle';
    if (scene !== 'idle' && scene !== 'done') return scene;
    if (hasDraft()) return 'listen';
    return scene === 'done' && celebrating() ? 'done' : 'idle';
  });
  createEffect(() => props.onManagerScene(managerScene()));
  createEffect(() => props.onCurrentModel(props.item ? undefined : activeParts()?.modelID?.()));
  onCleanup(() => props.onCurrentModel(undefined));
  onCleanup(() => props.onManagerScene('idle'));
  function compose(prompt?: string) {
    setSuggestion({scope:embedded.scope,nonce:++suggestionID,prompt:hasDraft() ? undefined : prompt});
  }
  createEffect(on(() => props.terminalTarget, target => {
    if (target) queueMicrotask(() => activeParts()?.focusComposer?.());
  }));
  const renderConversation = (parts: FlowerConversationParts) => {
    setActiveParts(parts);
    onCleanup(() => setActiveParts(current=>current===parts ? undefined : current));
    return <div class="flower-surface flower-surface-companion flex h-full min-h-0 flex-col">
    <FlowerConversationLayout parts={parts} transcriptClass="pr-transcript" composerClass="pr-composer" composerElsewhere={props.archived}>
        <Show when={message()}><div role="status" class="pr-model-notice">{message()}</div></Show>
        <Show when={props.archived && props.sidebar.compact()}><div class="pr-archive-notice" role="status"><ArchiveIcon size={15} /><bdi class="truncate">{props.projectName}</bdi>{i18n.t('projectArchive.readOnly')}</div></Show>
    </FlowerConversationLayout>
    {parts.actionOverlays}
  </div>;
  };
  const welcome = (mode: 'chat' | 'setup', setup?: JSX.Element) => {
    const heading = createUniqueId();
    const draftPlan = () => compose(brief() ? [brief(), i18n.t('projectKickoff.plan')].join('\n\n') : i18n.t('projectKickoff.questions'));
    return <section class="pr-kickoff" aria-labelledby={heading}>
      <div class="pr-kickoff-heading">
        <RoleMark manager avatar={props.role?.avatar} greeting scene={managerScene()} />
        <h2 id={heading}>{i18n.t('projectKickoff.heading', {project:props.projectName})}</h2>
      </div>
      <p>{mode === 'setup' ? i18n.t('projectKickoff.organize') : props.role?.greeting || i18n.t(brief() ? 'projectKickoff.withBrief' : 'projectKickoff.guide', {role:roleName()})}</p>
      {sources(<Show when={mode === 'chat' && !hasDraft()}>
        <button type="button" class="pr-starter" onClick={draftPlan}>
          <Pencil size={15} />{i18n.t(brief() ? 'projectKickoff.fromBrief' : 'projectKickoff.clarify')}
        </button>
      </Show>)}
      {setup}
    </section>;
  };
  const modelCopy = () => roleModelText[i18n.locale()];
  const choices = () => roleModels(props.role);
  const [message, setMessage] = createSignal('');
  let noticeTimer: number | undefined;
  function clearNotice() {
    window.clearTimeout(noticeTimer);
    setMessage('');
  }
  createEffect(on(scope, clearNotice));
  onCleanup(() => window.clearTimeout(noticeTimer));
  async function saveChoice(next: RoleModels, label: string) {
    const source = scope(),
      role = props.role;
    if (!role || !props.configure || props.saving || props.readOnly || props.item) return false;
    const saved = await props.saveModels(role.id, next);
    if (mounted && source === scope() && saved) {
      clearNotice();
      setMessage(label);
      noticeTimer = window.setTimeout(clearNotice, 2400);
    }
    return saved;
  }
  const preference = {
    get id() {
      return props.item ? '' : choices().chat_model_id;
    },
    get editable() {
      return !props.item && props.configure && !props.readOnly && !props.saving;
    },
    async select(model: string, previous: string) {
      const current = choices();
      const worker =
        current.worker_agent_id === 'redi' && !current.worker_model ? previous || model : current.worker_model;
      if (
        !(await saveChoice(
          { ...current, chat_model_id: model, worker_model: worker },
          model + ' · ' + modelCopy().message,
        ))
      )
        throw new Error(i18n.t('projects.writeFailed'));
    },
  };
  const modelPopup = 'pr-quick-options-' + createUniqueId();
  const companion = {
    containsPopup: (node: Node | null) =>
      !!node && document.getElementsByClassName(modelPopup)[0]?.contains(node) === true,
    get label() {
      return modelCopy().worker;
    },
    render(measure: boolean) {
      const agent = () => choices().worker_agent_id;
      const edit = (trigger: HTMLButtonElement) => {
        if (props.role) props.editRole(props.role.id, trigger);
      };
      const initial = () => choices().chat_model_id || activeParts()?.modelID?.();
      if (measure)
        return (
          <span class="pr-worker-measure" aria-hidden="true">
            {agent()
              ? projectWorkerName(agent()) +
                ' · ' +
                (choices().worker_model ||
                  (agent() === 'redi' ? initial() : projectExecution[i18n.locale()].agentDefault))
              : modelCopy().select}
          </span>
        );
      return (
        <Show
          when={agent()}
          keyed
          fallback={
            <button
              type="button"
              class="pr-bind-worker"
              disabled={props.saving}
              onClick={(event) => edit(event.currentTarget)}
            >
              <Cpu size={13} />
              {modelCopy().select}
            </button>
          }
        >
          {(id) => (
            <WorkerModelSelect
              project={props.projectID}
              disabled={props.saving}
              available
              worker={id}
              model={choices().worker_model}
              initial={initial()}
              quick={edit}
              popupClass={modelPopup}
              change={(model) => void saveChoice({ ...choices(), worker_model: model }, modelCopy().tasks)}
            />
          )}
        </Show>
      );
    },
  };
  const handoffs = createWorkerHandoffs({
      project: () => props.projectID, thread: () => props.thread?.thread_id, items: () => props.items,
      snapshot: () => props.workerSnapshotAt, unavailable: () => props.itemsFailed,
      selected: () => props.inspectedRun, status: state => i18n.t(workStatusKey(state)), inspect: props.inspect,
    });
  const embedded: FlowerEmbeddedConversation = {
    modelPreference: preference,
    get companionControl(){return !props.item && props.configure && !props.readOnly ? companion : undefined;},
    controlledThread: true,
    decisionPlacement: 'timeline',
    decisionTarget: props.decisionTarget,
    renderTimelineEnd: threadID => (
      <Show when={props.active && !props.item && !props.readOnly && env.env()?.permissions?.can_execute && props.thread?.thread_id && threadID === props.thread.thread_id && props.thread.thread_id} keyed>{thread =>
        <ProjectDeliveryReview target={()=>props.decisionTarget(thread)} project={props.projectID} thread={thread} busy={!!activeParts()?.conversationBusy?.()} team={props.team} repositories={props.repositories}
          inspectRole={props.editRole} inspectRepositories={() => props.sources.manage('repositories')} received={work => props.onDelivery(work, false)} />
      }</Show>
    ),
    renderTurnAttachment: (thread,turn,run) => <>
      {handoffs(thread,turn,run)}
      <props.questions.Cards thread={thread} turn={turn} run={run}/>
    </>,
    get terminal() { return props.readOnly ? undefined : props.terminalTarget?.composer; },
    get progressPlacement(): 'conversation' | 'composer' { return props.archived ? 'conversation' : 'composer'; },
    get allowFork() { return !props.readOnly; },
    get scope() { return scope(); },
    get threadID() { return props.thread?.thread_id; },
    renderEmpty: ({needsSetup,setup}) => {
      if (!props.role || !startReady()) return null;
      if (kickoff()) return welcome(needsSetup ? 'setup' : 'chat', setup);
      return <ProjectRoleStart role={props.role} name={roleName()} scene={managerScene()} primary={props.primary}
        item={props.item} items={props.itemsFailed ? [] : props.items} inspect={props.openWork} readOnly={props.readOnly} setup={setup} />;
    },
    get request() { const current = suggestion(); return current?.scope === embedded.scope ? current : undefined; },
    onDraftPresence: present => {setHasDraft(present); if (present) setSuggestion(undefined);},
    get repositories() { return props.repositories; },
    get placeholder() { return i18n.t(props.repositories.length ? 'projectKickoff.mention' : 'projects.messagePlaceholder', { role: roleName() }); },
    get onAccepted() {
      const source = selection();
      return (receipt: {thread_id: string}) => { if (mounted && (source === selection() || receipt.thread_id === props.thread?.thread_id)) props.onThreadAccepted(receipt.thread_id); };
    },
    render: renderConversation,
  };
  const title = () => props.primary ? roleName() : conversationTitle(props.thread, roleName());
  const railContext = () => props.sidebar.visibleRow() === (props.thread && !props.primary ? 'thread' : 'role');
  return <div class="pr-conversation">
    <header class="pr-conversation__head">
      <div class="pr-context" data-in-rail={railContext()}>
        <div class="pr-title-line">
          <Show when={props.active && props.sidebar.compact()}><props.sidebar.DrawerTrigger /></Show>
          <Show when={!railContext()}>
            <Show when={props.role}>{member => <RoleMark avatar={member().avatar} manager={member().manager} scene={managerScene()} />}</Show>
            <Show when={title() !== roleName()}><span class="pr-role-name" title={roleName()}>{roleName()}</span><ChevronRight size={14} class="pr-separator" /></Show>
          </Show>
          <h1 title={title()}>{title()}</h1>
        </div>
        <div class="pr-context-actions">
          <div class="pr-inbox"><Show when={channelProject()} keyed>{project => <ProjectChannels project={project} team={props.team} repositories={props.repositories}
            editRole={props.editRole} addRepository={trigger=>props.setup('repository',trigger)} remotes={props.remotes} materials={props.materials} addDocument={trigger=>props.sources.add({kind:'document'},trigger)} items={props.items} openWork={props.openWork} registerOpen={open => {openChannels = open;}}
            assist={props.role?.manager && !props.item && !hasDraft() && activeParts()?.modelID?.() && !activeParts()?.conversationBusy?.() ? compose : undefined}
            inspect={(role,source,goal) => setDelivery({scope:embedded.scope,role,source,goal,repository:'',model:activeParts()?.modelID?.() ?? ''})} />}</Show></div>
          {props.revealPanel()}
          {props.workerStatus()}
        </div>
        <Show when={props.role?.disabled}><div class="pr-meta"><span class="pr-status">{i18n.t('projectManager.disabled')}</span></div></Show>
      </div>
    </header>
    <Show when={props.role} fallback={<div class="grid flex-1 place-items-center text-muted-foreground">{i18n.t('projects.rolesEmpty')}</div>}>
      <EnvAIPage class="min-h-0 flex-1" engaged={props.active} transcriptVisible={props.active} draftCoordinator={drafts} embeddedConversation={embedded}
        projectID={props.projectID} openProjectTerminal={props.openProjectTerminal} prepareInitialThread={prepareInitialThread} readOnly={props.readOnly} />
      <Show when={kickoff() && env.aiReadinessController && !['ready','degraded'].includes(env.aiReadinessController.snapshot().state)}>
        <div class="pr-sources-fallback">{sources()}</div>
      </Show>
    </Show>
    <Show when={delivery()} keyed>{initial => <Show when={channelProject() && initial.scope === embedded.scope}>
      <ProjectDeliveryDialog project={props.projectID} initial={initial} team={props.team} repositories={props.repositories} setup={props.setup} editRole={props.editRole}
        close={() => setDelivery(undefined)} complete={work => { setDelivery(undefined); props.onDelivery(work); }} />
    </Show>}</Show>
  </div>;
}

const entryAnimations = new Set(['pr-reveal', 'pr-unfold', 'pr-greet', 'pr-panel-content', 'pr-plant', 'pr-contours']);

export default function EnvProjectsPage() {
  let page!: HTMLDivElement;
  // Restoring display restarts CSS keyframes. Settle only workspace entrances
  // before paint, leaving live status, portraits and embedded views alone.
  const pageVisible = useViewActivation().visible;
  const [foreground, setForeground] = createSignal(!document.hidden);
  const onVisibility = () => setForeground(!document.hidden);
  document.addEventListener('visibilitychange', onVisibility);
  onCleanup(() => document.removeEventListener('visibilitychange', onVisibility));
  const watchingWork = createMemo(() => pageVisible() && foreground());
  createEffect(on(pageVisible, visible => {
    if (!visible) return;
    for (const animation of page.getAnimations({subtree:true})) {
      if (animation instanceof CSSAnimation && entryAnimations.has(animation.animationName)) animation.finish();
    }
  }, {defer:true}));
  const env = useEnvContext();
  const i18n = useI18n();
  const access = () => env.resourceCacheAccess?.();
  const environmentID = () => env.env_id()?.trim() || 'default';
  const selectionKey = (projectID: string) => `redeven.projects.selection:${environmentID()}:${projectID}`;
  const canWrite = () => !failed() && !catalogFailed() && access()?.phase === 'ready' && !!env.env()?.permissions?.can_write;
  const [projects, setProjects] = createSignal<Project[]>([]);
  const activeProjects = createMemo(() => projects().filter(project => !project.archived));
  const archives = createMemo(() => projects().filter(project => project.archived));
  const [archiveOpen, setArchiveOpen] = createSignal(false);
  const [archiveRevision, refreshArchive] = createSignal(0);
  const [selected, setSelected] = createSignal('');
  const [detailStore, setDetailStore] = createStore<{workspace?: Workspace}>({});
  const workspace = () => detailStore.workspace;
  const setWorkspace = (next?: Workspace) => setDetailStore('workspace', reconcile(next));
  const [threads, setThreads] = createSignal<ProjectThread[]>([]);
  const [roleID, setRoleID] = createSignal('');
  const [managerScene, setManagerScene] = createSignal<RediScene>('idle');
  const [currentModel, setCurrentModel] = createSignal<string>();
  const [roleThreadID, setRoleThreadID] = createSignal('');
  const [homes, setHomes] = createSignal<Record<string,string>>();
  const [separate, setSeparate] = createSignal(false);
  const [itemID, setItemID] = createSignal('');
  const primary = () => !itemID() && !separate() && (!roleThreadID() || homes()?.[roleID()] === roleThreadID());
  const [poll, setPoll] = createStore<{items: WorkItem[]; workers?: ActiveWorker[]}>({items: []});
  const items = () => poll.items;
  const setItems = (rows: WorkItem[]) => setPoll('items', reconcile(rows, { key: 'work_item_id' }));
  const conversations = createMemo(() => projectConversations(threads(), items()));
  const [preferences, setPreferences] = createSignal<ThreadPreferences>({});
  const preferenceKey = (id: string) => selectionKey(id) + ':threads';
  function organize(id: string, preference?: ThreadPreferences[string]) {
    const next = {...preferences()};
    if (preference) next[id] = preference;
    else delete next[id];
    setPreferences(next);
    writeUIStorageJSON(preferenceKey(selected()),next);
  }
  const archivable = (id: string) => {
    const row = conversations().get(id);
    return row && !questions.open().some(q=>q.thread_id===id) && !activeRunStatuses.has(row.thread.run_status) && row.work.every(item => item.status === 'verified' && !item.unread_update);
  };
  const archivedThread = (id: string) => preferences()[id] === 'archived' && archivable(id);
  let positions: Record<string,Position> = {};
  const [inspectedID, setInspectedID] = createSignal('');
  const [chosenRun, chooseRun] = createSignal('');
  const inspected = createMemo(() => items().find(item => item.work_item_id === inspectedID()));
  let deliveryRevision = 0;
  const [itemsLoaded, setItemsLoaded] = createSignal(false);
  const [itemsFailed, setItemsFailed] = createSignal(false);
  const selectedItem = createMemo(() => itemID() && !roleThreadID() ? items().find(item => item.role_id === roleID() && item.work_item_id === itemID() && !item.execution_thread_id) : undefined);
  const [newRoleConversation, setNewRoleConversation] = createSignal(false);
  const [features, setFeatures] = createSignal(false);
  const [feature, setFeature] = createSignal<Feature>('overview');
  const [workflowID, setWorkflowID] = createSignal('');
  const [roleFlows, setRoleFlows] = createStore<RoleWorkflow[]>([]);
  const [flowsFailed, setFlowsFailed] = createSignal(false);
  const [flowsRevision, refreshFlows] = createSignal(0);
  const [filter, setFilter] = createSignal('');
  const [liveOnly, setLiveOnly] = createSignal(false);
  const query = createMemo(() => filter().trim().toLocaleLowerCase());
  const matches = (text: string) => !query() || text.toLocaleLowerCase().includes(query());
  const filtering = () => !!query() || liveOnly();
  let filterInput: HTMLInputElement | undefined;
  const [editor, setEditor] = createSignal<ProjectEditTarget>();
  const [editorOpen, setEditorOpen] = createSignal(false);
  const conversationActive = () => !features();
  const [visitedConversation, setVisitedConversation] = createSignal(false);
  createEffect(() => { if (selected() && conversationActive()) setVisitedConversation(true); });
  const workers = createMemo(() => {
    const byItem = new Map(items().map(row => [row.work_item_id, row]));
    return poll.workers?.filter(worker => {
      const row = byItem.get(worker.work_item_id ?? '');
      return !row || (row.status === 'running' && (!row.last_run_id || row.last_run_id === worker.work_id));
    });
  });
  const workersByItem = createMemo(() => new Map((workers() ?? []).map(worker => [worker.work_item_id,worker])));
  const inspectedWorker = () => workersByItem().get(inspected()?.work_item_id);
  const setWorkers = (rows?: ActiveWorker[]) => setPoll('workers', reconcile(rows, { key: 'work_id' }));
  const [workerFailed, setWorkerFailed] = createSignal(false);
  const [workerSnapshotAt, setWorkerSnapshotAt] = createSignal(0);
  const [stopPending, setStopPending] = createSignal<string[]>([]);
  const [stopFailed, setStopFailed] = createSignal('');
  const [appToAdd, setAppToAdd] = createSignal('');
  const [openingApp, setOpeningApp] = createSignal('');
  const [appError, setAppError] = createSignal(false);
  const [repositoryError, setRepositoryError] = createSignal('');
  const [openingRepository, setOpeningRepository] = createSignal('');
  const [catalogReady, setCatalogReady] = createSignal(false);
  const [catalogFailed, setCatalogFailed] = createSignal(false);
  const [loading, setLoading] = createSignal(true);
  const [failed, setFailed] = createSignal(false);
  const [writeError, setWriteError] = createSignal(false);
  const [source, setSource] = createSignal<{project: string; target: SourceTarget}>();
  const [terminalTarget, setTerminalTarget] = createSignal<{repository?: string; session?: string}>();
  const [saving, setSaving] = createSignal(false);
  const [threadLoaded, setThreadLoaded] = createSignal(false);
  const [threadFailed, setThreadFailed] = createSignal(false);
  const [threadCursor, setThreadCursor] = createSignal('');
  const [loadingMoreThreads, setLoadingMoreThreads] = createSignal(false);
  const [revision, refresh] = createSignal(0);
  const [threadRevision, refreshThreads] = createSignal(0);
  const displayName = useProjectRoleName();
  const team = createMemo(() => [...(workspace()?.roles ?? [])].sort((left, right) => Number(!!right.manager) - Number(!!left.manager)));
  const role = createMemo(() => team().find(item => item.id === roleID()) ?? team()[0]);
  const versions = createMemo(() => team().map(member => member.id + ':' + member.version).join(','));
  createEffect(on(versions, (current, previous) => {
    if (previous && current && threadLoaded()) refreshThreads(value => value + 1);
  }));
  const appInventory = () => env.projectAppInventory?.() ?? { state: 'error' as const, items: [] };
  const availableApps = createMemo(() => {
    const bound = new Set(workspace()?.apps.map(item => item.plugin_instance_id) ?? []);
    return appInventory().items.filter(item => !bound.has(item.appInstanceID));
  });
  const selectedRoleThread = createMemo<ProjectThread | undefined>(() => {
    if (newRoleConversation()) return undefined;
    const selectedThread = threads().find(item => item.thread_id === roleThreadID());
    if (selectedThread) return selectedThread.project_role_id === role()?.id ? selectedThread : undefined;
    return roleThreadID() ? { thread_id: roleThreadID(), project_role_id: role()?.id, title: '', run_status: 'unknown' } : undefined;
  });
  const readyWorkspace = () => workspace()?.project.id === selected() ? workspace() : undefined;
  let mainPane: HTMLElement | undefined;
  let focusNewProject = '';
  let projectTrigger: HTMLElement | undefined;
  const sidebar = createProjectSidebar(() => mainPane?.focus({preventScroll:true}));
  const [terminalChat, setTerminalChat] = createSignal<TerminalTarget>();
  const panels = createProjectPanels({
    full: () => features() ? feature() : undefined,
    focusChat: () => mainPane?.focus({preventScroll:true}),
    select: sidebar.select,
    canExpand: id => !sidebar.compact() && allowed() && (id !== 'terminals' || canExecute()),
  });
  function chooseFeature(next: Feature, workflow = '') {
    batch(() => { setWorkflowID(workflow); setFeatures(true); setFeature(next); sidebar.select(true); });
    mainPane?.querySelector('.pr-panel-body:not([hidden])')?.scrollTo(0, 0);
  }
  function toggleNavigation(next: boolean) {
    if (!next) {setWorkflowID(''); panels.uncover();}
    setFeatures(next); edit(null);
  }
  function clearFilters() { setFilter(''); setLiveOnly(false); }
  function handleEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!features() && filtering()) {
      event.preventDefault(); event.stopPropagation(); clearFilters(); filterInput?.focus({preventScroll:true});
    }
  }
  let projectGeneration = 0;
  let threadGeneration = 0;
  let request: { key: string; id: string } | undefined;
  let owner: string | undefined;

  function edit(kind: ProjectEditTarget['kind'] | null, selectedRole?: Role, trigger?: HTMLElement) {
    if (!kind) { setEditorOpen(false); return; }
    if (!(kind === 'create' ? canWrite() : allowed()) || saving()) return;
    trigger?.focus({preventScroll:true});
    setWriteError(false);
    const projectID = selected();
    batch(() => {
      setEditorOpen(true);
      setEditor(kind === 'project' ? {kind, projectID, name:workspace()?.project.name ?? '', description:workspace()?.project.description ?? ''}
        : kind === 'role' ? {kind, projectID, role:selectedRole} : {kind, projectID});
    });
  }

  const open = (id: string) => batch(() => {
    setArchiveOpen(false);
    panels.reset();
    setInspectedID(''); chooseRun(''); setRequestID('');
    positions = {};
    setHomes(undefined); setSeparate(false);
    setPreferences(id ? readUIStorageJSON<ThreadPreferences>(preferenceKey(id),{}) : {});
    setSource(undefined);
    setTerminalTarget(undefined);
    setWorkflowID(''); setOpeningApp(''); setOpeningRepository(''); setRepositoryError('');
    clearFilters();
    setSelected(id); setVisitedConversation(false); setFailed(false);
    setWorkspace(undefined);
    setThreads([]);
    setThreadCursor('');
    setThreadLoaded(false);
    setFeatures(false);
    setFeature('overview');
    setRoleID('');
    setRoleThreadID('');
    setNewRoleConversation(false);
    setItemID(''); setItems([]);
    sidebar.select();
    setAppToAdd(''); setAppError(false); setWriteError(false);
    edit(null);
    if (id) {
      const saved = readUIStorageJSON<Selection | null>(selectionKey(id), null);
      positions = saved?.positions ?? {};
      setFeatures(saved?.features === true);
      setFeature(isFeature(saved?.feature) ? saved.feature : 'overview');
      setRoleID(saved?.roleID ?? '');
      setItemID(saved?.threadID ? '' : saved?.itemID ?? '');
      if ((saved?.itemID || saved?.draft) && !saved.threadID) {
        setNewRoleConversation(true);
        setSeparate(!!saved.independent);
      }
      setRoleThreadID(saved?.threadID ?? '');
    }
  });

  function applyCatalog(rows: Project[]) {
    const preview = archives().some(row => row.id === selected());
    setProjects(rows);
    const current = rows.find(row => row.id === selected());
    if (current && (!current.archived || preview)) return;
    const next = activeProjects()[0]?.id ?? '';
    if (selected() !== next) open(next);
  }

  createEffect(() => {
    const session = access();
    const identity = JSON.stringify([environmentID(), session?.authenticatedScope]);
    if (identity !== owner || session?.phase !== 'ready') untrack(() => {open(''); setProjects([]); setCatalogReady(false);});
    owner = identity;
    revision();
    archiveRevision();
    if (session?.phase !== 'ready') {setCatalogFailed(session?.phase === 'denied'); return;}
    const abort = new AbortController(); onCleanup(() => abort.abort());
    void fetchSessionJSON<Project[]>(api, {signal:abort.signal}).then(rows => {
      if (abort.signal.aborted) return;
      batch(() => {
        applyCatalog(rows); setCatalogReady(true); setCatalogFailed(false);
      });
    }).catch(error => {
      if (abort.signal.aborted) return;
      if (!recoverableRead(error)) {open(''); setProjects([]); setCatalogReady(false);}
      setCatalogFailed(true);
    });
  });

  createEffect(() => {
    const session = access();
    const id = selected();
    revision();
    const sequence = ++projectGeneration;
    setOpeningApp(''); setOpeningRepository('');
    const abort = new AbortController();
    onCleanup(() => abort.abort());
    setLoading(true);
    setSaving(false);
    if (!id || session?.phase !== 'ready') {
      setWorkspace(undefined);
      setFailed(session?.phase === 'denied');
      setLoading(false);
      return;
    }
    void fetchSessionJSON<Workspace>(`${api}/${id}`, {signal:abort.signal}).then(detail => {
      if (abort.signal.aborted || sequence !== projectGeneration) return;
      setWorkspace(detail);
      setFailed(false);
      setLoading(false);
      if (id && focusNewProject === id) {
        focusNewProject = '';
        queueMicrotask(() => { if (selected() === id) mainPane?.focus({preventScroll:true}); });
      }
    }).catch(error => {
      if (abort.signal.aborted || sequence !== projectGeneration) return;
      if (!recoverableRead(error)) setWorkspace(undefined);
      setFailed(true);
      setLoading(false);
    });
  });

  createEffect(() => {
    const id = selected();
    const sequence = threadRevision();
    const session = access();
    const requestGeneration = ++threadGeneration;
    setLoadingMoreThreads(false);
    if (!id || session?.phase !== 'ready') {
      setThreads([]);
      setThreadCursor('');
      setThreadFailed(false);
      setThreadLoaded(false);
      return;
    }
    const abort = new AbortController();
    onCleanup(() => abort.abort());
    setThreadFailed(false);
    const query = new URLSearchParams({ limit: '200' });
    void fetchSessionJSON<ProjectThreadList>(`${api}/${id}/flower/threads?${query}`, {
      signal: abort.signal,
      headers: { 'X-Redeven-Project-ID': id },
    }).then(result => {
      if (abort.signal.aborted || requestGeneration !== threadGeneration || sequence !== threadRevision()) return;
      batch(() => {
        const home = result.role_homes?.[roleID()];
        const previous = homes()?.[roleID()];
        if (result.role_homes && !itemID() && !separate() && (!threadLoaded() || (previous && roleThreadID() === previous && previous !== home))) {
          setRoleThreadID(home ?? '');
          setNewRoleConversation(!home);
        }
        setHomes(result.role_homes);
        setThreads(result.threads ?? []);
      });
      setThreadCursor(result.next_cursor ?? '');
      setThreadLoaded(true);
    }).catch(() => {
      if (abort.signal.aborted || requestGeneration !== threadGeneration || sequence !== threadRevision()) return;
      setThreadFailed(true);
    });
  });

  createEffect(() => {
    if (!selected()) return;
    const position = {threadID:roleThreadID(),itemID:itemID(),draft:newRoleConversation(),independent:separate()};
    if (roleID() && (position.draft || (itemsLoaded() && !itemsFailed() && conversations().get(position.threadID)?.thread.project_role_id === roleID()))) {
      positions[roleID()] = position;
    }
    writeUIStorageJSON(selectionKey(selected()), {
      roleID: roleID(), ...position, positions, features: features(), feature: feature(),
    } satisfies Selection);
  });

  createEffect(() => {
    const first = team()[0];
    if (first && !team().some(item => item.id === roleID())) {
      setRoleID(first.id);
      setItemID('');
      setRoleThreadID('');
      setNewRoleConversation(false);
    }
  });

  createEffect(() => {
    const activeRole = role();
    if (!activeRole || !threadLoaded() || !itemsLoaded() || newRoleConversation()) return;
    const selectedThread = threads().find(item => item.thread_id === roleThreadID());
    if (selectedThread && selectedThread.project_role_id !== activeRole.id) {
      batch(() => { setRoleThreadID(''); setItemID(''); });
      return;
    }
    const restricted = items().find(item => item.execution_thread_id && (item.execution_thread_id === roleThreadID() || item.latest_thread_id === roleThreadID() || item.work_item_id === selectedThread?.work_item_id));
    if (restricted || selectedThread?.work_item_id) {
      const source = conversations().get(restricted?.source_thread_id ?? restricted?.execution_scope?.source_thread ?? '')?.thread;
      batch(() => {
        setRoleThreadID(source?.thread_id ?? '');
        if (source?.project_role_id) setRoleID(source.project_role_id);
        setNewRoleConversation(!source);
      });
      return;
    }
    if (roleThreadID()) return;
    if (itemID() || itemsFailed()) return;
    const home = homes()?.[activeRole.id];
    if (home) { setRoleThreadID(home); return; }
    const first = homes() ? undefined : firstConversation(activeRole.id);
    if (first) setRoleThreadID(first.thread_id);
    else setNewRoleConversation(true);
  });

  createEffect(() => {
    const id = selected();
    const session = access();
    if (!id || session?.phase !== 'ready') return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const checkTeam = async () => {
      const generation = projectGeneration;
      try {
        if (document.hidden || editorOpen() || saving() || !readyWorkspace() || failed()) return;
        const rows = await fetchSessionJSON<Project[]>(api, {signal:abort.signal});
        if (abort.signal.aborted || generation !== projectGeneration || editorOpen() || saving()) return;
        const current = rows.find(project => project.id === id);
        if (!current) { setWorkspace(undefined); setFailed(true); return; }
        if (current.archived && !workspace()?.project.archived) { batch(() => applyCatalog(rows)); return; }
        if (current.revision !== workspace()?.project.revision) {
          const next = await fetchSessionJSON<Workspace>(`${api}/${id}`, {signal:abort.signal});
          if (abort.signal.aborted || generation !== projectGeneration || editorOpen() || saving()) return;
          batch(() => {setWorkspace(next); setProjects(rows);});
        } else if (rows.length !== projects().length || rows.some((row,index) => row.id !== projects()[index].id || row.revision !== projects()[index].revision)) {
          setProjects(rows);
        }
      } catch (error) {
        if (!abort.signal.aborted && generation === projectGeneration && !recoverableRead(error)) {setWorkspace(undefined); setFailed(true);}
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(() => void checkTeam(), 5000);
      }
    };
    timer = setTimeout(() => void checkTeam(), 5000);
    onCleanup(() => {abort.abort(); clearTimeout(timer);});
  });

  let refreshWork: (() => void) | undefined;
  createEffect(() => {
    selected(); access();
    setWorkers(undefined); setItems([]); setItemsLoaded(false); setItemsFailed(false); setWorkerFailed(false); setStopPending([]); setStopFailed('');
  });
  createEffect(() => {
    const id = selected(); const session = access();
    if (!id || session?.phase !== 'ready' || !watchingWork()) return;
    const abort = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    let loading = false;
    const load = async () => {
      loading = true;
      const before = deliveryRevision;
      const [active, work] = await Promise.allSettled([fetchSessionJSON<ActiveWorker[]>(`${api}/${id}/workers`, { signal: abort.signal }), fetchSessionJSON<WorkItem[]>(`${api}/${id}/work-items`, { signal: abort.signal })]);
      if (abort.signal.aborted) return;
      loading = false;
      if (before !== deliveryRevision) { timer = setTimeout(() => void load(), 0); return; }
      batch(() => {
        setWorkerFailed(active.status === 'rejected');
        if (active.status === 'fulfilled') {
          setWorkerSnapshotAt(Date.now());
          setWorkers(active.value.filter(worker => worker.status === 'running'));
        } else if (!recoverableRead(active.reason)) setWorkers(undefined);
        if (active.status === 'fulfilled' && work.status === 'fulfilled') setStopPending(current => current.filter(run => active.value.some(worker => worker.work_id === run) || work.value.some(item => item.queued_worker?.work_id === run)));
        setItemsFailed(work.status === 'rejected');
        if (work.status === 'fulfilled') {
          if (itemsLoaded() && work.value.some(next => !items().some(previous => previous.latest_thread_id === next.latest_thread_id))) refreshThreads(value => value + 1);
          setItems(work.value);
        }
        else if (!recoverableRead(work.reason)) setItems([]);
        setItemsLoaded(true);
      });
      if (!abort.signal.aborted) timer = setTimeout(() => void load(), 5000);
    };
    refreshWork = () => {
      if (loading) { deliveryRevision++; return; }
      clearTimeout(timer);
      void load();
    };
    onCleanup(() => { refreshWork = undefined; abort.abort(); clearTimeout(timer); }); void load();
  });

  createEffect(() => {
    const id = selected();
    const ready = access()?.phase === 'ready';
    flowsRevision();
    setFlowsFailed(false);
    setRoleFlows(reconcile([]));
    if (!id || !ready || features()) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const rows = await requestAutomation<RoleWorkflow[]>('/role-workflows', undefined, abort.signal, id);
        if (abort.signal.aborted) return;
        setRoleFlows(reconcile(rows, {key: 'id'}));
        setFlowsFailed(false);
      } catch (error) {
        if (abort.signal.aborted) return;
        if (!recoverableRead(error)) setRoleFlows(reconcile([]));
        setFlowsFailed(true);
      }
      if (!abort.signal.aborted) timer = setTimeout(() => void load(), 5000);
    }
    onCleanup(() => { abort.abort(); clearTimeout(timer); });
    void load();
  });

  async function stopWorker(id: string, waiting = false) {
    if (!canWrite() || !env.env()?.permissions?.can_execute || workerFailed() || itemsFailed() || stopPending().includes(id)) return;
    const project = selected(); const scope = access()?.authenticatedScope;
    setStopPending(current => [...current, id]); setStopFailed('');
    try {
      await fetchSessionJSON(`${api}/${project}/workers/${encodeURIComponent(id)}/${waiting ? 'cancel-wait' : 'stop'}`, { method: 'POST', headers:{'X-Redeven-Project-ID':project} });
      if (waiting && selected() === project && access()?.authenticatedScope === scope) {
        deliveryRevision++;
        setPoll('items', item => item.queued_worker?.work_id === id, 'queued_worker', undefined);
      }
    }
    catch { if (selected() === project && access()?.authenticatedScope === scope) { setStopFailed(id); setStopPending(current => current.filter(item => item !== id)); } }
  }

  async function mutate(action: string, values: Record<string, unknown> = {}, method = 'POST', id = selected()) {
    if (!canWrite() || saving()) return false;
    const sequence = projectGeneration;
    const target = action === 'restore' && archiveOpen() ? archives().find(row => row.id === id) : workspace()?.project;
    if (id && target?.id !== id) return false;
    const body = { ...values, revision: id && target ? target.revision : 0 };
    const key = JSON.stringify([owner, id, action, method, body]);
    if (request?.key !== key) request = { key, id: crypto.randomUUID() };
    setSaving(true);
    setWriteError(false);
    try {
      const path = [api, id, action].filter(Boolean).join('/');
      const result = await fetchSessionJSON<{ id: string }>(path, { method, headers: action === 'extensions' || action==='execution' || action.startsWith('roles') ? {'X-Redeven-Project-ID':id} : undefined, body: JSON.stringify({ ...body, request_id: request.id }) });
      if (sequence !== projectGeneration) return false;
      request = undefined;
      if (action.startsWith('roles/') && values.models && Object.keys(values).length===1) {
        const roleID=action.slice('roles/'.length);
        batch(()=>{
          setDetailStore('workspace','roles',row=>row.id===roleID,'models',{...values.models as RoleModels,revision:body.revision+1});
          setDetailStore('workspace','project','revision',body.revision+1);
        });
      }
      edit(null);
      batch(() => {
        if (!id) { focusNewProject = result.id; open(result.id); }
        if (action === 'archive' || action === 'restore') {
          const archived = action === 'archive';
          setProjects(rows => rows.map(row => row.id === id ? {...row, archived} : row));
          setArchiveOpen(false);
          const next = archived ? activeProjects()[0]?.id ?? '' : id;
          if (next !== selected()) { focusNewProject = next; open(next); }
        }
        refresh(value => value + 1);
      });
      return true;
    } catch {
      if (sequence === projectGeneration) setWriteError(true);
      return false;
    } finally {
      if (sequence === projectGeneration) setSaving(false);
    }
  }

  // Admission assigns a thread to the current draft. Only a user selection,
  // a scope change or the removal of the exact source detaches the target.
  createEffect(on(selected, () => setTerminalChat(undefined), { defer: true }));
  createEffect(() => {
    const target = terminalChat();
    if (target && (!target.valid() || !canExecute() || role()?.disabled)) setTerminalChat(undefined);
  });
  async function loadMoreThreads() {
    const id = selected();
    const cursor = threadCursor();
    if (!id || !cursor || loadingMoreThreads()) return;
    const requestGeneration = threadGeneration;
    setLoadingMoreThreads(true);
    try {
      const query = new URLSearchParams({ limit: '200', cursor });
      const result = await fetchSessionJSON<ProjectThreadList>(`${api}/${id}/flower/threads?${query}`, {
        headers: { 'X-Redeven-Project-ID': id },
      });
      if (requestGeneration !== threadGeneration || id !== selected()) return;
      setThreads(current => {
        const seen = new Set(current.map(item => item.thread_id));
        return [...current, ...(result.threads ?? []).filter(item => !seen.has(item.thread_id))];
      });
      setThreadCursor(result.next_cursor ?? '');
    } catch {
      if (requestGeneration === threadGeneration) setThreadFailed(true);
    } finally {
      if (requestGeneration === threadGeneration) setLoadingMoreThreads(false);
    }
  }

  async function openProjectApp(instanceID: string) {
    const target = appInventory().items.find(item => item.appInstanceID === instanceID)?.launchTarget;
    if (!target || !env.openProjectApp || openingApp()) return;
    const generation = projectGeneration;
    setOpeningApp(instanceID);
    setAppError(false);
    try {
      await env.openProjectApp(target);
    } catch {
      if (generation === projectGeneration) setAppError(true);
    } finally {
      if (generation === projectGeneration) setOpeningApp('');
    }
  }

  async function openRepository(repository: Repository) {
    const generation = projectGeneration;
    setOpeningRepository(repository.id);
    setRepositoryError('');
    try {
      await env.openFileBrowserAtPath(repository.path, {title: repository.name});
    } catch {
      if (generation === projectGeneration) setRepositoryError(repository.id);
    } finally {
      if (generation === projectGeneration) setOpeningRepository('');
    }
  }

  const allowed = () => canWrite() && !workspace()?.project.archived;
  const canExecute = () => allowed() && !!env.env()?.permissions?.can_execute;
  function openTerminal(id: string) {
    if (!canExecute() || !readyWorkspace()?.repositories.some(repo => repo.id === id)) return;
    revealTerminal({repository: id});
  }
  function revealTerminal(target: {repository: string} | {session: string}) {
    batch(() => {
      setSource(undefined);
      setTerminalTarget(target);
      if (features()) chooseFeature('terminals');
      else panels.open('terminals');
    });
  }
  createEffect(() => { if (panels.active() !== 'terminals') setTerminalTarget(undefined); });
  function addSource(target: SourceTarget, trigger?: HTMLButtonElement) {
    if (!allowed() || saving()) return;
    trigger?.focus({preventScroll:true});
    setWriteError(false);
    setSource({project:selected(), target});
  }
  const workCount = () => itemsLoaded() && !itemsFailed() ? items().length : undefined;
  const simpleTeam = () => team().length === 1 && workCount() === 0 && !threads().length && !roleFlows.length && !workers()?.length && !filtering();
  const editorAllowed = (target: ProjectEditTarget) => (target.kind === 'create' ? canWrite() : allowed()) && target.projectID === selected();
  createEffect(() => {
    const target = editor();
    if (target && !editorAllowed(target)) { setEditorOpen(false); setEditor(undefined); }
    const active = source();
    if (active && (!allowed() || active.project !== selected() || (active.target.kind === 'access' || active.target.kind === 'extensions') && !canExecute())) setSource(undefined);
  });

  function focusConversation() {
    panels.uncover();
    sidebar.select();
    edit(null);
  }
  function firstConversation(role: string) {
    return Array.from(conversations().values()).find(entry => entry.thread.project_role_id === role && !archivedThread(entry.thread.thread_id))?.thread;
  }
  const selectRole = (item: Role) => batch(() => {
    setTerminalChat(undefined);
    const remembered = positions[item.id];
    const previous = remembered?.threadID && !archivedThread(remembered.threadID) && conversations().get(remembered.threadID)?.thread;
    const current = previous && previous.project_role_id === item.id ? previous : firstConversation(item.id);
    const home = homes()?.[item.id];
    const draft = !home && (!!homes() || remembered?.draft || !current);
    setSeparate(!homes() && !!remembered?.independent && draft);
    setFeatures(false);
    setRoleID(item.id);
    setItemID(!homes() && remembered?.draft ? remembered.itemID ?? '' : '');
    setRoleThreadID(home || (draft ? '' : current?.thread_id ?? ''));
    setNewRoleConversation(draft);
    focusConversation();
  });
  const markSeen = async (row: WorkItem) => {
    const project = selected();
    const generation = projectGeneration;
    const update = row?.unread_update;
    if (!project || !allowed() || !row || !update) return;
    try {
      await fetchSessionJSON(`${api}/${project}/work-seen/${row.work_item_id}`, {
        method:'POST', headers:{'X-Redeven-Project-ID':project}, body:JSON.stringify({update}),
      });
      if (project !== selected() || generation !== projectGeneration) return;
      deliveryRevision++;
      setPoll('items', item => item.work_item_id === row.work_item_id && item.unread_update === update, 'unread_update', undefined);
    } catch { return; }
  };
  const selectThread = (thread: ProjectThread) => batch(() => {
    setTerminalChat(undefined);
    setFeatures(false);
    setItemID('');
    setSeparate(false);
    if (thread.project_role_id) setRoleID(thread.project_role_id);
    setRoleThreadID(thread.thread_id);
    setNewRoleConversation(false);
    focusConversation();
  });
  const startRoleConversation = (member: Role | undefined, work?: WorkItem) => batch(() => {
    setTerminalChat(undefined);
    if (!allowed() || !member || member.disabled) return;
    clearFilters();
    setFeatures(false);
    setSeparate(true);
    setRoleID(member.id);
    setItemID(work?.work_item_id ?? ''); setRoleThreadID('');
    setNewRoleConversation(true);
    focusConversation();
  });
  const labels = () => questionText[i18n.locale()];
  const questionProject = createMemo(() => {
    const permissions = env.env()?.permissions;
    return access()?.phase === 'ready' && permissions?.can_read && permissions.can_write && permissions.can_execute ? selected() : '';
  });
  const questions = createProjectQuestions(questionProject,
    id => canExecute() && team().some(member=>member.id===id && !member.disabled), watchingWork);
  const waiting = createMemo(() => new Set([
    ...questions.open().map(q=>q.work_item_id), ...questions.attention().map(t=>t.work_item_id),
  ].filter(Boolean)));
  const priority = (work:WorkItem) => {
    if (waiting().has(work.work_item_id) || workState(work)==='waiting_user') return 0;
    if (work.unread_update) return 1;
    if (work.status==='running' || work.queued_worker) return 2;
    return ['verified','cancelled'].includes(work.status) ? 4 : 3;
  };
  const [workerQuery,setWorkerQuery] = createSignal('');
  createEffect(on(selected,()=>setWorkerQuery('')));
  const sorted = createMemo(()=>{
    const term=workerQuery().trim().toLocaleLowerCase();
    return items().filter(work=>!term || [work.goal, displayName(team().find(role=>role.id===work.role_id)),
      work.last_worker_agent_id,work.queued_worker?.worker_agent_id].join(' ').toLocaleLowerCase().includes(term))
      .sort((a,b)=>priority(a)-priority(b));
  });
  const requests = createMemo(()=>questions.open().filter(q=>!q.work_item_id || !items().some(item=>item.work_item_id===q.work_item_id)));
  const native = createMemo(()=>questions.attention().filter(t=>!t.work_item_id || !items().some(item=>item.work_item_id===t.work_item_id)));
  const count = () => requests().length + native().length + items().filter(item=>priority(item)===0).length;
  // Capture the route before reconciliation can update a thread in place.
  const requestKey = (row:ProjectAttention) => JSON.stringify([row.thread_id,row.active_run_id,row.run_status,row.delivery_preview]);
  const [requestID, setRequestID] = createSignal('');
  const [decisionDock, setDecisionDock] = createSignal<{thread:string; run?:string; preview?:boolean; element:HTMLElement}>();
  const decisionTarget = (thread:string, run?:string) => {
    const dock = decisionDock();
    if (panels.active() !== 'runs' || dock?.thread !== thread || !!dock.preview !== (run === undefined) || (!dock.preview && dock.run && dock.run !== run)) return;
    return dock.element;
  };
  const requestDetail = createMemo(() => requestID() ? questions.attention().find(row => requestKey(row) === requestID()) : undefined);
  createEffect(() => { if (requestID() && !requestDetail()) setRequestID(''); });
  const inDetail = () => !!inspected() || !!requestDetail();
  const requestLabel = (thread: ProjectAttention) => thread.title || displayName(team().find(member=>member.id===thread.project_role_id)) || labels().requests;
  function inspectRequest(thread: ProjectAttention) {
    batch(() => {
      setInspectedID(''); chooseRun(''); setRequestID(requestKey(thread));
      panels.open('runs'); questions.reload();
    });
  }
  function DetailBack() {
    return <button type="button" class="pr-criteria-toggle pr-worker-back" onClick={showWorkers}
      ref={element=>queueMicrotask(()=>{
        if (!element.isConnected) return;
        element.closest('.pr-panel-body')?.scrollTo(0,0);
      })}><ChevronRight class="rotate-180" size={14}/>{labels().workers}</button>;
  }
  function DecisionDetail(props: {thread:ProjectAttention}) {
    const current = () => props.thread.thread_id === selectedRoleThread()?.thread_id;
    const writable = () => canExecute() && team().some(member=>member.id===props.thread.project_role_id && !member.disabled);
    return <Show when={writable()} fallback={<span role="status">{i18n.t('projectRole.unavailable')}</span>}>
      <Show when={current()} fallback={
        <Show when={props.thread.delivery_preview} fallback={
          <ScopedExecution project={selected()} thread={props.thread.thread_id} questions={questions} writable={writable()} decisionOnly={props.thread}/>
        }>
          <ProjectDeliveryReview project={selected()} thread={props.thread.thread_id} busy={false} team={team()} repositories={workspace()?.repositories ?? []}
            inspectRole={(id,trigger)=>{const member=team().find(row=>row.id===id); if(member) edit('role',member,trigger);}}
            inspectRepositories={()=>panels.open('repositories')} received={work=>{openDelivery(work);questions.reload();}}/>
        </Show>
      }>
        <div class="flower-surface flower-surface-companion pr-decision-dock" ref={element=>{
          createEffect(()=>{
            setDecisionDock({thread:props.thread.thread_id,run:props.thread.active_run_id,preview:props.thread.delivery_preview,element});
            onCleanup(()=>setDecisionDock(previous=>previous?.element===element ? undefined : previous));
          });
        }}>
          <DecisionRefresh reload={questions.reload}/>
        </div>
      </Show>
    </Show>;
  }
  function showWorkers() {
    batch(()=>{setInspectedID(''); setRequestID(''); chooseRun(''); panels.open('runs'); questions.reload();});
  }
  function WorkerStatus() {
    const expanded = () => panels.active()==='runs';
    const unread = () => items().some(work=>work.unread_update);
    const label = () => [labels().status,count() ? String(count()) : '',unread() ? workProgress[i18n.locale()].unread : ''].filter(Boolean).join(' · ');
    return <button type="button" class="pr-icon pr-worker-status flower-thread-status-toggle flower-header-icon-button"
      aria-expanded={expanded()} aria-controls={expanded() ? panels.runsID : undefined} title={label()} aria-label={labels().status} aria-description={label()}
      onClick={()=>expanded() && !inDetail() ? panels.collapse() : showWorkers()} onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();showWorkers();}}}>
      <FlowerThreadStatusIcon/>
      <Show when={count()} fallback={<Show when={unread()} fallback={<Show when={workers()?.length}><span class="pr-status-running"/></Show>}><span class="pr-status-unread"/></Show>}>
        <small aria-hidden="true">{count()>99?'99+':count()}</small>
      </Show>
    </button>;
  }
  function WorkerList() {
    return <div class="pr-worker-list">
      <Show when={itemsFailed() || workerFailed() || questions.failed()}><div role="status">{i18n.t('projectRole.unavailable')}<Button size="sm" variant="ghost" onClick={()=>{refreshWork?.();questions.reload();}}>{i18n.t('common.actions.retry')}</Button></div></Show>
      <Show when={native().length || requests().length}>
        <h2>{labels().requests}</h2>
        <For each={native()}>{thread=><button type="button" class="pr-request-link" onClick={()=>inspectRequest(thread)}>
          <strong class="pr-worker-phase" data-state={thread.run_status}><ProjectWorkerStatusIcon state={thread.run_status}/>{thread.run_status==='waiting_approval'?labels().approval:labels().pending}</strong>
          <bdi>{requestLabel(thread)}</bdi><ChevronRight size={14}/>
        </button>}</For>
        <For each={requests()}>{q=><questions.Card question={q}/>}</For>
      </Show>
      <h2>{labels().workers} · {sorted().length}</h2>
      <Show when={items().length>8 || workerQuery()}>
        <Input size="sm" aria-label={labels().workers} placeholder={i18n.t('floeControls.searchPlaceholder')} leftIcon={<Search size={15}/>}
          value={workerQuery()} onInput={event=>setWorkerQuery(event.currentTarget.value)} />
      </Show>
      <Show when={itemsLoaded() && !sorted().length && !itemsFailed()}><p>{i18n.t('projectWork.empty')}</p></Show>
      <For each={sorted()}>{work=>{
        const live=()=>workersByItem().get(work.work_item_id);
        const agent=()=>live()?.worker_agent_id || work.queued_worker?.worker_agent_id || work.last_worker_agent_id;
        const state=()=>work.status==='running' && (!live()||workerFailed()) ? 'unknown' : workState(work);
        const pending=()=>waiting().has(work.work_item_id);
        const approval=()=>questions.attention().some(t=>t.work_item_id===work.work_item_id && t.run_status==='waiting_approval');
        const phase = () => pending() ? (approval() ? 'waiting_approval' : 'waiting_user')
          : work.needs_coordination || work.assignment_status==='attention_required' && work.status==='open' ? 'interrupted' : state();
        const identity = () => [displayName(team().find(member=>member.id===work.role_id)),agent() && projectWorkerName(agent()!)].filter(Boolean).join(' · ');
        return <button type="button" class="pr-worker-entry" data-work={work.work_item_id} data-waiting={pending()}
          title={work.goal} aria-description={identity()} onClick={()=>{
            const request = questions.attention().find(t=>t.work_item_id===work.work_item_id);
            inspectWorks([work],request?.work_id);
          }}>
          <span class="pr-worker-icon"><Show when={agent()} fallback={<Layers size={16}/>}>{id=><ProjectWorkerMark agent={id()}/>}</Show></span>
          <bdi>{work.goal}</bdi>
          <span class="pr-worker-indicators">
            <Show when={work.unread_update}><span class="pr-status-unread" role="img" title={workProgress[i18n.locale()].unread} aria-label={workProgress[i18n.locale()].unread}/></Show>
            <Show when={pending() && live() && !workerFailed()}><ProjectRunActivity/></Show>
            <span class="pr-worker-phase" data-state={phase()}>
              <ProjectWorkerStatusIcon state={phase()}/>
              {pending() ? (approval()?labels().approval:labels().pending) : state()==='unknown' ? i18n.t('projectRole.unavailable') : workLabel(i18n,work)}
            </span>
          </span>
        </button>;
      }}</For>
    </div>;
  }
  function inspectWorks(works: WorkItem[], attempt = '') {
    if (!works.length) return;
    batch(() => {
      setRequestID('');
      setInspectedID(works[0].work_item_id);
      chooseRun(attempt);
      setFeatures(false);
      panels.open('runs');
    });
  }
  const selectWork = (work: WorkItem) => inspectWorks([work]);
  const openDelivery = (work: WorkItem, navigate = true) => batch(() => {
    deliveryRevision++;
    setItems([work, ...items().filter(row => row.work_item_id !== work.work_item_id)]);
    setItemsFailed(false);
    if (navigate) selectWork(work);
    refreshThreads(value => value + 1);
  });
  const acceptRoleThread = (threadID: string) => batch(() => {
    if (homes() && primary() && !roleThreadID()) setHomes(current => ({...current,[roleID()]:threadID}));
    setRoleThreadID(threadID);
    setSeparate(false);
    setItemID('');
    setNewRoleConversation(false);
    refreshThreads(value => value + 1);
  });

  const options = createMemo(() => activeProjects().map(project => ({value:project.id, label:project.name, description:project.description || undefined, keywords:[project.description]})));
  function showArchive(trigger: HTMLButtonElement) {
    trigger.focus({preventScroll:true});
    setWriteError(false);
    setArchiveOpen(true);
    refreshArchive(value => value + 1);
  }
  function previewArchive(project: Project) {
    if (project.id === selected()) {
      setArchiveOpen(false);
      sidebar.select(true);
      return;
    }
    focusNewProject = project.id;
    open(project.id);
  }
  const hasChatHeader = () => conversationActive() && readyWorkspace() && role() && threadLoaded() && (!itemID() || selectedItem());
  const featureCount = (id: Feature) => {
    const detail = readyWorkspace();
    if (id === 'work') return workCount();
    if (id === 'repositories') return (detail?.repositories.length ?? 0) + (detail?.remotes?.length ?? 0);
    if (id === 'extensions') return extensionGroups.reduce((count, group) => count + (detail?.extensions?.[group.key]?.length ?? 0), 0);
    if (id === 'materials' || id === 'apps' || id === 'resources') return detail?.[id]?.length;
  };
  const sourcePreview = (id: Feature) => {
    const detail = readyWorkspace();
    if (!detail) return '';
    if (id === 'repositories') return [...detail.repositories, ...detail.remotes ?? []].slice(0, 2).map(repo => repo.name).join(' · ');
    if (id === 'materials') return detail.materials.slice(0, 2).map(item => item.name).join(' · ');
    if (id === 'resources') {
      const linked = new Set(detail.resources.filter(item => item.resource_owner === 'cloud').map(item => item.resource_id));
      return detail.cloud_resources?.filter(item => linked.has(item.id)).slice(0, 2).map(item => item.name).join(' · ') ?? '';
    }
    return '';
  };
  const pending = () => <div class="pr-pending"><Show when={catalogFailed() || failed()} fallback={<span role="status">{i18n.t('common.status.loading')}</span>}><div role="alert">{i18n.t('projects.failed')} <Button size="sm" variant="outline" onClick={() => refresh(value => value + 1)}><Refresh size={14} />{i18n.t('common.actions.retry')}</Button></div></Show></div>;

  return <div ref={page} class="pr-page flex h-full min-h-0 flex-col text-sm text-foreground">
    <Show when={selected()} fallback={<main class="min-h-0 flex-1"><Show when={catalogReady() && !catalogFailed()} fallback={pending()}>
      <ProjectStart writable={canWrite()} start={trigger => edit('create',undefined,trigger)} archiveCount={archives().length} showArchive={showArchive} />
    </Show></main>}>
      <div class="pr-desk" ref={sidebar.setRoot}>
        <sidebar.Rail onKeyDown={handleEscape}>
          <div class="pr-project-identity"><div class="pr-project-picker">
            <ProjectSelect ref={node => { projectTrigger = node; }} ariaLabel={i18n.t('projects.title')} value={options().some(row => row.value === selected()) ? selected() : ''} options={options()} popupClass="pr-picker-menu"
              placeholder={readyWorkspace()?.project.name} disabled={!options().length}
              search={{label:i18n.t('floeControls.searchPlaceholder'),placeholder:i18n.t('floeControls.searchPlaceholder')}}
              renderOption={option => <span class="pr-picker-option"><span>{option.label}</span><Show when={option.description}><small>{option.description}</small></Show></span>}
              onChange={id => {if (id !== selected()) open(id);}} />
            <ActivityBarProjectsIcon size={19} class="pr-picker-mark" active />
          </div>
            <Show when={!sidebar.compact()}><button type="button" class="pr-icon" aria-label={i18n.t('projectArchive.title')} title={i18n.t('projectArchive.title')} aria-haspopup="dialog"
              disabled={saving()} onClick={event => showArchive(event.currentTarget)}><ArchiveIcon size={16} /></button></Show>
            <Show when={canWrite()}><Button size="sm" variant="ghost" class="pr-create" aria-label={i18n.t('projects.create')} title={i18n.t('projects.create')} onClick={event => edit('create',undefined,event.currentTarget)}><Plus size={17} /></Button></Show>
            <div class="pr-feedback"><FeedbackIndicator label={i18n.t('projects.title')} closeLabel={i18n.t('common.actions.close')} restoreFocus={() => projectTrigger} entries={[
            ...(failed() || catalogFailed() || (writeError() && !editorOpen()) ? [{id:'project',severity:'error' as const,summary:i18n.t(failed() || catalogFailed() ? 'projects.failed' : 'projects.writeFailed'),actions:<Button size="sm" variant="outline" disabled={loading()} onClick={() => {setWriteError(false); refresh(value => value + 1);}}>{i18n.t('common.actions.refresh')}</Button>}] : []),
            ...(itemsFailed() || workerFailed() ? [{id:'work',severity:'warning' as const,summary:i18n.t(itemsFailed() ? 'projects.workFailed' : 'projectRole.workers') + (workerFailed() ? ` · ${i18n.t('projectRole.unavailable')}` : '')}] : []),
            ...(flowsFailed() ? [{id:'automation',severity:'warning' as const,summary:automationText(i18n.locale(),'loadError'),actions:<Button size="sm" variant="outline" onClick={() => refreshFlows(value => value+1)}>{i18n.t('common.actions.retry')}</Button>}] : []),
          ]} /></div>
            <Show when={sidebar.compact()}><button class="pr-icon" type="button" aria-label={i18n.t('uiCopy.shell.closeSidebar')} onClick={sidebar.close}><X size={16}/></button></Show>
          </div>
          <Show when={readyWorkspace()}>
          <Show when={readyWorkspace()?.project.archived}><div class="pr-archive-status">
            <span role="img" aria-label={i18n.t('projects.archived')}><ArchiveIcon size={14} /></span>
            <span>{i18n.t('projectArchive.readOnly')}</span>
            <Show when={canWrite()}><Button size="sm" variant="ghost" disabled={saving()} onClick={() => void mutate('restore')}>{i18n.t('projects.restore')}</Button></Show>
          </div></Show>
          <div class="pr-modes"><SegmentedControl aria-label={i18n.t('projects.title')} role="radiogroup" size="sm" value={features() ? 'features' : 'roles'} onChange={value => toggleNavigation(value === 'features')} onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            toggleNavigation(event.key === 'Home' ? false : event.key === 'End' ? true : !features());
            event.currentTarget.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus();
          }} options={[
            {value:'roles',label:i18n.t('projects.roles'),icon:User}, {value:'features',label:i18n.t('projects.features'),icon:Layers},
          ]} /></div>
          <div class="pr-navigation" role={features() ? 'navigation' : undefined} aria-label={features() ? i18n.t('projects.features') : undefined}>
          <div class="pr-nav-scroll">
          <Show when={features()} fallback={<Show when={team().length}><div class="pr-tree">
            <div class="pr-tree-head">
              <Show when={!simpleTeam()} fallback={<h2 class="pr-tree-label">{i18n.t('projects.roles')}</h2>}>
              <div class="pr-search"><Input ref={filterInput} size="sm" aria-label={i18n.t('projectDesk.search')} title={i18n.t('projectDesk.search')} placeholder={i18n.t('floeControls.searchPlaceholder')} leftIcon={<Search size={15} />} value={filter()} onInput={event => setFilter(event.currentTarget.value)} />
                <Show when={filter()}><button class="pr-icon" type="button" aria-label={i18n.t('floeControls.clear')} onClick={() => { setFilter(''); filterInput?.focus(); }}><X size={13} /></button></Show>
              </div>
              <Show when={workers()?.length || liveOnly()}><button type="button" class="pr-live-filter" aria-label={i18n.t('projectDesk.live')} title={i18n.t('projectDesk.live')} aria-pressed={liveOnly()} onClick={() => setLiveOnly(value => !value)}><span class="pr-equalizer" aria-hidden="true"><i/><i/><i/></span>{workers()?.length ?? '–'}</button></Show>
              </Show>
              <Show when={allowed()}><button class="pr-icon" type="button" aria-label={i18n.t('projects.addRole')} title={i18n.t('projects.addRole')} onClick={event => edit('role', undefined, event.currentTarget)}><Plus size={17} /></button></Show>
            </div>
            <For each={team()}>
              {(item, index) => {
                const activeWorkers = createMemo(() => workers()?.filter(worker => worker.role_id === item.id) ?? []);
                const [limit, setLimit] = createSignal(8);
                const [includeArchive, setIncludeArchive] = createSignal(false);
                const home = () => homes()?.[item.id];
                const archiveCount = () => threads().filter(thread => thread.project_role_id === item.id && thread.thread_id !== home() && archivedThread(thread.thread_id)).length;
                const name = () => displayName(item);
                const roleMatch = () => matches(name()) || (!!item.manager && matches(i18n.t('projectManager.title')));
                const homeMatch = () => !!home() && matches(conversations().get(home()!)?.thread.title ?? '');
                const automations = createMemo(() => liveOnly() ? [] : roleFlows.filter(flow => flow.role_id === item.id && (roleMatch() || matches(flow.title))));
                const pending = createMemo(() => items().filter(row => {
                  if (row.role_id !== item.id) return false;
                  const live = workersByItem().get(row.work_item_id);
                  if (liveOnly() && !live) return false;
                  if (!live && !row.queued_worker && !row.unread_update && (row.status === 'verified' || row.status === 'cancelled')) return false;
                  return roleMatch() || matches(row.goal) || !!live && (matches(live.task) || matches(projectWorkerName(live.worker_agent_id)));
                }));
                const matching = createMemo(() => {
                  const ids: string[] = [];
                  if (!itemsLoaded()) return ids;
                  for (const [id, entry] of conversations()) {
                    if (entry.thread.project_role_id !== item.id || id === home()) continue;
                    if (!filtering() && !includeArchive() && archivedThread(id)) continue;
                    const live = entry.work.flatMap(row => workersByItem().get(row.work_item_id) ?? []);
                    if (liveOnly() && !live.length) continue;
                    if (roleMatch() || matches(entry.thread.title) || entry.work.some(row => matches(row.goal)) || live.some(worker => matches(worker.task) || matches(projectWorkerName(worker.worker_agent_id)))) ids.push(id);
                  }
                  const priority = (id: string) => archivedThread(id) ? 2 : preferences()[id] === 'pinned' ? 0 : 1;
                  return ids.sort((left,right) => priority(left) - priority(right));
                });
                const visible = createMemo(() => filtering() ? matching() : matching().filter((id, position) => position < limit() || id === roleThreadID() || conversations().get(id)?.work.some(row => row.unread_update || row.queued_worker || workersByItem().has(row.work_item_id))));
                const [expanded, setExpanded] = createSignal(true);
                const [foldedMatch, setFoldedMatch] = createSignal(false);
                const [history, setHistory] = createSignal(false);
                const isOpen = () => filtering() ? !foldedMatch() : homes() ? history() : expanded();
                createEffect(on(() => {
                  const id = roleThreadID();
                  return id && id !== home() && conversations().get(id)?.thread.project_role_id === item.id ? id : '';
                }, id => { if (id) setHistory(true); }));
                createEffect(on([query, liveOnly], () => setFoldedMatch(false)));
                const branchID = createUniqueId();
                createEffect(on(() => role()?.id === item.id, active => {if (active) setExpanded(true);}));
                const hasChildren = () => matching().length || automations().length || (!filtering() && archiveCount());
                return <section class="pr-role" data-manager={!!item.manager} data-active={role()?.id === item.id} hidden={((!roleMatch() && !homeMatch()) || liveOnly()) && !hasChildren() && !pending().length}>
                  <Show when={index() === 1 && team()[0]?.manager && !filtering()}><div class="pr-team-divider">{i18n.t('projectManager.team')}<span>{team().length - 1}</span></div></Show>
                  <div class="pr-role-head">
                    <button type="button" title={name()} {...sidebar.row('role', () => role()?.id === item.id && (!roleThreadID() || home() === roleThreadID()) && !selectedItem())} class="pr-role-button" onClick={() => {setExpanded(true); setFoldedMatch(false); selectRole(item);}}>
                      <RoleMark manager={item.manager} avatar={item.avatar} scene={item.id === roleID() ? managerScene() : 'idle'} />
                      <span class="truncate">{name()}</span><Show when={item.disabled || (item.manager && name() !== i18n.t('projectManager.name') && name() !== i18n.t('projectManager.title'))}><small>{i18n.t(item.disabled ? 'projectManager.disabled' : 'projectManager.title')}</small></Show>
                    </button>
                    <Show when={allowed() && !item.disabled}><button type="button" class="pr-icon pr-new-thread" aria-label={i18n.t('projects.newConversation') + ': ' + name()} title={i18n.t('projects.newConversation')} onClick={() => {setExpanded(true); setHistory(true); startRoleConversation(item);}}><Pencil size={15}/></button></Show>
                    <Show when={activeWorkers().length}><span role="img" title={i18n.t('projectRole.workers')} aria-label={`${i18n.t('projectRole.workers')}: ${activeWorkers().length}`} class="pr-worker-count" data-live={!workerFailed()}><Cpu size={13} />{activeWorkers().length}</span></Show>
                    <Show when={allowed()}><button type="button" class="pr-icon pr-edit-role" aria-label={i18n.t('projects.editRole')} title={`${i18n.t('projects.editRole')}: ${name()}`} onClick={event => edit('role', item, event.currentTarget)}><Settings size={15} /></button></Show>
                    <Show when={hasChildren()}><button class="pr-icon pr-role-disclosure" type="button" aria-controls={branchID} aria-expanded={isOpen()} aria-label={`${name()} · ${i18n.t('storage.conversations')}`} title={i18n.t('storage.conversations')} onClick={() => filtering() ? setFoldedMatch(value => !value) : homes() ? setHistory(value => !value) : setExpanded(value => !value)}><ChevronRight size={14} /></button></Show>
                  </div>
                  <Show when={homes()}>
                    <ProjectWorkerTree direct title={name()} work={pending()} workers={workersByItem()} snapshotAt={workerSnapshotAt()}
                      unavailable={workerFailed() || itemsFailed()} selected={panels.active() === 'runs' ? inspected()?.work_item_id : undefined} inspect={selectWork}
                      writable={canExecute()} pending={stopPending()} failed={stopFailed()} stop={stopWorker} />
                  </Show>
                  <div id={branchID} class="pr-branches" hidden={!isOpen()}>
                    <For each={visible()}>{id => {
                      const entry = () => conversations().get(id)!;
                      const thread = () => entry().thread;
                      const title = () => conversationTitle(thread(),i18n.t('projects.newConversation'));
                      return <div role="group" aria-label={title()} class="pr-thread" data-archived={!!archivedThread(id)} data-pinned={preferences()[id] === 'pinned'}>
                        <button type="button" title={thread().title || title()} {...sidebar.row('thread', () => roleThreadID() === id)} class="pr-work" onClick={() => selectThread(thread())}>
                          <span class="pr-work-title">{title()}</span>
                          <Show when={entry().work.some(row => row.unread_update && !row.parent_work_item_id && !row.last_worker_agent_id)}>
                            <span class="pr-work-mail" role="img" aria-label={workProgress[i18n.locale()].unread} title={workProgress[i18n.locale()].unread}><Mail size={13}/></span>
                          </Show>
                        </button>
                        <Show when={canExecute() && !item.disabled}>
                          <ProjectThreadOptions project={selected()} thread={thread()} preference={preferences()[id]} canArchive={!!archivable(id)}
                            change={value => organize(id,value)} refresh={() => refreshThreads(value => value + 1)} />
                        </Show>
                        <Show when={!homes()}><ProjectWorkerTree title={title()} work={entry().work} workers={workersByItem()} snapshotAt={workerSnapshotAt()}
                          unavailable={workerFailed() || itemsFailed()} selected={panels.active() === 'runs' ? inspected()?.work_item_id : undefined} inspect={selectWork}
                          writable={canExecute()} pending={stopPending()} failed={stopFailed()} stop={stopWorker} /></Show>
                      </div>;
                    }}</For>
                    <Show when={visible().length < matching().length}><button type="button" class="pr-work pr-more" onClick={() => setLimit(count => count + 8)}>{i18n.t('storage.loadMore')} · {matching().length - visible().length}</button></Show>
                    <Show when={!filtering() && archiveCount()}><button type="button" class="pr-work pr-more" aria-expanded={includeArchive()} onClick={() => {setIncludeArchive(value => !value);setLimit(count => Math.max(count,matching().length));}}>
                      <span>{i18n.t('projectConversation.archived')} · {archiveCount()}</span><ChevronDown size={12}/>
                    </button></Show>
                    <For each={automations()}>{flow => <button type="button" class="pr-work pr-automation" title={`${i18n.t('automation.title')} · ${flow.title}`} onClick={() => chooseFeature('automation', flow.id)}>
                      <ActivityBarAutomationIcon size={15} /><span class="pr-work-title">{flow.title}</span><span class="pr-status">{automationText(i18n.locale(), flow.published ? 'published' : 'draft')}</span>
                    </button>}</For>
                  </div>
                </section>;
              }}
            </For>
            <Show when={filtering()}><div class="pr-no-results" role="status">{i18n.t('floeControls.noResults')}<Button size="sm" variant="ghost" onClick={clearFilters}>{i18n.t('floeControls.clear')}</Button></div></Show>
            <Show when={threadFailed()}><p role="alert" class="m-2 text-xs text-destructive">{i18n.t('projects.workFailed')} <Button size="sm" variant="ghost" onClick={() => refreshThreads(value => value + 1)}>{i18n.t('common.actions.retry')}</Button></p></Show>
            <Show when={threadCursor()}><Button size="sm" variant="ghost" class="m-2" disabled={loadingMoreThreads()} onClick={() => void loadMoreThreads()}>{i18n.t(loadingMoreThreads() ? 'projects.loadingWork' : 'projects.loadMoreWork')}</Button></Show>
          </div></Show>}>
            <div class="pr-feature-nav pr-enter">
              <For each={projectFeatures}>{entry => <button type="button" aria-current={feature() === entry.id ? 'page' : undefined} onClick={() => chooseFeature(entry.id)}>
                <entry.icon size={17} /><span>{i18n.t(entry.label)}</span><Show when={featureCount(entry.id) !== undefined}><small aria-hidden="true">{featureCount(entry.id)}</small></Show>
              </button>}</For>
            </div>
          </Show></div>
          <Show when={!features()}>
            <ProjectShortcuts panels={panels} count={featureCount('repositories') ?? 0} repositories={readyWorkspace()?.repositories ?? []}
              busy={saving()} terminal={openTerminal} add={addSource} link={trigger => edit('repository',undefined,trigger)}
              edit={trigger => edit('project',undefined,trigger)} />
          </Show>
          </div>
          </Show>
          <Show when={sidebar.compact()}><button type="button" class="pr-drawer-archive" aria-haspopup="dialog" disabled={saving()} onClick={event => showArchive(event.currentTarget)}>
            <ArchiveIcon size={16}/>{i18n.t('projectArchive.title')}<span aria-hidden="true">{archives().length}</span>
          </button></Show>
        </sidebar.Rail>
        <div class="pr-content" inert={sidebar.present()}>
        <Show when={sidebar.compact() && !hasChatHeader()}><div class="pr-reopen"><sidebar.DrawerTrigger label={readyWorkspace()?.project.name} features={features()} /></div></Show>
        <main ref={element => {mainPane = element; panels.setRoot(element);}} tabindex="-1" class="pr-split">
          <Show when={readyWorkspace()} fallback={pending()}>{detail => <>
          <Show when={visitedConversation()}><div class="pr-main pr-main--live" hidden={!conversationActive()} inert={panels.covered()}><Show when={role()} fallback={<ProjectStart project={detail().project} writable={allowed()} start={trigger => edit('role',undefined,trigger)} linkRepository={trigger => edit('repository',undefined,trigger)} repositories={detail().repositories} viewRepositories={() => panels.open('repositories')} />}>
            <Show when={threadLoaded()} fallback={<div class="grid h-full min-h-48 place-items-center p-4 text-muted-foreground"><Show when={threadFailed()} fallback={<span role="status">{i18n.t('projects.loadingWork')}</span>}><div role="alert">{i18n.t('projects.workFailed')} <Button size="sm" variant="ghost" onClick={() => refreshThreads(value => value + 1)}>{i18n.t('common.actions.retry')}</Button></div></Show></div>}>
              <Show when={!itemID() || selectedItem()} fallback={<div role="status" class="p-4 text-muted-foreground">
                {i18n.t(itemsLoaded() ? 'projects.workFailed' : 'projects.loadingWork')}
                <Show when={itemsLoaded() && role()}><Button size="sm" variant="outline" class="ml-2" onClick={() => selectRole(role()!)}>{role()?.name}</Button></Show>
              </div>}>
                <ProjectFlowerConversation primary={primary()} terminalTarget={terminalChat()} configure={canExecute()} saving={saving()}
                  saveModels={(id,models)=>mutate('roles/'+id,{models},'PATCH',detail().project.id)} sidebar={sidebar} revealPanel={panels.Reveal} active={conversationActive()} archived={detail().project.archived}
                  openProjectTerminal={async session => {
                    if (!canExecute()) throw new Error(i18n.t('terminalPlacement.unavailable'));
                    revealTerminal({session});
                  }}
                  onManagerScene={setManagerScene} onCurrentModel={setCurrentModel} projectID={detail().project.id} projectName={detail().project.name}
                  team={team()} onDelivery={openDelivery} channels={!!detail().channels_enabled} remotes={detail().remotes} materials={detail().materials} items={items()} openWork={selectWork}
                  editRole={(id,trigger) => {const member = team().find(row => row.id === id); if (member) edit('role',member,trigger);}}
                  description={detail().project.description ?? ''} workCount={workCount()} setup={(kind,trigger) => edit(kind,undefined,trigger)}
                  sources={{add:addSource, canConnect:canExecute(), manage:panels.open, count:featureCount, preview:sourcePreview, link:trigger => edit('repository',undefined,trigger)}}
                  role={role()} item={selectedItem()} workerStatus={WorkerStatus} decisionTarget={decisionTarget} questions={questions} thread={selectedRoleThread()} repositories={detail().repositories}
                  workerSnapshotAt={workerSnapshotAt()} itemsFailed={itemsFailed()}
                  onThreadAccepted={acceptRoleThread} onThreadSettled={() => { questions.reload(); refreshThreads(value => value + 1); refreshWork?.(); }}
                  inspect={inspectWorks} inspectedRun={panels.active() === 'runs' ? chosenRun() || inspected()?.queued_worker?.work_id || inspected()?.last_run_id : undefined}
                  readOnly={detail().project.archived || !!role()?.disabled || !canWrite() || (!!selectedItem() && itemsFailed())} />
              </Show>
            </Show>
          </Show></div></Show>
          <panels.Panels render={(id, displayed) => <>
          <Show when={id === 'work'}><ProjectWorkList items={items()} team={team()} repositories={detail().repositories} loading={!itemsLoaded()} failed={itemsFailed()}
            state={workState} statusKey={workStatusKey} label={row => workLabel(i18n,row)} open={selectWork} /></Show>
          <Show when={id === 'runs' && displayed() && !inDetail()}><WorkerList/></Show>
          <Show when={id === 'runs' && displayed() && requestDetail()} keyed>{thread => <>
            <DetailBack/>
            <h2 class="pr-run-title">{requestLabel(thread)}</h2>
            <DecisionDetail thread={thread}/>
          </>}</Show>
          <Show when={id === 'runs' && displayed() && inspected()?.work_item_id} keyed>{item => {
            const [displayedRunStatus, setDisplayedRunStatus] = createSignal<string>();
            const queued = () => inspected()?.queued_worker && (!chosenRun() || chosenRun() === inspected()?.queued_worker?.work_id);
            return <>
            <DetailBack/>
            <h2 class="pr-run-title" title={inspected()?.goal} ref={element=>{
              createEffect(()=>{
                const row=inspected(); const update=row?.unread_update;
                if (!row || !update || row.last_run_id || chosenRun() || panels.active()!=='runs') return;
                const observer=new IntersectionObserver(entries=>{
                  if (!entries.some(entry=>entry.isIntersecting) || document.visibilityState!=='visible' || element.closest('[inert]')) return;
                  if (row===inspected() && row.unread_update===update && !row.last_run_id) void markSeen(row);
                  observer.disconnect();
                });
                observer.observe(element);
                onCleanup(()=>observer.disconnect());
              });
            }}>{inspected()?.goal}</h2>
            <questions.Cards item={item} attempt={chosenRun() || inspected()?.last_run_id}/>
            <For each={questions.attention().filter(t=>t.work_item_id===item && !inspected()?.execution_thread_id && (!chosenRun() || chosenRun()===(t.work_id || inspected()?.last_run_id)))}>
              {thread=><DecisionDetail thread={thread}/>}
            </For>
            <ProjectWorkFacts questions={questions} attention={questions.attention().find(t=>t.work_item_id===item && (!chosenRun() || chosenRun()===inspected()?.last_run_id))} displayedRunStatus={displayedRunStatus()} projectID={detail().project.id} item={inspected()!} items={items()} team={team()} repositories={detail().repositories}
              source={conversations().get(inspected()?.source_thread_id ?? inspected()?.execution_scope?.source_thread ?? '')?.thread}
              writable={canExecute() && !itemsFailed() && team().some(member => member.id === inspected()?.role_id && !member.disabled)}
              openWork={selectWork} openSource={selectThread} onContinue={() => startRoleConversation(team().find(member => member.id === inspected()?.role_id),inspected())} />
            <Show when={canExecute() && queued() && inspected()?.queued_worker}>{pending => <Button size="sm" variant="ghost" disabled={workerFailed() || itemsFailed() || stopPending().includes(pending().work_id)} onClick={() => void stopWorker(pending().work_id,true)}><X size={13}/>{i18n.t('common.actions.cancel')}</Button>}</Show>
            <Show when={!(chosenRun() && queued()) && (chosenRun() || inspected()?.last_run_id || inspectedWorker())}>
              <ProjectRuns project={detail().project.id} item={item} chosen={chosenRun()} choose={chooseRun} onStatus={setDisplayedRunStatus} update={inspected()?.unread_update}
                seen={update=>{const row=inspected(); if(row?.unread_update===update && panels.active()==='runs') void markSeen(row);}} onSettled={() => refreshWork?.()} latest={inspected()?.last_run_id} state={inspected()?.status}
                goal={inspected()!.goal} acknowledged={inspected()?.worker_acknowledged} status={status => i18n.t(workStatusKey(status))} phase={progress => phaseLabel(i18n,progress)}
                controls={run => <Show when={canExecute() && inspectedWorker()?.work_id === run}>
                  <Button size="sm" variant="ghost" class="pr-stop" disabled={workerFailed() || itemsFailed() || stopPending().includes(run)} onClick={() => void stopWorker(run)}><Stop size={12}/>{i18n.t('common.actions.stop')}</Button>
                  <Show when={stopFailed() === run}><span role="alert">{i18n.t('projects.writeFailed')}</span></Show>
                </Show>} />
            </Show>
            </>;
          }}</Show>
          <Show when={id === 'terminals'}><ProjectTerminalWorkspace useProjectChat={{
            get title() { return conversationTitle(selectedRoleThread(), displayName(role())); },
            get replacement() { return terminalChat()?.title; },
            open(target) {
              if (!target.valid() || !canExecute()) return;
              const destination = target.thread ? conversations().get(target.thread)?.thread : undefined;
              if (target.thread && !destination) { setWriteError(true); return; }
              if (destination) selectThread(destination);
              else if (!role() || role()?.disabled) startRoleConversation(team().find(member => !member.disabled));
              setFeatures(false);
              panels.uncover();
              setTerminalChat(target);
            },
          }} projectID={detail().project.id} projectName={detail().project.name} repositories={detail().repositories} writable={allowed()} onAddRepository={() => edit('repository')} openRepository={terminalTarget()?.repository} openSession={terminalTarget()?.session} onOpenHandled={() => setTerminalTarget(undefined)} /></Show>
          <Show when={id === 'resources'}><ProjectResources
            project={detail().project.id}
            onOpenProject={open}
            items={detail().resources ?? []}
            cloud={detail().cloud_resources ?? []} editCloud={(resource, trigger) => addSource({kind:'cloud',resource},trigger)}
            canConnect={canExecute()} connect={(access,trigger,resource)=>addSource({kind:'access',access,resource},trigger)}
            writable={allowed()}
            busy={saving()}
            add={values => mutate('resources', values)}
            remove={values => mutate('resources', values, 'DELETE')}
          /></Show>
          <Switch>
            <Match when={id === 'extensions'}><ProjectExtensions project={detail().project.id} value={detail().extensions ?? {}} writable={canExecute()} edit={(group,trigger) => addSource({kind:'extensions',group},trigger)} /></Match>
            <Match when={id === 'settings'}><section class="pr-settings pr-enter">
              <header>
                <div class="pr-settings-heading">
                  <Show when={features()} fallback={<ActivityBarProjectsIcon size={20} active />}><Settings size={19} /></Show>
                  <h1 dir="auto">{features() ? i18n.t('projects.settings') : detail().project.name}</h1>
                  <Show when={allowed() && panels.expanded() !== 'settings'}><Button size="sm" variant="ghost" disabled={saving()} onClick={event => edit('project', undefined, event.currentTarget)}><Pencil size={14} />{i18n.t('projects.editProject')}</Button></Show>
                </div>
                <Show when={features()}><div class="pr-settings-project"><ActivityBarProjectsIcon size={16} active /><strong dir="auto">{detail().project.name}</strong></div></Show>
                <Show when={detail().project.description}><p dir="auto">{detail().project.description}</p></Show>
                <div class="pr-settings-meta">
                  <span><GitBranch size={14} />{i18n.t('projects.repositories')} <strong>{featureCount('repositories')}</strong></span>
                  <span><User size={14} />{i18n.t('projects.roles')} <strong>{detail().roles.length}</strong></span>
                  <span>{i18n.t('codespaces.fields.id')} <code title={detail().project.id}>{detail().project.id}</code>
                    <CopyButton value={detail().project.id} label={i18n.t('settings.copyValue',{value:i18n.t('codespaces.fields.id')})} iconOnly />
                  </span>
                </div>
              </header>
              <Show when={detail().project.id} keyed>{id => <ProjectExecution current={detail().execution} roles={detail().roles}
                busy={saving()} writable={canExecute()} save={execution => mutate('execution',{execution},'PATCH',id)}
                editRole={(roleID, trigger) => {const member = detail().roles.find(row => row.id === roleID); if (member) edit('role',member,trigger);}} />}</Show>
              <div class="pr-archive">
                <div><h2 class="font-medium">{i18n.t(detail().project.archived ? 'projects.archived' : 'projects.archive')}</h2><p>{i18n.t('projects.archiveDescription')}</p></div>
                <Show when={canWrite()}><Button size="sm" variant="outline" disabled={saving()} onClick={() => void mutate(detail().project.archived ? 'restore' : 'archive')}><ArchiveIcon size={14} />{i18n.t(detail().project.archived ? 'projects.restore' : 'projects.archive')}</Button></Show>
              </div>
            </section></Match><Match when={id === 'automation'}>
              <div class="h-full min-h-0"><EnvAutomationPage projectID={detail().project.id} visible={panels.active() === id} initialWorkflowID={workflowID()} readOnly={!allowed()} /></div>
            </Match><Match when={id === 'materials'}>
              <Show when={detail().project.id} keyed>{id => <ProjectMaterials project={id} items={detail().materials} writable={allowed()} busy={saving()} add={panels.expanded() === 'materials' ? undefined : trigger => addSource({kind:'document'},trigger)} remove={item => mutate(`materials/${item}`,{},'DELETE',id)} revise={(item,text)=>mutate(`materials/${item.id}`,{name:item.name,previous_sha256:item.sha256,material:{kind:'document',text}},'PATCH',id)} />}</Show>
            </Match><Match when={id === 'repositories'}>
              <section class="pr-inventory pr-files pr-enter"><header><h1>{i18n.t('projects.repositories')}</h1><Show when={allowed() && panels.expanded() !== 'repositories'}><div class="pr-file-actions">
                <Button size="sm" variant={features() ? 'outline' : 'ghost'} onClick={event => edit('repository', undefined, event.currentTarget)}><Plus size={14} />{i18n.t('projects.addRepo')}</Button>
                <Button size="sm" variant={features() ? 'outline' : 'ghost'} onClick={event => addSource({kind:'remote'},event.currentTarget)}><Link size={14} />{i18n.t('projectSources.remote')}</Button></div></Show></header>
              <Show when={!featureCount('repositories')}><ProjectEmpty title={i18n.t('projects.noRepositories')} icon={<GitBranch class="pr-empty__icon" />} /></Show>
              <For each={detail().repositories}>{repository => <div class="pr-asset"><GitBranch size={18} /><div><strong>{repository.name}</strong><small title={repository.path}><bdi dir="ltr">{repository.path}</bdi></small>
                <Show when={repositoryError() === repository.id}><small role="alert" class="text-destructive">{i18n.t('projects.failed')}</small></Show></div>
                <Show when={canExecute()}><Button size="sm" variant="ghost" class="pr-file-icon" title={i18n.t('git.changes.openInTerminal')} aria-label={i18n.t('git.changes.openInTerminal')} onClick={() => openTerminal(repository.id)}><ActivityBarTerminalIcon size={16} /><Show when={features()}><span class="hidden sm:inline">{i18n.t('shell.nav.terminal')}</span></Show></Button></Show>
                <Button size="sm" variant={features() ? 'outline' : 'ghost'} class={repositoryError() === repository.id ? undefined : 'pr-file-icon'} title={i18n.t(repositoryError() === repository.id ? 'common.actions.retry' : 'common.actions.open')} disabled={!!openingRepository()} loading={openingRepository() === repository.id} onClick={() => void openRepository(repository)}><ExternalLink size={15} /><span>{i18n.t(repositoryError() === repository.id ? 'common.actions.retry' : 'common.actions.open')}</span></Button>
              </div>}</For>
              <For each={detail().remotes}>{repository => <div class="pr-asset"><Link size={18} /><div><strong>{repository.name}</strong><small title={repository.url}>{repository.url}</small></div>
                <Show when={canExecute()}><Button size="sm" variant="outline" class="pr-repo-clone" title={i18n.t('projectClone.clone')} aria-label={i18n.t('projectClone.clone')} onClick={event => addSource({kind:'remote', saved:repository},event.currentTarget)}><GitBranch size={14} /><span>{i18n.t('projectClone.clone')}</span></Button></Show>
                <a class="pr-file-icon" href={repository.url} title={i18n.t('common.actions.open')} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /><span>{i18n.t('common.actions.open')}</span></a>
                <Show when={allowed()}><Button size="sm" variant="ghost" class="pr-file-icon" disabled={saving()} title={i18n.t('projectInfrastructure.removeResource')} aria-label={i18n.t('projectInfrastructure.removeResource')} onClick={() => void mutate(`remotes/${repository.id}`,{},'DELETE')}><Minus size={15} /></Button></Show>
              </div>}</For></section>
            </Match><Match when={id === 'overview'}>
              <ProjectOverview project={detail().project} edit={allowed() ? () => edit('project') : undefined} choose={chooseFeature} count={featureCount}>
                <h2 class="pr-section-label">{i18n.t('projects.activeWork')}</h2>
                <For each={items().filter(row => row.status !== 'verified')} fallback={<p class="pr-tree-note">{i18n.t(itemsFailed() ? 'projects.workFailed' : !itemsLoaded() ? 'projects.loadingWork' : 'projects.noWork')}</p>}>{row =>
                  <button type="button" class="pr-overview-work" onClick={() => selectWork(row)}>
                    <RoleMark manager={team().find(member => member.id === row.role_id)?.manager} avatar={team().find(member => member.id === row.role_id)?.avatar} /><span>{row.goal}<small>{displayName(team().find(member => member.id === row.role_id))}</small></span>
                    <span class="pr-status" data-state={row.status}>{i18n.t(workStatusKey(row.status))}</span><ChevronRight size={14} />
                  </button>}
                </For>
              </ProjectOverview>
            </Match><Match when={id === 'apps'}><section class="pr-inventory pr-enter">
              <header><h1>{i18n.t('projectApps.title')}</h1></header>
              <Show when={appError()}><p role="alert" class="mb-3 text-destructive">{i18n.t('projectApps.appLaunchFailed')}</p></Show>
              <Show when={appInventory().state === 'error'}><div role="alert" class="mb-3 flex items-center gap-2 text-destructive">
                {i18n.t('projectApps.appInventoryUnavailable')}
                <Show when={env.refreshProjectApps}><Button size="sm" variant="ghost" onClick={() => void env.refreshProjectApps?.().catch(() => false)}>{i18n.t('common.actions.retry')}</Button></Show>
              </div></Show>
              <Show when={allowed() && appInventory().state === 'ready' && availableApps().length > 0}>
                <form class="pr-link-asset" onSubmit={event => {
                  event.preventDefault();
                  const instanceID = appToAdd();
                  if (!instanceID) return;
                  void mutate('apps', { plugin_instance_id: instanceID }).then(saved => { if (saved) setAppToAdd(''); });
                }}>
                  <div class="min-w-0 flex-1"><ProjectSelect ariaLabel={i18n.t('projectApps.chooseApp')} placeholder={i18n.t('projectApps.chooseApp')} value={appToAdd()} onChange={setAppToAdd}
                    options={availableApps().map(item => ({ value: item.appInstanceID, label: item.displayName }))} /></div>
                  <Button size="sm" type="submit" disabled={!appToAdd() || saving()}><Plus class="mr-1 h-3.5 w-3.5" />{i18n.t('projectApps.addApp')}</Button>
                </form>
              </Show>
              <Show when={allowed() && appInventory().state === 'ready' && availableApps().length === 0}><p class="mb-3 text-muted-foreground">{i18n.t('projectApps.noAppsAvailable')}</p></Show>
              <Show when={appInventory().state === 'loading'}><p role="status" class="mb-3 text-muted-foreground">{i18n.t('common.status.loading')}</p></Show>
              <For each={detail().apps} fallback={<p class="py-3 text-muted-foreground">{i18n.t('projectApps.noApps')}</p>}>
                {binding => {
                  const app = () => appInventory().items.find(item => item.appInstanceID === binding.plugin_instance_id);
                  return <div class="pr-asset">
                    <ActivityBarPluginsIcon size={18} />
                    <div><strong>{app()?.displayName ?? binding.plugin_instance_id}</strong><Show when={!app()?.launchTarget}><small>{i18n.t('projectApps.appUnavailable')}</small></Show></div>
                    <Button size="sm" variant="outline" disabled={!env.openProjectApp || !app()?.launchTarget || !!openingApp()} loading={openingApp() === binding.plugin_instance_id} onClick={() => void openProjectApp(binding.plugin_instance_id)}><ExternalLink class="mr-1 h-3.5 w-3.5" />{i18n.t('projectApps.openApp')}</Button>
                    <Show when={allowed()}><Button size="sm" variant="ghost" aria-label={i18n.t('projectApps.removeApp')} title={i18n.t('projectApps.removeApp')} disabled={saving()} onClick={() => void mutate(`apps/${encodeURIComponent(binding.plugin_instance_id)}`, {}, 'DELETE')}><Trash class="h-4 w-4" /></Button></Show>
                  </div>;
                }}
              </For>
            </section></Match></Switch>
          </>} />
          </>}</Show>
        </main>
        </div>
      </div>
    </Show>
    <ProjectArchive open={archiveOpen()} projects={archives()} writable={canWrite()} busy={saving()} failed={catalogFailed() ? 'projects.failed' : writeError() ? 'projects.writeFailed' : undefined}
      close={() => { setArchiveOpen(false); setWriteError(false); }} refresh={() => { setWriteError(false); refreshArchive(value => value + 1); }}
      preview={previewArchive} restore={project => mutate('restore', {}, 'POST', project.id)} />
    <Show when={source()} keyed>{active => active.target.kind === 'extensions' ? <ProjectExtensionDialog project={active.project} group={active.target.group} busy={saving()}
      value={workspace()?.extensions ?? {}} close={() => {if (source() === active) {setSource(undefined); setWriteError(false);}}}
      save={patch => source() === active && selected() === active.project && canExecute() ? mutate('extensions',patch,'PATCH',active.project) : Promise.resolve(false)} />
      : active.target.kind==='access' ? <ProjectConnectionDialog project={active.project} kind={active.target.access} resource={active.target.resource}
      revision={workspace()?.project.revision ?? 0} refresh={()=>refresh(value=>value+1)} close={()=>setSource(undefined)} /> : <ProjectSourceDialog target={active.target} busy={saving()} close={() => {setSource(undefined); setWriteError(false);}}
      project={active.project} revision={workspace()?.project.revision ?? 0} canExecute={canExecute()} refresh={() => refresh(value => value + 1)}
      openTerminal={openTerminal} registered={id => !!readyWorkspace()?.repositories.some(repo => repo.id === id)}
      save={(action, fields, method) => source() === active && active.project === selected() && allowed() ? mutate(action,fields,method,active.project) : Promise.resolve(false)} />}</Show>
    <Show when={editor()} keyed>{target => <ProjectEditorDialog target={target} currentModel={target.kind==='role' && target.role?.id===roleID()?currentModel():undefined} canConfigure={canExecute()} lockedAgent={workspace()?.execution?.default.mode==='fixed'?workspace()?.execution?.default.worker:undefined} shared={workspace()?.extensions} open={editorOpen()} busy={saving()} failed={writeError()}
      close={() => { if (!saving()) {setEditorOpen(false); setWriteError(false);} }} dismissed={() => { if (editor() === target && !editorOpen()) setEditor(undefined); }}
      save={(action, fields, method) => editor() === target && editorOpen() && editorAllowed(target) ? mutate(action, fields, method,target.kind === 'create' ? '' : target.projectID) : Promise.resolve(false)} />}</Show>
  </div>;
}
