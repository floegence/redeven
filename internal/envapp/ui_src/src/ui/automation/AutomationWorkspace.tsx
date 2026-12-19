import { AutomationRequirement } from './AutomationRequirement';
import { AutomationEvidence } from './AutomationEvidence';
import { parseAutomationJSON } from "./exactJSON";
import { AutomationFilePreview, type AutomationFileTarget } from "./AutomationFilePreview";
import { createFlowerAskScope, type RegisterFlowerAsk } from "../../../../../flower_ui/src/FlowerAskScope";
import type { FlowerEmbeddedConversation } from "../../../../../flower_ui/src/FlowerSurface";
import { flowerPageContextSnapshot } from "../../../../../flower_ui/src/flowerPageContext";
import type { CanvasSubject } from "./AutomationCanvas";
import {
  For,
  batch,
  Show,
  lazy,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  on,
  onCleanup,
  type JSX,
} from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import {
  Plus,
  Play,
  Clock,
  Search,
  ArrowRight,
  SlidersHorizontal,
  CalendarDays,
  History,
  Layers,
  Undo2,
  Redo2,
  FileText,
  ChevronLeft,
  FolderOutput,
  X,
  Check,
  ChevronDown,
  Trash2,
  TextCursorInput,
  Sun,
  Timer,
  Repeat2,
  Ellipsis,
  GitCompareArrows,
  LoaderCircle,
  CircleAlert,
} from "lucide-solid";
import {
  Button,
  FloatingWindow,
  Dropdown,
  Checkbox,
  Dialog,
  DialogPlacementProvider,
  Tabs,
  TabPanel,
} from "@floegence/floe-webapp-core/ui";
import { RediIcon } from "../icons/RediIcon";
import { ENV_APP_FLOATING_LAYER } from "../utils/envAppLayers";
import {
  AutomationCanvas,
  FlowThumbnail,
  NodeIcon,
  nodeKinds,
  legacyNodeKinds,
  type CanvasControl,
  type Point,
} from "./AutomationCanvas";
import { useI18n } from "../i18n";
import {
  request as requestAutomation,
  descendants,
  dependencies,
  latestAttempts,
  base,
  type Workflow,
  type Definition,
  type FlowNode,
  type Run,
  type RunSummary,
  type RunHistory,
  type Schedule,
} from "./api";
import { readUIStorageItem, writeUIStorageJSON, resolveUIStorage, removeUIStorageItem } from "../services/uiStorage";
import { fetchSessionHTTP } from "../services/sessionHTTP";
import { LocalApiError, readApiJSONResponse } from "../services/localApi";
import { AutomationRunUsage } from "./AutomationRunUsage";
import "./automation.css";
import "./automation-surfaces.css";
import "./automation-flow.css";
import "../pages/resource-header.css";
import { AutomationChoice } from "./AutomationChoice";
import { calendarCadence, weekdayChoices } from './calendarCadence';
import { AutomationRevisionReview } from "./AutomationRevisionReview";
import { automationSurfaceMessages } from "./automationSurfaceMessages";
import { starterDefinition, type Starter } from "./templates";
import { AutomationWorkflowSettings } from "./AutomationWorkflowSettings";
import { canvasCopy, modelIssueCopy } from './automationCanvasMessages';
import { normalizeFlowerReasoningLevel } from '../../../../../flower_ui/src/reasoning';
import { AutomationControlEditor } from "./AutomationControlEditor";
import { AutomationDependencies } from './AutomationDependencies';
import { AutomationModelSettings, type AutomationModel } from './AutomationModelSettings';
import { AutomationRunInput } from "./AutomationRunInput";
import { AutomationRunRecovery } from "./AutomationRunRecovery";
import { AutomationRunCanvas, type AutomationRunFlowerSurfaceProps } from "./AutomationRunCanvas";
import { editorCanvasGraph } from "./canvasLayout";
import { AutomationRunHeader } from "./AutomationRunHeader";
import { AutomationRuns } from "./AutomationRuns";
import { AutomationRunHistory } from "./AutomationRunHistory";
import { AutomationRunFiles } from "./AutomationRunFiles";
import { AutomationArtifacts } from "./AutomationArtifacts";
import { AutomationFlowerPanel, type AutomationFlowerSurfaceProps } from "./AutomationFlowerPanel";
import { AutomationStarterIcon } from "./AutomationStarterIcon";
import { AutomationAuthorization, type AuthorizationTool } from "./AutomationAuthorization";
import { automationAuthorizationMessages } from "./automationAuthorizationMessages";
import { automationText } from "./messages";
import { definitionEdits, equivalentValue, type EditOperation, type EditReceipt, type DefinitionChange } from "./definitionEdits";
import { AutomationChangeList } from "./AutomationChangeList";
import { automationEditMessages } from "./automationEditMessages";
import { AutomationVersions, type PublishedVersion } from "./AutomationVersions";
import { automationVersionMessages } from "./automationVersionMessages";
import { AutomationConflictReview, reviewKey, type ReviewChoice } from "./AutomationConflictReview";
import { automationActionMessages } from "./automationActionMessages";
import { automationCreationMessages } from "./automationCreationMessages";
import { automationStudioMessages } from './automationStudioMessages';
const WorkflowExtensions = lazy(() => import('./AutomationWorkflowExtensions'));

type ValidationIssue = { node_id?: string; node_path?: string[]; field: string; code: string; value?: string };

export type AutomationWorkspaceProps = {
  projectID?: string;
  initialWorkflowID?: string;
  canStop?: boolean;
  registerAsk?: RegisterFlowerAsk;
  visible?: boolean;
  canManageExtensions?: boolean;
  ready?: boolean;
  canWrite: boolean;
  storageKey: string;
  defaultDirectory?: string;
  selectDirectory?: (current: string, onSelect: (path: string) => void, purpose?: 'prompt') => void;
  selectFile?: (directory: string, onSelect: (path: string) => void) => void;
  renderFlower?: (props: AutomationFlowerSurfaceProps) => JSX.Element;
  renderRunFlower?: (props: AutomationRunFlowerSurfaceProps) => JSX.Element;
};
function readUIStorageJSON<T>(key: string, fallback: T): T {
  const raw = readUIStorageItem(key);
  try { return raw ? parseAutomationJSON(raw) as T : fallback; } catch { return fallback; }
}
type RunIntent = { entry?: string; input?: unknown; request_id: string; version: number; purpose: string; scheduled_at: string };
const clone = <T,>(value: T): T => parseAutomationJSON(JSON.stringify(value)) as T;
function editableDefinition(value: Definition): Definition {
  const draft = { ...value } as Definition & { output_directory?: unknown };
  delete draft.output_directory;
  if (draft.format === 2) delete draft.working_directory;
  return draft;
}
function sameEditableDefinition(a?: Definition, b?: Definition) {
  return a && b ? equivalentValue(editableDefinition(a), editableDefinition(b)) : a === b;
}

