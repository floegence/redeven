import {
  For,
  batch,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  type JSX,
} from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import {
  Plus,
  Play,
  Pause,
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
  X,
  Check,
  ChevronDown,
  Link2,
  Trash2,
  TextCursorInput,
  Sun,
  Timer,
  Repeat2,
  RefreshCw,
  Ellipsis,
} from "lucide-solid";
import {
  Button,
  FloatingWindow,
  Dropdown,
  Checkbox,
  Dialog,
  DialogPlacementProvider,
} from "@floegence/floe-webapp-core/ui";
import { FlowerIcon } from "../icons/FlowerIcon";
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
  request,
  descendants,
  dependencies,
  latestAttempts,
  base,
  type Workflow,
  type Definition,
  type FlowNode,
  type Run,
  type RunSummary,
  type Schedule,
} from "./api";
import { readUIStorageJSON, writeUIStorageJSON, resolveUIStorage, removeUIStorageItem } from "../services/uiStorage";
import { fetchSessionHTTP } from "../services/sessionHTTP";
import { LocalApiError, readApiJSONResponse } from "../services/localApi";
import "./automation.css";
import "./automation-surfaces.css";
import "./automation-flow.css";
import "../pages/resource-header.css";
import { AutomationChoice } from "./AutomationChoice";
import { AutomationRevisionReview } from "./AutomationRevisionReview";
import { automationSurfaceMessages } from "./automationSurfaceMessages";
import { starterDefinition, type Starter } from "./templates";
import { AutomationWorkflowSettings } from "./AutomationWorkflowSettings";
import { AutomationControlEditor } from "./AutomationControlEditor";
import { AutomationRunInput } from "./AutomationRunInput";
import { AutomationRunFiles } from "./AutomationRunFiles";
import { AutomationArtifacts } from "./AutomationArtifacts";
import { AutomationFlowerPanel, type AutomationFlowerSurfaceProps } from "./AutomationFlowerPanel";
import { AutomationStarterIcon } from "./AutomationStarterIcon";
import { AutomationAuthorization, type AuthorizationTool } from "./AutomationAuthorization";
import { automationAuthorizationMessages } from "./automationAuthorizationMessages";
import { automationText } from "./messages";

