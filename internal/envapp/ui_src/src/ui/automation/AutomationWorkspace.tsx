import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from "solid-js";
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
} from "lucide-solid";
import {
  Button,
  FloatingWindow,
  Dropdown,
} from "@floegence/floe-webapp-core/ui";
import { FlowerIcon } from "../icons/FlowerIcon";
import {
  AutomationCanvas,
  FlowThumbnail,
  NodeIcon,
  nodeKinds,
  type CanvasControl,
  type Point,
} from "./AutomationCanvas";
import { useI18n } from "../i18n";
import {
  request,
  descendants,
  latestAttempts,
  reportDocument,
  base,
  type Workflow,
  type Definition,
  type FlowNode,
  type Run,
  type RunSummary,
  type Schedule,
} from "./api";
import { readUIStorageJSON, writeUIStorageJSON } from "../services/uiStorage";
import { fetchSessionHTTP } from "../services/sessionHTTP";
import { LocalApiError, readApiJSONResponse } from "../services/localApi";
import "./automation.css";
import { starterDefinition, type Starter } from "./templates";
import { automationText } from "./messages";

export type AutomationWorkspaceProps = {
  canWrite: boolean;
  storageKey: string;
  defaultDirectory?: string;
  selectDirectory?: (current: string, onSelect: (path: string) => void) => void;
  renderFlower?: (
    threadID: string,
    workflowID: string,
    onChanged: () => void,
    visible: () => boolean,
  ) => JSX.Element;
};
const terminal = (state: string) =>
  ["completed", "failed", "partial", "canceled"].includes(state);
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export function AutomationWorkspace(props: AutomationWorkspaceProps) {
  const i18n = useI18n(),
    t = (key: string) => automationText(i18n.locale(), key);
  const [flows, setFlows] = createSignal<Workflow[]>([]),
    [flow, setFlow] = createSignal<Workflow>(),
    [draft, setDraft] = createSignal<Definition>();
  const [options, setOptions] = createSignal<{
    models: { id: string; label?: string }[];
    default_directory: string;
  }>({ models: [], default_directory: props.defaultDirectory ?? "" });
  const [issues, setIssues] = createSignal<
    { node_id?: string; field: string; code: string }[]
  >([]);
  const [receipts, setReceipts] = createSignal<Record<string, unknown>>({});
  const [filter, setFilter] = createSignal("all");
  const [inspector, setInspector] = createSignal<"node" | "workflow" | "">("");
  const [flowerOpen, setFlowerOpen] = createSignal(false);
  const [boundary, setBoundary] = createSignal<HTMLDivElement>();
  let canvasControl: CanvasControl | undefined;
  const [baseRevision, setBaseRevision] = createSignal(0);
  const [conflict, setConflict] = createSignal(false);
  const [reviewedWorkflow, setReviewedWorkflow] = createSignal<Workflow>();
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
  };
  const snapshot = (definition = draft()!): EditSnapshot => ({
    definition: clone(definition),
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
      "web_search_pages, web_fetch",
    ),
    [expires, setExpires] = createSignal(
      new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    ),
    [requirement, setRequirement] = createSignal("");
  const [archiveConfirm, setArchiveConfirm] = createSignal(false);
  const [intervalUnit, setIntervalUnit] = createSignal(3600000);
  const [preview, setPreview] = createSignal<string[]>([]);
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
  const node = createMemo(() =>
    draft()?.nodes.find((n) => n.id === selected()),
  );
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
          (filter() === "draft"
            ? f.published_revision !== f.revision
            : f.published_revision === f.revision)) &&
        f.definition.title
          .toLocaleLowerCase()
          .includes(search().toLocaleLowerCase()),
    ),
  );
  let disposed = false,
    refreshSequence = 0,
    runSelectionSequence = 0;
  const cacheKey = (id: string) => `${props.storageKey}:automation-draft:${id}`;
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : t("loadError"));
  const action = async (fn: () => Promise<void>) => {
    if (busy()) return;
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
  async function refreshList() {
    const items = await request<Workflow[]>("/workflows");
    if (!disposed) setFlows(items);
  }
  async function refreshRuns(id = flow()?.id) {
    if (!id) return;
    const list = await request<RunSummary[]>(`/workflows/${id}/runs`);
    if (flow()?.id !== id || disposed) return;
    setRuns(list);
    const active = run();
    if (
      active &&
      list.find((r) => r.id === active.id)?.revision !== active.revision
    ) {
      const updated = await request<Run>(`/runs/${active.id}`);
      if (
        !disposed &&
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
  async function open(item: Workflow) {
    const sequence = ++refreshSequence;
    runSelectionSequence++;
    setFlow(item);
    const cached = readUIStorageJSON(cacheKey(item.id), null) as {
      revision?: number;
      definition?: Definition;
    } | null;
    setBaseRevision(cached?.revision ?? item.revision);
    setDraft(clone(cached?.definition ?? item.definition));
    const openingDefinition = JSON.stringify(draft());
    setAllowedTools(item.plugin ? "" : "web_search_pages, web_fetch");
    setArchiveConfirm(false);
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
  }
  createEffect(() => {
    const current = flow(),
      value = draft();
    if (current && value && dirty())
      writeUIStorageJSON(cacheKey(current.id), {
        revision: baseRevision(),
        definition: value,
      });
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
  function clearJSONDrafts(
    matches: (field: string) => boolean,
    nodeID = selected(),
  ) {
    const keep = ([key]: [string, unknown]) =>
      !key.startsWith(`${nodeID}:`) || !matches(key.slice(nodeID.length + 1));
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
    edit((d) => {
      const i = d.nodes.findIndex((n) => n.id === selected());
      if (i >= 0) d.nodes[i] = { ...d.nodes[i], ...patch };
    });
  }
  function undo() {
    const h = history();
    if (!h.length) return;
    setFuture((f) => [snapshot(), ...f]);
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
    setReviewedWorkflow(undefined);
    setPanel("");
    setError("");
  }
  async function syncCurrent() {
    const id = flow()?.id;
    if (!id) return;
    const latest = await request<Workflow>(`/workflows/${id}`);
    if (disposed || flow()?.id !== id) return;
    if (latest.revision === flow()?.revision) return;
    if (dirty()) {
      setConflict(true);
      return;
    }
    setFlow(latest);
    setBaseRevision(latest.revision);
    setDraft(clone(latest.definition));
    await refreshList();
  }
  async function create(starter: Starter = "blank") {
    const d = starterDefinition(
      starter,
      t,
      options().models[0]?.id ?? "",
      options().default_directory,
    );
    const pendingKey = `${props.storageKey}:automation-pending-create`;
    const intent = (readUIStorageJSON(pendingKey, null) as {
      request_id: string;
      definition: Definition;
    } | null) ?? { request_id: crypto.randomUUID(), definition: d };
    writeUIStorageJSON(pendingKey, intent);
    const result = await request<Workflow>("/workflows", intent);
    writeUIStorageJSON(pendingKey, null);
    await refreshList();
    await open(result);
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
    if (kind === "agent" || kind === "parallel") {
      base.instruction = "";
      base.output_schema = { type: "object" };
    }
    if (kind === "parallel") {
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
    kind: FlowNode["kind"] = "agent",
    after?: string,
    point?: { x: number; y: number },
  ) {
    if (!props.canWrite || flow()?.plugin) return;
    const id = `step_${crypto.randomUUID().slice(0, 8)}`;
    edit((d) => d.nodes.push(newNode(kind, id, after)));
    canvasControl?.place(id, point);
    setSelected(id);
    setInspector("node");
  }
  function duplicate(id: string) {
    const source = draft()?.nodes.find((n) => n.id === id);
    if (!source || !props.canWrite || flow()?.plugin) return;
    const copy = {
      ...clone(source),
      id: `step_${crypto.randomUUID().slice(0, 8)}`,
      title: `${source.title} · ${t("copy")}`,
    };
    edit((d) => d.nodes.push(copy));
    canvasControl?.place(copy.id);
    setSelected(copy.id);
    setInspector("node");
  }
  function remove(id = selected()) {
    if (!props.canWrite || flow()?.plugin || (draft()?.nodes.length ?? 0) < 2)
      return;
    edit((d) => {
      d.nodes = d.nodes
        .filter((n) => n.id !== id)
        .map((n) => ({
          ...n,
          depends_on: n.depends_on.filter((p) => p !== id),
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
      ...newNode(kind, original.id, original.depends_on[0]),
      title: original.title,
      depends_on: original.depends_on,
    };
    edit((d) => {
      d.nodes[d.nodes.findIndex((n) => n.id === base.id)] = base;
    });
    clearJSONDrafts(() => true);
  }
  const parameters = () =>
    (node()?.parameters && typeof node()?.parameters === "object"
      ? node()?.parameters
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
    const validation = await request<
      { node_id?: string; field: string; code: string }[]
    >(`/workflows/${flow()!.id}/validate`, { definition: draft() });
    setIssues(validation);
    if (validation.length) {
      if (validation[0].node_id) {
        setSelected(validation[0].node_id);
        setInspector("node");
      } else setInspector("workflow");
      setTab("canvas");
      setPanel("");
      throw new Error(t("validation"));
    }
    const current = dirty() ? await save() : flow();
    if (!current) return;
    if (dirty()) throw new Error(t("dirty"));
    await request(`/workflows/${current.id}/publish`, {
      revision: current.revision,
      tools: allowedTools()
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      expires_at: new Date(`${expires()}T23:59:59`).toISOString(),
    });
    const latest = await request<Workflow>(`/workflows/${current.id}`);
    const editedDuringPublish =
      JSON.stringify(draft()) !== JSON.stringify(current.definition);
    setFlow(latest);
    setBaseRevision(latest.revision);
    if (!editedDuringPublish) setDraft(clone(latest.definition));
    setPanel("");
    await refreshList();
  }
  async function runNow() {
    const current = flow();
    if (!current) return;
    if (dirty()) {
      await save();
      setPanel("grant");
      return;
    }
    if (
      !current.published_version ||
      current.published_revision !== current.revision
    ) {
      setPanel("grant");
      return;
    }
    const pendingKey = `${props.storageKey}:automation-pending-run:${current.id}`;
    type RunIntent = {
      request_id: string;
      version: number;
      purpose: string;
      scheduled_at: string;
    };
    const retained = readUIStorageJSON(pendingKey, null) as RunIntent | null;
    const intent = retained ?? {
      request_id: crypto.randomUUID(),
      version: current.published_version,
      purpose: "test",
      scheduled_at: new Date().toISOString(),
    };
    writeUIStorageJSON(pendingKey, intent);
    const value = await request<Run>(`/workflows/${current.id}/run`, intent);
    writeUIStorageJSON(pendingKey, null);
    setRun(value);
    setTab("runs");
    await refreshRuns();
  }
  async function design() {
    if (thread()) {
      setFlowerOpen(true);
      return;
    }
    const current = dirty() ? await save() : flow();
    if (!current) return;
    const result = await request<{ thread_id: string }>(
      `/workflows/${current.id}/designer`,
      {},
    );
    setThread(result.thread_id);
    setFlowerOpen(true);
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
    const values = latestAttempts(current, id);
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
  onMount(() => {
    void request<{
      models: { id: string; label?: string }[];
      default_directory: string;
    }>("/options")
      .then(setOptions)
      .catch(fail);
    void refreshList().catch(fail);
    const timer = setInterval(() => {
      if (flow() && !document.hidden) {
        void refreshRuns().catch(fail);
        if (flowerOpen()) void syncCurrent().catch(fail);
      }
    }, 2500);
    onCleanup(() => clearInterval(timer));
  });
  onCleanup(() => {
    disposed = true;
    refreshSequence++;
  });
  const Field = (p: { label: string; children: JSX.Element }) => (
    <label class="automation-field">
      <span>{p.label}</span>
      {p.children}
    </label>
  );
  return (
    <div class="automation-workspace" data-automation-workspace>
      <Show
        when={flow()}
        fallback={
          <section class="automation-library">
            <header class="automation-library-header">
              <div>
                <span class="automation-eyebrow">
                  <CalendarDays size={15} />
                  {t("libraryEyebrow")}
                </span>
                <h1>{t("title")}</h1>
                <p>{t("libraryIntro")}</p>
              </div>
              <Dropdown
                disabled={!props.canWrite || busy()}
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
            <section class="automation-starters" aria-label={t("startFrom")}>
              <For each={["blank", "news", "inspection"] as Starter[]}>
                {(kind) => (
                  <Button
                    variant="ghost"
                    class="automation-starter"
                    disabled={!props.canWrite || busy()}
                    onClick={() => void action(() => create(kind))}
                  >
                    <NodeIcon
                      kind={
                        kind === "news"
                          ? "render"
                          : kind === "inspection"
                            ? "parallel"
                            : "agent"
                      }
                      size={22}
                    />
                    <span>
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
                <For each={["all", "published", "draft"]}>
                  {(value) => (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-pressed={filter() === value}
                      onClick={() => setFilter(value)}
                    >
                      {t(value)}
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
                    <Button
                      variant="ghost"
                      class="automation-flow-card"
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
                            : t("draft")}
                        </span>
                        <ArrowRight size={15} />
                      </footer>
                    </Button>
                  )}
                </For>
              </div>
            </Show>
          </section>
        }
      >
        <header class="automation-toolbar">
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("close")}
            disabled={busy()}
            onClick={() => {
              refreshSequence++;
              setFlow(undefined);
              setDraft(undefined);
              setPanel("");
              setFlowerOpen(false);
            }}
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
          <span class="automation-version">
            {dirty()
              ? t("dirty")
              : flow()?.published_version
                ? `${t("published")} · v${flow()?.published_version}`
                : t("draft")}
          </span>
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
            <Button
              variant="ghost"
              size="sm"
              disabled={busy() || !props.canWrite || !dirty() || conflict()}
              onClick={() =>
                void action(async () => {
                  await save();
                })
              }
            >
              {i18n.t("common.actions.save")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy() || !props.canWrite}
              onClick={() => setPanel("grant")}
            >
              <Check size={15} />
              {t("publish")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy() || !props.canWrite || !!flow()?.plugin}
              onClick={() => void action(openSchedule)}
            >
              <Clock size={15} />
              {t("schedule")}
            </Button>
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
                {t(value)}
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
              <AutomationCanvas
                active={tab() === "canvas"}
                nodes={draft()?.nodes ?? []}
                selected={selected()}
                storageKey={`${props.storageKey}:automation-view:${flow()!.id}`}
                canEdit={canEdit()}
                t={t}
                status={stateFor}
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
                  edit((d) => {
                    const node = d.nodes.find((n) => n.id === target);
                    if (
                      node &&
                      !node.depends_on.includes(source) &&
                      !descendants(d.nodes, target).has(source)
                    )
                      node.depends_on.push(source);
                  })
                }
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
              />
            </div>
            <Show when={tab() !== "canvas"}>
              <section class="automation-results">
                <div class="automation-run-picker">
                  <select
                    aria-label={t("runs")}
                    disabled={busy()}
                    value={run()?.id ?? ""}
                    onChange={(e) =>
                      void action(() => selectRun(e.currentTarget.value))
                    }
                  >
                    <option value="">{t("runs")}</option>
                    <For each={runs()}>
                      {(r) => (
                        <option value={r.id}>
                          {new Date(r.scheduled_at).toLocaleString(
                            i18n.locale(),
                          )}{" "}
                          · {status(r.status)} · v{r.definition_version}
                        </option>
                      )}
                    </For>
                  </select>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("refresh")}
                    onClick={() => void action(() => refreshRuns())}
                  >
                    {t("refresh")}
                  </Button>
                </div>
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
                        <For each={current().definition.nodes}>
                          {(n) => (
                            <details class="automation-run-group" open>
                              <summary>
                                <strong>{n.title}</strong>
                                <span>
                                  {
                                    latestAttempts(current(), n.id).filter(
                                      (a) => a.state === "completed",
                                    ).length
                                  }
                                  /{latestAttempts(current(), n.id).length}
                                </span>
                              </summary>
                              <For each={latestAttempts(current(), n.id)}>
                                {(a) => (
                                  <div class="automation-attempt">
                                    <span>{a.item?.label ?? n.title}</span>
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
                                                `/runs/${current().id}/approve`,
                                                { attempt_id: a.id },
                                              ),
                                            );
                                          })
                                        }
                                      >
                                        {t("approve")}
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
                                        <pre>
                                          {JSON.stringify(
                                            receipts()[a.id],
                                            null,
                                            2,
                                          )}
                                        </pre>
                                      </Show>
                                    </Show>
                                    <Show when={a.result !== undefined}>
                                      <details>
                                        <summary>{t("result")}</summary>
                                        <pre>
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
                                    {current().definition.nodes.find(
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
                                  <details>
                                    <summary>{t("result")}</summary>
                                    <pre>{JSON.stringify(c.data, null, 2)}</pre>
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
                      <Show when={tab() === "artifacts"}>
                        <Show
                          when={current().artifacts.length}
                          fallback={
                            <p class="automation-empty">{t("noArtifacts")}</p>
                          }
                        >
                          <For each={current().artifacts}>
                            {(a) => (
                              <article
                                class="automation-artifact"
                                classList={{
                                  "automation-invalidated": a.invalidated,
                                }}
                              >
                                <header>
                                  <FileText size={18} />
                                  <Show when={a.invalidated}>
                                    <span>{t("invalidated")}</span>
                                  </Show>
                                  <strong>
                                    {
                                      current().definition.nodes.find(
                                        (n) => n.id === a.node_id,
                                      )?.title
                                    }
                                  </strong>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    disabled={busy()}
                                    onClick={() =>
                                      void action(() =>
                                        downloadArtifact(current().id, a.id),
                                      )
                                    }
                                  >
                                    {t("download")}
                                  </Button>
                                </header>
                                <iframe
                                  title={t("artifacts")}
                                  sandbox=""
                                  referrerPolicy="no-referrer"
                                  srcdoc={reportDocument(a.content)}
                                />
                                <footer>
                                  <code>SHA-256 {a.digest}</code>
                                  <span>
                                    {t("basis")} {a.context_revision}
                                  </span>
                                </footer>
                              </article>
                            )}
                          </For>
                        </Show>
                      </Show>
                    </>
                  )}
                </Show>
              </section>
            </Show>
          </main>
          <Show when={inspector()}>
            <FloatingWindow
              open={!!inspector() && !panel() && tab() === "canvas"}
              onOpenChange={(open) => {
                if (!open) setInspector("");
              }}
              boundary={boundary()}
              title={t(inspector() === "workflow" ? "settings" : "editStep")}
              titleIcon={
                inspector() === "workflow" ? (
                  <SlidersHorizontal size={15} />
                ) : undefined
              }
              titleContent={
                inspector() === "node" ? (
                  <Dropdown
                    triggerAriaLabel={t("kind")}
                    disabled={!canEdit()}
                    triggerClass="automation-node-type-trigger"
                    trigger={
                      <>
                        <NodeIcon kind={node()?.kind ?? "agent"} size={16} />
                        <span>{nodeKind(node()?.kind ?? "agent")}</span>
                        <ChevronDown size={12} />
                      </>
                    }
                    items={() =>
                      nodeKinds.map((kind) => ({
                        id: kind,
                        label: nodeKind(kind),
                        icon: () => <NodeIcon kind={kind} />,
                        disabled: kind === node()?.kind,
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
              defaultSize={{ width: 392, height: 590 }}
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
                  <Show when={inspector() === "node" && node()}>
                    <fieldset
                      class="automation-editor-fields"
                      disabled={!!flow()?.plugin}
                    >
                      <div class="automation-step-heading">
                        <input
                          class="automation-step-title"
                          aria-label={t("node")}
                          value={node()?.title ?? ""}
                          onInput={(e) =>
                            patchNode({ title: e.currentTarget.value })
                          }
                        />
                      </div>
                      <Show
                        when={
                          node()?.kind === "agent" ||
                          node()?.kind === "parallel"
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
                              value={node()?.instruction ?? ""}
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
                      <Show when={node()?.kind === "parallel"}>
                        <Field label={t("concurrency")}>
                          <input
                            type="number"
                            min={1}
                            max={16}
                            value={node()?.concurrency ?? 2}
                            onInput={(e) =>
                              patchNode({
                                concurrency: e.currentTarget.valueAsNumber,
                              })
                            }
                          />
                        </Field>
                        <Field label={t("itemsFrom")}>
                          <select
                            value={node()?.items_from ?? ""}
                            onChange={(e) =>
                              patchNode({ items_from: e.currentTarget.value })
                            }
                          >
                            <option value="">—</option>
                            <For each={node()?.depends_on}>
                              {(id) => (
                                <option value={id}>
                                  {
                                    draft()?.nodes.find((n) => n.id === id)
                                      ?.title
                                  }
                                </option>
                              )}
                            </For>
                          </select>
                        </Field>
                        <Show when={!node()?.items_from}>
                          <div class="automation-items">
                            <For
                              each={(node()?.items ?? []).map(
                                (item) => item.id,
                              )}
                            >
                              {(id) => {
                                const item = () =>
                                  node()?.items?.find((item) => item.id === id);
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
                                          items: node()?.items?.filter(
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
                                    ...(node()?.items ?? []),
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
                                value={jsonValue("items", node()?.items ?? [])}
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
                      <Show when={node()?.kind === "tool"}>
                        <Field label={t("tool")}>
                          <select
                            value={node()?.tool}
                            onChange={(e) =>
                              patchNode({
                                tool: e.currentTarget.value,
                                parameters:
                                  e.currentTarget.value === "http_get"
                                    ? { url: "" }
                                    : { engine: "docker" },
                              })
                            }
                          >
                            <For
                              each={[
                                "http_get",
                                "containers_list",
                                "container_inspect",
                              ]}
                            >
                              {(tool) => (
                                <option value={tool}>
                                  {t(`toolNames.${tool}`)}
                                </option>
                              )}
                            </For>
                          </select>
                        </Field>
                        <Show
                          when={node()?.tool === "http_get"}
                          fallback={
                            <>
                              <Field label={t("engine")}>
                                <select
                                  value={String(
                                    parameters().engine ?? "docker",
                                  )}
                                  onChange={(event) =>
                                    parameter(
                                      "engine",
                                      event.currentTarget.value,
                                    )
                                  }
                                >
                                  <option value="docker">Docker</option>
                                  <option value="podman">Podman</option>
                                </select>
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
                              <Show when={node()?.tool === "container_inspect"}>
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
                                node()?.parameters,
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
                      <Show when={node()?.kind === "join"}>
                        <Field label={t("partial")}>
                          <input
                            type="checkbox"
                            checked={node()?.join_policy === "partial"}
                            disabled={!props.canWrite}
                            onChange={(e) =>
                              patchNode({
                                join_policy: e.currentTarget.checked
                                  ? "partial"
                                  : "all",
                              })
                            }
                          />
                        </Field>
                        <Show when={node()?.join_policy === "partial"}>
                          <Field label={t("minimumSuccess")}>
                            <input
                              type="number"
                              min={1}
                              max={500}
                              value={node()?.minimum_success ?? 1}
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
                      <Show when={node()?.kind === "render"}>
                        <Field label={t("template")}>
                          <textarea
                            rows={16}
                            spellcheck={false}
                            value={node()?.template ?? ""}
                            onInput={(e) =>
                              patchNode({ template: e.currentTarget.value })
                            }
                          />
                        </Field>
                      </Show>
                      <Show when={node()?.kind === "deliver"}>
                        <label class="automation-check">
                          <input
                            type="checkbox"
                            checked={node()?.require_review}
                            onChange={(e) =>
                              patchNode({
                                require_review: e.currentTarget.checked,
                              })
                            }
                          />
                          {t("review")}
                        </label>
                      </Show>
                      <Show when={node()?.kind === "condition"}>
                        <Field label={t("dependencies")}>
                          <select
                            value={node()?.condition?.node_id ?? ""}
                            onChange={(event) =>
                              patchNode({
                                condition: {
                                  node_id: event.currentTarget.value,
                                  field: node()?.condition?.field ?? "ok",
                                  equals: node()?.condition?.equals ?? true,
                                },
                              })
                            }
                          >
                            <option value="">—</option>
                            <For each={node()?.depends_on}>
                              {(id) => (
                                <option value={id}>
                                  {
                                    draft()?.nodes.find((n) => n.id === id)
                                      ?.title
                                  }
                                </option>
                              )}
                            </For>
                          </select>
                        </Field>
                        <Field label={t("field")}>
                          <input
                            value={node()?.condition?.field ?? ""}
                            onInput={(event) =>
                              patchNode({
                                condition: {
                                  node_id: node()?.condition?.node_id ?? "",
                                  equals: node()?.condition?.equals ?? true,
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
                              JSON.stringify(node()?.condition?.equals ?? true)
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
                                      node_id: node()?.condition?.node_id ?? "",
                                      field: node()?.condition?.field ?? "",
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
                              value={jsonValue("condition", node()?.condition)}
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
                      <div class="automation-step-connections">
                        <div class="automation-property-label">
                          <Link2 size={14} />
                          <span>{t("dependencies")}</span>
                        </div>
                        <div class="automation-dependency-chips">
                          <For each={node()?.depends_on}>
                            {(id) => {
                              const dependency = () =>
                                draft()?.nodes.find((n) => n.id === id);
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
                            disabled={!canEdit()}
                            trigger={<Plus size={14} />}
                            items={() =>
                              (draft()?.nodes ?? [])
                                .filter(
                                  (n) =>
                                    !descendants(
                                      draft()!.nodes,
                                      selected(),
                                    ).has(n.id),
                                )
                                .map((other) => ({
                                  id: other.id,
                                  label: other.title,
                                  keepOpen: true,
                                  icon: () =>
                                    node()?.depends_on.includes(other.id) ? (
                                      <Check size={14} />
                                    ) : (
                                      <NodeIcon kind={other.kind} size={14} />
                                    ),
                                }))
                            }
                            onSelect={(id) =>
                              patchNode({
                                depends_on: node()?.depends_on.includes(id)
                                  ? node()!.depends_on.filter(
                                      (value) => value !== id,
                                    )
                                  : [...(node()?.depends_on ?? []), id],
                              })
                            }
                          />
                        </div>
                      </div>
                      <Show
                        when={
                          node()?.kind === "agent" ||
                          node()?.kind === "parallel"
                        }
                      >
                        <details class="automation-disclosure automation-output-format">
                          <summary>
                            <FileText size={14} />
                            {t("outputFormat")}
                            <span>
                              {Array.isArray(node()?.output_schema) ||
                              (node()?.output_schema as { type?: string })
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
                                node()?.output_schema,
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
                            !props.canWrite || draft()!.nodes.length < 2
                          }
                          onClick={() => remove()}
                        >
                          <Trash2 size={15} />
                        </Button>
                      </div>
                    </fieldset>
                  </Show>
                  <Show when={inspector() === "workflow"}>
                    <div class="automation-settings">
                      <div class="automation-settings-heading">
                        <h2>{draft()?.title}</h2>
                      </div>
                      <Field label={t("goal")}>
                        <textarea
                          class="automation-goal-editor"
                          rows={4}
                          value={draft()?.goal ?? ""}
                          disabled={!!flow()?.plugin}
                          onInput={(e) =>
                            edit((d) => {
                              d.goal = e.currentTarget.value;
                            })
                          }
                        />
                      </Field>
                      <Field label={t("model")}>
                        <select
                          aria-label={t("model")}
                          value={draft()?.model ?? ""}
                          disabled={!props.canWrite}
                          onChange={(e) =>
                            edit((d) => {
                              d.model = e.currentTarget.value;
                            })
                          }
                        >
                          <option value="">{t("model")}</option>
                          <Show
                            when={
                              draft()?.model &&
                              !options().models.some(
                                (m) => m.id === draft()?.model,
                              )
                            }
                          >
                            <option value={draft()?.model}>
                              {draft()?.model}
                            </option>
                          </Show>
                          <For each={options().models}>
                            {(m) => (
                              <option value={m.id}>{m.label ?? m.id}</option>
                            )}
                          </For>
                        </select>
                      </Field>
                      <Field label={t("directory")}>
                        <input
                          value={draft()?.working_directory ?? ""}
                          disabled={!props.canWrite}
                          onInput={(e) =>
                            edit((d) => {
                              d.working_directory = e.currentTarget.value;
                            })
                          }
                        />
                        <Show when={props.selectDirectory}>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={!props.canWrite}
                            onClick={() =>
                              props.selectDirectory?.(
                                draft()?.working_directory ?? "",
                                (path) =>
                                  edit((d) => {
                                    d.working_directory = path;
                                  }),
                              )
                            }
                          >
                            {t("directory")}
                          </Button>
                        </Show>
                      </Field>
                      <details class="automation-disclosure">
                        <summary>{t("advanced")}</summary>{" "}
                        <Field label={t("concurrency")}>
                          <input
                            type="number"
                            min={1}
                            max={16}
                            disabled={!!flow()?.plugin}
                            value={draft()?.max_concurrent ?? 2}
                            onInput={(e) =>
                              edit((d) => {
                                d.max_concurrent =
                                  e.currentTarget.valueAsNumber;
                              })
                            }
                          />
                        </Field>
                        <Field label={t("timeout")}>
                          <input
                            type="number"
                            min={1}
                            max={86400}
                            disabled={!!flow()?.plugin}
                            value={draft()?.timeout_seconds ?? 1800}
                            onInput={(e) =>
                              edit((d) => {
                                d.timeout_seconds =
                                  e.currentTarget.valueAsNumber;
                              })
                            }
                          />
                        </Field>
                        <label class="automation-check">
                          <input
                            type="checkbox"
                            checked={draft()?.allow_partial}
                            disabled={!!flow()?.plugin}
                            onChange={(e) =>
                              edit((d) => {
                                d.allow_partial = e.currentTarget.checked;
                              })
                            }
                          />
                          {t("partial")}
                        </label>
                      </details>
                    </div>
                  </Show>
                </fieldset>
              </aside>
            </FloatingWindow>
          </Show>
          <Show when={thread()}>
            <FloatingWindow
              open={flowerOpen()}
              onOpenChange={setFlowerOpen}
              boundary={boundary()}
              title="Flower"
              titleIcon={<FlowerIcon size={18} />}
              defaultPosition={{ x: 16, y: 64 }}
              defaultSize={{ width: 380, height: 520 }}
              minSize={{ width: 300, height: 280 }}
              compactBelow={560}
              viewportInsets={{ top: 12, left: 12, right: 12, bottom: 84 }}
              labels={{
                close: t("close"),
                maximize: t("expand"),
                restore: t("restore"),
              }}
              class="automation-flower-window"
              zIndex={25}
            >
              {props.renderFlower?.(
                thread(),
                flow()!.id,
                () => void syncCurrent().catch(fail),
                flowerOpen,
              )}
            </FloatingWindow>
          </Show>
          <Show when={panel()}>
            <FloatingWindow
              open={!!panel()}
              onOpenChange={(open) => {
                if (!open) setPanel("");
              }}
              boundary={boundary()}
              title={t(panel())}
              titleIcon={
                panel() === "schedule" ? (
                  <Clock size={16} />
                ) : (
                  <Check size={16} />
                )
              }
              defaultPosition={{
                x: Math.max(16, (boundary()?.clientWidth || 1200) - 416),
                y: 16,
              }}
              defaultSize={{ width: 384, height: 570 }}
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
                panel() === "grant" ? (
                  <div class="automation-panel-footer">
                    <Button
                      variant="default"
                      size="sm"
                      class="automation-panel-primary"
                      disabled={busy() || !props.canWrite}
                      onClick={() => void action(publish)}
                    >
                      {t("publish")}
                    </Button>
                  </div>
                ) : panel() === "schedule" ? (
                  <div class="automation-panel-footer">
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
                ) : undefined
              }
              zIndex={30}
            >
              <aside class="automation-side-panel">
                <Show when={panel() === "reviewChanges" && reviewedWorkflow()}>
                  <div class="automation-panel-content automation-conflict-review">
                    <p>{t("conflictHelp")}</p>
                    <section aria-label={t("savedVersion")}>
                      <h3>
                        {t("savedVersion")} · r{reviewedWorkflow()!.revision}
                      </h3>
                      <pre tabIndex={0}>
                        {JSON.stringify(
                          reviewedWorkflow()!.definition,
                          null,
                          2,
                        )}
                      </pre>
                    </section>
                    <section aria-label={t("yourDraft")}>
                      <h3>
                        {t("yourDraft")} · r{baseRevision()}
                      </h3>
                      <pre tabIndex={0}>{JSON.stringify(draft(), null, 2)}</pre>
                    </section>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="automation-primary"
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
                </Show>
                <Show when={panel() === "grant"}>
                  <div class="automation-panel-content">
                    <h2 class="automation-panel-title">{draft()?.title}</h2>
                    <p class="automation-panel-intro">{t("grantHelp")}</p>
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
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setPanel("");
                        setInspector("workflow");
                        setTab("canvas");
                      }}
                    >
                      {t("settings")}
                    </Button>
                    <Show when={!flow()?.plugin}>
                      <div class="automation-tool-choices">
                        <For each={["web_search_pages", "web_fetch"]}>
                          {(tool) => (
                            <label class="automation-check">
                              <input
                                type="checkbox"
                                checked={allowedTools()
                                  .split(",")
                                  .map((s) => s.trim())
                                  .includes(tool)}
                                onChange={(event) => {
                                  const tools = allowedTools()
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter(Boolean);
                                  setAllowedTools(
                                    (event.currentTarget.checked
                                      ? [...tools, tool]
                                      : tools.filter((t) => t !== tool)
                                    ).join(", "),
                                  );
                                }}
                              />
                              {t(`toolNames.${tool}`)}
                            </label>
                          )}
                        </For>
                      </div>
                    </Show>
                    <details class="automation-disclosure">
                      <summary>{t("tools")}</summary>{" "}
                      <Field label={t("tools")}>
                        <textarea
                          rows={5}
                          disabled={!!flow()?.plugin}
                          value={allowedTools()}
                          onInput={(e) =>
                            setAllowedTools(e.currentTarget.value)
                          }
                        />
                      </Field>
                    </details>
                    <Field label={t("expires")}>
                      <input
                        type="date"
                        value={expires()}
                        min={new Date().toISOString().slice(0, 10)}
                        onInput={(e) => setExpires(e.currentTarget.value)}
                      />
                    </Field>
                    <Show when={flow()?.published_version}>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy() || !props.canWrite}
                        onClick={() =>
                          void action(async () => {
                            await request(
                              `/workflows/${flow()!.id}/revoke`,
                              {},
                            );
                            setPanel("");
                          })
                        }
                      >
                        {t("revoke")}
                      </Button>
                    </Show>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy() || !props.canWrite}
                      onClick={() => setArchiveConfirm(true)}
                    >
                      {t("delete")}
                    </Button>
                    <Show when={archiveConfirm()}>
                      <p>{t("deleteHelp")}</p>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy()}
                        onClick={() =>
                          void action(async () => {
                            await request(`/workflows/${flow()!.id}/archive`, {
                              revision: flow()!.revision,
                            });
                            setFlow(undefined);
                            setDraft(undefined);
                            setPanel("");
                            await refreshList();
                          })
                        }
                      >
                        {t("delete")}
                      </Button>
                    </Show>
                  </div>
                </Show>
                <Show when={panel() === "schedule"}>
                  <div class="automation-panel-content">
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
                            <select
                              value={intervalUnit()}
                              onChange={(event) => {
                                const unit = Number(event.currentTarget.value),
                                  count =
                                    (schedule().cadence.interval_ms ??
                                      3600000) / intervalUnit();
                                setIntervalUnit(unit);
                                setSchedule((s) => ({
                                  ...s,
                                  cadence: {
                                    ...s.cadence,
                                    interval_ms: count * unit,
                                  },
                                }));
                              }}
                            >
                              <option value={1000}>{t("seconds")}</option>
                              <option value={60000}>{t("minutes")}</option>
                              <option value={3600000}>{t("hours")}</option>
                            </select>
                          </Field>
                        </div>
                      }
                    >
                      <Field label={t("timezone")}>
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
                      <Field label={t("time")}>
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
                      <Field label={t("overlap")}>
                        <select
                          value={schedule().overlap}
                          onChange={(e) =>
                            setSchedule((s) => ({
                              ...s,
                              overlap: e.currentTarget.value,
                            }))
                          }
                        >
                          <For each={["skip", "latest", "queue"]}>
                            {(mode) => <option value={mode}>{t(mode)}</option>}
                          </For>
                        </select>
                      </Field>
                      <Show when={schedule().overlap === "queue"}>
                        <Field label={t("queue")}>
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
                      <Field label={t("missed")}>
                        <select
                          value={schedule().missed}
                          onChange={(e) =>
                            setSchedule((s) => ({
                              ...s,
                              missed: e.currentTarget.value,
                            }))
                          }
                        >
                          <option value="skip">{t("skip")}</option>
                          <option value="latest">{t("latest")}</option>
                        </select>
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
                          setPreview(
                            await request<string[]>(
                              `/workflows/${flow()!.id}/schedule-preview`,
                              {
                                cadence: schedule().cadence,
                              },
                            ),
                          );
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
                      <ol>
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
                  </div>
                </Show>
              </aside>
            </FloatingWindow>
          </Show>
        </div>
      </Show>
      <Show when={issues().length}>
        <div class="automation-validation" role="status">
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
                · {issue.field} · {issue.code}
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