export function AutomationWorkspace(props: AutomationWorkspaceProps) {
  const request = <T,>(path: string, body?: unknown, signal?: AbortSignal) => requestAutomation<T>(path, body, signal, props.projectID);
  const [filePreview, setFilePreview] = createSignal<AutomationFileTarget>();
  const i18n = useI18n(),
    t = (key: string) => automationText(i18n.locale(), key),
    surfaceCopy = () => automationSurfaceMessages[i18n.locale()],
    authorizationCopy = () => automationAuthorizationMessages[i18n.locale()];
  const [library, setLibrary] = createStore<{ items: Workflow[] }>({ items: [] });
  const [libraryTab, setLibraryTab] = createSignal<"workflows" | "runs">("workflows");
  const workflowsTabId = createUniqueId(), runsTabId = createUniqueId();
  const libraryTabs = createMemo(() => [
    { id: "workflows", domId: workflowsTabId, panelId: `${workflowsTabId}-panel`, label: t("history.workflows"), icon: <Layers size={15} aria-hidden="true" /> },
    { id: "runs", domId: runsTabId, panelId: `${runsTabId}-panel`, label: t("runs"), icon: <History size={15} aria-hidden="true" /> },
  ]);
  const [globalRun, setGlobalRun] = createSignal(false);
  const flows = () => library.items;
  const setFlows = (items: Workflow[]) => setLibrary("items", reconcile(items, { key: "id" }));
  const [flow, setFlow] = createSignal<Workflow>(),
    [draft, setDraft] = createSignal<Definition>();
  type StarterSession = { kind: string; request_id: string; definition?: Definition; explicitModel?: boolean };
  type RetainedStarter = { session: StarterSession; definition: Definition };
  const [starterSession, setStarterSession] = createSignal<StarterSession>();
  const [editorID, setEditorID] = createSignal("");
  const [autoSubmitFlower, setAutoSubmitFlower] = createSignal(false);
  const creationCopy = () => automationCreationMessages[i18n.locale()];
  const [flowerMounted, setFlowerMounted] = createSignal(false);
  const [designerRequest, setDesignerRequest] = createSignal<AbortController>();
  function cancelDesignerRequest() {
    designerRequest()?.abort();
    setDesignerRequest(undefined);
  }
  const [flowerRequest, setFlowerRequest] = createSignal<FlowerEmbeddedConversation["request"]>();
  let flowerRequestNonce = 0;
  let creation: Promise<Workflow> | undefined;
  const starterKey = (kind: string) => `${props.storageKey}:automation-starter:${kind}`;
  const resumable = createMemo(() => flow() ? [] : resolveUIStorage().keys()
    .filter(key => key.startsWith(starterKey('')) && key !== starterKey('blank'))
    .map(key => readUIStorageJSON<RetainedStarter | null>(key, null))
    .filter((item): item is RetainedStarter => !!item?.definition && !!item.session?.request_id));
  const [scope, setScope] = createSignal<string[]>([]);
  const scopedNodes = (definition: Definition | undefined = draft()) => { let nodes = definition?.nodes ?? []; for (const id of scope()) nodes = nodes.find(node => node.id === id)?.steps ?? []; return nodes; };
  const [expandedBlocks, setExpandedBlocks] = createSignal<ReadonlySet<string>>(new Set());
  const canvasGraph = createMemo(() => editorCanvasGraph(draft()?.nodes ?? []));
  const canvasID = (id = selected()) => [...scope(), id].filter(Boolean).join("/");
  const selectCanvasNode = (id: string) => {
    const path = canvasGraph().paths.get(id) ?? [];
    batch(() => { setScope(path.slice(0, -1)); setSelected(path.at(-1) ?? ""); });
  };
  const toggleBlock = (id: string) => {
    const path = canvasGraph().paths.get(id);
    if (!path) return;
    const closing = expandedBlocks().has(id);
    batch(() => {
      if (closing && (scope().join("/") === id || canvasID().startsWith(`${id}/`))) { selectCanvasNode(id); setInspector(""); }
      if (!closing) { setScope(path); setSelected(""); setInspector(""); }
      setExpandedBlocks(previous => { const next = new Set(previous); if (closing) next.delete(id); else next.add(id); return next; });
    });
  };
  const enterBlock = (id: string) => toggleBlock(canvasID(id));
  createEffect(() => {
    const ancestors = scope().map((_, index) => scope().slice(0, index + 1).join("/"));
    if (ancestors.some(id => !expandedBlocks().has(id))) setExpandedBlocks(previous => new Set([...previous, ...ancestors]));
  });
  const ready = () => props.ready !== false;
  const [libraryLoaded, setLibraryLoaded] = createSignal(false),
    [libraryLoading, setLibraryLoading] = createSignal(true),
    [libraryError, setLibraryError] = createSignal(""),
    [libraryRefresh, setLibraryRefresh] = createSignal(0);
  const [options, setOptions] = createSignal<{
    default_model_id?: string;
    models: AutomationModel[];
    tools?: AuthorizationTool[];
  }>({ models: [] });
  const [extensionTools, setExtensionTools] = createSignal<AuthorizationTool[]>([]);
  const [extensionRevision, refreshExtensionTools] = createSignal(0);
  const workflowTools = createMemo(() => [...options().tools ?? [], ...extensionTools()]);
  const extensionOwner = createMemo(() => !starterSession() && !flow()?.plugin && ready() ? flow()?.id : undefined);
  createEffect(() => {
    const id = extensionOwner();
    extensionRevision();
    setExtensionTools([]);
    if (!id) return;
    const controller = new AbortController();
    void request<AuthorizationTool[]>(`/workflows/${id}/extensions/tools`, undefined, controller.signal).then(tools => {
      if (!controller.signal.aborted) setExtensionTools(tools);
    }).catch(error => { if (!controller.signal.aborted) fail(error); });
    onCleanup(() => controller.abort());
  });
  const [issues, setIssues] = createSignal<ValidationIssue[]>([]);
  const [filter, setFilter] = createSignal("all");
  const [inspector, setInspector] = createSignal<"node" | "workflow" | "">("");
  const [flowerOpen, setFlowerOpen] = createSignal(false);
  const [initialComposer, setInitialComposer] = createSignal(false);
  const [boundary, setBoundary] = createSignal<HTMLDivElement>();
  let canvasControl: CanvasControl | undefined;
  const [baseRevision, setBaseRevision] = createSignal(0);
  const [draftBase,setDraftBase]=createSignal<Definition>();
  const [latestEditReceipt, setEditReceipt] = createSignal<EditReceipt>();
  const unpublishedEdit = createMemo(() => {
    const current = flow(), receipt = latestEditReceipt();
    if (!current || !receipt?.changed || receipt.workflow_id !== current.id) return;
    if (receipt.revision > (current.published_revision ?? 0) && receipt.revision <= current.revision) return receipt;
  });
  const [reviewedChanges, setReviewedChanges] = createSignal<DefinitionChange[]>([]);
  const [reviewConflicts,setReviewConflicts]=createSignal<DefinitionChange[]>([]);
  const [reviewChoices,setReviewChoices]=createSignal<ReviewChoice[]>([]);
  const [reviewCandidate,setReviewCandidate]=createSignal<Definition>();
  const [reviewOriginal,setReviewOriginal]=createSignal<Definition>();
  const [reviewNeedsRefresh, setReviewNeedsRefresh] = createSignal(false);
  const unresolvedReview = () => reviewConflicts().filter(change => !reviewChoices().some(choice => reviewKey(choice) === reviewKey(change)));
  async function chooseConflicts(changes: DefinitionChange[], use: string) {
    if (reviewStale()) { await reviewChanges(); return; }
    const current=reviewedWorkflow(),local=reviewOriginal();if(!current||!local)return;
    const keys = new Set(changes.map(reviewKey));
    const choices=[...reviewChoices().filter(choice => !keys.has(reviewKey(choice))), ...changes.map(change => ({target: change.target, path: change.path, use}))];
    try {
      const result=await request<{definition:Definition;changes:DefinitionChange[];conflicts:DefinitionChange[]}>(`/workflows/${current.id}/review-edits`,{expected_revision:current.revision,base:draftBase(),draft:local,choices});
      if(disposed||flow()?.id!==current.id)return;
      batch(() => { setReviewChoices(choices);setReviewCandidate(result.definition);setReviewedChanges(result.changes); });
    } catch (error) {
      if (error instanceof LocalApiError && error.code === "AUTOMATION_CONFLICT") { setReviewNeedsRefresh(true); return; }
      throw error;
    }
  }
  let reviewRegion: HTMLDivElement | undefined;
  function nextReviewChoice() {
    const key = unresolvedReview()[0];
    const element = [...(reviewRegion?.querySelectorAll<HTMLElement>(".automation-review-choice") ?? [])].find(element => element.dataset.reviewKey === (key && reviewKey(key)));
    element?.focus({preventScroll:true});
    element?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
  }
  type PendingEdit = { workflow: string; definition: Definition; request: { request_id: string; expected_revision: number; summary: string; operations: EditOperation[] } };
  const [pendingEdit, setPendingEdit] = createSignal<PendingEdit>();
  const editCopy = () => automationEditMessages[i18n.locale()];
  const versionCopy = () => automationVersionMessages[i18n.locale()];
  const actionCopy = () => automationActionMessages[i18n.locale()];
  const [versionsOpen, setVersionsOpen] = createSignal(false);
  async function restoreVersion(version: PublishedVersion) {
    const current = flow();
    if (!current || current.id !== version.workflow_id || dirty() || conflict() || !canEdit()) return;
    const key = `${props.storageKey}:automation-restore:${current.id}`;
    const intent = readUIStorageJSON(key, { request_id: crypto.randomUUID(), expected_revision: current.revision, version: version.version });
    if (intent.version !== version.version) throw new Error(versionCopy().restoreHelp);
    writeUIStorageJSON(key, intent);
    let receipt: EditReceipt;
    try { receipt = await request<EditReceipt>(`/workflows/${current.id}/restore-version`, intent); }
    catch (e) {
      if (e instanceof LocalApiError && e.status >= 400 && e.status < 500) {
        removeUIStorageItem(key);
        if (e.code === "AUTOMATION_CONFLICT") setConflict(true);
      }
      throw e;
    }
    removeUIStorageItem(key);
    if (disposed || flow()?.id !== current.id) return;
    setEditReceipt(receipt);
    await syncCurrent();
    setVersionsOpen(false);
    if (unpublishedEdit()) setPanel("savedChanges");
    await refreshList();
  }
  const receiptSummary = (receipt: EditReceipt) => receipt.undo_of ? editCopy().undo : receipt.restored_version ? `${versionCopy().restored} · v${receipt.restored_version}` : receipt.summary;
  async function refreshEditReceipt(id: string) {
    const current = flow();
    if (!current || current.id !== id || current.revision === current.published_revision) return;
    const receipt = await request<EditReceipt | null>(`/workflows/${id}/latest-edit`);
    if (!disposed && flow()?.id === id && receipt?.changed) setEditReceipt(previous=>!previous||previous.revision<=receipt.revision?receipt:previous);
  }
  function locateChange(path: string[]) {
    setPanel("");
    setPublicationReady(false); setAuthorizationExpired(false);
    setTab("canvas");setScope(path.slice(0,-1));setSelected(path.at(-1) ?? "");
    setExpandedBlocks(current => new Set([...current,...path.slice(0,-1).map((_,i)=>path.slice(0,i+1).join("/"))]));
    if (path.length) setInspector("node");
  }
  async function undoSavedEdit() {
    const current=flow(), receipt=unpublishedEdit();if (!current || !receipt || dirty()) return;
    const key=`${props.storageKey}:automation-undo:${current.id}`;
    const intent=readUIStorageJSON(key,{request_id:crypto.randomUUID(),expected_revision:current.revision,edit_request_id:receipt.request_id});
    writeUIStorageJSON(key,intent);
    let result: EditReceipt;
    try {result=await request<EditReceipt>(`/workflows/${current.id}/undo-edit`,intent);} catch(error) {if(error instanceof LocalApiError && error.status>=400 && error.status<500)removeUIStorageItem(key);throw error;}
    removeUIStorageItem(key);
    if (disposed || flow()?.id!==current.id) return;
    setEditReceipt(result);await syncCurrent();
  }
  const [conflict, setConflict] = createSignal(false);
  const [reviewedWorkflow, setReviewedWorkflow] = createSignal<Workflow>();
  const [reviewedDraft, setReviewedDraft] = createSignal<{ definition: Definition; revision: number }>();
  const [selected, setSelected] = createSignal(""),
    [search, setSearch] = createSignal(""),
    [tab, setTab] = createSignal<"canvas" | "runs">("canvas");
  const selectedCanvasID = createMemo(() => selected() ? canvasID() : "");
  const [runs, setRuns] = createStore<RunSummary[]>([]);
  const [runPage, setRunPage] = createSignal("execution");
  const usageActive = createMemo(() => props.visible !== false && tab() === "runs" && runPage() === "usage");
  const [usageRefresh, setUsageRefresh] = createSignal(0);
  const [locate, setLocate] = createSignal<{node:string;attempt:string;run:string}>();
  const [runFilesPath, setRunFilesPath] = createSignal("");
  const [historyCursors, setHistoryCursors] = createSignal<string[]>([""]);
  const [nextRunCursor, setNextRunCursor] = createSignal("");
  const [historyLoaded, setHistoryLoaded] = createSignal(false);
  const [historyLoading, setHistoryLoading] = createSignal(false);
  const [historyError, setHistoryError] = createSignal("");
  const [openingRun, setOpeningRun] = createSignal("");
  let historyRequestSequence = 0;
  let historyList: HTMLDivElement | undefined;
  let returningFromExtensions: string | undefined;
  const [run, setRun] = createSignal<Run>(),
    [error, setError] = createSignal(""),
    [busy, setBusy] = createSignal(false);
  createEffect(on(() => [run()?.id, props.storageKey, ready()], () => setFilePreview(undefined)));
  const [panel, setPanel] = createSignal<
      "schedule" | "grant" | "reviewChanges" | "savedChanges" | "extensions" | ""
    >(""),
    [thread, setThread] = createSignal("");
  type EditSnapshot = {
    definition: Definition;
    positions: Record<string, Point>;
    scope: string[];
  };
  const snapshot = (definition = draft()!): EditSnapshot => ({
    definition: clone(definition),
    scope: [...scope()],
    positions: clone(canvasControl?.positions() ?? {}),
  });
  const [history, setHistory] = createSignal<EditSnapshot[]>([]),
    [future, setFuture] = createSignal<EditSnapshot[]>([]);
  const [jsonDrafts, setJSONDrafts] = createSignal<Record<string, string>>({}),
    [jsonErrors, setJSONErrors] = createSignal<Record<string, boolean>>({});
  const initialSchedule: Schedule = {
    id: "",
    revision: 0,
    enabled: false,
    cadence: {
      kind: "daily",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      hour: 8,
      minute: 0,
    },
    overlap: "skip",
    missed: "latest",
    queue_limit: 1,
  };
  const [schedule, setSchedule] = createSignal<Schedule>(initialSchedule);
  const [allowedTools, setAllowedTools] = createSignal(
      "web_search_pages, web_fetch, file_read, image_read, file_write, file_present",
    ),
    [expires, setExpires] = createSignal(
      new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    ),
    [keepPlans, setKeepPlans] = createSignal<Record<string, boolean>>({});
  let grantSequence = 0;
  const [exportDirectory, setExportDirectory] = createSignal('');
  const [publicationReady, setPublicationReady] = createSignal(false);
  const [authorizationExpired, setAuthorizationExpired] = createSignal(false);
  function openGrant() { grantSequence++; setKeepPlans({}); setIssues([]); setExportDirectory(''); setPublicationReady(false); setPanel("grant"); }
  function closeGrant() { grantSequence++; setPanel(""); }
  const [runInputOpen, setRunInputOpen] = createSignal(false);
  const [archiveTarget, setArchiveTarget] = createSignal<Workflow>();
  const [intervalUnit, setIntervalUnit] = createSignal(3600000);
  const [preview, setPreview] = createSignal<string[]>([]);
  const previewCadence = createMemo(() => JSON.stringify(schedule().cadence));
  createEffect(() => { previewCadence(); setPreview([]); });
  const [scheduleHistory, setScheduleHistory] = createSignal<
    {
      id: string;
      scheduled_at: string;
      state: string;
      outcome?: string;
      reference?: string;
    }[]
  >([]);
  const canEdit = createMemo(() => props.canWrite && !flow()?.plugin);
  const emptyDraft = createMemo(() => !draft()?.nodes.length && !flow()?.published_version);
  const node = createMemo(() =>
    scopedNodes().find((n) => n.id === selected()),
  );
  // Retain the presentation while published Floe presence finishes closing.
  const inspectedNode = createMemo<FlowNode | undefined>(previous => flow() ? inspector() === "node" ? node() ?? previous : previous : undefined);
  const stepConnections = () => <AutomationDependencies node={inspectedNode()!} nodes={scopedNodes()} disabled={!canEdit()} label={t('dependencies')} onChange={patchNode} />;
  const inspectorOpen = createMemo(() => inspector() === "node" && !panel() && tab() === "canvas");
  const displayedPanel = createMemo<ReturnType<typeof panel>>(previous => flow() && panel() !== 'extensions' ? panel() || previous : "", "");
  const changesPanel = () => displayedPanel() === "reviewChanges" || displayedPanel() === "savedChanges";
  createEffect(() => { if (panel() === 'savedChanges' && !unpublishedEdit()) setPanel(''); });
  createEffect(() => {
    if (selected() && !node()) {
      setSelected("");
      if (inspector() === "node") setInspector("");
    }
  });
  const dirty = createMemo(
    () =>
      !sameEditableDefinition(flow()?.definition, draft()) ||
      Object.values(jsonErrors()).some(Boolean),
  );
  const runnable = createMemo(() => !!flow()?.published_version && flow()?.published_revision === flow()?.revision && !dirty() && !conflict() && !starterSession());
  const canActivateTrigger = createMemo(() => runnable() && canEdit());
  const versionLabel = () => conflict() ? actionCopy().changedElsewhere : dirty() ? t("dirty") : runnable() ? `${t("published")} · v${flow()?.published_version}` : flow()?.published_version ? versionCopy().unpublished : starterSession() ? versionCopy().draft : versionCopy().saved;
  const filtered = createMemo(() =>
    flows().filter(
      (f) =>
        (filter() === "all" ||
          (filter() === "active" ? (f.active_runs ?? 0) > 0
            : filter() === "draft" ? f.published_revision !== f.revision
            : f.published_revision === f.revision)) &&
        f.definition.title
          .toLocaleLowerCase()
          .includes(search().toLocaleLowerCase()),
    ),
  );
  let disposed = false,
    refreshSequence = 0,
    runSelectionSequence = 0;
  const composerKey = (id: string) => `${props.storageKey}:automation-composer:${id}`;
  const cacheKey = (id: string) => `${props.storageKey}:automation-draft:${id}`;
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : t("loadError"));
  const action = async (fn: () => Promise<void>) => {
    if (busy() || !ready()) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (conflict() && e instanceof LocalApiError && e.code === "AUTOMATION_CONFLICT") {
        closeGrant();
      } else fail(e);
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  async function refreshList(signal?: AbortSignal) {
    const items = await request<Workflow[]>("/workflows", undefined, signal);
    if (!disposed && !signal?.aborted) { setFlows(items); setLibraryError(""); }
  }
  const historyVisible = createMemo(() => ready() && props.visible !== false && tab() === "runs" && !run() && !!flow());
  let nextHistoryUsage = 0;
  createEffect(on(historyVisible, visible => {
    if (visible) void refreshRuns().catch(fail);
  }));
  async function refreshRuns(id = flow()?.id, signal?: AbortSignal, poll = false) {
    if (!id || starterSession() || !ready()) return;
    const project = props.projectID;
    const withUsage = historyVisible() && (!poll || Date.now() >= nextHistoryUsage);
    if (!historyLoading() || (withUsage && !poll)) {
      const sequence = ++historyRequestSequence;
      const cursor = historyCursors().at(-1) ?? "";
      setHistoryLoading(true);
      try {
        const params = new URLSearchParams();
        if (cursor) params.set('before', cursor);
        if (withUsage) params.set('usage', '1');
        const page = await request<RunHistory>('/workflows/'+id+'/runs'+(params.size ? '?'+params : ''), undefined, signal);
        if (flow()?.id !== id || project !== props.projectID || disposed || signal?.aborted || sequence !== historyRequestSequence) return;
        if (withUsage) {
          const live = page.items.some(r => !['completed','failed','partial','skipped','canceled'].includes(r.status));
          nextHistoryUsage = live ? Date.now() + 15000 : Infinity;
        } else if (historyVisible()) {
          const previous = new Map(runs.map(item => [item.id, item]));
          for (const item of page.items) {
            const prior = previous.get(item.id);
            if (prior?.revision === item.revision) item.usage = prior.usage;
            else nextHistoryUsage = 0;
          }
        }
        setRuns(reconcile(page.items, { key: "id" }));
        setNextRunCursor(page.next_cursor ?? "");
        setHistoryLoaded(true);
        setHistoryError("");
      } catch (error) {
        if (!disposed && project === props.projectID && !signal?.aborted && sequence === historyRequestSequence && flow()?.id === id) {
          if (error instanceof LocalApiError && [401,403,404].includes(error.status)) setRuns([]);
          setHistoryError(error instanceof Error ? error.message : t("loadError"));
        }
      } finally {
        if (sequence === historyRequestSequence) setHistoryLoading(false);
      }
    }
    const active = run();
    if (active && (active.status === "queued" || runs.find(r => r.id === active.id)?.revision !== active.revision)) {
      const updated = await request<Run>(`/runs/${active.id}`, undefined, signal);
      if (!disposed && !signal?.aborted && project === props.projectID && flow()?.id === id && run()?.id === active.id && updated.revision >= (run()?.revision ?? 0)) setRun(updated);
    }
  }
  async function changeHistoryPage(direction: -1 | 1) {
    if (!ready() || historyLoading()) return;
    if (direction === 1 && nextRunCursor()) setHistoryCursors(value => [...value, nextRunCursor()]);
    else if (direction === -1 && historyCursors().length > 1) setHistoryCursors(value => value.slice(0, -1));
    else return;
    setHistoryLoaded(false);
    setNextRunCursor("");
    setHistoryError("");
    if (historyList) historyList.scrollTop = 0;
    await refreshRuns();
  }
  function showHistory() {
    const previous = run()?.id || openingRun();
    setError("");
    runSelectionSequence++;
    setOpeningRun("");
    setRun(undefined);
    setRecoveryOpen(false);
    setRunPage("execution");
    setTab("runs");
    queueMicrotask(() => historyList?.querySelector<HTMLButtonElement>(`[data-run-id="${CSS.escape(previous)}"]`)?.focus({ preventScroll: true }));
  }
  async function selectRun(id: string, usage = false) {
    if (!ready()) return;
    const sequence = ++runSelectionSequence;
    const workflow = flow()?.id, project = props.projectID;
    setOpeningRun(id);
    setError("");
    try {
      const value = await request<Run>(`/runs/${id}`);
      if (!disposed && sequence === runSelectionSequence && project === props.projectID && ready() && flow()?.id === workflow) {
        setRunPage(usage ? "usage" : "execution");
        setRecoveryOpen(false);
        setRun(value);
        setTab("runs");
      }
    } catch (error) {
      if (!disposed && sequence === runSelectionSequence && project === props.projectID && ready() && flow()?.id === workflow) fail(error);
    } finally {
      if (sequence === runSelectionSequence) setOpeningRun("");
    }
  }
  async function openGlobalRun(id: string, signal: AbortSignal) {
    if (!ready()) return;
    const sequence = ++runSelectionSequence;
    const selected = await request<Run>(`/runs/${id}`, undefined, signal);
    const workflow = await request<Workflow>(`/workflows/${selected.workflow_id}`, undefined, signal);
    if (disposed || signal.aborted || !ready() || sequence !== runSelectionSequence || flow() || libraryTab() !== "runs") return;
    batch(() => { void open(workflow, undefined, selected); setGlobalRun(true); });
  }
  function backFromRun() {
    if (globalRun()) { runSelectionSequence++; void closeEditor(); }
    else showHistory();
  }
  const [recoveryOpen, setRecoveryOpen] = createSignal(false);
  async function updateRun(command: string, payload: unknown = {}) {
    const current = run();
    const sequence = runSelectionSequence;
    if (!current) return;
    try {
      const updated = await request<Run>(`/runs/${current.id}${command === "refresh" ? "" : `/${command}`}`, command === "refresh" ? undefined : payload);
      if (!disposed && sequence === runSelectionSequence && run()?.id === current.id && updated.revision >= (run()?.revision ?? 0)) setRun(updated);
    } catch (error) {
      if (!disposed && sequence === runSelectionSequence && run()?.id === current.id) throw error;
    }
  }
  async function open(item: Workflow, starter?: StarterSession, initialRun?: Run) {
    cancelDesignerRequest();
    setRecoveryOpen(false);
    setGlobalRun(false);
    setPublicationReady(false); setAuthorizationExpired(false);
    setEditReceipt(undefined);setPendingEdit(readUIStorageJSON<PendingEdit | undefined>(`${props.storageKey}:automation-edit:${item.id}`,undefined));
    setStarterSession(starter);
    setEditorID(starter ? item.id : readUIStorageJSON(composerKey(item.id), item.id));
    setFlowerMounted(false);
    setFlowerRequest(undefined);
    setAutoSubmitFlower(false);
    setScope([]);
    setExpandedBlocks(new Set<string>());
    const sequence = ++refreshSequence;
    runSelectionSequence++;
    setFlow(clone(item));
    const cached = (starter ? readUIStorageJSON(starterKey(starter.kind), null) : readUIStorageJSON(cacheKey(item.id), null)) as {
      revision?: number;
      definition?: Definition;
      base?: Definition;
    } | null;
    setBaseRevision(cached?.revision ?? item.revision);
    setDraftBase(cached?.base ? editableDefinition(cached.base) : cached?.revision && cached.revision!==item.revision ? undefined : clone(item.definition));
    setDraft(editableDefinition(clone(cached?.definition ?? item.definition)));
    const openingDefinition = JSON.stringify(draft());
    setAllowedTools(item.plugin ? "" : item.definition.format === 2 ? "web_search_pages, web_fetch, file_read, image_read, file_write, file_present" : "web_search_pages, web_fetch");
    setVersionsOpen(false);
    grantSequence++;
    setArchiveTarget(undefined);
    setSelected("");
    setInspector("");
    setFlowerOpen(false);
    setTab("canvas");
    setHistory([]);
    setFuture([]);
    setJSONDrafts({});
    setJSONErrors({});
    setRun(undefined);
    historyRequestSequence++;
    setRuns([]);
    setHistoryCursors([""]);
    setNextRunCursor("");
    setHistoryLoaded(false);
    setHistoryLoading(false);
    setHistoryError("");
    setOpeningRun("");
    setRunPage("execution");
    setThread("");
    setPanel("");
    setSchedule(initialSchedule);
    setPreview([]);
    setIssues([]);
    setError("");
    setConflict(!!cached?.revision && cached.revision !== item.revision);
    setReviewedWorkflow(undefined);
    setReviewedDraft(undefined);
    if (starter) {
      setInitialComposer(item.definition.nodes.length === 0);
      setFlowerMounted(true);
      setFlowerOpen(item.definition.nodes.length === 0);
      return;
    }
    if (initialRun) { setRun(initialRun); setTab("runs"); return; }
    const latest = await request<Workflow>(`/workflows/${item.id}`);
    if (sequence !== refreshSequence || disposed) return;
    const editedDuringOpen = JSON.stringify(draft()) !== openingDefinition;
    setFlow(latest);
    const recoveringEdit = pendingEdit();
    if (recoveringEdit && recoveringEdit.workflow===item.id) {
      try {
        const receipt=await request<EditReceipt>(`/workflows/${item.id}/edits/${recoveringEdit.request.request_id}`);
        if(sequence!==refreshSequence||disposed)return;
        if(latest.revision===receipt.revision){
          const matches=JSON.stringify(draft())===JSON.stringify(recoveringEdit.definition);
          setBaseRevision(latest.revision);setDraftBase(clone(latest.definition));if(matches){setDraft(clone(latest.definition));removeUIStorageItem(cacheKey(item.id));}
          setEditReceipt(receipt);setConflict(false);setPendingEdit(undefined);removeUIStorageItem(`${props.storageKey}:automation-edit:${item.id}`);
        }
      } catch(error) {if(!(error instanceof LocalApiError && error.status===404))fail(error);}
    }
    if (!cached?.definition && !editedDuringOpen) {
      setBaseRevision(latest.revision);
      setDraftBase(clone(latest.definition));
      setDraft(clone(latest.definition));
    } else if (latest.revision !== baseRevision()) {
      setConflict(true);
    }
    await refreshRuns(item.id);
    if (item.definition.format===2 && !item.plugin) void refreshEditReceipt(item.id).catch(fail);
    if (sequence !== refreshSequence || disposed) return;
    const nodes = draft()?.nodes ?? [];
    const unconfigured = !item.published_version && (nodes.length === 0 ||
      (nodes.length === 1 && nodes[0].kind === "agent" && !nodes[0].instruction?.trim()));
    setInitialComposer(unconfigured);
    if (unconfigured && props.canWrite && !item.plugin && props.renderFlower) void design();
  }
  createEffect(() => {
    const current = flow(),
      value = draft();
    if (!current || !value) return;
    const starter = starterSession();
    if (starter) {
      if (dirty() || starter.definition || starter.explicitModel) writeUIStorageJSON(starterKey(starter.kind), { session: starter, definition: value });
    } else if (dirty()) writeUIStorageJSON(cacheKey(current.id), { revision: baseRevision(), definition: value, base: draftBase() });
  });
  function edit(change: (d: Definition) => void) {
    const current = draft();
    if (!current || !props.canWrite) return;
    setHistory((h) => [...h.slice(-49), snapshot(current)]);
    setFuture([]);
    const next = clone(current);
    change(next);
    setDraft(next);
  }
  function editNodes(change: (d: Definition) => void) {
    edit(d => { if (!scope().length) { change(d); return; } let nodes = d.nodes; let parent: FlowNode | undefined; for (const id of scope()) { parent = nodes.find(node => node.id === id); if (!parent) return; nodes = parent.steps ?? []; } const scoped = { ...d, nodes }; change(scoped); parent!.steps = scoped.nodes; });
  }
  function attachFile() {
    const owner = flow()?.id, target = selectedCanvasID();
    if (!canEdit() || !owner) return;
    props.selectFile?.('', value => {
      if (!value || disposed || flow()?.id !== owner || !canEdit() || (draft()?.attachments?.length ?? 0) >= 32) return;
      const id = crypto.randomUUID();
      edit(d => {
        d.attachments = [...(d.attachments ?? []), {id, kind:'file', mode:'fixed', label:value.split('/').at(-1) || value, value}];
        let nodes = d.nodes, node: FlowNode | undefined;
        for (const part of canvasGraph().paths.get(target) ?? []) {node = nodes.find(n => n.id === part); nodes = node?.steps ?? [];}
        if (node?.kind === 'task') node.attachment_ids = [...(node.attachment_ids ?? []), id];
      });
      canvasControl?.place(`@file:${id}`);
    });
  }
  function removeAttachment(id:string) {
    edit(d => {
      d.attachments = d.attachments?.filter(f => f.id !== id);
      const unlink = (nodes: FlowNode[]) => { for (const n of nodes) {if (n.attachment_ids?.includes(id)) n.attachment_ids=n.attachment_ids.filter(key => key!==id); if(n.steps) unlink(n.steps);} };
      unlink(d.nodes);
    });
  }
  function clearJSONDrafts(
    matches: (field: string) => boolean,
    nodeID = selected(),
  ) {
    const prefix = scope().length ? `${scope().join("/")}/${nodeID}:` : `${nodeID}:`;
    const keep = ([key]: [string, unknown]) =>
      key.startsWith(`${[...scope(), nodeID].join("/")}/`) ? !matches("") :
      !key.startsWith(prefix) || !matches(key.slice(prefix.length));
    setJSONDrafts((values) =>
      Object.fromEntries(Object.entries(values).filter(keep)),
    );
    setJSONErrors((values) =>
      Object.fromEntries(Object.entries(values).filter(keep)),
    );
  }
  function patchNode(patch: Partial<FlowNode>, preservedDraft?: string) {
    const previous = node();
    clearJSONDrafts((field) => {
      if (field === preservedDraft) return false;
      if (Object.hasOwn(patch, field)) return true;
      if (field === "equals" && patch.condition)
        return (
          JSON.stringify(previous?.condition?.equals) !==
          JSON.stringify(patch.condition.equals)
        );
      if (field.startsWith("item:") && patch.items) {
        const id = field.slice(5),
          before = previous?.items?.find((item) => item.id === id),
          after = patch.items.find((item) => item.id === id);
        return (
          !after || JSON.stringify(before?.data) !== JSON.stringify(after.data)
        );
      }
      return false;
    });
    editNodes((d) => {
      const i = d.nodes.findIndex((n) => n.id === selected());
      if (i >= 0) d.nodes[i] = { ...d.nodes[i], ...patch };
    });
  }
  function undo() {
    const h = history();
    if (!h.length) return;
    setFuture((f) => [snapshot(), ...f]);
    if (scope().join("/") !== h[h.length - 1].scope.join("/")) { setSelected(""); setInspector(""); }
    setScope(h[h.length - 1].scope);
    setDraft(h[h.length - 1].definition);
    canvasControl?.restore(h[h.length - 1].positions);
    setHistory(h.slice(0, -1));
    setJSONDrafts({});
    setJSONErrors({});
  }
  function redo() {
    const f = future();
    if (!f.length) return;
    setHistory((h) => [...h, snapshot()]);
    if (scope().join("/") !== f[0].scope.join("/")) { setSelected(""); setInspector(""); }
    setScope(f[0].scope);
    setDraft(f[0].definition);
    canvasControl?.restore(f[0].positions);
    setFuture(f.slice(1));
    setJSONDrafts({});
    setJSONErrors({});
  }
  async function save() {
    const current = flow(),
      value = draft();
    if (!current || !value) throw new Error(t("empty"));
    const invalidField = Object.entries(jsonErrors()).find(([, invalid]) => invalid)?.[0];
    if (invalidField) {
      locateChange(invalidField.split(":")[0].split("/"));
      throw new Error(t("validation"));
    }
    if (conflict()) throw new Error(t("conflict"));
    const starter = starterSession();
    if (starter) {
      if (creation) return creation;
      // Freeze the first create payload so an uncertain response retries the same intent.
      const intent = { ...starter, definition: starter.definition ?? clone(value) };
      setStarterSession(intent);
      creation = (async () => {
        const saved = await request<Workflow>("/workflows", { request_id: intent.request_id, definition: intent.definition });
        if (!disposed && flow()?.id === current.id) {
          writeUIStorageJSON(composerKey(saved.id), editorID());
          batch(() => {
            setStarterSession(undefined); setFlow(saved); setBaseRevision(saved.revision); setDraftBase(clone(saved.definition));
            if (sameEditableDefinition(draft(), intent.definition)) setDraft(editableDefinition(clone(saved.definition)));
          });
          removeUIStorageItem(starterKey(intent.kind));
          const layoutPrefix = `${props.storageKey}:automation-view:`;
          for (const key of resolveUIStorage().keys().filter(key => key.startsWith(`${layoutPrefix}${editorID()}:`))) {
            writeUIStorageJSON(key.replace(`${layoutPrefix}${editorID()}:`, `${layoutPrefix}${saved.id}:`), readUIStorageJSON(key, null));
          }
          await refreshList();
        }
        return saved;
      })();
      try { return await creation; } finally { creation = undefined; }
    }
    let saved: Workflow;
    try {
      if (value.format===2 && !current.plugin) {
        if (!pendingEdit()) {
          const operations=definitionEdits(editableDefinition(draftBase()??current.definition),editableDefinition(value));
          if (!operations.length) {setDraft(clone(current.definition));writeUIStorageJSON(cacheKey(current.id),null);return current;}
          setPendingEdit({workflow:current.id,definition:clone(value),request:{request_id:crypto.randomUUID(),expected_revision:baseRevision(),summary:editCopy().canvasEdit,operations}});
          writeUIStorageJSON(`${props.storageKey}:automation-edit:${current.id}`,pendingEdit());
        }
        const intent=pendingEdit()!;
        const receipt=await request<EditReceipt>(`/workflows/${current.id}/edit`,intent.request);
        saved=await request<Workflow>(`/workflows/${current.id}`);
        if (disposed || flow()?.id!==current.id) return saved;
        setEditReceipt(receipt);setPendingEdit(undefined);removeUIStorageItem(`${props.storageKey}:automation-edit:${current.id}`);
        if (saved.revision!==receipt.revision) {setConflict(true);throw new Error(t("conflict"));}
        if (JSON.stringify(draft())!==JSON.stringify(intent.definition)) {
          setFlow(saved);setBaseRevision(saved.revision);setDraftBase(clone(saved.definition));await refreshList();return saved;
        }
      } else {
        saved = await request<Workflow>(`/workflows/${current.id}/save`, { revision: baseRevision(), definition: value });
      }
    } catch (e) {
      if (e instanceof LocalApiError && e.status>=400 && e.status<500) {
        setPendingEdit(undefined);removeUIStorageItem(`${props.storageKey}:automation-edit:${current.id}`);
        if(e.code==="AUTOMATION_CONFLICT")setConflict(true);
      }
      throw e;
    }
    if (disposed || flow()?.id !== current.id) return saved;
    const editedDuringSave = JSON.stringify(draft()) !== JSON.stringify(value);
    setFlow(saved);
    setBaseRevision(saved.revision);
    setDraftBase(clone(saved.definition));
    if (!editedDuringSave) {
      setDraft(clone(saved.definition));
      writeUIStorageJSON(cacheKey(saved.id), null);
    }
    await refreshList();
    return saved;
  }
  async function reviewChanges() {
    const id = flow()?.id;
    if (!id) return;
    const latest = await request<Workflow>(`/workflows/${id}`);
    if (disposed || flow()?.id !== id) return;
    if (reviewedWorkflow()?.id === id && reviewedWorkflow()?.revision === latest.revision && reviewedDraft() && !reviewStale()) {
      setPanel("reviewChanges");
      setError("");
      return;
    }
    const local=clone(draft()!);
    const review=await request<{definition:Definition;changes:DefinitionChange[];conflicts:DefinitionChange[]}>(`/workflows/${id}/review-edits`,{expected_revision:latest.revision,base:draftBase(),draft:local});
    if(disposed || flow()?.id!==id)return;
    setReviewNeedsRefresh(false);setReviewChoices([]);setReviewOriginal(local);setReviewCandidate(review.definition);setReviewConflicts(review.conflicts);
    setReviewedChanges(review.changes);
    setReviewedWorkflow(latest);
    setReviewedDraft({ definition: local, revision: baseRevision() });
    setPanel("reviewChanges");
    setError("");
  }
  const reviewStale = () => reviewNeedsRefresh() || JSON.stringify(draft()) !== JSON.stringify(reviewOriginal());
  async function resolveConflict(useSaved: boolean, continueToPublish = false) {
    const latest = reviewedWorkflow();
    if (!latest || latest.id !== flow()?.id || !props.canWrite || !ready()) return;
    if (reviewStale()) { await reviewChanges(); return; }
    if (!useSaved && unresolvedReview().length > 0) { nextReviewChoice(); return; }
    setHistory((h) => [...h.slice(-49), snapshot()]);
    setFuture([]);
    batch(() => {
      if (useSaved) {
        setDraft(clone(latest.definition));
        setJSONDrafts({});
        setJSONErrors({});
        if (!latest.definition.nodes.some((n) => n.id === selected()))
          setSelected(latest.definition.nodes[0]?.id ?? "");
        writeUIStorageJSON(cacheKey(latest.id), null);
      }
      if(!useSaved && reviewCandidate())setDraft(clone(reviewCandidate()!));
      setDraftBase(clone(latest.definition));
      setPendingEdit(undefined);removeUIStorageItem(`${props.storageKey}:automation-edit:${latest.id}`);
      setFlow(latest);
      setBaseRevision(latest.revision);
      setConflict(false);
      setPanel("");
      setError("");
    });
    if (!useSaved) { await save(); if (continueToPublish && !dirty() && !conflict()) openGrant(); }
  }
  async function syncCurrent(signal?: AbortSignal) {
    const id = flow()?.id;
    if (!id || starterSession() || !ready()) return;
    const latest = await request<Workflow>(`/workflows/${id}`, undefined, signal);
    if (disposed || flow()?.id !== id || signal?.aborted) return;
    if (latest.revision === flow()?.revision) return;
    if (dirty()) {
      setConflict(true);
      return;
    }
    batch(() => {
      setFlow(latest);
      setBaseRevision(latest.revision);
      setDraftBase(clone(latest.definition));
      setDraft(clone(latest.definition));
      removeUIStorageItem(cacheKey(id));
    });
    if(latest.definition.format===2&&!latest.plugin)await refreshEditReceipt(id);
    await refreshList(signal);
  }
  async function create(starter: Starter = "blank", prompt?: string) {
    const definition = starterDefinition(t, options().default_model_id ?? "");
    const retained = starter === 'blank' ? readUIStorageJSON<RetainedStarter | null>(starterKey('blank'), null) : null;
    const requestID = crypto.randomUUID();
    const session = retained?.session ?? { kind: starter === 'blank' ? starter : `${starter}:${requestID}`, request_id: requestID };
    await open({ id: `starter:${session.request_id}`, revision: 0, published_version: 0, definition, created_at: "", updated_at: "" }, session);
    // Resume retained canonical drafts/outbox entries without replaying the launch.
    if (!retained && prompt) {
      writeUIStorageJSON(starterKey(session.kind), { session, definition });
      batch(() => { setFlowerRequest({ nonce: ++flowerRequestNonce, prompt }); setAutoSubmitFlower(true); });
    }
  }
  function chooseCreation(method: Starter) {
    void action(() => create(method, method === "guided" ? creationCopy().guidedPrompt : undefined));
  }
  async function closeEditor() {
    if (starterSession() && dirty()) await save();
    cancelDesignerRequest();
    refreshSequence++;
    batch(() => { setFlow(undefined); setDraft(undefined); setStarterSession(undefined); setPanel(""); setFlowerOpen(false); setFlowerMounted(false); });
  }
  function newNode(
    kind: FlowNode["kind"],
    id: string,
    after?: string,
  ): FlowNode {
    const base: FlowNode = {
      id,
      kind,
      title: t(`kinds.${kind}`),
      depends_on: after ? [after] : [],
    };
    if (kind === "agent" || kind === "task" || (kind === "parallel" && draft()?.format !== 2)) {
      base.instruction = "";
      base.output_schema = { type: "object" };
    }
    if (kind === "trigger") { base.depends_on = []; base.trigger = { mode: "manual", overlap: "queue", capacity: 1, queue_limit: 10 }; }
    if (kind === "wait") base.wait = { mode: "approval" };
    if (kind === "parallel" || kind === "loop") { base.steps = []; base.concurrency = 2; if (kind === "loop") base.loop = { max_iterations: 3 }; }
    if (kind === "parallel" && draft()?.format !== 2) {
      base.items = [];
      base.concurrency = 2;
    }
    if (kind === "tool") {
      base.tool = "http_get";
      base.parameters = { url: "" };
    }
    if (kind === "render")
      base.template =
        '<!doctype html><html><head><meta charset="utf-8"></head><body><h1>{{.Title}}</h1>{{range $step,$values := .Inputs}}<section><h2>{{$step}}</h2>{{range $values}}<pre>{{.}}</pre>{{end}}</section>{{end}}</body></html>';
    if (kind === "deliver") {
      base.tool = "artifact.save";
      base.require_review = true;
    }
    if (kind === "condition")
      base.condition = { node_id: after ?? "", field: "ok", equals: true };
    if (kind === "join") base.join_policy = "all";
    return base;
  }
  function add(
    kind: FlowNode["kind"] = "task",
    after?: string,
    point?: { x: number; y: number },
  ) {
    if (!props.canWrite || flow()?.plugin) return;
    const id = `step_${crypto.randomUUID().slice(0, 8)}`;
    if (initialComposer()) { setInitialComposer(false); setFlowerOpen(false); }
    editNodes((d) => d.nodes.push(newNode(kind, id, after)));
    canvasControl?.place(canvasID(id), point);
    setSelected(id);
    setInspector("node");
  }
  function duplicate(id: string) {
    const source = scopedNodes().find((n) => n.id === id);
    if (!source || !props.canWrite || flow()?.plugin) return;
    const copy = {
      ...clone(source),
      id: `step_${crypto.randomUUID().slice(0, 8)}`,
      title: `${source.title} · ${t("copy")}`,
    };
    editNodes((d) => d.nodes.push(copy));
    canvasControl?.place(canvasID(copy.id));
    setSelected(copy.id);
    setInspector("node");
  }
  function remove(id = selected()) {
    if (!props.canWrite || flow()?.plugin || !scopedNodes().some((node) => node.id === id))
      return;
    editNodes((d) => {
      d.nodes = d.nodes
        .filter((n) => n.id !== id)
        .map((n) => ({
          ...n,
          depends_on: dependencies(n).filter((p) => p !== id),
          branches: n.branches ? Object.fromEntries(Object.entries(n.branches).filter(([key]) => key !== id)) : undefined,
          ...(n.items_from === id ? { items_from: "" } : {}),
          ...(n.condition?.node_id === id
            ? { condition: { ...n.condition, node_id: "" } }
            : {}),
        }));
    });
    clearJSONDrafts(() => true, id);
    if (selected() === id) {
      setSelected("");
      setInspector("");
    }
  }
  function setKind(kind: FlowNode["kind"]) {
    const original = node();
    if (!original) return;
    const base = {
      ...newNode(kind, original.id, dependencies(original)[0]),
      title: original.title,
      depends_on: kind === "trigger" ? [] : dependencies(original),
      references: original.references,
      branches: kind === "trigger" ? undefined : original.branches,
    };
    editNodes((d) => {
      d.nodes[d.nodes.findIndex((n) => n.id === base.id)] = base;
      for (const target of d.nodes) {
        if (kind === "condition" && dependencies(target).includes(original.id)) target.branches = { ...target.branches, [original.id]: target.branches?.[original.id] ?? "true" };
        else if (original.kind === "condition" && kind !== "condition" && target.branches) delete target.branches[original.id];
      }
    });
    clearJSONDrafts(() => true);
  }
  const parameters = () =>
    (inspectedNode()?.parameters && typeof inspectedNode()?.parameters === "object"
      ? inspectedNode()?.parameters
      : {}) as Record<string, unknown>;
  const parameter = (key: string, value: unknown) =>
    patchNode({ parameters: { ...parameters(), [key]: value } });
  const patchItem = (
    id: string,
    patch: Partial<NonNullable<FlowNode["items"]>[number]>,
    preservedDraft?: string,
  ) =>
    patchNode(
      {
        items: (node()?.items ?? []).map((item) =>
          item.id === id ? { ...item, ...patch } : item,
        ),
      },
      preservedDraft,
    );
  function jsonValue(field: string, value: unknown) {
    return (
      jsonDrafts()[`${selected()}:${field}`] ??
      JSON.stringify(value === undefined ? {} : value, null, 2)
    );
  }
  function editJSON(field: string, value: string) {
    const key = `${selected()}:${field}`;
    setJSONDrafts((v) => ({ ...v, [key]: value }));
    try {
      const parsed = parseAutomationJSON(value);
      if (
        field === "items" &&
        (!Array.isArray(parsed) ||
          !parsed.every(
            (item) =>
              item &&
              typeof item.id === "string" &&
              item.id &&
              typeof item.label === "string",
          ) ||
          new Set(parsed.map((item) => item.id)).size !== parsed.length)
      )
        throw new Error("Invalid items");
      if (
        field === "condition" &&
        (!parsed ||
          typeof parsed !== "object" || !("node_id" in parsed) || !("field" in parsed) ||
          typeof parsed.node_id !== "string" ||
          typeof parsed.field !== "string" ||
          !Object.hasOwn(parsed, "equals"))
      )
        throw new Error("Invalid condition");
      patchNode({ [field]: parsed }, field);
      if (field === "items") clearJSONDrafts((key) => key.startsWith("item:"));
      if (field === "condition") clearJSONDrafts((key) => key === "equals");
      setJSONErrors((v) => ({ ...v, [key]: false }));
    } catch {
      setJSONErrors((v) => ({ ...v, [key]: true }));
    }
  }
  const activePlans = createMemo(() => Object.entries(flow()?.trigger_states ?? {}).filter(([, p]) => p.enabled));
  async function togglePlan(id: string, enabled: boolean) {
    const current = flow()!;
    const plan = current.trigger_states?.[id];
    const path = '/workflows/' + current.id;
    if (id) await request(path + '/triggers/' + id + '/enable', {enabled, version: enabled ? current.published_version : plan?.version, revision: plan?.revision ?? 0});
    else await request(path + '/schedule-pause', {revision: plan?.revision});
    await refreshBindings(current.id);
  }
  async function refreshBindings(id: string) {
    const latest = await request<Workflow>('/workflows/' + id);
    if (flow()?.id === id) setFlow(current => current && ({...current, trigger_states: latest.trigger_states}));
  }
  function PlanList(view: { review: boolean }) {
    return <Show when={activePlans().length}><section class="automation-plan-list" aria-label={t('runtime.plans')}>
      <h3>{t('runtime.plans')}</h3>
      <Show when={view.review}><p>{t('runtime.pauseHelp')}</p></Show>
      <For each={activePlans()}>{([id, plan]) => <article>
        <strong>{plan.title || id || t('schedule')} · v{plan.version}</strong>
        <span>{[t('flow.' + plan.mode), plan.cadence?.interval_ms && plan.cadence.interval_ms / 1000 + ' ' + t('seconds'), plan.cadence?.timezone, t('flow.capacity') + ' ' + plan.capacity, plan.next_at && new Date(plan.next_at).toLocaleString(i18n.locale())].filter(Boolean).join(' · ')}</span>
        <Show when={view.review && id}>
          <span>→ <Show when={draft()?.nodes.find(n => n.id === id && n.trigger)} fallback={t('runtime.removed')}>{node =>
            [node().title, t('flow.' + node().trigger!.mode), node().trigger!.cadence?.interval_ms && node().trigger!.cadence!.interval_ms! / 1000 + ' ' + t('seconds'), node().trigger!.cadence?.timezone, t('flow.capacity') + ' ' + node().trigger!.capacity].filter(Boolean).join(' · ')
          }</Show></span>
        </Show>
        <Show when={plan.queued || plan.unresolved}><span>{t('states.queued')} {plan.queued} · {t('states.unknown')} {plan.unresolved}</span></Show>
        <Show when={view.review} fallback={<Show when={props.canWrite}><Button variant="outline" size="sm" disabled={busy() || !ready()} onClick={() => void action(() => togglePlan(id, false))}>{t('pause')}</Button></Show>}>
          <label><input type="checkbox" checked={!!keepPlans()[id]} onChange={event => setKeepPlans(prev => ({...prev, [id]:event.currentTarget.checked}))} /> {t('runtime.keep')}</label>
        </Show>
      </article>}</For>
    </section></Show>;
  }
  async function openSchedule() {
    const id = flow()?.id;
    if (!id) return;
    const [current, history] = await Promise.all([
      request<Schedule | null>(`/workflows/${id}/schedule`),
      request<ReturnType<typeof scheduleHistory>>(`/workflows/${id}/schedule-history`),
    ]);
    if (disposed || flow()?.id !== id) return;
    // Reopening a temporary dialog must not replace unsaved cadence edits.
    if (schedule().id !== id) {
      setSchedule(current ?? { ...initialSchedule, id });
      const ms = current?.cadence.interval_ms ?? 3600000;
      setIntervalUnit(ms % 3600000 === 0 ? 3600000 : ms % 60000 === 0 ? 60000 : 1000);
      setPreview([]);
    }
    setScheduleHistory(history);
    setPanel("schedule");
  }
  async function saveSchedule(enabled: boolean) {
    const f = flow();
    if (!f) return;
    if (!enabled) {
      await request('/workflows/' + f.id + '/schedule-pause', {revision:schedule().revision});
      const paused = await request<Schedule | null>(
        `/workflows/${f.id}/schedule`,
      );
      if (paused) setSchedule(paused);
      await refreshBindings(f.id);
      return;
    }
    if (dirty() || f.published_revision !== f.revision)
      throw new Error(t("dirty"));
    const value = await request<Schedule>(`/workflows/${f.id}/schedule`, {
      revision: schedule().revision,
      cadence: schedule().cadence,
      overlap: schedule().overlap,
      missed: schedule().missed,
      queue_limit: schedule().queue_limit,
      enabled,
      version: enabled
        ? f.published_version
        : (schedule().version ?? f.published_version),
    });
    setSchedule(value);
    await refreshBindings(f.id);
  }
  const issuePath = (issue: ValidationIssue) => issue.node_path?.length ? issue.node_path : issue.node_id ? [issue.node_id] : [];
  const levelLabel = (value?: string) => {
    const level = normalizeFlowerReasoningLevel(value || 'default');
    return level ? i18n.t(`flowerSurface.reasoningControl.${level}`) : value;
  };
  function issueNode(definition: Definition, issue: ValidationIssue) {
    let target: FlowNode | undefined, nodes = definition.nodes;
    for (const id of issuePath(issue)) { target = nodes.find(node => node.id === id); nodes = target?.steps ?? []; }
    return target;
  }
  function inheritIssue(issue: ValidationIssue) {
    edit(definition => {
      const node = issueNode(definition, issue);
      if (node && node.reasoning_level === issue.value) delete node.reasoning_level;
    });
    setIssues(current => current.filter(item => item !== issue));
  }
  function issueLabel(issue: ValidationIssue) {
    const path = issuePath(issue);
    let nodes = draft()?.nodes ?? [], title = t("workflow");
    for (const id of path) { const target = nodes.find(node => node.id === id); if (!target) break; title = target.title; nodes = target.steps ?? []; }
    if (issue.field === 'reasoning_level') return `${title} · ${i18n.t('flowerSurface.reasoningControl.label')}: ${levelLabel(issue.value)} · ${modelIssueCopy[i18n.locale()].unsupported}`;
    if (issue.code === 'background_model_unavailable') return `${title} · ${modelIssueCopy[i18n.locale()].select}`;
    if (issue.code === 'unreachable') return title + ' · ' + t('runtime.unreachable');
    const fields: Record<string, string> = { working_directory: "directory", max_concurrent: "concurrency", timeout_seconds: "timeout", output_schema: "outputFormat", depends_on: "dependencies", nodes: "canvas" };
    return `${title} · ${t(fields[issue.field] ?? issue.field)}`;
  }
  function locateIssue(issue: ValidationIssue) {
    closeGrant();
    locateChange(issuePath(issue));
    if (!issuePath(issue).length) setInspector("workflow");
  }
  async function publish() {
    if (!flow() || !props.canWrite || conflict()) return;
    const reviewed = draft();
    const plans = Object.fromEntries(activePlans().map(([id, plan]) => [id, {revision: plan.revision, keep: !!keepPlans()[id]}]));
    const sequence = grantSequence;
    if (starterSession()) await save();
    if (disposed || sequence !== grantSequence || !props.canWrite) return;
    if (!sameEditableDefinition(reviewed, draft())) throw new Error(t("dirty"));
    const owner = flow()!;
    const tools = allowedTools().split(",").map(value => value.trim()).filter(Boolean);
    const expiresAt = new Date(`${expires()}T23:59:59`).toISOString();
    const validation = await request<ValidationIssue[]>(
      `/workflows/${owner.id}/validate`, { definition: draft() });
    if (disposed || flow()?.id !== owner.id || sequence !== grantSequence) return;
    if (!sameEditableDefinition(reviewed, draft()) || !props.canWrite) throw new Error(t("dirty"));
    setIssues(validation);
    if (validation.length) return;
    const current = dirty() ? await save() : flow();
    if (!current || disposed || flow()?.id !== owner.id || sequence !== grantSequence) return;
    if (dirty() || !sameEditableDefinition(reviewed, draft()) || !props.canWrite) throw new Error(t("dirty"));
    try {
      await request<{ version: number }>(`/workflows/${current.id}/publish`, { revision: current.revision, plans, tools, expires_at: expiresAt, export_directory: exportDirectory() || undefined });
    } catch (error) {
      if (error instanceof LocalApiError && error.code === "AUTOMATION_CONFLICT") setConflict(true);
      throw error;
    }
    const latest = await request<Workflow>(`/workflows/${current.id}`);
    if (disposed || flow()?.id !== owner.id) return;
    const editedDuringPublish = !sameEditableDefinition(reviewed, draft());
    batch(() => {
      setFlow(latest);
      setBaseRevision(latest.revision);
      setDraftBase(clone(latest.definition));
      if (!editedDuringPublish) {
        setDraft(clone(latest.definition));
        removeUIStorageItem(cacheKey(latest.id));
      }
    });
    if (sequence === grantSequence) { setPublicationReady(true); setAuthorizationExpired(false); }
    await refreshList();
  }
  const pendingKey = (id: string) => props.storageKey + ':automation-pending-run:' + id;
  const draftKey = (id: string, version: number) => props.storageKey + ':automation-input:' + id + ':' + version;
  const [unconfirmed, setUnconfirmed] = createSignal<RunIntent | null>(null);
  createEffect(on(() => flow()?.id, id => setUnconfirmed(id ? readUIStorageJSON<RunIntent | null>(pendingKey(id), null) : null)));
  const pendingSummary = createMemo(() => {
    const intent = unconfirmed();
    if (!intent) return undefined;
    return [t('runtime.unknown'), 'v' + intent.version, intent.entry, JSON.stringify(intent.input)?.slice(0, 140)].filter(Boolean).join(' · ');
  });
  async function runNow(provided?: { entry: string; input: unknown }) {
    const current = flow();
    if (!current || !props.canWrite || !ready()) return;
    const key = pendingKey(current.id);
    const retained = unconfirmed() ?? readUIStorageJSON<RunIntent | null>(key, null);
    const clear = () => {
      removeUIStorageItem(key);
      if (flow()?.id === current.id) setUnconfirmed(null);
    };
    let value: Run;
    if (retained) {
      // A lookup miss alone cannot rule out a late request. Close its identity
      // at the same admission boundary and never submit any edited fields.
      const path = '/workflows/' + current.id + '/requests/' + retained.request_id;
      try { value = await request<Run>(path); }
      catch (error) {
        if (!(error instanceof LocalApiError && error.code === 'AUTOMATION_NOT_FOUND')) throw error;
        const result = await request<{run?: Run; closed: boolean}>(path + '/resolve', {});
        if (result.closed) { clear(); return; }
        if (!result.run) throw new Error(t('runtime.unknown'));
        value = result.run;
      }
      clear();
    } else {
      if (!runnable()) return;
      if (!provided && (current.definition.input_schema || current.definition.nodes.some(n => n.trigger?.input !== undefined) || current.definition.nodes.filter(n => n.kind === 'trigger').length > 1)) { closeGrant(); setRunInputOpen(true); return; }
      const intent: RunIntent = { ...provided, request_id: crypto.randomUUID(), version: current.published_version, purpose: 'test', scheduled_at: new Date().toISOString() };
      writeUIStorageJSON(key, intent);
      try { value = await request<Run>('/workflows/' + current.id + '/run', intent); }
      catch (error) {
        if (error instanceof LocalApiError && ['AUTOMATION_INVALID', 'AUTOMATION_UNAUTHORIZED', 'AUTOMATION_CONFLICT', 'AUTOMATION_NOT_FOUND'].includes(error.code)) {
          clear();
          if (error.code === 'AUTOMATION_UNAUTHORIZED') { setAuthorizationExpired(true); openGrant(); setRunInputOpen(false); return; }
        } else if (flow()?.id === current.id) setUnconfirmed(intent);
        throw error;
      }
      clear();
      if (provided) removeUIStorageItem(draftKey(current.id, intent.version) + ':' + provided.entry);
    }
    if (disposed || flow()?.id !== current.id) return;
    setRunInputOpen(false);
    closeGrant();
    cancelDesignerRequest();
    setFlowerOpen(false);
    runSelectionSequence++;
    setOpeningRun("");
    setRunPage("execution");
    setRun(value);
    setTab("runs");
    await refreshRuns();
  }
  const flowerDisabled = () => props.visible === false || busy() || !!designerRequest() || !ready() || !canEdit() || !props.renderFlower;
  createEffect(() => { if (props.visible === false || !ready() || !canEdit()) cancelDesignerRequest(); });
  function prepareAsk(subject?: CanvasSubject, selection = "") {
    const owner = editorID();
    const current = flow();
    const definition = draft();
    const nodes = scopedNodes();
    const label = subject?.kind === "node" ? nodes.find(node => node.id === subject.id)?.title
      : subject?.kind === "edge" ? `${nodes.find(node => node.id === subject.source)?.title ?? subject.source} → ${nodes.find(node => node.id === subject.target)?.title ?? subject.target}` : definition?.title;
    const context = flowerPageContextSnapshot({ environmentID: "", environmentName: "", capturedAtMs: Date.now(),
      pageID: current?.id ?? owner, pageName: label || t("canvas"),
      state: { surface: "automation_workflow_designer", workflow_id: starterSession() ? undefined : current?.id, revision: baseRevision(),
        tab: tab(), run_id: tab() === "runs" ? run()?.id : undefined,
        scope: [...scope()], subject: subject ?? { kind: "workflow", id: current?.id }, selection,
        title: definition?.title, goal: definition?.goal,
        nodes: subject?.kind === "node" ? nodes.filter(node => node.id === subject.id)
          : subject?.kind === "edge" ? nodes.filter(node => node.id === subject.source || node.id === subject.target) : nodes.map(({ id, title, kind, depends_on }) => ({ id, title, kind, depends_on })),
      } });
    return async () => {
      if (disposed || editorID() !== owner || flowerDisabled()) return;
      if (await design() && !disposed && editorID() === owner && flowerOpen() && !flowerDisabled()) {
        setFlowerRequest({ nonce: ++flowerRequestNonce, context });
      }
    };
  }
  const askScope = createFlowerAskScope(() => flow() ? {
    disabled: flowerDisabled(), prepare: request => prepareAsk(undefined, request.selection),
  } : {
    disabled: flowerDisabled() || libraryLoading() || !!libraryError(),
    prepare: () => () => {
      if (!disposed && !flow() && !flowerDisabled() && !libraryLoading() && !libraryError()) void action(async () => {
        await create();
        if (!disposed && props.visible !== false && starterSession()) setFlowerRequest({ nonce: ++flowerRequestNonce });
      });
    },
  }, props.registerAsk);
  async function design() {
    const current = flow();
    if (!current || disposed || designerRequest() || !ready() || !canEdit() || !props.renderFlower) return false;
    setError("");
    if (initialComposer()) setTab("canvas");
    if (!starterSession() && !thread() && editorID() === current.id) {
      const controller = new AbortController();
      setDesignerRequest(controller);
      try {
        const result = await request<{ thread_id: string }>(`/workflows/${current.id}/designer`, {}, controller.signal);
        if (controller.signal.aborted || disposed || flow()?.id !== current.id || !ready() || !canEdit()) return false;
        setThread(result.thread_id);
      } catch (error) {
        if (!controller.signal.aborted) fail(error);
        return false;
      } finally {
        if (designerRequest() === controller) setDesignerRequest(undefined);
      }
    }
    batch(() => { setFlowerOpen(true); setFlowerMounted(true); });
    return true;
  }
  const prepareTurnRoute = createMemo(() => { const owner = editorID(); return (_requestID: string, modelID?: string) => prepareDesignerTurn(owner, modelID); });
  const designerAccepted = createMemo(() => {
    const owner = editorID();
    return (receipt: { thread_id: string }) => {
      if (disposed || !flow() || editorID() !== owner) return;
      setThread(receipt.thread_id);
      removeUIStorageItem(composerKey(flow()!.id));
      void syncCurrent().catch(fail);
    };
  });
  async function prepareDesignerTurn(owner: string, modelID?: string) {
    if (editorID() !== owner || disposed || !ready() || !canEdit()) throw new Error(t("loadError"));
    setBusy(true);
    try {
      const starter = starterSession();
      if (starter && !starter.definition && !starter.explicitModel && modelID) {
        const model = options().models.some(item => item.id === modelID) ? modelID : '';
        setDraft(current => current && { ...current, model });
      }
      let current = starterSession() || dirty() || pendingEdit() ? await save() : flow();
      if (dirty()) current = await save();
      if (!current || disposed || !ready() || !canEdit() || flow()?.id !== current.id) throw new Error(t("loadError"));
      return `${base}/workflows/${current.id}/designer-turns`;
    } finally { if (!disposed) setBusy(false); }
  }
  async function downloadArtifact(runID: string, artifactID: string) {
    const response = await fetchSessionHTTP(
      `${base}/runs/${encodeURIComponent(runID)}/artifacts/${encodeURIComponent(artifactID)}`,
      { headers: props.projectID ? { 'X-Redeven-Project-ID': props.projectID } : undefined },
    );
    if (!response.ok) await readApiJSONResponse(response);
    const blob = await response.blob();
    if (disposed) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "report.html";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  const status = (state: string) => t(`states.${state}`);
  const nodeKind = (kind: string) => t(`kinds.${kind}`);
  const stateFor = (id: string) => {
    const current = run();
    if (!current) return "";
    const origin = id;
    const ids = id.includes("/") ? (current.execution ?? []).filter(node => node.origin === origin).map(node => node.id) : [id];
    const values = ids.flatMap(node => latestAttempts(current, node));
    return (
      values.find(
        (a) =>
          a.state === "unknown" ||
          a.state === "failed" ||
          a.state === "submitted",
      )?.state ??
      values[0]?.state ??
      "pending"
    );
  };
  // A Project can target a role workflow while this workspace is already open in a tab.
  const [requestedWorkflow, setRequestedWorkflow] = createSignal(props.initialWorkflowID);
  createEffect(on(() => props.initialWorkflowID, id => {
    if (id) {
      // Validate the new target against a fresh list before opening its editor.
      setLibraryLoading(true);
      setLibraryRefresh(value => value + 1);
    }
    setRequestedWorkflow(id);
  }, {defer:true}));
  createEffect(() => {
    const id = requestedWorkflow();
    if (!id || !ready() || libraryLoading() || libraryError() || busy()) return;
    setRequestedWorkflow(undefined);
    const target = flows().find(item => item.id === id);
    if (!target) fail(new Error(t('loadError')));
    else if (flow()?.id !== id) void action(() => open(target));
  });
  createEffect(on([ready, libraryRefresh], ([connected]) => {
    if (!connected) return;
    const controller = new AbortController(), signal = controller.signal;
    setLibraryLoading(true);
    setLibraryError("");
    void Promise.all([
      request<ReturnType<typeof options>>("/options", undefined, signal),
      request<Workflow[]>("/workflows", undefined, signal),
    ]).then(([configuration, items]) => {
      if (signal.aborted) return;
      setOptions(configuration);
      setFlows(items);
      setLibraryLoaded(true);
    }).catch((error: unknown) => {
      if (!signal.aborted) setLibraryError(error instanceof Error ? error.message : t("loadError"));
    }).finally(() => {
      if (!signal.aborted) setLibraryLoading(false);
    });
    const report = (error: unknown) => { if (!signal.aborted) fail(error); };
    const timer = setInterval(() => {
      if (document.hidden || props.visible === false || (tab() === "runs" && run()?.actions?.terminal)) return;
      if (!flow()) { void refreshList(signal).catch(error => { if (!signal.aborted) setLibraryError(error instanceof Error ? error.message : t("loadError")); }); }
      else {
        void refreshRuns(flow()?.id, signal, true).catch(report);
        if (flowerOpen() || panel() === 'savedChanges') void syncCurrent(signal).catch(report);
      }
    }, 2500);
    onCleanup(() => { controller.abort(); clearInterval(timer); });
  }));
  onCleanup(() => {
    disposed = true;
    cancelDesignerRequest();
    refreshSequence++;
  });
  const Field = (p: { label: string; class?: string; children: JSX.Element }) => (
    <label class={`automation-field ${p.class ?? ""}`}>
      <span>{p.label}</span>
      {p.children}
    </label>
  );
  return (
    <div ref={askScope} class="automation-workspace" data-automation-workspace>
      <div class="automation-home" hidden={!!flow()} inert={!!flow()}>
          <header class="redeven-resource-header automation-home-header">
            <h1>{t("title")}</h1>
            <Tabs
              ariaLabel={t("title")}
              items={libraryTabs()}
              activeId={libraryTab()}
              onChange={id => setLibraryTab(id as ReturnType<typeof libraryTab>)}
              activationTiming="immediate"
              size="sm"
              features={{ indicator: { mode: "pill" }, scrollButtons: "never" }}
              slotClassNames={{ scrollContainer: "automation-home-tablist", tab: "automation-home-tab", indicator: "automation-home-indicator" }}
            />
          </header>
          <TabPanel class="automation-library" id={`${workflowsTabId}-panel`} labelledBy={workflowsTabId}
            keepMounted active={libraryTab() === "workflows"} hidden={libraryTab() !== "workflows"} inert={libraryTab() !== "workflows"}>
            <section class="automation-starters" aria-label={t("startFrom")}>
              <For each={["blank", "guided"] as const}>
                {(kind) => (
                  <Button
                    variant="ghost"
                    class="automation-starter"
                    disabled={!props.canWrite || (kind !== 'blank' && !props.renderFlower) || !ready() || libraryLoading() || !!libraryError() || busy()}
                    onClick={() => chooseCreation(kind)}
                  >
                    <AutomationStarterIcon kind={kind} />
                    <span class="automation-starter-copy">
                      <strong>{kind === 'blank' ? t('blank') : creationCopy().guided}</strong>
                      <small>
                        {kind === 'blank' ? t('blankHint') : creationCopy().guidedHint}
                      </small>
                    </span>
                    <ArrowRight size={16} />
                  </Button>
                )}
              </For>
            </section>
            <Show when={resumable().length}><div class="automation-retained-starters"><Dropdown
              disabled={!props.canWrite || !ready() || libraryLoading() || !!libraryError() || busy()}
              trigger={<><History size={14}/>{t('restore')}<ChevronDown size={14}/></>} triggerClass="automation-restore-trigger"
              items={resumable().map(item => ({ id: item.session.request_id, label: (item.definition.title === t('workflow') && item.definition.goal) || item.definition.title }))}
              onSelect={id => {
                const item = resumable().find(entry => entry.session.request_id === id);
                if (item) void action(() => open({ id: `starter:${id}`, revision: 0, published_version: 0, definition: item.definition, created_at: '', updated_at: '' }, item.session));
              }} /></div></Show>
            <div class="automation-library-controls">
              <nav aria-label={t("filter")}>
                <For each={["all", "active", "published", "draft"]}>
                  {(value) => (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-pressed={filter() === value}
                      onClick={() => setFilter(value)}
                    >
                      {value === "active" ? authorizationCopy().active : t(value)}
                      <Show when={value === "all"}>
                        <span class="automation-count">{flows().length}</span>
                      </Show>
                    </Button>
                  )}
                </For>
              </nav>
              <label class="automation-search" data-floe-input-surface>
                <Search size={15} />
                <input
                  type="search"
                  aria-label={t("search")}
                  placeholder={t("search")}
                  value={search()}
                  onInput={(e) => setSearch(e.currentTarget.value)}
                />
              </label>
            </div>
            <Show when={libraryError()}>
              <div class="automation-library-feedback" role="alert">
                <span>{libraryError()}</span>
                <Button variant="outline" size="sm" disabled={!ready() || libraryLoading()} onClick={() => setLibraryRefresh(value => value + 1)}>{i18n.t("common.actions.retry")}</Button>
              </div>
            </Show>
            <Show when={libraryLoaded()} fallback={
              <Show when={!libraryError()}>
                <div class="automation-library-loading" role="status" aria-label={i18n.t("common.status.loading")}>
                  <For each={[0, 1, 2]}>{() => <div aria-hidden="true"><span /><span /></div>}</For>
                </div>
              </Show>
            }>
            <Show
              when={filtered().length}
              fallback={
                <div class="automation-empty">
                  <Layers size={28} />
                  <h2>{t(flows().length ? "noMatches" : "empty")}</h2>
                  <p>{t(flows().length ? "searchHint" : "blankHint")}</p>
                </div>
              }
            >
              <div class="automation-grid">
                <For each={filtered()}>
                  {(item) => (
                    <article class="automation-library-card" onContextMenu={event => {
                      event.preventDefault(); event.stopPropagation();
                      event.currentTarget.querySelector<HTMLElement>(".automation-card-menu")?.click();
                    }} onKeyDown={event => { if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") {
                      event.preventDefault(); event.stopPropagation();
                      event.currentTarget.querySelector<HTMLElement>(".automation-card-menu")?.click();
                    } }}>
                    <Button
                      variant="ghost"
                      class="automation-flow-card"
                      disabled={!ready() || busy()}
                      onClick={() => void action(() => open(item))}
                    >
                      <FlowThumbnail nodes={item.definition.nodes} />
                      <div class="automation-card-copy">
                        <strong>{item.definition.title}</strong>
                        <p>{item.definition.goal}</p>
                      </div>
                      <footer>
                        <span>
                          {item.definition.nodes.length} {t("node")}
                        </span>
                        <span
                          class="automation-status"
                          data-state={
                            item.published_revision === item.revision
                              ? "completed"
                              : "draft"
                          }
                        >
                          {item.published_revision === item.revision
                            ? t("published")
                            : item.published_version ? authorizationCopy().changed : t("draft")}
                        </span>
                        <Show when={item.activity && (item.active_runs ?? 0) > 0}><span class="automation-status" title={authorizationCopy().active} data-state={item.activity!.status}>{status(item.activity!.status)}</span></Show>
                        <Show when={!(item.active_runs ?? 0) && Object.values(item.trigger_states ?? {}).some(trigger => trigger.enabled)}><span class="automation-status" data-state="completed">{t("flow.enabled")}</span></Show>
                      </footer>
                    </Button>
                    <div class="automation-card-actions"><Dropdown trigger={<Ellipsis size={17} />} triggerAriaLabel={`${authorizationCopy().actions}: ${item.definition.title}`} triggerClass="automation-card-menu" align="end"
                      disabled={!ready() || busy()} items={[
                        { id: "edit", label: authorizationCopy().edit, icon: () => <SlidersHorizontal size={15} /> },
                        { id: "run", label: item.published_version && item.published_revision === item.revision ? t("run") : versionCopy().publish, icon: () => item.published_version && item.published_revision === item.revision ? <Play size={15} /> : <Check size={15} />, disabled: !props.canWrite },
                        { id: "versions", label: versionCopy().history, icon: () => <History size={15} /> },
                        { id: "flower", label: t("askFlower"), icon: () => <RediIcon size={15} />, disabled: !props.canWrite || !!item.plugin || !props.renderFlower },
                        { id: "settings", label: t("settings"), icon: () => <SlidersHorizontal size={15} /> },
                        { id: "runs", label: t("runs"), disabled: !item.activity },
                        { id: "delete", label: t("delete"), tone: "danger", disabled: !(props.canStop ?? props.canWrite) },
                      ]} onSelect={id => {
                        if (id === "delete") { setArchiveTarget(clone(item)); return; }
                        void action(async () => { await open(item); if (flow()?.id !== item.id) return; if (id === "versions") setVersionsOpen(true); else if (id === "runs") showHistory(); else if (id === "run") { if (conflict()) await reviewChanges(); else if (runnable()) await runNow(); else openGrant(); } else if (id === "flower") void design(); else if (id === "settings") setInspector("workflow"); });
                      }} /></div>
                    </article>
                  )}
                </For>
              </div>
            </Show>
            </Show>
          </TabPanel>
          <AutomationRuns projectID={props.projectID} panelId={`${runsTabId}-panel`} tabId={runsTabId} active={props.visible !== false && !flow() && libraryTab() === "runs"}
            ready={ready()} locale={i18n.locale()} t={t} onOpen={openGlobalRun} />
      </div>
      <Show when={flow()}>
        <Show when={tab() === "runs" && run()} fallback={<>
        <header class="automation-toolbar" classList={{ "automation-toolbar-empty": emptyDraft() }}>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("close")}
            disabled={busy()}
            onClick={() => void action(closeEditor)}
          >
            <ChevronLeft size={18} />
          </Button>
          <input
            class="automation-title"
            aria-label={t("workflow")}
            readOnly={tab() === "runs"}
            value={tab() === "runs" && run() ? run()!.definition.title : draft()?.title ?? ""}
            onInput={(e) =>
              edit((d) => {
                d.title = e.currentTarget.value;
              })
            }
            disabled={!props.canWrite || !!flow()?.plugin}
          />
          <Show when={tab() !== "runs" && (!emptyDraft() || history().length || future().length)}>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("undo")}
            disabled={!props.canWrite || !history().length}
            onClick={undo}
          >
            <Undo2 size={15} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("redo")}
            disabled={!props.canWrite || !future().length}
            onClick={redo}
          >
            <Redo2 size={15} />
          </Button>
          </Show>
          <Show when={tab() === "canvas"}>
            <Button variant="ghost" size="sm" class="automation-version-status" data-conflict={conflict()} aria-label={versionCopy().history} title={versionLabel()} disabled={busy() || !ready() || !!starterSession()}
              onClick={() => setVersionsOpen(true)}><History size={14}/><span role="status">{versionLabel()}</span></Button>
          </Show>
          <Show when={tab() !== "runs"}><div class="automation-toolbar-actions">
            <Button
              variant="ghost"
              size="sm"
              aria-label={t("settings")}
              title={t("settings")}
              onClick={() =>
                setInspector(inspector() === "workflow" ? "" : "workflow")
              }
            >
              <SlidersHorizontal size={16} />
            </Button>
            <Show when={props.canWrite && !conflict() && (dirty() || starterSession() || pendingEdit()) && (!emptyDraft() || dirty())}><Button
              variant="ghost"
              size="sm"
              disabled={busy() || !ready()}
              onClick={() =>
                void action(async () => {
                  await save();
                })
              }
            >
              {i18n.t("common.actions.save")}
            </Button></Show>
            <Show when={unconfirmed() && props.canWrite}><Button size="sm" variant="outline" disabled={busy() || !ready()} title={pendingSummary()} onClick={() => void action(runNow)}>{t('runtime.check')}</Button></Show>
            <Show when={!emptyDraft() && draft()?.format !== 2}><Button
              variant="ghost" size="sm" disabled={busy() || !props.canWrite || !ready() || !!flow()?.plugin}
              onClick={() => void action(openSchedule)}><Clock size={15} />{t("schedule")}</Button></Show>
            <Show when={props.canWrite && !unconfirmed() && (conflict() || !emptyDraft())} fallback={<Show when={!props.canWrite}><span class="automation-action-note">{actionCopy().readOnly}</span></Show>}>
              <Show when={runnable()}><Dropdown
                trigger={<Ellipsis size={16} />} triggerAriaLabel={authorizationCopy().actions}
                triggerClass="automation-toolbar-more" align="end" disabled={busy() || !ready()}
                items={[{ id: "publish", label: versionCopy().publish, icon: () => <Check size={15} /> }]}
                onSelect={() => openGrant()} /></Show>
              <Button variant="default" size="sm" class="automation-primary automation-next-action"
                aria-label={conflict() ? versionCopy().review : runnable() ? t("run") : versionCopy().publish}
                aria-busy={busy()} disabled={busy() || !ready()}
                title={!ready() ? actionCopy().reconnecting : conflict() ? actionCopy().reviewHelp : runnable() ? `${t("run")} · v${flow()?.published_version}` : authorizationCopy().publishHelp}
                onClick={() => conflict() ? void action(reviewChanges) : runnable() ? void action(runNow) : openGrant()}>
                <Show when={!busy()} fallback={<LoaderCircle size={15} class="automation-action-spinner" />}>
                  <Show when={conflict()} fallback={<Show when={runnable()} fallback={<Check size={15} />}><Play size={15} /></Show>}><GitCompareArrows size={15} /></Show>
                </Show>
                {!ready() ? actionCopy().reconnecting : conflict() ? versionCopy().review : runnable() ? t("run") : versionCopy().publish}
                <Show when={runnable()}><span class="automation-run-version" aria-hidden="true">v{flow()?.published_version}</span></Show>
              </Button>
            </Show>
          </div></Show>
        </header>
        <Show when={!emptyDraft() || unpublishedEdit()}>
        <nav class="automation-tabs" aria-label={t("workflow")}>
          <For each={["canvas", "runs"] as const}>
            {value => <Button variant="ghost" size="sm" aria-current={tab() === value ? "page" : undefined}
              onClick={() => { showHistory(); setTab(value); }}>
              {value === "canvas" ? <Layers size={14} /> : <History size={14} />}{t(value)}
            </Button>}
          </For>
          <Show when={unpublishedEdit() && !flowerOpen() && tab()==="canvas"}>
            <Button variant="ghost" size="sm" class="automation-changes-toggle" onClick={() => setPanel("savedChanges")}>{editCopy().view}<ArrowRight size={14}/></Button>
          </Show>
        </nav>
        </Show>
        </>}>{current => <AutomationRunHeader run={current()} locale={i18n.locale()} t={t} page={runPage()} onPage={setRunPage}
          canOpenWorkflow={!flow()?.archived} onBack={backFromRun} onWorkflow={() => { setGlobalRun(false); showHistory(); setTab("canvas"); }}
          ready={ready()} busy={busy()} canWrite={props.canWrite} canStop={props.canStop} refreshing={historyLoading()}
          onRefresh={() => { setUsageRefresh(v => v+1); void updateRun("refresh").catch(fail); }} onStop={() => void action(() => updateRun("cancel"))}
          onRetry={() => setRecoveryOpen(true)} />}</Show>
        <div
          ref={setBoundary}
          class="automation-body"
          data-floe-dialog-surface-host="true"
          data-floe-surface-portal-layer="true"
          classList={{ "automation-panel-open": panel() !== "" }}
        >
          <main class="automation-main">
            <div
              class="automation-canvas-layout"
              hidden={tab() !== "canvas"}
              inert={tab() !== "canvas"}
            >
              <Show when={editorID()} keyed>{(_key) => <AutomationCanvas
                active={props.visible !== false && tab() === "canvas"} legacy={draft()?.format !== 2} nested={scope().length > 0}
                nodes={canvasGraph().nodes} expanded={expandedBlocks()} selected={selectedCanvasID()}
                attachments={draft()?.attachments} onAttach={props.selectFile ? attachFile : undefined} onRemoveAttachment={removeAttachment}
                onAttachmentLink={(id,target,linked) => {selectCanvasNode(target); const current=node(); if(current?.kind === 'task') patchNode({attachment_ids: linked ? [...new Set([...(current.attachment_ids ?? []),id])] : current.attachment_ids?.filter(key => key !== id)});}}
                storageKey={`${props.storageKey}:automation-view:${flow()!.id}:`}
                canEdit={canEdit()} t={t} status={stateFor}
                triggerEnabled={id => !!flow()?.trigger_states?.[id]?.enabled && flow()?.trigger_states?.[id]?.version === flow()?.published_version}
                onSelect={id => { selectCanvasNode(id); if (!id && inspector() === "node") setInspector(""); }}
                onEdit={id => { closeGrant(); selectCanvasNode(id); setInspector("node"); }}
                onAdd={(kind, after, point) => { if (after) selectCanvasNode(after); else if (point) selectCanvasNode(""); add(kind, after ? selected() : undefined, point); }}
                onAddInBlock={(id, kind = "task", point) => { batch(() => { setScope(canvasGraph().paths.get(id) ?? []); setSelected(""); }); add(kind, undefined, point); }}
                onDuplicate={id => { selectCanvasNode(id); duplicate(selected()); }}
                onRemove={id => { selectCanvasNode(id); remove(); }}
                onConnect={(sourceID, targetID) => {
                  const sourcePath = canvasGraph().paths.get(sourceID), targetPath = canvasGraph().paths.get(targetID);
                  if (!sourcePath || !targetPath || sourcePath.slice(0, -1).join("/") !== targetPath.slice(0, -1).join("/")) return;
                  selectCanvasNode(targetID);
                  const source = sourcePath.at(-1)!;
                  editNodes(d => { const node = d.nodes.find(n => n.id === selected());
                    if (node && !dependencies(node).includes(source) && !descendants(d.nodes, node.id).has(source)) {
                      node.depends_on = [...dependencies(node), source];
                      if (d.nodes.find(n => n.id === source)?.kind === "condition") node.branches = { ...node.branches, [source]: "true" };
                    }
                  });
                }}
                onDisconnect={(sourceID, targetID) => { selectCanvasNode(targetID); const source = canvasGraph().paths.get(sourceID)?.at(-1); if (!source) return;
                  editNodes(d => { const node = d.nodes.find(n => n.id === selected()); if (node) { node.depends_on = dependencies(node).filter(id => id !== source); delete node.branches?.[source]; } });
                }}
                onOpenBlock={toggleBlock}
                onReference={(id, reference) => { selectCanvasNode(id); editNodes(d => { const node = d.nodes.find(n => n.id === selected()); if (node && (node.references?.length ?? 0) < 32) node.references = [...(node.references ?? []), reference]; }); }}
                onUndo={undo} onRedo={redo}
                onLayoutChange={positions => { setHistory(h => [...h.slice(-49), { ...snapshot(), positions: clone(positions) }]); setFuture([]); }}
                onControl={control => { canvasControl = control; }} onFlower={() => { if (!flowerDisabled()) void design(); }}
                prepareAsk={subject => {
                  if (subject?.kind === "node") { selectCanvasNode(subject.id); return prepareAsk({ kind: "node", id: selected() }); }
                  if (subject?.kind === "edge") { selectCanvasNode(subject.target); return prepareAsk({ kind: "edge", source: canvasGraph().paths.get(subject.source)?.at(-1) ?? subject.source, target: selected() }); }
                  return prepareAsk();
                }} flowerDisabled={flowerDisabled()} flowerOpening={!!designerRequest()}
              />}</Show>
            </div>
            <section class="automation-run-results" hidden={tab() !== "runs"} inert={tab() !== "runs"}>
              <div class="automation-history-scroll" ref={historyList} hidden={!!run()} inert={!!run()}>
                <AutomationRunHistory runs={runs} locale={i18n.locale()} t={t} loaded={historyLoaded()} loading={historyLoading()} error={historyError()}
                  opening={openingRun()} ready={ready()} page={historyCursors().length - 1} hasNext={!!nextRunCursor()} canRun={props.canWrite && !busy() && ready() && !emptyDraft()}
                  onOpen={id => void selectRun(id)} onRefresh={() => void refreshRuns().catch(fail)} onPage={direction => void changeHistoryPage(direction).catch(fail)} onRun={() => conflict() ? void action(reviewChanges) : runnable() ? void action(runNow) : openGrant()} actionLabel={conflict() ? versionCopy().review : runnable() ? t("run") : versionCopy().publish} />
              </div>
              <Show when={run()}>{current => <>
                <Show when={current().id} keyed>{runID => {
                  const [drafting, setDrafting] = createSignal(false);
                  const keepContext = createMemo<boolean>(seen => seen || runPage() === "context", false);
                  const keepFiles = createMemo<boolean>(seen => seen || runPage() === "files", false);
                  return <>
                  <AutomationRunRecovery open={recoveryOpen()} run={current()} t={t} ready={ready()} canWrite={props.canWrite}
                    onClose={() => setRecoveryOpen(false)} onRetry={intent => updateRun("retry", intent)} onRefresh={() => updateRun("refresh")}
                    onWorkflow={flow()?.archived ? undefined : () => { setGlobalRun(false); showHistory(); setTab("canvas"); }} />
                  <div class="automation-run-execution" hidden={runPage() !== "execution"} inert={runPage() !== "execution"}>
                    <AutomationRunCanvas locate={locate()} projectID={props.projectID} run={current()} active={props.visible !== false && tab() === "runs" && runPage() === "execution"} storageKey={props.storageKey} t={t} busy={busy()} canWrite={props.canWrite} renderFlower={props.renderRunFlower}
                      ready={ready()} onPreview={(path, location) => setFilePreview({ runID: current().id, path, location, projectID: props.projectID })} onOpenDirectory={path => { setRunFilesPath(path); setRunPage("files"); }} onFiles={() => { setRunFilesPath(""); setRunPage("files"); }} onRecover={() => setRecoveryOpen(true)} onRefresh={() => void updateRun("refresh").catch(fail)} onResume={attemptID => void action(() => updateRun(current().definition.format === 2 ? "resume" : "approve", { attempt_id: attemptID }))} />
                  </div>
                  <AutomationRunUsage projectID={props.projectID} run={current()} active={usageActive()} ready={ready()} locale={i18n.locale()} t={t} refresh={usageRefresh()}
                    runs={globalRun() ? [] : runs} drafting={drafting()} onDraft={() => setRunPage("context")} opening={!!openingRun() || busy()} onRun={id => void selectRun(id,true)} onDenied={() => setRuns([])}
                    onLocate={(node,attempt) => { setLocate({node,attempt,run:runID}); setRunPage("execution"); }}/>
                  <Show when={keepContext()}>
                    <section hidden={runPage() !== "context"} inert={runPage() !== "context"} class="automation-run-context" aria-label={t("context")}>
                      <header><h2>{t("context")}</h2><span>{t("basis")} {current().context_revision}</span></header>
                      <Show when={current().contributions.length} fallback={<div class="automation-context-empty"><RediIcon size={26} /><h3>{t("history.emptyContext")}</h3><p>{t("history.contextHint")}</p></div>}>
                        <div class="automation-context-list"><For each={current().contributions}>{c => <article classList={{ "automation-invalidated": c.invalidated }}>
                          <header><strong>{(current().execution ?? current().definition.nodes).find(n => n.id === c.node_id)?.title ?? c.node_id ?? t("requirement")}</strong><span>r{c.revision} ← r{c.basis}</span><Show when={c.invalidated}><span>{t("invalidated")}</span></Show></header>
                          <Show when={c.origin?.length}><small>{c.origin?.map(part => [part.path || part.node_id, part.item_id, part.iteration && t('runView.iteration') + ' ' + part.iteration].filter(Boolean).join(' · ')).join(' / ')}</small></Show>
                          <p>{c.text}</p>
                          <Show when={c.body_bytes}><AutomationEvidence contribution path={`/runs/${runID}/evidence/${encodeURIComponent(c.id)}`} label={t('result')} error={t('loadError')}/></Show>
                          <Show when={c.data !== undefined}><details class="automation-result-detail"><summary>{t("result")}</summary><pre tabIndex={0}>{JSON.stringify(c.data, null, 2)}</pre></details></Show>
                        </article>}</For></div>
                      </Show>
                      <Show when={current().actions?.contribute && props.canWrite}>
                        <AutomationRequirement onDirty={setDrafting} run={current()} t={t} busy={busy() || !ready()} submit={async payload => {
                          setBusy(true); setError("");
                          try { await updateRun("contribute", payload); }
                          catch (error) { fail(error); throw error; }
                          finally { setBusy(false); }
                        }}/>
                      </Show>
                    </section>
                  </Show>
                  <Show when={keepFiles()}>
                    <div class="automation-run-file-view" hidden={runPage() !== "files"} inert={runPage() !== "files"}>
                      <Show when={current().definition.format === 2} fallback={<AutomationArtifacts run={current()} locale={i18n.locale()} busy={busy()} t={t} onDownload={(id, artifactID) => void action(() => downloadArtifact(id, artifactID))} />}>
                        <AutomationRunFiles active={runPage() === "files" && tab() === "runs" && props.visible !== false} projectID={props.projectID} ready={ready()} onPreview={path => setFilePreview({ runID: current().id, path, projectID: props.projectID })} run={current()} t={t} initialPath={runFilesPath()} />
                      </Show>
                    </div>
                  </Show>
                </>; }}</Show>
              </>}</Show>
            </section>
          </main>
          <FloatingWindow
              open={inspectorOpen()}
              onOpenChange={(open) => {
                if (!open) setInspector("");
              }}
              boundary={boundary()}
              title={t("editStep")}
              titleContent={
                  <Dropdown
                    triggerAriaLabel={t("kind")}
                    disabled={!canEdit()}
                    triggerClass="automation-node-type-trigger"
                    trigger={
                      <>
                        <NodeIcon kind={inspectedNode()?.kind ?? "agent"} size={16} />
                        <span>{nodeKind(inspectedNode()?.kind ?? "agent")}</span>
                        <ChevronDown size={12} />
                      </>
                    }
                    items={() =>
                      (draft()?.format === 2 ? nodeKinds.filter(kind => !scope().length || kind !== "trigger") : legacyNodeKinds).map((kind) => ({
                        id: kind,
                        label: nodeKind(kind),
                        icon: () => <NodeIcon kind={kind} />,
                        disabled: kind === inspectedNode()?.kind,
                      }))
                    }
                    onSelect={(kind) => setKind(kind as FlowNode["kind"])}
                  />
              }
              maximizable={false}
              defaultPosition={{
                x: Math.max(16, (boundary()?.clientWidth || 1200) - 472),
                y: 16,
              }}
              defaultSize={{ width: 440, height: 620 }}
              minSize={{ width: 280, height: 280 }}
              compactBelow={560}
              viewportInsets={{ top: 12, right: 12, left: 12, bottom: 84 }}
              labels={{
                close: t("close"),
                maximize: t("expand"),
                restore: t("restore"),
              }}
              class="automation-inspector-window"
              footer={<div class="automation-inspector-actions"><Button variant="ghost" size="sm" disabled={flowerDisabled()} onClick={() => void prepareAsk({ kind: "node", id: selected() })()}><RediIcon size={16} />{t("askFlower")}</Button><Button variant="ghost-destructive" size="icon" aria-label={t("remove")} title={t("remove")} disabled={!canEdit()} onClick={() => remove()}><Trash2 size={15} /></Button></div>}
              zIndex={20}
            >
              <aside class="automation-editor">
                <fieldset
                  class="automation-editor-fields"
                  disabled={!props.canWrite}
                >
                  <Show when={inspectedNode()}>
                    <fieldset
                      class="automation-editor-fields"
                      disabled={!!flow()?.plugin}
                    >
                      <div class="automation-step-heading">
                        <input
                          class="automation-step-title"
                          aria-label={t("node")}
                          value={inspectedNode()?.title ?? ""}
                          onInput={(e) =>
                            patchNode({ title: e.currentTarget.value })
                          }
                        />
                      </div>
                      <Show when={inspectedNode()?.kind === 'task' || inspectedNode()?.kind === 'agent' || (draft()?.format !== 2 && inspectedNode()?.kind === 'parallel')}>
                        <AutomationModelSettings definition={draft()!} node={inspectedNode()} models={options().models} label={t('model')} disabled={!canEdit()} onChange={patchNode}/>
                      </Show>
                      <Show when={draft()?.format === 2} fallback={<>                      <Show
                        when={
                          draft()?.format !== 2 && (inspectedNode()?.kind === "agent" || inspectedNode()?.kind === "parallel")
                        }
                      >
                        <section class="automation-instruction-section">
                          <label class="automation-prompt-label">
                            <TextCursorInput size={14} />
                            <span>{t("instruction")}</span>
                            <textarea
                              rows={6}
                              class="automation-prompt-editor"
                              placeholder={t("instructionPlaceholder")}
                              value={inspectedNode()?.instruction ?? ""}
                              onInput={(e) =>
                                patchNode({
                                  instruction: e.currentTarget.value,
                                })
                              }
                            />
                          </label>
                          <div class="automation-context-note">
                            <Layers size={12} />
                            <span>{t("sharedContextHint")}</span>
                          </div>
                        </section>
                      </Show>
                      <Show when={inspectedNode()?.kind === "parallel"}>
                        <Field label={t("concurrency")} class="automation-property-field">
                          <input
                            type="number"
                            min={1}
                            max={16}
                            value={inspectedNode()?.concurrency ?? 2}
                            onInput={(e) =>
                              patchNode({
                                concurrency: e.currentTarget.valueAsNumber,
                              })
                            }
                          />
                        </Field>
                        <Field label={t("itemsFrom")} class="automation-property-field">
                          <AutomationChoice label={t("itemsFrom")} value={inspectedNode()?.items_from ?? ""} disabled={!canEdit()}
                            items={[{ id: "", label: "—" }, ...(inspectedNode()?.depends_on ?? []).map(id => ({ id, label: draft()?.nodes.find(n => n.id === id)?.title ?? id }))]}
                            onChange={items_from => patchNode({ items_from })} />
                        </Field>
                        <Show when={!inspectedNode()?.items_from}>
                          <div class="automation-items">
                            <For
                              each={(inspectedNode()?.items ?? []).map(
                                (item) => item.id,
                              )}
                            >
                              {(id) => {
                                const item = () =>
                                  inspectedNode()?.items?.find((item) => item.id === id);
                                return (
                                  <div class="automation-item">
                                    <Field label={t("itemName")}>
                                      <input
                                        value={item()?.label ?? ""}
                                        onInput={(event) =>
                                          patchItem(id, {
                                            label: event.currentTarget.value,
                                          })
                                        }
                                      />
                                    </Field>
                                    <Button
                                      variant="ghost-destructive"
                                      size="sm"
                                      aria-label={t("removeItem")}
                                      onClick={() =>
                                        patchNode({
                                          items: inspectedNode()?.items?.filter(
                                            (item) => item.id !== id,
                                          ),
                                        })
                                      }
                                    >
                                      <X size={14} />
                                    </Button>
                                    <details class="automation-disclosure">
                                      <summary>{t("itemData")}</summary>
                                      <Field label={t("itemData")}>
                                        <textarea
                                          rows={3}
                                          value={
                                            jsonDrafts()[
                                              `${selected()}:item:${id}`
                                            ] ??
                                            JSON.stringify(
                                              item()?.data ?? {},
                                              null,
                                              2,
                                            )
                                          }
                                          aria-invalid={
                                            jsonErrors()[
                                              `${selected()}:item:${id}`
                                            ] || undefined
                                          }
                                          onInput={(event) => {
                                            const key = `${selected()}:item:${id}`,
                                              value = event.currentTarget.value;
                                            setJSONDrafts((d) => ({
                                              ...d,
                                              [key]: value,
                                            }));
                                            try {
                                              patchItem(
                                                id,
                                                {
                                                  data: parseAutomationJSON(value),
                                                },
                                                `item:${id}`,
                                              );
                                              setJSONErrors((e) => ({
                                                ...e,
                                                [key]: false,
                                              }));
                                            } catch {
                                              setJSONErrors((e) => ({
                                                ...e,
                                                [key]: true,
                                              }));
                                            }
                                          }}
                                        />
                                      </Field>
                                    </details>
                                  </div>
                                );
                              }}
                            </For>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                patchNode({
                                  items: [
                                    ...(inspectedNode()?.items ?? []),
                                    {
                                      id: crypto.randomUUID(),
                                      label: "",
                                      data: {},
                                    },
                                  ],
                                })
                              }
                            >
                              <Plus size={14} />
                              {t("addItem")}
                            </Button>
                          </div>
                          <details class="automation-disclosure">
                            <summary>{t("items")}</summary>{" "}
                            <Field label={t("items")}>
                              <textarea
                                rows={8}
                                spellcheck={false}
                                value={jsonValue("items", inspectedNode()?.items ?? [])}
                                aria-invalid={
                                  jsonErrors()[`${selected()}:items`] ||
                                  undefined
                                }
                                onInput={(e) =>
                                  editJSON("items", e.currentTarget.value)
                                }
                              />
                            </Field>
                          </details>
                        </Show>
                      </Show>
                      <Show when={inspectedNode()?.kind === "tool"}>
                        <Field label={t("tool")} class="automation-property-field">
                          <AutomationChoice label={t("tool")} value={inspectedNode()?.tool ?? ""} disabled={!canEdit()}
                            items={["http_get", "containers_list", "container_inspect"].map(id => ({ id, label: t(`toolNames.${id}`) }))}
                            onChange={tool => patchNode({ tool, parameters: tool === "http_get" ? { url: "" } : { engine: "docker" } })} />
                        </Field>
                        <Show
                          when={inspectedNode()?.tool === "http_get"}
                          fallback={
                            <>
                              <Field label={t("engine")} class="automation-property-field">
                                <AutomationChoice label={t("engine")} value={String(parameters().engine ?? "docker")} disabled={!canEdit()}
                                  items={[{ id: "docker", label: "Docker" }, { id: "podman", label: "Podman" }]}
                                  onChange={value => parameter("engine", value)} />
                              </Field>
                              <Field label={t("endpoint")}>
                                <input
                                  value={String(parameters().endpoint_id ?? "")}
                                  onInput={(event) =>
                                    parameter(
                                      "endpoint_id",
                                      event.currentTarget.value,
                                    )
                                  }
                                />
                              </Field>
                              <Show when={inspectedNode()?.tool === "container_inspect"}>
                                <Field label={t("container")}>
                                  <input
                                    value={String(
                                      parameters().container_id ?? "",
                                    )}
                                    onInput={(event) =>
                                      parameter(
                                        "container_id",
                                        event.currentTarget.value,
                                      )
                                    }
                                  />
                                </Field>
                              </Show>
                            </>
                          }
                        >
                          <Field label={t("url")}>
                            <input
                              type="url"
                              placeholder="https://"
                              value={String(parameters().url ?? "")}
                              onInput={(event) =>
                                parameter("url", event.currentTarget.value)
                              }
                            />
                          </Field>
                        </Show>
                        <details class="automation-disclosure">
                          <summary>{t("parameters")}</summary>{" "}
                          <Field label={t("parameters")}>
                            <textarea
                              rows={8}
                              spellcheck={false}
                              value={jsonValue(
                                "parameters",
                                inspectedNode()?.parameters,
                              )}
                              aria-invalid={
                                jsonErrors()[`${selected()}:parameters`] ||
                                undefined
                              }
                              onInput={(e) =>
                                editJSON("parameters", e.currentTarget.value)
                              }
                            />
                          </Field>
                        </details>
                      </Show>
                      <Show when={inspectedNode()?.kind === "join"}>
                        <Checkbox size="sm" label={t("partial")} disabled={!canEdit()}
                          checked={inspectedNode()?.join_policy === "partial"}
                          onChange={checked => patchNode({ join_policy: checked ? "partial" : "all" })} />
                        <Show when={inspectedNode()?.join_policy === "partial"}>
                          <Field label={t("minimumSuccess")} class="automation-property-field">
                            <input
                              type="number"
                              min={1}
                              max={500}
                              value={inspectedNode()?.minimum_success ?? 1}
                              disabled={!props.canWrite}
                              onInput={(e) =>
                                patchNode({
                                  minimum_success:
                                    e.currentTarget.valueAsNumber,
                                })
                              }
                            />
                          </Field>
                        </Show>
                      </Show>
                      <Show when={inspectedNode()?.kind === "render"}>
                        <Field label={t("template")}>
                          <textarea
                            rows={16}
                            spellcheck={false}
                            value={inspectedNode()?.template ?? ""}
                            onInput={(e) =>
                              patchNode({ template: e.currentTarget.value })
                            }
                          />
                        </Field>
                      </Show>
                      <Show when={inspectedNode()?.kind === "deliver"}>
                        <Checkbox size="sm" label={t("review")} disabled={!canEdit()}
                          checked={inspectedNode()?.require_review} onChange={require_review => patchNode({ require_review })} />
                      </Show>
                      <Show when={inspectedNode()?.kind === "condition"}>
                        <Field label={t("dependencies")}>
                          <AutomationChoice label={t("dependencies")} value={inspectedNode()?.condition?.node_id ?? ""} disabled={!canEdit()}
                            items={[{ id: "", label: "—" }, ...(inspectedNode()?.depends_on ?? []).map(id => ({ id, label: draft()?.nodes.find(n => n.id === id)?.title ?? id }))]}
                            onChange={node_id => patchNode({ condition: { node_id, field: inspectedNode()?.condition?.field ?? "ok", equals: inspectedNode()?.condition?.equals ?? true } })} />
                        </Field>
                        <Field label={t("field")}>
                          <input
                            value={inspectedNode()?.condition?.field ?? ""}
                            onInput={(event) =>
                              patchNode({
                                condition: {
                                  node_id: inspectedNode()?.condition?.node_id ?? "",
                                  equals: inspectedNode()?.condition?.equals ?? true,
                                  field: event.currentTarget.value,
                                },
                              })
                            }
                          />
                        </Field>
                        <Field label={t("equals")}>
                          <input
                            value={
                              jsonDrafts()[`${selected()}:equals`] ??
                              JSON.stringify(inspectedNode()?.condition?.equals ?? true)
                            }
                            aria-invalid={
                              jsonErrors()[`${selected()}:equals`] || undefined
                            }
                            onInput={(event) => {
                              const key = `${selected()}:equals`,
                                value = event.currentTarget.value;
                              setJSONDrafts((d) => ({ ...d, [key]: value }));
                              try {
                                patchNode(
                                  {
                                    condition: {
                                      node_id: inspectedNode()?.condition?.node_id ?? "",
                                      field: inspectedNode()?.condition?.field ?? "",
                                      equals: parseAutomationJSON(value),
                                    },
                                  },
                                  "equals",
                                );
                                setJSONErrors((e) => ({ ...e, [key]: false }));
                              } catch {
                                setJSONErrors((e) => ({ ...e, [key]: true }));
                              }
                            }}
                          />
                        </Field>
                        <details class="automation-disclosure">
                          <summary>{t("advanced")}</summary>{" "}
                          <Field label={t("condition")}>
                            <textarea
                              rows={6}
                              value={jsonValue("condition", inspectedNode()?.condition)}
                              aria-invalid={
                                jsonErrors()[`${selected()}:condition`] ||
                                undefined
                              }
                              onInput={(e) =>
                                editJSON("condition", e.currentTarget.value)
                              }
                            />
                          </Field>
                        </details>
                      </Show>