export type AutomationWorkspaceProps = {
  ready?: boolean;
  canWrite: boolean;
  storageKey: string;
  defaultDirectory?: string;
  selectDirectory?: (current: string, onSelect: (path: string) => void) => void;
  openFiles?: (path: string) => void;
  previewFile?: (path: string) => void;
  renderFlower?: (props: AutomationFlowerSurfaceProps) => JSX.Element;
};
const terminal = (state: string) =>
  ["completed", "failed", "partial", "canceled"].includes(state);
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export function AutomationWorkspace(props: AutomationWorkspaceProps) {
  const i18n = useI18n(),
    t = (key: string) => automationText(i18n.locale(), key),
    surfaceCopy = () => automationSurfaceMessages[i18n.locale()],
    authorizationCopy = () => automationAuthorizationMessages[i18n.locale()];
  const [library, setLibrary] = createStore<{ items: Workflow[] }>({ items: [] });
  const flows = () => library.items;
  const setFlows = (items: Workflow[]) => setLibrary("items", reconcile(items, { key: "id" }));
  const [flow, setFlow] = createSignal<Workflow>(),
    [draft, setDraft] = createSignal<Definition>();
  type StarterSession = { kind: Starter; request_id: string; definition?: Definition };
  const [starterSession, setStarterSession] = createSignal<StarterSession>();
  const [editorID, setEditorID] = createSignal("");
  const [flowerMounted, setFlowerMounted] = createSignal(false);
  let creation: Promise<Workflow> | undefined;
  const starterKey = (kind: Starter) => `${props.storageKey}:automation-starter:${kind}`;
  const [scope, setScope] = createSignal<string[]>([]);
  const scopedNodes = (definition: Definition | undefined = draft()) => { let nodes = definition?.nodes ?? []; for (const id of scope()) nodes = nodes.find(node => node.id === id)?.steps ?? []; return nodes; };
  const enterBlock = (id: string) => { setScope([...scope(), id]); setSelected(""); setInspector(""); };
  const ready = () => props.ready !== false;
  const [libraryLoaded, setLibraryLoaded] = createSignal(false),
    [libraryLoading, setLibraryLoading] = createSignal(true),
    [libraryError, setLibraryError] = createSignal(""),
    [libraryRefresh, setLibraryRefresh] = createSignal(0);
  const [options, setOptions] = createSignal<{
    models: { id: string; label?: string }[];
    tools?: AuthorizationTool[];
    default_directory: string;
  }>({ models: [], default_directory: props.defaultDirectory ?? "" });
  const [issues, setIssues] = createSignal<
    { node_id?: string; field: string; code: string }[]
  >([]);
  const [receipts, setReceipts] = createSignal<Record<string, unknown>>({});
  const [filter, setFilter] = createSignal("all");
  const [inspector, setInspector] = createSignal<"node" | "workflow" | "">("");
  const [flowerOpen, setFlowerOpen] = createSignal(false);
  const [initialComposer, setInitialComposer] = createSignal(false);
  const [boundary, setBoundary] = createSignal<HTMLDivElement>();
  let canvasControl: CanvasControl | undefined;
  const [baseRevision, setBaseRevision] = createSignal(0);
  const [conflict, setConflict] = createSignal(false);
  const [reviewedWorkflow, setReviewedWorkflow] = createSignal<Workflow>();
  const [reviewedDraft, setReviewedDraft] = createSignal<{ definition: Definition; revision: number }>();
  const [selected, setSelected] = createSignal(""),
    [search, setSearch] = createSignal(""),
    [tab, setTab] = createSignal("canvas");
  const [runs, setRuns] = createSignal<RunSummary[]>([]),
    [run, setRun] = createSignal<Run>(),
    [error, setError] = createSignal(""),
    [busy, setBusy] = createSignal(false);
  const [panel, setPanel] = createSignal<
      "schedule" | "grant" | "reviewChanges" | ""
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
  const [schedule, setSchedule] = createSignal<Schedule>({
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
  });
  const [allowedTools, setAllowedTools] = createSignal(
      "web_search_pages, web_fetch, file_read, file_write",
    ),
    [expires, setExpires] = createSignal(
      new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    ),
    [requirement, setRequirement] = createSignal("");
  const [runAfterGrant, setRunAfterGrant] = createSignal(false);
  let grantSequence = 0;
  function openGrant(run = false) { grantSequence++; setRunAfterGrant(run); setPanel("grant"); }
  function closeGrant() { grantSequence++; setRunAfterGrant(false); setPanel(""); }
  const [runNodeLimit, setRunNodeLimit] = createSignal(100);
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
  const inspectedNode = createMemo<FlowNode | undefined>(previous => flow() ? node() ?? previous : undefined);
  const displayedInspector = createMemo<"" | "node" | "workflow">(previous => flow() ? inspector() || previous : "", "");
  const inspectorOpen = createMemo(() => !!inspector() && !panel() && tab() === "canvas");
  const displayedRunAfterGrant = createMemo<boolean>(previous => panel() === "grant" ? runAfterGrant() : previous, false);
  const displayedPanel = createMemo<"" | "schedule" | "grant" | "reviewChanges">(previous => flow() ? panel() || previous : "", "");
  createEffect(() => {
    if (selected() && !node()) {
      setSelected("");
      if (inspector() === "node") setInspector("");
    }
  });
  const dirty = createMemo(
    () =>
      JSON.stringify(flow()?.definition) !== JSON.stringify(draft()) ||
      Object.values(jsonErrors()).some(Boolean),
  );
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
      if (
        !(
          conflict() &&
          e instanceof LocalApiError &&
          e.code === "AUTOMATION_CONFLICT"
        )
      )
        fail(e);
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  async function refreshList(signal?: AbortSignal) {
    const items = await request<Workflow[]>("/workflows", undefined, signal);
    if (!disposed && !signal?.aborted) { setFlows(items); setLibraryError(""); }
  }
  async function refreshRuns(id = flow()?.id, signal?: AbortSignal) {
    if (!id || starterSession() || !ready()) return;
    const list = await request<RunSummary[]>(`/workflows/${id}/runs`, undefined, signal);
    if (flow()?.id !== id || disposed || signal?.aborted) return;
    setRuns(list);
    const active = run();
    if (
      active &&
      list.find((r) => r.id === active.id)?.revision !== active.revision
    ) {
      const updated = await request<Run>(`/runs/${active.id}`, undefined, signal);
      if (
        !disposed &&
        !signal?.aborted &&
        flow()?.id === id &&
        run()?.id === active.id &&
        updated.revision >= (run()?.revision ?? 0)
      )
        setRun(updated);
    }
  }
  async function selectRun(id: string) {
    const sequence = ++runSelectionSequence;
    if (!id) {
      setRun(undefined);
      return;
    }
    const workflow = flow()?.id;
    const value = await request<Run>(`/runs/${id}`);
    if (
      !disposed &&
      sequence === runSelectionSequence &&
      flow()?.id === workflow
    )
      setRun(value);
  }
  async function open(item: Workflow, starter?: StarterSession) {
    setStarterSession(starter);
    setEditorID(starter ? item.id : readUIStorageJSON(composerKey(item.id), item.id));
    setFlowerMounted(false);
    setScope([]);
    const sequence = ++refreshSequence;
    runSelectionSequence++;
    setFlow(clone(item));
    const cached = (starter ? readUIStorageJSON(starterKey(starter.kind), null) : readUIStorageJSON(cacheKey(item.id), null)) as {
      revision?: number;
      definition?: Definition;
    } | null;
    setBaseRevision(cached?.revision ?? item.revision);
    setDraft(clone(cached?.definition ?? item.definition));
    const openingDefinition = JSON.stringify(draft());
    setAllowedTools(item.plugin ? "" : item.definition.format === 2 ? "web_search_pages, web_fetch, file_read, file_write" : "web_search_pages, web_fetch");
    setRunAfterGrant(false);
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
    setRuns([]);
    setThread("");
    setPanel("");
    setIssues([]);
    setReceipts({});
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
    const latest = await request<Workflow>(`/workflows/${item.id}`);
    if (sequence !== refreshSequence || disposed) return;
    const editedDuringOpen = JSON.stringify(draft()) !== openingDefinition;
    setFlow(latest);
    if (!cached?.definition && !editedDuringOpen) {
      setBaseRevision(latest.revision);
      setDraft(clone(latest.definition));
    } else if (latest.revision !== baseRevision()) {
      setConflict(true);
    }
    await refreshRuns(item.id);
    if (sequence !== refreshSequence || disposed) return;
    const nodes = draft()?.nodes ?? [];
    const unconfigured = !item.published_version && (nodes.length === 0 ||
      (nodes.length === 1 && nodes[0].kind === "agent" && !nodes[0].instruction?.trim()));
    setInitialComposer(unconfigured);
    if (unconfigured && props.canWrite && !item.plugin && props.renderFlower) await design();
  }
  createEffect(() => {
    const current = flow(),
      value = draft();
    if (!current || !value) return;
    const starter = starterSession();
    if (starter) {
      if (dirty() || starter.definition) writeUIStorageJSON(starterKey(starter.kind), { session: starter, definition: value });
    } else if (dirty()) writeUIStorageJSON(cacheKey(current.id), { revision: baseRevision(), definition: value });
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
    if (Object.values(jsonErrors()).some(Boolean))
      throw new Error(t("parameters"));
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
          batch(() => { setStarterSession(undefined); setFlow(saved); setBaseRevision(saved.revision); });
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
      saved = await request<Workflow>(`/workflows/${current.id}/save`, {
        revision: baseRevision(),
        definition: value,
      });
    } catch (e) {
      if (e instanceof LocalApiError && e.code === "AUTOMATION_CONFLICT")
        setConflict(true);
      throw e;
    }
    if (disposed || flow()?.id !== current.id) return saved;
    const editedDuringSave = JSON.stringify(draft()) !== JSON.stringify(value);
    setFlow(saved);
    setBaseRevision(saved.revision);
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
    setReviewedWorkflow(latest);
    setReviewedDraft({ definition: clone(draft()!), revision: baseRevision() });
    setPanel("reviewChanges");
    setError("");
  }
  function resolveConflict(useSaved: boolean) {
    const latest = reviewedWorkflow();
    if (!latest || latest.id !== flow()?.id) return;
    if (useSaved) {
      setHistory((h) => [...h.slice(-49), snapshot()]);
      setFuture([]);
      setDraft(clone(latest.definition));
      setJSONDrafts({});
      setJSONErrors({});
      if (!latest.definition.nodes.some((n) => n.id === selected()))
        setSelected(latest.definition.nodes[0]?.id ?? "");
      writeUIStorageJSON(cacheKey(latest.id), null);
    }
    setFlow(latest);
    setBaseRevision(latest.revision);
    setConflict(false);
    setPanel("");
    setError("");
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
    setFlow(latest);
    setBaseRevision(latest.revision);
    setDraft(clone(latest.definition));
    await refreshList(signal);
  }
  async function create(starter: Starter = "blank") {
    const definition = starterDefinition(starter, t, options().models[0]?.id ?? "", options().default_directory);
    const retained = readUIStorageJSON(starterKey(starter), null) as { session: StarterSession } | null;
    const session = retained?.session ?? { kind: starter, request_id: crypto.randomUUID() };
    await open({ id: `starter:${session.request_id}`, revision: 0, published_version: 0, definition, created_at: "", updated_at: "" }, session);
  }
  async function closeEditor() {
    if (starterSession() && dirty()) await save();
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
    canvasControl?.place(id, point);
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
    canvasControl?.place(copy.id);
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
      JSON.stringify(value ?? {}, null, 2)
    );
  }
  function editJSON(field: string, value: string) {
    const key = `${selected()}:${field}`;
    setJSONDrafts((v) => ({ ...v, [key]: value }));
    try {
      const parsed = JSON.parse(value);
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
  async function openSchedule() {
    const id = flow()?.id;
    if (!id) return;
    const current = await request<Schedule | null>(`/workflows/${id}/schedule`);
    if (current) {
      setSchedule(current);
      const ms = current.cadence.interval_ms ?? 3600000;
      setIntervalUnit(
        ms % 3600000 === 0 ? 3600000 : ms % 60000 === 0 ? 60000 : 1000,
      );
    } else setSchedule((s) => ({ ...s, id, revision: 0, enabled: false }));
    setPreview([]);
    setScheduleHistory(await request(`/workflows/${id}/schedule-history`));
    setPanel("schedule");
  }
  async function saveSchedule(enabled: boolean) {
    const f = flow();
    if (!f) return;
    if (!enabled) {
      await request(`/workflows/${f.id}/schedule-pause`, {});
      const paused = await request<Schedule | null>(
        `/workflows/${f.id}/schedule`,
      );
      if (paused) setSchedule(paused);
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
  }
  async function publish() {
    if (!flow() || !props.canWrite) return;
    const reviewed = JSON.stringify(draft());
    const sequence = grantSequence;
    if (starterSession()) await save();
    if (disposed || sequence !== grantSequence || !props.canWrite) return;
    if (reviewed !== JSON.stringify(draft())) throw new Error(t("dirty"));
    const owner = flow()!;
    const continueRun = runAfterGrant();
    const tools = allowedTools().split(",").map(value => value.trim()).filter(Boolean);
    const expiresAt = new Date(`${expires()}T23:59:59`).toISOString();
    const validation = await request<{ node_id?: string; field: string; code: string }[]>(
      `/workflows/${owner.id}/validate`, { definition: draft() });
    if (disposed || flow()?.id !== owner.id || sequence !== grantSequence) return;
    if (reviewed !== JSON.stringify(draft()) || !props.canWrite) throw new Error(t("dirty"));
    setIssues(validation);
    if (validation.length) {
      if (validation[0].node_id) {
        setSelected(validation[0].node_id);
        setInspector("node");
      } else setInspector("workflow");
      setTab("canvas");
      closeGrant();
      throw new Error(t("validation"));
    }
    const current = dirty() ? await save() : flow();
    if (!current || disposed || flow()?.id !== owner.id || sequence !== grantSequence) return;
    if (dirty() || reviewed !== JSON.stringify(draft()) || !props.canWrite) throw new Error(t("dirty"));
    const publication = await request<{ version: number }>(`/workflows/${current.id}/publish`, { revision: current.revision, tools, expires_at: expiresAt });
    const latest = await request<Workflow>(`/workflows/${current.id}`);
    if (disposed || flow()?.id !== owner.id) return;
    const editedDuringPublish = reviewed !== JSON.stringify(draft());
    setFlow(latest);
    setBaseRevision(latest.revision);
    if (!editedDuringPublish) setDraft(clone(latest.definition));
    const shouldRun = continueRun && !editedDuringPublish && sequence === grantSequence && panel() === "grant" && props.canWrite && ready() &&
      latest.published_version === publication.version && latest.published_revision === latest.revision;
    if (sequence === grantSequence) closeGrant();
    // Publication and scheduling remain separate. Continue only this explicit run action.
    if (shouldRun) await runNow();
    await refreshList();
  }
  async function runNow(provided?: { entry: string; input: unknown }) {
    if (starterSession()) await save();
    const current = flow();
    if (!current) return;
    if (dirty()) {
      await save();
      if (disposed || flow()?.id !== current.id) return;
      openGrant(true);
      return;
    }
    if (
      !current.published_version ||
      current.published_revision !== current.revision
    ) {
      openGrant(true);
      return;
    }
    if (!provided && (current.definition.input_schema || current.definition.nodes.some(n => n.trigger?.input !== undefined) || current.definition.nodes.filter(n => n.kind === "trigger").length > 1)) { setRunInputOpen(true); return; }
    const pendingKey = `${props.storageKey}:automation-pending-run:${current.id}`;
    type RunIntent = {
      entry?: string;
      input?: unknown;
      request_id: string;
      version: number;
      purpose: string;
      scheduled_at: string;
    };
    const retained = readUIStorageJSON(pendingKey, null) as RunIntent | null;
    const intent = retained ?? {
      ...provided,
      request_id: crypto.randomUUID(),
      version: current.published_version,
      purpose: "test",
      scheduled_at: new Date().toISOString(),
    };
    writeUIStorageJSON(pendingKey, intent);
    const value = await request<Run>(`/workflows/${current.id}/run`, intent);
    writeUIStorageJSON(pendingKey, null);
    setRunInputOpen(false);
    setRun(value);
    setTab("runs");
    await refreshRuns();
  }
  async function design() {
    if (initialComposer()) setTab("canvas");
    if (starterSession() || thread() || editorID() !== flow()?.id) {
      setFlowerMounted(true);
      setFlowerOpen(true);
      return;
    }
    const current = dirty() ? await save() : flow();
    if (!current) return;
    const result = await request<{ thread_id: string }>(
      `/workflows/${current.id}/designer`,
      {},
    );
    if (disposed || flow()?.id !== current.id) return;
    setThread(result.thread_id);
    setFlowerMounted(true);
    setFlowerOpen(true);
  }
  const prepareTurnRoute = createMemo(() => { const owner = editorID(); return () => prepareDesignerTurn(owner); });
  const designerAccepted = createMemo(() => {
    const owner = editorID();
    return (receipt: { thread_id: string }) => {
      if (disposed || !flow() || editorID() !== owner) return;
      setThread(receipt.thread_id);
      removeUIStorageItem(composerKey(flow()!.id));
      void syncCurrent().catch(fail);
    };
  });
  async function prepareDesignerTurn(owner: string) {
    if (editorID() !== owner || disposed || !ready() || !canEdit()) throw new Error(t("loadError"));
    setBusy(true);
    try {
      let current = starterSession() || dirty() ? await save() : flow();
      if (dirty()) current = await save();
      if (!current || disposed || !ready() || !canEdit() || flow()?.id !== current.id) throw new Error(t("loadError"));
      return `${base}/workflows/${current.id}/designer-turns`;
    } finally { if (!disposed) setBusy(false); }
  }
  async function downloadArtifact(runID: string, artifactID: string) {
    const response = await fetchSessionHTTP(
      `${base}/runs/${encodeURIComponent(runID)}/artifacts/${encodeURIComponent(artifactID)}`,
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
    const origin = [...scope(), id].join("/");
    const ids = scope().length ? (current.execution ?? []).filter(node => node.origin === origin).map(node => node.id) : [id];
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
      if (document.hidden) return;
      if (!flow()) { void refreshList(signal).catch(error => { if (!signal.aborted) setLibraryError(error instanceof Error ? error.message : t("loadError")); }); }
      else {
        void refreshRuns(flow()?.id, signal).catch(report);
        if (flowerOpen()) void syncCurrent(signal).catch(report);
      }
    }, 2500);
    onCleanup(() => { controller.abort(); clearInterval(timer); });
  }));
  onCleanup(() => {
    disposed = true;
    refreshSequence++;
  });
  const Field = (p: { label: string; class?: string; children: JSX.Element }) => (
    <label class={`automation-field ${p.class ?? ""}`}>
      <span>{p.label}</span>
      {p.children}
    </label>
  );
  return (
    <div class="automation-workspace" data-automation-workspace>
      <Show
        when={flow()}
        fallback={
          <>
            <header class="redeven-resource-header">
              <h1>{t("title")}</h1>
              <Dropdown
                disabled={!props.canWrite || !ready() || libraryLoading() || !!libraryError() || busy()}
                triggerClass="automation-create-trigger"
                trigger={
                  <>
                    <Plus size={16} />
                    {t("create")}
                  </>
                }
                items={(["blank", "news", "inspection"] as Starter[]).map(
                  (id) => ({ id, label: t(id) }),
                )}
                onSelect={(id) => void action(() => create(id as Starter))}
              />
            </header>
          <section class="automation-library">
            <section class="automation-starters" aria-label={t("startFrom")}>
              <For each={["blank", "news", "inspection"] as Starter[]}>
                {(kind) => (
                  <Button
                    variant="ghost"
                    class="automation-starter"
                    disabled={!props.canWrite || !ready() || libraryLoading() || !!libraryError() || busy()}
                    onClick={() => void action(() => create(kind))}
                  >
                    <AutomationStarterIcon kind={kind} />
                    <span class="automation-starter-copy">
                      <strong>{t(kind)}</strong>
                      <small>
                        {t(kind === "blank" ? "blankHint" : `${kind}Goal`)}
                      </small>
                    </span>
                    <ArrowRight size={16} />
                  </Button>
                )}
              </For>
            </section>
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
                    <article class="automation-library-card">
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
                        <Show when={item.activity}><span class="automation-status" title={(item.active_runs ?? 0) > 0 ? authorizationCopy().active : authorizationCopy().latestRun} data-state={item.activity!.status}>{status(item.activity!.status)}</span></Show>
                        <Show when={!item.activity && Object.values(item.trigger_states ?? {}).some(trigger => trigger.enabled)}><span class="automation-status" data-state="completed">{t("flow.enabled")}</span></Show>
                      </footer>
                    </Button>
                    <div class="automation-card-actions"><Dropdown trigger={<Ellipsis size={17} />} triggerAriaLabel={`${authorizationCopy().actions}: ${item.definition.title}`} triggerClass="automation-card-menu" align="end"
                      disabled={!ready() || busy()} items={[
                        { id: "edit", label: authorizationCopy().edit },
                        { id: "runs", label: t("runs"), disabled: !item.activity },
                        { id: "delete", label: t("delete"), tone: "danger", disabled: !props.canWrite },
                      ]} onSelect={id => {
                        if (id === "delete") { setArchiveTarget(clone(item)); return; }
                        void action(async () => { await open(item); if (flow()?.id !== item.id) return; if (id === "runs") { setTab("runs"); if (item.activity) await selectRun(item.activity.id); } });
                      }} /></div>
                    </article>
                  )}
                </For>
              </div>
            </Show>
            </Show>
          </section>
          </>
        }
      >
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
            value={draft()?.title ?? ""}
            onInput={(e) =>
              edit((d) => {
                d.title = e.currentTarget.value;
              })
            }
            disabled={!props.canWrite || !!flow()?.plugin}
          />
          <Show when={!emptyDraft() || history().length || future().length}>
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
          <Show when={!emptyDraft() || dirty()}><span class="automation-version">
            {dirty()
              ? t("dirty")
              : flow()?.published_version
                ? `${t("published")} · v${flow()?.published_version}`
                : t("draft")}
          </span></Show>
          <div class="automation-toolbar-actions">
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
            <Show when={!emptyDraft() || dirty()}><Button
              variant="ghost"
              size="sm"
              disabled={busy() || !props.canWrite || (!dirty() && !starterSession()) || conflict()}
              onClick={() =>
                void action(async () => {
                  await save();
                })
              }
            >
              {i18n.t("common.actions.save")}
            </Button></Show>
            <Show when={!emptyDraft()}>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy() || !props.canWrite}
              onClick={() => openGrant()}
            >
              <Check size={15} />
              {t("publish")}
            </Button>
            <Show when={draft()?.format !== 2}><Button
              variant="ghost"
              size="sm"
              disabled={busy() || !props.canWrite || !!flow()?.plugin}
              onClick={() => void action(openSchedule)}
            >
              <Clock size={15} />
              {t("schedule")}
            </Button></Show>
            <Button
              variant="ghost"
              size="sm"
              class="automation-primary"
              disabled={busy() || !props.canWrite}
              onClick={() => void action(runNow)}
            >
              <Play size={15} />
              {t("run")}
            </Button>
            </Show>
          </div>
        </header>
        <Show when={conflict()}>
          <div class="automation-conflict" role="status">
            <span>{t("conflict")}</span>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy()}
              onClick={() => void action(reviewChanges)}
            >
              {t("reviewChanges")}
            </Button>
          </div>
        </Show>
        <Show when={!emptyDraft()}>
        <nav class="automation-tabs" aria-label={t("workflow")}>
          <For each={["canvas", "runs", "context", "artifacts"]}>
            {(value) => (
              <Button
                variant="ghost"
                size="sm"
                aria-current={tab() === value ? "page" : undefined}
                onClick={() => setTab(value)}
              >
                {value === "canvas" ? (
                  <Layers size={14} />
                ) : value === "runs" ? (
                  <History size={14} />
                ) : value === "context" ? (
                  <FlowerIcon size={14} />
                ) : (
                  <FileText size={14} />
                )}
                {t(value === "artifacts" && draft()?.format === 2 ? "flow.files" : value)}
                <Show when={value === "runs"}>
                  <span>{runs().length}</span>
                </Show>
              </Button>
            )}
          </For>
          <Show when={tab() !== "canvas"}>
            {" "}
            <Button
              variant="ghost"
              size="sm"
              class="automation-flower-toggle"
              disabled={busy() || !props.canWrite || !!flow()?.plugin}
              onClick={() => void action(design)}
            >
              <FlowerIcon size={16} />
              {t("flower")}
            </Button>
          </Show>
        </nav>
        </Show>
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
              <Show when={scope().length}><nav class="automation-block-breadcrumb"><Button variant="ghost" size="sm" onClick={() => { setScope(scope().slice(0, -1)); setSelected(""); setInspector(""); }}><ChevronLeft size={14} />{t("flow.backToFlow")}</Button><span>{scope().join(" / ")}</span></nav></Show>
              <Show when={`${editorID()}:${scope().join("/")}`} keyed>{(_key) => <AutomationCanvas
                active={tab() === "canvas"}
                legacy={draft()?.format !== 2}
                nested={scope().length > 0}
                nodes={scopedNodes()}
                selected={selected()}
                storageKey={`${props.storageKey}:automation-view:${flow()!.id}:${scope().join("/")}`}
                canEdit={canEdit()}
                t={t}
                status={stateFor}
                triggerEnabled={id => !!flow()?.trigger_states?.[id]?.enabled && flow()?.trigger_states?.[id]?.version === flow()?.published_version}
                onSelect={(id) => {
                  setSelected(id);
                  if (!id && inspector() === "node") setInspector("");
                }}
                onEdit={(id) => {
                  setSelected(id);
                  setInspector("node");
                }}
                onAdd={add}
                onDuplicate={duplicate}
                onRemove={remove}
                onConnect={(source, target) =>
                  editNodes((d) => {
                    const node = d.nodes.find((n) => n.id === target);
                    if (
                      node &&
                      !dependencies(node).includes(source) &&
                      !descendants(d.nodes, target).has(source)
                    )
                      { node.depends_on = [...dependencies(node), source]; if (d.nodes.find(n => n.id === source)?.kind === "condition") node.branches = { ...node.branches, [source]: "true" }; }
                  })
                }
                onDisconnect={(source, target) => editNodes(d => { const node = d.nodes.find(n => n.id === target); if (node) { node.depends_on = dependencies(node).filter(id => id !== source); delete node.branches?.[source]; } })}
                onOpenBlock={enterBlock}
                onReference={(id, reference) => editNodes(d => { const node = d.nodes.find(n => n.id === id); if (node && (node.references?.length ?? 0) < 32) node.references = [...(node.references ?? []), reference]; })}
                onUndo={undo}
                onRedo={redo}
                onLayoutChange={(positions) => {
                  setHistory((h) => [
                    ...h.slice(-49),
                    { ...snapshot(), positions: clone(positions) },
                  ]);
                  setFuture([]);
                }}
                onControl={(control) => {
                  canvasControl = control;
                }}
                onFlower={() => void action(design)}
                flowerDisabled={busy() || !props.canWrite || !!flow()?.plugin}
              />}</Show>
            </div>
            <Show when={tab() === "runs" || tab() === "context"}>
              <section class="automation-results">
                <header class="automation-run-picker">
                  <h2>{t(tab())}</h2>
                  <Show when={runs().length > 0}>
                    <div class="automation-result-actions">
                      <Dropdown triggerAriaLabel={t("runs")} disabled={busy()}
                        triggerClass="automation-delivery-run-trigger" align="end"
                        trigger={<><History size={14} /><span>{run() ? new Date(run()!.scheduled_at).toLocaleString(i18n.locale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : t("runs")}</span><ChevronDown size={13} /></>}
                        items={runs().map((r) => ({ id: r.id, label: `${new Date(r.scheduled_at).toLocaleString(i18n.locale())} · ${status(r.status)} · v${r.definition_version}` }))}
                        value={run()?.id} onSelect={(id) => void action(() => selectRun(id))} />
                      <Button variant="ghost" size="icon" aria-label={t("refresh")} title={t("refresh")}
                        onClick={() => void action(() => refreshRuns())}><RefreshCw size={15} /></Button>
                    </div>
                  </Show>
                </header>
                <Show
                  when={run()}
                  fallback={
                    <Show
                      when={runs().length}
                      fallback={
                        <div class="automation-empty">
                          <History size={28} />
                          <h2>{t("noRuns")}</h2>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={!props.canWrite || busy()}
                            onClick={() => void action(runNow)}
                          >
                            <Play size={14} />
                            {t("run")}
                          </Button>
                        </div>
                      }
                    >
                      <div class="automation-run-list">
                        <For each={runs()}>
                          {(r) => (
                            <Button
                              variant="ghost"
                              class="automation-run-row"
                              onClick={() => void action(() => selectRun(r.id))}
                            >
                              <History size={17} />
                              <span>
                                <strong>
                                  {new Date(r.scheduled_at).toLocaleString(
                                    i18n.locale(),
                                  )}
                                </strong>
                                <small>v{r.definition_version}</small>
                              </span>
                              <span
                                class="automation-status"
                                data-state={r.status}
                              >
                                {status(r.status)}
                              </span>
                              <ArrowRight size={15} />
                            </Button>
                          )}
                        </For>
                      </div>
                    </Show>
                  }
                >
                  {(current) => (
                    <>
                      <header class="automation-run-header">
                        <span
                          class="automation-status"
                          data-state={current().status}
                        >
                          {status(current().status)}
                        </span>
                        <time
                          dateTime={current().scheduled_at}
                          title={current().id}
                        >
                          {new Date(current().scheduled_at).toLocaleString(
                            i18n.locale(),
                          )}
                        </time>
                        <span>
                          {t("basis")} {current().context_revision}
                        </span>
                        <Show when={!terminal(current().status)}>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy() || !props.canWrite}
                            onClick={() =>
                              void action(async () => {
                                setRun(
                                  await request<Run>(
                                    `/runs/${current().id}/cancel`,
                                    {},
                                  ),
                                );
                              })
                            }
                          >
                            <Pause size={14} />
                            {t("stop")}
                          </Button>
                        </Show>
                        <Show
                          when={
                            current().status === "failed" ||
                            current().status === "partial"
                          }
                        >
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy() || !props.canWrite}
                            onClick={() =>
                              void action(async () => {
                                setRun(
                                  await request<Run>(
                                    `/runs/${current().id}/retry`,
                                    {},
                                  ),
                                );
                              })
                            }
                          >
                            {i18n.t("common.actions.retry")}
                          </Button>
                        </Show>
                      </header>
                      <Show when={tab() === "runs"}>
                        <For each={(current().execution ?? current().definition.nodes).slice(0, runNodeLimit())}>
                          {(n) => (
                            <details class="automation-run-group" open>
                              <summary>
                                <NodeIcon kind={n.kind} size={20} /><strong>{n.title}</strong><Show when={n.origin}><small class="automation-run-origin">{n.assigned_item?.label || n.assigned_item?.id || n.origin}{n.iteration ? ` · ${n.iteration}` : ""}</small></Show>
                                <span class="automation-run-count">
                                  {
                                    latestAttempts(current(), n.id).filter(
                                      (a) => a.state === "completed",
                                    ).length
                                  }
                                  /{latestAttempts(current(), n.id).length}
                                </span><ChevronDown size={14} aria-hidden="true" />
                              </summary>
                              <For each={latestAttempts(current(), n.id)}>
                                {(a) => (
                                  <div class="automation-attempt">
                                    <Show when={a.item}><span class="automation-attempt-item">{a.item?.label ?? a.item?.id}</span></Show>
                                    <span
                                      class="automation-status"
                                      data-state={a.state}
                                    >
                                      {status(a.state)}
                                    </span>
                                    <small>
                                      {t("attempt")} {a.number} · {t("basis")}{" "}
                                      {a.context_revision}
                                    </small>
                                    <Show when={a.state === "unknown"}>
                                      <p class="automation-unknown-help">
                                        {t("unknownHelp")}
                                      </p>
                                    </Show>
                                    <Show when={a.error}>
                                      <code>{a.error}</code>
                                    </Show>
                                    <Show when={a.state === "review"}>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={!props.canWrite || busy()}
                                        onClick={() =>
                                          void action(async () => {
                                            setRun(
                                              await request<Run>(
                                                `/runs/${current().id}/${current().definition.format === 2 ? "resume" : "approve"}`,
                                                { attempt_id: a.id },
                                              ),
                                            );
                                          })
                                        }
                                      >
                                        {t(current().definition.format === 2 ? "flow.resume" : "approve")}
                                      </Button>
                                    </Show>
                                    <Show when={a.thread_id}>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={busy()}
                                        onClick={() =>
                                          void action(async () => {
                                            const receipt = await request(
                                              `/runs/${current().id}/attempts/${a.id}/context`,
                                            );
                                            setReceipts((v) => ({
                                              ...v,
                                              [a.id]: receipt,
                                            }));
                                          })
                                        }
                                      >
                                        {t("contextReceipt")}
                                      </Button>
                                      <Show when={receipts()[a.id]}>
                                        <pre class="automation-receipt" tabIndex={0}>
                                          {JSON.stringify(
                                            receipts()[a.id],
                                            null,
                                            2,
                                          )}
                                        </pre>
                                      </Show>
                                    </Show>
                                    <Show when={a.result !== undefined}>
                                      <details class="automation-result-detail">
                                        <summary>{t("result")}</summary>
                                        <pre tabIndex={0}>
                                          {JSON.stringify(a.result, null, 2)}
                                        </pre>
                                      </details>
                                    </Show>
                                  </div>
                                )}
                              </For>
                            </details>
                          )}
                        </For>
                        <Show when={(current().execution ?? current().definition.nodes).length > runNodeLimit()}><Button variant="ghost" onClick={() => setRunNodeLimit(value => value + 100)}>{t("expand")}</Button></Show>
                      </Show>
                      <Show when={tab() === "context"}>
                        <div class="automation-context-list">
                          <For each={current().contributions}>
                            {(c) => (
                              <article
                                classList={{
                                  "automation-invalidated": c.invalidated,
                                }}
                              >
                                <header>
                                  <strong>
                                    {(current().execution ?? current().definition.nodes).find(
                                      (n) => n.id === c.node_id,
                                    )?.title ??
                                      c.node_id ??
                                      t("requirement")}
                                  </strong>
                                  <span>
                                    r{c.revision} ← r{c.basis}
                                  </span>
                                  <Show when={c.invalidated}>
                                    <span>{t("invalidated")}</span>
                                  </Show>
                                </header>
                                <p>{c.text}</p>
                                <Show when={c.data !== undefined}>
                                  <details class="automation-result-detail">
                                    <summary>{t("result")}</summary>
                                    <pre tabIndex={0}>{JSON.stringify(c.data, null, 2)}</pre>
                                  </details>
                                </Show>
                              </article>
                            )}
                          </For>
                        </div>
                        <Show when={!terminal(current().status)}>
                          <Field label={t("requirement")}>
                            <textarea
                              rows={3}
                              value={requirement()}
                              onInput={(e) =>
                                setRequirement(e.currentTarget.value)
                              }
                            />
                          </Field>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={
                              !props.canWrite || !requirement().trim() || busy()
                            }
                            onClick={() =>
                              void action(async () => {
                                setRun(
                                  await request<Run>(
                                    `/runs/${current().id}/contribute`,
                                    {
                                      id: crypto.randomUUID(),
                                      text: requirement(),
                                      basis: current().context_revision,
                                    },
                                  ),
                                );
                                setRequirement("");
                              })
                            }
                          >
                            {t("contribute")}
                          </Button>
                        </Show>
                      </Show>

                    </>
                  )}
                </Show>
              </section>
            </Show>
            <Show when={tab() === "artifacts"}>
              <Show when={draft()?.format === 2} fallback={<AutomationArtifacts runs={runs()} run={run()} locale={i18n.locale()}
                busy={busy()} canDesign={props.canWrite && !flow()?.plugin}
                t={t} onSelectRun={(id) => void action(() => selectRun(id))}
                onRefresh={() => void action(() => refreshRuns())}
                onDesign={() => void action(design)}
                onDownload={(runID, artifactID) => void action(() => downloadArtifact(runID, artifactID))} />}><AutomationRunFiles ready={ready()} onPreview={props.previewFile} runs={runs()} run={run()} t={t} onSelect={id => void action(() => selectRun(id))} onOpen={props.openFiles} /></Show>
            </Show>
          </main>
          <Show when={displayedInspector()} keyed>
            <FloatingWindow
              open={inspectorOpen()}
              onOpenChange={(open) => {
                if (!open) setInspector("");
              }}
              boundary={boundary()}
              title={t(displayedInspector() === "workflow" ? "settings" : "editStep")}
              titleIcon={
                displayedInspector() === "workflow" ? (
                  <SlidersHorizontal size={15} />
                ) : undefined
              }
              titleContent={
                displayedInspector() === "node" ? (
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
                ) : undefined
              }
              maximizable={false}
              defaultPosition={{
                x: Math.max(16, (boundary()?.clientWidth || 1200) - 424),
                y: 16,
              }}
              defaultSize={{ width: 392, height: displayedInspector() === "workflow" ? 460 : 590 }}
              minSize={{ width: 280, height: 280 }}
              compactBelow={560}
              viewportInsets={{ top: 12, right: 12, left: 12, bottom: 84 }}
              labels={{
                close: t("close"),
                maximize: t("expand"),
                restore: t("restore"),
              }}
              class="automation-inspector-window"
              zIndex={20}
            >
              <aside class="automation-editor">
                <fieldset
                  class="automation-editor-fields"
                  disabled={!props.canWrite}
                >
                  <Show when={displayedInspector() === "node" && inspectedNode()}>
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
                                                  data: JSON.parse(value),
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
                                      equals: JSON.parse(value),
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
                        <AutomationControlEditor draftValue={field => jsonDrafts()[`${[...scope(), selected()].join("/")}:generic:${field}`]} onDraft={(field, value) => setJSONDrafts(current => ({ ...current, [`${[...scope(), selected()].join("/")}:generic:${field}`]: value }))} onValidity={(field, invalid) => setJSONErrors(current => ({ ...current, [`${[...scope(), selected()].join("/")}:generic:${field}`]: invalid }))} tools={options().tools ?? []} node={inspectedNode()!} nodes={scopedNodes()} disabled={!canEdit()} t={t} onChange={patchNode} onOpenBlock={() => enterBlock(selected())} canActivate={!dirty() && !!flow()?.published_version && canEdit()} triggerEnabled={!!flow()?.trigger_states?.[selected()]?.enabled} onTrigger={enabled => void action(async () => {
                          const current = flow()!, target = inspectedNode()!;
                          if (target.trigger?.cadence && enabled) {
                            const prior = await request<Schedule | null>(`/workflows/${current.id}/trigger-schedule/${target.id}`);
                            await request(`/workflows/${current.id}/schedule`, { trigger_id: target.id, version: current.published_version, revision: prior?.revision ?? 0, cadence: target.trigger.cadence, overlap: target.trigger.overlap, missed: "latest", queue_limit: target.trigger.queue_limit, enabled });
                          } else await request(`/workflows/${current.id}/triggers/${target.id}/enable`, { version: current.published_version, enabled });
                          setFlow(await request<Workflow>(`/workflows/${current.id}`));
                        })} />
                      </Show>
                      <div class="automation-step-connections">
                        <div class="automation-property-label">
                          <Link2 size={14} />
                          <span>{t("dependencies")}</span>
                        </div>
                        <div class="automation-dependency-chips">
                          <For each={inspectedNode()?.depends_on}>
                            {(id) => {
                              const dependency = () =>
                                scopedNodes().find((n) => n.id === id);
                              return (
                                <span class="automation-dependency-chip">
                                  <NodeIcon
                                    kind={dependency()?.kind ?? "agent"}
                                    size={13}
                                  />
                                  <span>{dependency()?.title}</span>
                                </span>
                              );
                            }}
                          </For>
                          <Dropdown
                            triggerClass="automation-dependency-add"
                            triggerAriaLabel={t("dependencies")}
                            disabled={!canEdit() || inspectedNode()?.kind === "trigger"}
                            trigger={<Plus size={14} />}
                            items={() =>
                              scopedNodes()
                                .filter(
                                  (n) =>
                                    !descendants(
                                      scopedNodes(),
                                      selected(),
                                    ).has(n.id),
                                )
                                .map((other) => ({
                                  id: other.id,
                                  label: other.title,
                                  keepOpen: true,
                                  icon: () =>
                                    dependencies(inspectedNode()).includes(other.id) ? (
                                      <Check size={14} />
                                    ) : (
                                      <NodeIcon kind={other.kind} size={14} />
                                    ),
                                }))
                            }
                            onSelect={(id) => {
                              const current = inspectedNode()!;
                              const removing = dependencies(current).includes(id);
                              const branches = { ...current.branches };
                              if (removing) delete branches[id];
                              else if (scopedNodes().find(node => node.id === id)?.kind === "condition") branches[id] = "true";
                              patchNode({ depends_on: removing ? dependencies(current).filter(value => value !== id) : [...dependencies(current), id], branches });
                            }}
                          />
                        </div>
                      </div>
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
                      <div class="automation-step-footer">
                        <Button
                          variant="ghost-destructive"
                          size="icon"
                          aria-label={t("remove")}
                          title={t("remove")}
                          disabled={
                            !props.canWrite
                          }
                          onClick={() => remove()}
                        >
                          <Trash2 size={15} />
                        </Button>
                      </div>
                    </fieldset>
                  </Show>
                  <Show when={displayedInspector() === "workflow"}>
                    <AutomationWorkflowSettings definition={draft()!} models={options().models}
                      canWrite={props.canWrite} pluginLocked={!!flow()?.plugin} t={t}
                      onEdit={edit} selectDirectory={props.selectDirectory}
                      onFlower={() => { setInspector(""); void action(design); }} />
                  </Show>
                </fieldset>
              </aside>
            </FloatingWindow>
          </Show>
          <Show when={flowerMounted() && props.renderFlower}>
            <AutomationFlowerPanel threadID={thread()} workflowID={editorID()} prepareTurnRoute={prepareTurnRoute()}
              open={flowerOpen()} canvasActive={tab() === "canvas"} onOpenChange={setFlowerOpen} boundary={boundary()}
              initialComposer={initialComposer()} locale={i18n.locale()} t={t}
              onDraftPresence={present => { const session = starterSession(); if (present && session) writeUIStorageJSON(starterKey(session.kind), { session, definition: draft() }); }}
              onChanged={designerAccepted()} renderSurface={props.renderFlower!} />
          </Show>
          <Show when={displayedPanel()} keyed>
            <FloatingWindow
              open={!!panel()}
              onOpenChange={(open) => {
                if (!open) closeGrant();
              }}
              boundary={boundary()}
              title={displayedPanel() === "grant" && displayedRunAfterGrant() ? t("run") : t(displayedPanel())}
              titleIcon={
                displayedPanel() === "schedule" ? (
                  <Clock size={16} />
                ) : (
                  <Check size={16} />
                )
              }
              defaultPosition={{
                x: Math.max(16, (boundary()?.clientWidth || 1200) - (displayedPanel() === "reviewChanges" ? 644 : 432)),
                y: 16,
              }}
              defaultSize={{ width: displayedPanel() === "reviewChanges" ? 620 : 408, height: 580 }}
              minSize={{ width: 300, height: 300 }}
              compactBelow={560}
              viewportInsets={{ top: 12, right: 12, left: 12, bottom: 12 }}
              labels={{
                close: t("close"),
                maximize: t("expand"),
                restore: t("restore"),
              }}
              class="automation-control-window"
              maximizable={false}
              footer={
                displayedPanel() === "grant" ? (
                  <div class="automation-panel-footer">
                    <Button
                      variant="default"
                      size="sm"
                      class="automation-panel-primary"
                      disabled={busy() || !props.canWrite}
                      onClick={() => void action(publish)}
                    >
                      {displayedRunAfterGrant() ? authorizationCopy().authorizeRun : t("publish")}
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
                        busy() ||
                        !props.canWrite ||
                        !flow()?.published_version ||
                        flow()?.published_revision !== flow()?.revision ||
                        dirty()
                      }
                      onClick={() => void action(() => saveSchedule(true))}
                    >
                      {t("enable")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={
                        busy() || !props.canWrite || !schedule().enabled
                      }
                      onClick={() => void action(() => saveSchedule(false))}
                    >
                      {t("pause")}
                    </Button>
                  </div>
                ) : displayedPanel() === "reviewChanges" ? (
                    <div class="automation-panel-footer">
                    <Button
                      variant="default"
                      size="sm"
                      class="automation-panel-primary"
                      disabled={busy() || !props.canWrite}
                      onClick={() => resolveConflict(false)}
                    >
                      {t("keepDraft")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy() || !props.canWrite}
                      onClick={() => resolveConflict(true)}
                    >
                      {t("useSaved")}
                    </Button>
                    </div>
                ) : undefined
              }
              zIndex={30}
            >
              <aside class="automation-side-panel">
                <Show when={displayedPanel() === "reviewChanges" && reviewedWorkflow() && reviewedDraft()}>
                  <div class="automation-panel-content automation-conflict-review">
                    <p>{t("conflictHelp")}</p>
                    <AutomationRevisionReview saved={reviewedWorkflow()!.definition} draft={reviewedDraft()!.definition}
                      savedRevision={reviewedWorkflow()!.revision} draftRevision={reviewedDraft()!.revision} t={t} />

                  </div>
                </Show>
                <Show when={displayedPanel() === "grant"}>
                  <div class="automation-panel-content automation-control-sheet"><fieldset class="automation-sheet-fields" disabled={!props.canWrite || busy()}>
                    <h2 class="automation-panel-title">{draft()?.title}</h2>
                    <p class="automation-panel-intro">{displayedRunAfterGrant() ? authorizationCopy().runHelp : authorizationCopy().publishHelp}</p>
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
                      <div>
                        <dt>{t("directory")}</dt>
                        <dd>{draft()?.working_directory || "—"}</dd>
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
                      <AutomationAuthorization tools={options().tools ?? []} selected={allowedTools().split(",").map(value => value.trim()).filter(Boolean)}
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
                  </fieldset></div>
                </Show>
                <Show when={displayedPanel() === "schedule"}>
                  <div class="automation-panel-content automation-control-sheet"><fieldset class="automation-sheet-fields" disabled={!props.canWrite}>
                    <h2 class="automation-panel-title">{draft()?.title}</h2>
                    <div
                      class="automation-cadence"
                      role="group"
                      aria-label={t("schedule")}
                    >
                      <For each={["daily", "interval", "completion"]}>
                        {(kind) => (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-pressed={schedule().cadence.kind === kind}
                            onClick={() =>
                              setSchedule((s) => ({
                                ...s,
                                cadence:
                                  kind === "daily"
                                    ? {
                                        kind,
                                        timezone:
                                          Intl.DateTimeFormat().resolvedOptions()
                                            .timeZone,
                                        hour: 8,
                                        minute: 0,
                                      }
                                    : { kind, interval_ms: 3600000 },
                              }))
                            }
                          >
                            {kind === "daily" ? (
                              <Sun size={17} />
                            ) : kind === "interval" ? (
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
                      when={schedule().cadence.kind === "daily"}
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
                          value={`${String(schedule().cadence.hour ?? 8).padStart(2, "0")}:${String(schedule().cadence.minute ?? 0).padStart(2, "0")}`}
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
            </FloatingWindow>
          </Show>
          <AutomationRunInput open={runInputOpen()} busy={busy()} definition={draft()} t={t} onClose={() => setRunInputOpen(false)} onRun={(entry, input) => void action(() => runNow({ entry, input }))} />

        </div>
      </Show>
      <DialogPlacementProvider mode="global"><Dialog open={!!archiveTarget()} closeLabel={t("close")} onOpenChange={open => { if (!open) setArchiveTarget(undefined); }} title={t("delete")}
        footer={<div class="automation-confirm-actions"><Button variant="ghost" disabled={busy()} onClick={() => setArchiveTarget(undefined)}>{i18n.t("common.actions.cancel")}</Button>
          <Button variant="destructive" disabled={busy() || !props.canWrite || !ready()} onClick={() => void action(async () => {
            const target = archiveTarget(); if (!target) return;
            await request(`/workflows/${target.id}/archive`, { revision: target.revision });
            writeUIStorageJSON(cacheKey(target.id), null);
            setArchiveTarget(undefined);
            if (flow()?.id === target.id) { setFlow(undefined); setDraft(undefined); closeGrant(); }
            await refreshList();
          })}>{t("delete")}</Button></div>}>
        <div class="automation-confirm-copy"><strong>{archiveTarget()?.definition.title}</strong><p>{t("deleteHelp")}</p></div>
      </Dialog></DialogPlacementProvider>
      <Show when={issues().length}>
        <div class="automation-validation" role="status"><span>{t("validation")}</span>
          <For each={issues()}>
            {(issue) => (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (issue.node_id) {
                    setSelected(issue.node_id);
                    setInspector("node");
                  } else setInspector("workflow");
                  setTab("canvas");
                }}
              >
                {draft()?.nodes.find((n) => n.id === issue.node_id)?.title ??
                  t("workflow")}{" "}
                · {t(({ working_directory: "directory", max_concurrent: "concurrency", timeout_seconds: "timeout", output_schema: "outputFormat", depends_on: "dependencies", nodes: "canvas" } as Record<string, string>)[issue.field] ?? issue.field)}
              </Button>
            )}
          </For>
        </div>
      </Show>
      <Show when={error()}>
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
      <Show when={busy()}>
        <div
          class="automation-progress"
          role="status"
          aria-label={t("waiting")}
        />
      </Show>
    </div>
  );
}