</>}>
                        <AutomationControlEditor taskConnections={stepConnections()} discard={key => clearJSONDrafts(field => field === `generic:${key}`)} draftValue={field => jsonDrafts()[`${[...scope(), selected()].join("/")}:generic:${field}`]} onDraft={(field, value) => setJSONDrafts(current => ({ ...current, [`${[...scope(), selected()].join("/")}:generic:${field}`]: value }))} onValidity={(field, invalid) => setJSONErrors(current => ({ ...current, [`${[...scope(), selected()].join("/")}:generic:${field}`]: invalid }))} node={inspectedNode()!} nodes={scopedNodes()} disabled={!canEdit()} t={t} onChange={patchNode} onOpenBlock={() => enterBlock(selected())} expanded={expandedBlocks().has(canvasID())} canActivate={canActivateTrigger()} prepareLabel={conflict() ? versionCopy().review : versionCopy().publish} onPrepare={() => conflict() ? void action(reviewChanges) : openGrant()} earlierPlan={flow()?.trigger_states?.[selected()]?.version !== flow()?.published_version && !!flow()?.trigger_states?.[selected()]?.enabled} triggerEnabled={!!flow()?.trigger_states?.[selected()]?.enabled} onTrigger={enabled => void action(async () => {
                          await togglePlan(inspectedNode()!.id, enabled);
                        })} />
                      </Show>
                      <Show when={draft()?.format !== 2 || inspectedNode()?.kind !== 'task'}>{stepConnections()}</Show>
                      <Show
                        when={
                          draft()?.format !== 2 && (inspectedNode()?.kind === "agent" || inspectedNode()?.kind === "parallel")
                        }
                      >
                        <details class="automation-disclosure automation-output-format">
                          <summary>
                            <FileText size={14} />
                            {t("outputFormat")}
                            <span>
                              {Array.isArray(inspectedNode()?.output_schema) ||
                              (inspectedNode()?.output_schema as { type?: string })
                                ?.type === "array"
                                ? t("listOutput")
                                : t("structuredOutput")}
                            </span>
                          </summary>
                          <Field label={t("schema")}>
                            <textarea
                              rows={6}
                              spellcheck={false}
                              value={jsonValue(
                                "output_schema",
                                inspectedNode()?.output_schema,
                              )}
                              aria-invalid={
                                jsonErrors()[`${selected()}:output_schema`] ||
                                undefined
                              }
                              onInput={(e) =>
                                editJSON("output_schema", e.currentTarget.value)
                              }
                            />
                          </Field>
                        </details>
                      </Show>
                    </fieldset>
                  </Show>
                </fieldset>
              </aside>
            </FloatingWindow>
          <DialogPlacementProvider mode="global" globalZIndex={ENV_APP_FLOATING_LAYER.productModal}>
            <Dialog
              open={inspector() === "workflow" && !panel() && tab() === "canvas"}
              onOpenChange={open => { if (!open) setInspector(""); }}
              title={t("settings")}
              closeLabel={t("close")}
              escapeKeyPhase="bubble"
              class="automation-settings-dialog max-w-[520px]"
              contentClass="automation-dialog-content"
              footer={<>
                <Show when={error()}><p class="automation-dialog-error" role="alert">{error()}</p></Show>
                <div class="automation-confirm-actions">
                <Button variant="ghost" size="sm" onClick={() => setInspector("")}>{t("close")}</Button>
                <Show when={props.canWrite && (dirty() || starterSession() || conflict())}>
                  <Button size="sm" disabled={busy() || !ready()} onClick={() => void action(async () => {
                    if (conflict()) { await reviewChanges(); setInspector(""); }
                    else { await save(); if (!dirty() && !conflict()) setInspector(""); }
                  })}>{conflict() ? versionCopy().review : i18n.t("common.actions.save")}</Button>
                </Show>
              </div></>}
            >
              <div class="automation-editor">
                <PlanList review={false} />
                <AutomationWorkflowSettings definition={draft()!} models={options().models}
                  canWrite={props.canWrite} pluginLocked={!!flow()?.plugin} t={t}
                  onEdit={edit}
                  onModelSelected={() => setStarterSession(current => current && { ...current, explicitModel: true })}
                  onFlower={() => { if (!flowerDisabled()) { setInspector(""); void design(); } }} />
                <Show when={!flow()?.plugin}><Button size="sm" variant="outline" ref={button => {
                  if (returningFromExtensions && returningFromExtensions === flow()?.id) button.setAttribute('data-floe-autofocus', '');
                  returningFromExtensions = undefined;
                }} disabled={!ready() || busy() || (!!starterSession() && !canEdit())} onClick={() => void action(async () => {
                  const owner = starterSession() ? await save() : flow();
                  if (owner && flow()?.id === owner.id && !disposed) setPanel('extensions');
                })}><Layers size={14}/>{automationStudioMessages[i18n.locale()].extensions}</Button></Show>
              </div>
            </Dialog>
            <Show when={!starterSession() && flow()?.id} keyed>{id => <Dialog
              open={panel() === 'extensions'} closeLabel={t('close')} escapeKeyPhase="bubble"
              title={<span class="automation-extensions-heading"><Layers aria-hidden="true" size={20} /><span>
                {automationStudioMessages[i18n.locale()].extensions}<small title={flow()?.definition.title}>{flow()?.definition.title}</small>
              </span></span>}
              onOpenChange={open => { if (!open) { returningFromExtensions = id; setPanel(''); setInspector('workflow'); refreshExtensionTools(n => n+1); } }}
              class="automation-extensions-dialog" contentClass="automation-dialog-content">
              <WorkflowExtensions id={id} ready={ready()} admin={!!props.canManageExtensions && canEdit()} projectID={props.projectID}/>
            </Dialog>}</Show>
          </DialogPlacementProvider>
          <Show when={flowerMounted() && props.renderFlower}>
            <AutomationFlowerPanel workspaceVisible={props.visible !== false} threadID={thread()} request={flowerRequest()}
              autoSubmit={autoSubmitFlower()} onAutoSubmit={() => setAutoSubmitFlower(false)} onError={fail} workflowID={editorID()} prepareTurnRoute={prepareTurnRoute()}
              open={flowerOpen()} canvasActive={tab() === "canvas"} onOpenChange={setFlowerOpen} boundary={boundary()}
              initialComposer={initialComposer()} locale={i18n.locale()} t={t}
              galleryEnabled={ready() && props.canWrite && !busy() && !autoSubmitFlower() && !starterSession()?.kind.startsWith('guided:')}
              storageKey={props.storageKey} directory=""
              onInputSelected={(kind, value) => edit(d => { if (!d.references?.some(ref => ref.value === value && ref.kind === kind)) d.references = [...d.references ?? [], {id: crypto.randomUUID(), kind, mode: kind === 'file' ? 'fixed' : 'latest', label: value.split('/').at(-1) || value, value}]; })}
              selectFile={props.selectFile} selectDirectory={props.selectDirectory}
              onDraftPresence={present => { const session = starterSession(); if (present && session) writeUIStorageJSON(starterKey(session.kind), { session, definition: draft() }); }}
              onChanged={designerAccepted()} renderSurface={props.renderFlower!}
              changeSummary={<Show when={unpublishedEdit()}>{receipt =>
                <div class="automation-edit-receipt">
                  <div><span title={receiptSummary(receipt())}>{receiptSummary(receipt())}</span><small>r{receipt().revision}</small></div>
                  <div class="automation-edit-actions">
                    <Button variant="ghost" size="sm" onClick={() => setPanel("savedChanges")}>{editCopy().view}<ArrowRight size={14}/></Button>
                    <Button variant="ghost" size="sm" disabled={busy() || dirty() || !props.canWrite} onClick={() => void action(undoSavedEdit)}>{editCopy().undo}</Button>
                  </div>
                </div>
              }</Show>}
              />
          </Show>
          <DialogPlacementProvider mode="global" globalZIndex={ENV_APP_FLOATING_LAYER.productModal}>
          <Show when={displayedPanel()}>
            <Dialog
              open={!!panel()}
              onOpenChange={(open) => {
                if (!open) closeGrant();
              }}
              title={displayedPanel() === "savedChanges" ? editCopy().changes : displayedPanel() === "grant" ? publicationReady() && runnable() ? actionCopy().publishedReady : versionCopy().publish : t(displayedPanel())}
              closeLabel={t("close")}
              escapeKeyPhase="bubble"
              class={`automation-control-dialog ${changesPanel() ? "max-w-[620px]" : "max-w-[440px]"}`}
              contentClass="automation-dialog-content"
              footer={<>
                <Show when={error()}><p class="automation-dialog-error" role="alert">{error()}</p></Show>
                {displayedPanel() === "grant" ? (
                  <div class="automation-panel-footer">
                    <Button
                      variant="default"
                      size="sm"
                      class="automation-panel-primary"
                      disabled={busy() || !props.canWrite || !ready()}
                      onClick={() => publicationReady() && runnable() ? void action(runNow) : void action(conflict() ? reviewChanges : publish)}
                    >
                      {publicationReady() && runnable() ? actionCopy().startVersion : conflict() ? versionCopy().review : versionCopy().publish}
                    </Button>
                  </div>
                ) : displayedPanel() === "schedule" ? (
                  <div class="automation-panel-footer">
                    <Show when={!flow()?.published_version || flow()?.published_revision !== flow()?.revision || dirty()}><p class="automation-prerequisite">{surfaceCopy().publishFirst}</p></Show>
                    <Button
                      variant="default"
                      size="sm"
                      class="automation-panel-primary"
                      disabled={
                        busy() || !ready() || !props.canWrite
                      }
                      onClick={() => conflict() ? void action(reviewChanges) : runnable() ? void action(() => saveSchedule(true)) : openGrant()}
                    >
                      {conflict() ? versionCopy().review : runnable() ? t("enable") : versionCopy().publish}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={
                        busy() || !(props.canStop ?? props.canWrite) || !schedule().enabled
                      }
                      onClick={() => void action(() => saveSchedule(false))}
                    >
                      {t("pause")}
                    </Button>
                  </div>
                ) : displayedPanel() === "reviewChanges" ? (
                  <div class="automation-review-footer">
                    <div class="automation-review-progress" role="status"><span>{reviewStale() ? actionCopy().reviewStale : unresolvedReview().length ? actionCopy().remaining.replace("{count}", String(unresolvedReview().length)) : actionCopy().reviewReady}</span><Show when={reviewConflicts().length}><progress max={reviewConflicts().length} value={reviewConflicts().length-unresolvedReview().length} aria-label={versionCopy().review}/></Show></div>
                    <div class="automation-review-footer-actions">
                      <Show when={!reviewConflicts().length}><Button variant="ghost" size="sm" disabled={busy() || !canEdit() || !ready()} onClick={() => void action(() => resolveConflict(true))}>{t("useSaved")}</Button></Show>
                      <Show when={!reviewStale() && !unresolvedReview().length}><Button variant="ghost" size="sm" disabled={busy() || !canEdit() || !ready()} onClick={() => void action(() => resolveConflict(false))}>{actionCopy().saveChanges}</Button></Show>
                      <Button size="sm" disabled={busy() || !canEdit() || !ready()} onClick={() => reviewStale() ? void action(reviewChanges) : unresolvedReview().length ? nextReviewChoice() : void action(() => resolveConflict(false, true))}>{reviewStale() ? actionCopy().refreshReview : unresolvedReview().length ? actionCopy().nextChoice : actionCopy().saveThenPublish}</Button>
                    </div>
                  </div>
                ) : displayedPanel() === "savedChanges" ? (
                  <div class="automation-panel-footer">
                    <Button class="automation-panel-primary" size="sm" disabled={busy() || !props.canWrite || !ready()} onClick={() => conflict() ? void action(reviewChanges) : openGrant()}>{conflict() ? versionCopy().review : actionCopy().continuePublish}</Button>
                    <Button variant="ghost" size="sm" disabled={busy() || dirty() || !props.canWrite} onClick={() => void action(undoSavedEdit)}><Undo2 size={14}/>{editCopy().undo}</Button>
                  </div>
                ) : undefined}
              </>}
            >
              <aside class="automation-side-panel">
                <Show when={displayedPanel() === "savedChanges" && unpublishedEdit()}>{receipt =>
                  <div class="automation-panel-content automation-saved-changes">
                    <div class="automation-saved-changes-heading"><p>{receiptSummary(receipt())}</p><small>r{receipt().base_revision} → r{receipt().revision}</small></div>
                    <AutomationChangeList changes={receipt().changes} definition={draft()!} locale={i18n.locale()} t={t} onLocate={locateChange}/>
                  </div>
                }</Show>
                <Show when={displayedPanel() === "reviewChanges" && reviewedWorkflow() && reviewedDraft()}>
                  <div ref={reviewRegion} class="automation-panel-content automation-conflict-review" tabIndex={0} role="region" aria-label={versionCopy().review}>
                    <div class="automation-review-intro"><span class="automation-review-icon"><GitCompareArrows size={20}/></span><div><h2>{actionCopy().changedElsewhere}</h2><p>{actionCopy().reviewHelp}</p></div></div>
                    <Show when={reviewConflicts().length}>
                      <AutomationConflictReview conflicts={reviewConflicts()} choices={reviewChoices()} draft={reviewedDraft()!.definition} saved={reviewedWorkflow()!.definition} locale={i18n.locale()} t={t} disabled={busy() || !canEdit() || !ready() || reviewStale()} onChoose={(changes,use) => void action(() => chooseConflicts(changes,use))}/>
                    </Show>
                    <Show when={!reviewConflicts().length} fallback={<details class="automation-review-result"><summary>{actionCopy().result}</summary><AutomationChangeList changes={reviewedChanges()} definition={reviewCandidate()!} locale={i18n.locale()} t={t}/></details>}>
                      <AutomationRevisionReview saved={reviewedWorkflow()!.definition} draft={reviewedDraft()!.definition}
                        savedRevision={reviewedWorkflow()!.revision} draftRevision={reviewedDraft()!.revision} changes={reviewedChanges()} locale={i18n.locale()} t={t} onLocate={locateChange}/>
                    </Show>

                  </div>
                </Show>
                <Show when={displayedPanel() === "grant"}>
                  <div class="automation-panel-content automation-control-sheet"><Show when={!publicationReady() || !runnable()} fallback={<section class="automation-publication-ready"><Check size={24}/><span class="automation-history-version">v{flow()?.published_version}</span><h2>{draft()?.title}</h2><p>{actionCopy().publishedHelp}</p><Button variant="ghost" size="sm" onClick={closeGrant}>{t("canvas")}<ArrowRight size={14}/></Button></section>}><fieldset class="automation-sheet-fields" disabled={!props.canWrite || busy()}>
                    <Show when={authorizationExpired()}><p class="automation-review-guidance" role="status">{actionCopy().renewHelp}</p></Show>
                    <h2 class="automation-panel-title">{draft()?.title}</h2>
                    <p class="automation-panel-intro">{authorizationCopy().publishHelp}</p>
                    <PlanList review />
                    <Show when={draft()?.nodes.some(n => n.trigger && n.trigger.mode !== 'manual')}><p class="automation-panel-intro">{t('runtime.disabled')}</p></Show>
                    <Show when={issues().length}><section class="automation-publication-issues" aria-label={t("validation") }>
                      <div class="automation-publication-issues-heading"><CircleAlert size={16}/><p>{t("validation")}</p></div>
                      <For each={issues()}>{issue => <>
                        <Button variant="ghost" size="sm" onClick={() => locateIssue(issue)}><span>{issueLabel(issue)}</span><ArrowRight size={14}/></Button>
                        <Show when={issue.code === 'unsupported_override' && !!issue.value && issueNode(draft()!, issue)?.reasoning_level === issue.value}>
                          <Button variant="outline" size="sm" onClick={() => inheritIssue(issue)}>{canvasCopy[i18n.locale()].inherit} · {levelLabel(draft()?.reasoning_level)}</Button>
                        </Show>
                      </>}</For>
                    </section></Show>
                    <Show when={flow()?.plugin}>
                      <p>
                        {t("pluginRequest")} · {flow()?.plugin?.work_id}
                      </p>
                    </Show>
                    <dl class="automation-grant-summary">
                      <div>
                        <dt>{t("model")}</dt>
                        <dd>
                          {options().models.find((m) => m.id === draft()?.model)
                            ?.label ??
                            draft()?.model ??
                            "—"}
                        </dd>
                      </div>
                    </dl>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="automation-review-settings"
                      onClick={() => {
                        setPanel("");
                        setInspector("workflow");
                        setTab("canvas");
                      }}
                    >
                      {t("settings")}
                    </Button>
                    <Field label={t("expires")} class="automation-property-field">
                      <input
                        type="date"
                        value={expires()}
                        min={new Date().toISOString().slice(0, 10)}
                        onInput={(e) => setExpires(e.currentTarget.value)}
                      />
                    </Field>
                    <Show when={!flow()?.plugin}>
                      <Show when={props.selectDirectory && draft()?.format === 2}>
                        <div class="automation-property-field"><span>{automationStudioMessages[i18n.locale()].exportFolder}</span>
                          <div class="flex min-w-0 items-center gap-2"><Button variant="ghost" size="sm" class="min-w-0" title={exportDirectory()} onClick={() => {
                            const sequence = grantSequence, owner = flow()?.id;
                            props.selectDirectory?.(exportDirectory(), path => { if (path && sequence === grantSequence && flow()?.id === owner && panel() === 'grant') setExportDirectory(path); });
                          }}><FolderOutput size={15}/><span class="truncate">{exportDirectory() || automationStudioMessages[i18n.locale()].chooseDirectory}</span></Button>
                          <Show when={exportDirectory()}><Button variant="ghost" size="icon" aria-label={t('remove')} onClick={() => setExportDirectory('')}><X size={14}/></Button></Show></div>
                        </div>
                      </Show>
                      <AutomationAuthorization tools={workflowTools()} selected={allowedTools().split(",").map(value => value.trim()).filter(Boolean)}
                        disabled={!props.canWrite || busy()} locale={i18n.locale()} t={t} onChange={tools => setAllowedTools(tools.join(", "))} />
                    </Show>
                    <details class="automation-disclosure automation-management">
                      <summary>{surfaceCopy().manage}</summary>
                      <Show when={flow()?.published_version}>
                        <Button variant="ghost-destructive" size="sm" disabled={busy() || !props.canWrite}
                          onClick={() => void action(async () => { await request(`/workflows/${flow()!.id}/revoke`, {}); setPanel(""); })}>{t("revoke")}</Button>
                      </Show>
                      <Button variant="ghost-destructive" size="sm" disabled={busy() || !props.canWrite}
                        onClick={() => setArchiveTarget(flow())}><Trash2 size={14} />{t("delete")}</Button>
                    </details>
                  </fieldset></Show></div>
                </Show>
                <Show when={displayedPanel() === "schedule"}>
                  <div class="automation-panel-content automation-control-sheet"><fieldset class="automation-sheet-fields" disabled={!props.canWrite}>
                    <h2 class="automation-panel-title">{draft()?.title}</h2>
                    <div
                      class="automation-cadence"
                      role="group"
                      aria-label={t("schedule")}
                    >
                      <For each={["daily", "weekly", "interval", "completion"]}>
                        {(kind) => (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-pressed={schedule().cadence.kind === kind}
                            onClick={() =>
                              setSchedule((s) => ({
                                ...s,
                                cadence:
                                  kind === "daily" || kind === "weekly"
                                    ? calendarCadence(kind, s.cadence)
                                    : { kind, interval_ms: 3600000 },
                              }))
                            }
                          >
                            {kind === "daily" ? (
                              <Sun size={17} />
                            ) : kind === "weekly" ? <CalendarDays size={17}/> : kind === "interval" ? (
                              <Timer size={17} />
                            ) : (
                              <Repeat2 size={17} />
                            )}
                            {t(kind)}
                          </Button>
                        )}
                      </For>
                    </div>
                    <Show
                      when={schedule().cadence.kind === "daily" || schedule().cadence.kind === "weekly"}
                      fallback={
                        <div class="automation-interval">
                          <Field label={t("interval")}>
                            <input
                              type="number"
                              min={1}
                              value={
                                (schedule().cadence.interval_ms ?? 3600000) /
                                intervalUnit()
                              }
                              onInput={(event) =>
                                setSchedule((s) => ({
                                  ...s,
                                  cadence: {
                                    ...s.cadence,
                                    interval_ms:
                                      event.currentTarget.valueAsNumber *
                                      intervalUnit(),
                                  },
                                }))
                              }
                            />
                          </Field>
                          <Field label={t("unit")}>
                            <AutomationChoice label={t("unit")} value={String(intervalUnit())} disabled={!canEdit()}
                              items={[{ id: "1000", label: t("seconds") }, { id: "60000", label: t("minutes") }, { id: "3600000", label: t("hours") }]}
                              onChange={value => {
                                const unit = Number(value), count = (schedule().cadence.interval_ms ?? 3600000) / intervalUnit();
                                setIntervalUnit(unit); setSchedule(s => ({ ...s, cadence: { ...s.cadence, interval_ms: count * unit } }));
                              }} />
                          </Field>
                        </div>
                      }
                    >
                      <Show when={schedule().cadence.kind === 'weekly'}>
                        <Field label={t('weekday')} class="automation-property-field">
                          <AutomationChoice label={t('weekday')} items={weekdayChoices(i18n.locale())}
                            value={String(schedule().cadence.weekday)} disabled={!canEdit()}
                            onChange={value => setSchedule(current => ({...current,cadence:{...current.cadence,weekday:Number(value)}}))}/>
                        </Field>
                      </Show>
                      <Field label={t("timezone")} class="automation-property-field">
                        <input
                          value={schedule().cadence.timezone ?? ""}
                          onInput={(e) =>
                            setSchedule((s) => ({
                              ...s,
                              cadence: {
                                ...s.cadence,
                                timezone: e.currentTarget.value,
                              },
                            }))
                          }
                        />
                      </Field>
                      <Field label={t("time")} class="automation-property-field">
                        <input
                          type="time"
                          value={`${String(schedule().cadence.hour ?? 0).padStart(2, "0")}:${String(schedule().cadence.minute ?? 0).padStart(2, "0")}`}
                          onInput={(e) => {
                            const [hour, minute] = e.currentTarget.value
                              .split(":")
                              .map(Number);
                            setSchedule((s) => ({
                              ...s,
                              cadence: { ...s.cadence, hour, minute },
                            }));
                          }}
                        />
                      </Field>
                    </Show>
                    <details class="automation-disclosure">
                      <summary>{t("advanced")}</summary>{" "}
                      <Field label={t("overlap")} class="automation-property-field">
                        <AutomationChoice label={t("overlap")} value={schedule().overlap} disabled={!canEdit()}
                          items={["skip", "latest", "queue"].map(id => ({ id, label: t(id) }))}
                          onChange={overlap => setSchedule(s => ({ ...s, overlap }))} />
                      </Field>
                      <Show when={schedule().overlap === "queue"}>
                        <Field label={t("queue")} class="automation-property-field">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={schedule().queue_limit}
                            onInput={(e) =>
                              setSchedule((s) => ({
                                ...s,
                                queue_limit: e.currentTarget.valueAsNumber,
                              }))
                            }
                          />
                        </Field>
                      </Show>
                      <Field label={t("missed")} class="automation-property-field">
                        <AutomationChoice label={t("missed")} value={schedule().missed} disabled={!canEdit()}
                          items={["skip", "latest"].map(id => ({ id, label: t(id) }))}
                          onChange={missed => setSchedule(s => ({ ...s, missed }))} />
                      </Field>
                    </details>{" "}
                    <Show when={flow()?.published_version}>
                      <p class="automation-schedule-version">
                        {t("pinnedVersion")} · v
                        {schedule().version ?? flow()?.published_version}
                      </p>
                    </Show>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy()}
                      onClick={() =>
                        void action(async () => {
                          const id = flow()!.id, cadence = schedule().cadence, key = previewCadence();
                          const times = await request<string[]>(`/workflows/${id}/schedule-preview`, { cadence });
                          if (!disposed && flow()?.id === id && previewCadence() === key) setPreview(times);
                        })
                      }
                      class="automation-preview-action"
                    >
                      <CalendarDays size={15} />
                      {t("preview")}
                      <ArrowRight size={13} />
                    </Button>
                    <Show when={preview().length}>
                      <Show when={schedule().cadence.kind === "completion"}>
                        <p>{t("completionPreview")}</p>
                      </Show>
                      <ol class="automation-schedule-preview">
                        <For each={preview()}>
                          {(at) => (
                            <li>
                              {new Date(at).toLocaleString(i18n.locale())}
                            </li>
                          )}
                        </For>
                      </ol>
                    </Show>
                    <details class="automation-disclosure">
                      <summary>
                        <History size={14} />
                        {t("scheduleHistory")}
                      </summary>
                      <Show when={!scheduleHistory().length}><p class="automation-detail-empty">{surfaceCopy().noHistory}</p></Show>
                      <For each={scheduleHistory()}>
                        {(item) => (
                          <article class="automation-claim">
                            <time>
                              {new Date(item.scheduled_at).toLocaleString(
                                i18n.locale(),
                              )}
                            </time>
                            <span>{status(item.state)}</span>
                            <Show when={item.outcome}>
                              <code>{item.outcome}</code>
                            </Show>
                            <Show when={item.reference}>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy()}
                                onClick={() => {
                                  void action(async () => {
                                    await selectRun(item.reference!);
                                    setTab("runs");
                                    setPanel("");
                                  });
                                }}
                              >
                                {t("runs")}
                              </Button>
                            </Show>
                          </article>
                        )}
                      </For>
                    </details>
                    <Show when={schedule().next_at}>
                      <p>
                        {t("next")} ·{" "}
                        {new Date(schedule().next_at!).toLocaleString(
                          i18n.locale(),
                        )}
                      </p>
                    </Show>
                  </fieldset></div>
                </Show>
              </aside>
            </Dialog>
          </Show>
          </DialogPlacementProvider>
          <Show when={!starterSession()}><AutomationVersions projectID={props.projectID} open={versionsOpen()} ready={ready()} workflow={flow()!} draft={draft()!} boundary={boundary()} locale={i18n.locale()} t={t} storageKey={props.storageKey}
            busy={busy()} dirty={dirty()} canRestore={canEdit() && !conflict()} prepareLabel={conflict() ? versionCopy().review : actionCopy().saveFirst} canPrepare={canEdit() && (dirty() || conflict())} onPrepare={() => void action(async () => { if (conflict()) { setVersionsOpen(false); await reviewChanges(); } else await save(); })} onClose={() => setVersionsOpen(false)} onRestore={version => action(() => restoreVersion(version))}/></Show>
          <DialogPlacementProvider mode="global" globalZIndex={ENV_APP_FLOATING_LAYER.productModal}>
          <AutomationRunInput draftKey={flow() && draftKey(flow()!.id, flow()!.published_version)} pending={pendingSummary()} onCheck={() => void action(runNow)} open={runInputOpen()} busy={busy()} error={error()} definition={draft()} t={t} requiredMessage={actionCopy().requiredInput} onClose={() => setRunInputOpen(false)} onRun={(entry, input) => void action(() => runNow({ entry, input }))} />
          </DialogPlacementProvider>

        </div>
      </Show>
      <DialogPlacementProvider mode="global" globalZIndex={ENV_APP_FLOATING_LAYER.productModal}><Dialog open={!!archiveTarget()} closeLabel={t("close")} onOpenChange={open => { if (!open) setArchiveTarget(undefined); }} title={t("delete")}
        footer={<div class="automation-confirm-actions"><Button variant="ghost" disabled={busy()} onClick={() => setArchiveTarget(undefined)}>{i18n.t("common.actions.cancel")}</Button>
          <Button variant="destructive" disabled={busy() || !(props.canStop ?? props.canWrite) || !ready()} onClick={() => void action(async () => {
            const target = archiveTarget(); if (!target) return;
            await request(`/workflows/${target.id}/archive`, { revision: target.revision });
            writeUIStorageJSON(cacheKey(target.id), null);
            setArchiveTarget(undefined);
            if (flow()?.id === target.id) { setFlow(undefined); setDraft(undefined); closeGrant(); }
            await refreshList();
          })}>{t("delete")}</Button></div>}>
        <div class="automation-confirm-copy"><strong>{archiveTarget()?.definition.title}</strong><p>{t("deleteHelp")}</p><p>{t("runtime.archive")}</p></div>
      </Dialog></DialogPlacementProvider>
      <Show when={error() && !panel() && inspector() !== "workflow" && !runInputOpen()}>
        <div class="automation-error" role="alert">
          <span>{error()}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("close")}
            onClick={() => setError("")}
          >
            <X size={16} />
          </Button>
        </div>
      </Show>
      <DialogPlacementProvider mode="global" globalZIndex={ENV_APP_FLOATING_LAYER.productModal}><AutomationFilePreview target={filePreview()} onClose={() => setFilePreview(undefined)} /></DialogPlacementProvider>
      <Show when={busy()}>
        <div
          class="sr-only"
          role="status"
          aria-label={t("waiting")}
        />
      </Show>
    </div>
  );
}
