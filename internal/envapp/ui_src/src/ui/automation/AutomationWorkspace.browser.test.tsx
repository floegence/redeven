import "../../index.css";
import { render } from "solid-js/web";
import { createSignal } from "solid-js";
import { FloeProvider } from '@floegence/floe-webapp-core';
import { afterEach, expect, it, vi } from "vitest";
import { page, commands, userEvent } from "vitest/browser";
import { I18nProvider } from "../i18n";
import { starterDefinition } from "./testing/legacyStarterFixture";
import { automationText } from "./messages";
import type { DefinitionChange, EditOperation, EditReceipt } from "./definitionEdits";
import { applyFixtureEdits, fixtureDiff } from "./editTestFixture";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateMediaPreferences: (preferences: { colorScheme?: null | "light" | "dark"; forcedColors?: null | "active" | "none"; reducedMotion?: null | "reduce" | "no-preference" }) => Promise<void>;
    automationEdgeClick: (index?: number, button?: "left" | "right") => Promise<void>;
    automationDragTrace: (selector: string, dx: number, dy: number) => Promise<{x:number;y:number}[]>;
    automationWheel: (selector: string, delta: number) => Promise<void>;
    automationConnect: (sourceID: string, targetID: string, cancel?: boolean) => Promise<void>;
    automationGesture: (
      selector: string,
      dx: number,
      dy: number,
      cancel?: boolean,
    ) => Promise<void>;
    automationDrop: (label: string) => Promise<void>;
  }
}
import { GlobalFlowerContextMenu } from "../../../../../flower_ui/src/GlobalFlowerContextMenu";
import { AutomationWorkspace } from "./AutomationWorkspace";
import type { PublishedVersion } from "./AutomationVersions";
import type { SkillCatalogEntry } from '../../../../../flower_ui/src/extensions/types';
import { automationVersionMessages } from "./automationVersionMessages";
import { AutomationRunCanvas } from "./AutomationRunCanvas";
import { AutomationRunOutputs } from "./AutomationRunOutputs";
import { AutomationRunFiles } from "./AutomationRunFiles";
import { AutomationRunRecovery } from "./AutomationRunRecovery";
import { AutomationRunInput } from "./AutomationRunInput";
import type { AutomationFlowerSurfaceProps } from "./AutomationFlowerPanel";
import type { Workflow, Definition, Schedule, Run } from "./api";
import axe from "axe-core";
import { LocalApiError } from "../services/localApi";
const state = vi.hoisted(() => ({
  reviewConflicts: [] as DefinitionChange[],
  genericAsk: 0,
  editReplyError:false,
  editRequests: [] as {request_id:string;operations:EditOperation[]}[],
  reviews: [] as {base?:Definition;draft:Definition}[],
  receipts: {} as Record<string,EditReceipt>,
  saved: undefined as Definition | undefined,
  revision: 1,
  schedule: undefined as Schedule | undefined,
  calls: [] as string[],
  scopedCalls: [] as { path: string; projectID: string | null }[],
  workflowSkills: [] as SkillCatalogEntry[],
  plugin: false,
  archived: false,
  createWait: undefined as Promise<void> | undefined,
  prepareDesigner: undefined as ((signal?: AbortSignal) => Promise<void>) | undefined,
  createError: false,
  flowerSurface: undefined as AutomationFlowerSurfaceProps | undefined,
  creates: [] as { request_id: string; definition: Definition }[],
  issues: [] as { node_id?: string; node_path?: string[]; field: string; code: string; value?: string }[],
  run: undefined as Run | undefined,
  usage: undefined as undefined | ((path:string) => unknown),
  runHistory: [] as Run[],
  runMutationWait: undefined as Promise<void> | undefined,
  runSelectionWait: undefined as Promise<void> | undefined,
  historyWait: undefined as Promise<void> | undefined,
  historyFailure: false,
  saveWait: undefined as Promise<void> | undefined,
  previewWait: undefined as Promise<void> | undefined,
  workflowWait: undefined as Promise<void> | undefined,
  downloads: [] as string[],
  impactRevision: 4,
  contribution: undefined as unknown,
  lostResponse: false,
  submittedBody: "",
  plans: undefined as Workflow["trigger_states"],
  runRequest: undefined as Record<string, unknown> | undefined,
  previews: [] as string[],
  filePaths: [] as string[],
  fileCount: 0,
  presentations: [] as {path:string; title:string; node_id:string; status:string}[],
  flowerMounts: 0,
  versions: [] as PublishedVersion[],
  versionWait: undefined as Promise<void> | undefined,
  versionError: false,
  restoreReplyError: false,
  publishedVersion: 0,
  publishedRevision: 0,
  publishWait: undefined as Promise<void> | undefined,
  publishError: false,
  runUnauthorized: false,
  activity: undefined as Workflow["activity"],
  activeRuns: 0,
  publishBody: undefined as
    | { revision: number; tools: string[]; expires_at: string }
    | undefined,
}));
vi.mock("../services/sessionHTTP", () => ({
  fetchSessionHTTP: async (path: string) => {
    state.downloads.push(path);
    return new Response("<h1>Retained report</h1>", {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  },
  fetchSessionJSON: async (
    path: string,
    options: { method: string; body?: string; signal?: AbortSignal; headers?: HeadersInit },
  ) => {
    state.calls.push(path);
    if (path.includes("/usage?")) return state.usage?.(path);
    state.scopedCalls.push({ path, projectID: new Headers(options.headers).get('X-Redeven-Project-ID') });
    if (path.endsWith("/file-content")) {
      const content = "<h1>Retained report</h1>";
      return { bytes: btoa(content), size: content.length, next_offset: content.length, version: "report-1", media_type: "text/html" };
    }
    if (path.endsWith("/extensions/tools")) return [];
    if (path.endsWith('/presentations')) return state.presentations;
    if (path.endsWith('/extensions/skills')) return { catalog_version: 1, skills: state.workflowSkills };
    if (path.endsWith('/extensions/skills/sources')) return { items: [] };
    if (path.endsWith('/extensions/mcp')) return { servers: [] };
    if (path.endsWith('/extensions/agent-plugins')) return { items: [], operations: [], sources: [], revision: 1 };
    if (path.endsWith("/options"))
      return {
        default_model_id: "provider/research",
        models: [{ id: "provider/model", label: "Test model" }, { id: "provider/research", label: "Research model", reasoning_capability:{kind:'effort',supported_levels:['low','high']} }],
        default_directory: "/work",
        tools: ["web_search_pages", "web_fetch", "file_read", "file_write", "terminal_exec"].map(name => ({ name, schema: { type: "object" }, capabilities: [name.startsWith("web_") ? "readonly_network" : name === "file_read" ? "readonly_local" : name === "terminal_exec" ? "shell" : "mutation"] })),
      };
    const definition: Definition = state.saved ?? {
      title: "Morning research",
      goal: "Evidence from every source",
      model: "provider/model",
      working_directory: "/work",
      max_concurrent: 2,
      timeout_seconds: 600,
      allow_partial: false,
      nodes: [
        {
          id: "research",
          title: "Research",
          kind: "agent",
          depends_on: [],
          instruction: "Gather evidence",
        },
        {
          id: "render",
          title: "Report",
          kind: "render",
          depends_on: ["research"],
          template: "<h1>{{.Title}}</h1>",
        },
      ],
    };
    const workflow: Workflow = {
      id: "flow",
      trigger_states: state.plans, activity: state.activity, active_runs: state.activeRuns,
      revision: state.revision,
      published_version: state.publishedVersion,
      published_revision: state.publishedRevision,
      definition,
      created_at: "2026-11-09",
      updated_at: "2026-11-09",
      ...(state.plugin
        ? { plugin: { work_id: "analysis", request_id: "original" } }
        : {}),
    };
    if (path.endsWith("/archive")) { state.archived = true; return {}; }
    if (path.endsWith("/schedule-history")) return [];
    if (path.endsWith("/schedule-pause")) {
      if (state.schedule)
        state.schedule = {
          ...state.schedule,
          enabled: false,
          revision: state.schedule.revision + 1,
        };
      return { paused: true };
    }
    if (path.endsWith("/schedule-preview")) {
      await state.previewWait;
      return ["2026-11-10T16:00:00Z", "2026-11-11T16:00:00Z"];
    }
    if (path.endsWith("/schedule")) {
      if (options.method === "GET") return state.schedule ?? null;
      const body = JSON.parse(options.body!);
      state.schedule = {
        ...body,
        id: "flow",
        revision: body.revision + 1,
        next_at: "2026-11-10T16:00:00Z",
      };
      return state.schedule;
    }
    if (/\/versions(?:\?|$)/.test(path)) {
      if (state.versionError) throw new Error("History unavailable");
      const before = Number(new URL(path, "http://fixture").searchParams.get("before") ?? 0);
      const items = [...state.versions].sort((a,b) => b.version-a.version).filter(v => !before || v.version < before);
      return { items: items.slice(0,30).map(v => ({ version:v.version, title:v.definition.title, published_at:v.published_at })), next_before: items.length > 30 ? items[29].version : undefined };
    }
    if (/\/versions\/\d+$/.test(path)) { const version=structuredClone(state.versions.find(v => v.version===Number(path.split("/").at(-1)))); await state.versionWait; return version; }
    if (path.endsWith("/restore-version")) {
      const body=JSON.parse(options.body!);
      if(state.receipts[body.request_id])return state.receipts[body.request_id];
      if(body.expected_revision!==state.revision)throw new LocalApiError({message:"revision conflict",status:409,code:"AUTOMATION_CONFLICT"});
      const next=structuredClone(state.versions.find(v=>v.version===body.version)!.definition);
      state.saved=next;state.revision++;
      const receipt={workflow_id:workflow.id,request_id:body.request_id,base_revision:body.expected_revision,revision:state.revision,changed:true,summary:`Restore version ${body.version}`,changes:fixtureDiff(definition,next),validation:[],created_at:new Date().toISOString()};
      state.receipts[body.request_id]=receipt;
      if(state.restoreReplyError){state.restoreReplyError=false;throw new Error("Response unavailable");}
      return receipt;
    }
    if(path.endsWith("/latest-edit"))return Object.values(state.receipts).at(-1)??null;
    if(path.includes("/edits/")){const receipt=state.receipts[path.split("/").at(-1)!];if(!receipt)throw new LocalApiError({message:"not found",status:404});return receipt;}
    if(path.endsWith("/review-edits")){const body=JSON.parse(options.body!);state.reviews.push(body);const choices=body.choices??[];
      if(body.expected_revision!==state.revision)throw new LocalApiError({message:"revision conflict",status:409,code:"AUTOMATION_CONFLICT"});
      const selected=(change:DefinitionChange)=>choices.find((choice:DefinitionChange)=>JSON.stringify(choice.target)===JSON.stringify(change.target)&&choice.path===change.path);
      const candidate=applyFixtureEdits(body.draft,state.reviewConflicts.filter(change=>selected(change)?.use==="saved").map(change=>({op:"set" as const,target:change.target,path:change.path,value:change.before.value})));
      return {definition:candidate,changes:fixtureDiff(definition,candidate),conflicts:state.reviewConflicts.filter(change=>!selected(change))};}
    if(path.endsWith("/diff")){const body=JSON.parse(options.body!);return fixtureDiff(body.before,body.after);}
    if(path.endsWith("/edit")){
      const body=JSON.parse(options.body!);state.editRequests.push(body);await state.saveWait;
      if(state.receipts[body.request_id])return state.receipts[body.request_id];
      if(body.expected_revision!==state.revision)throw new LocalApiError({message:"revision conflict",status:409,code:"AUTOMATION_CONFLICT"});
      const next=applyFixtureEdits(definition,body.operations);const changes=fixtureDiff(definition,next);state.saved=next;state.revision++;
      const receipt={workflow_id:workflow.id,request_id:body.request_id,base_revision:body.expected_revision,revision:state.revision,changed:true,summary:body.summary,changes,validation:[],created_at:new Date().toISOString()};
      state.receipts[body.request_id]=receipt;if(state.editReplyError){state.editReplyError=false;throw new LocalApiError({message:"Edit response unavailable",status:503});}return receipt;
    }
    if (path.endsWith("/save")) {
      const body = JSON.parse(options.body!);
      await state.saveWait;
      if (body.revision !== state.revision)
        throw new LocalApiError({
          message: "revision conflict",
          status: 409,
          code: "AUTOMATION_CONFLICT",
        });
      state.saved = body.definition;
      state.revision++;
      return { ...workflow, revision: state.revision, definition: state.saved };
    }
    if (path.endsWith("/validate")) return state.issues;
    if (path.endsWith("/publish")) {
      await state.publishWait;
      if (state.publishError) throw new Error("Authorization failed");
      state.publishBody = JSON.parse(options.body!);
      state.publishedVersion++;
      state.publishedRevision = ++state.revision;
      state.versions.push({ workflow_id: workflow.id, version: state.publishedVersion, definition: structuredClone(definition), published_at: new Date().toISOString() });
      return { version: state.publishedVersion };
    }
    if (path.endsWith("/designer")) { await state.prepareDesigner?.(options.signal); return { thread_id: "design-thread" }; }
    if (path.endsWith("/workflows")) {
      if (options.method === "POST") {
        state.creates.push(JSON.parse(options.body!));
        await state.createWait;
        if (state.createError) throw new Error("Create response unavailable");
        state.saved = { ...JSON.parse(options.body!).definition, working_directory: '' };
        return { ...workflow, definition: state.saved };
      }
      return state.archived ? [] : [workflow];
    }
    if (path.endsWith("/requests/" + state.runRequest?.request_id)) return state.run;
    if (path.endsWith("/impact")) return {revision: state.impactRevision, steps: {report:true}};
    if (path.endsWith("/contribute")) { state.contribution=JSON.parse(options.body!); return state.run; }
    if (path.endsWith("/run")) {
      state.submittedBody = options.body!;
      if (state.runUnauthorized) throw new LocalApiError({ message: "Authorization required", status: 403, code: "AUTOMATION_UNAUTHORIZED" }); state.runRequest = JSON.parse(options.body!);
      if (state.lostResponse) throw new Error("Response lost");
      if((state.runRequest!.input as {qty?:number})?.qty===0) throw new LocalApiError({message:"invalid input",status:400,code:"AUTOMATION_INVALID"}); return { ...state.run, id: "large", workflow_id: "flow", definition, status: "ready", scheduled_at: state.runRequest!.scheduled_at, attempts: [], artifacts: [], contributions: [] }; }
    if (/\/runs\/[^/]+\/(cancel|retry)$/.test(path)) {
      const target = structuredClone(state.run!);
      await state.runMutationWait;
      state.run = { ...target, actions: path.endsWith("/cancel") ? {terminal:true, stop:false, contribute:false,retry:false} : {terminal:false, stop:true, contribute:true,retry:false}, revision: target.revision + 1, status: path.endsWith("/cancel") ? "canceled" : "running" };
      return state.run;
    }
    if (/\/workflows\/[^/]+\/runs(?:\?|$)/.test(path)) {
      await state.historyWait;
      if (state.historyFailure) throw new Error("History temporarily unavailable");
      const all = state.run ? [state.run, ...state.runHistory] : [];
      const cursor = new URL(path, "http://test").searchParams.get("before");
      const offset = cursor ? all.findIndex(run => run.id === cursor) + 1 : 0;
      return { items: all.slice(offset, offset + 50), next_cursor: all.length > offset + 50 ? all[offset + 49].id : undefined };
    }
    if (/api\/automation\/runs(?:\?|$)/.test(path)) {
      await state.historyWait;
      if (state.historyFailure) throw new Error("History temporarily unavailable");
      const params = new URL(path, "http://test").searchParams;
      const query = params.get("search")?.toLowerCase() ?? "", status = params.get("status");
      const all = (state.run ? [state.run, ...state.runHistory] : []).filter(run =>
        (!query || run.definition.title.toLowerCase().includes(query) || run.id.includes(query)) &&
        (!status || (status === "active" ? !["completed", "failed", "partial", "canceled", "skipped"].includes(run.status) : status === run.status)));
      const cursor = params.get("before"), offset = cursor ? all.findIndex(run => run.id === cursor) + 1 : 0;
      return { items: all.slice(offset, offset + 50).map(run => ({ ...run, workflow_title: run.definition.title })), next_cursor: all.length > offset + 50 ? all[offset + 49].id : undefined };
    }
    if (path.endsWith("/workflows/evening")) return { ...workflow, id: "evening", definition: { ...definition, title: "Evening inspection" } };
    if (state.run && path.endsWith('/runs/'+state.run.id) && state.usage) return structuredClone(state.run);
    const historical = state.runHistory.find(item => path.endsWith(`/runs/${item.id}`));
    if (historical) return historical;
    if (path.endsWith("/runs/large")) { const value = structuredClone(state.run); await state.runSelectionWait; return value; }
    if (path.endsWith("/runs/large/files") || path.endsWith("/runs/inspection/files")) {
      state.filePaths.push(JSON.parse(options.body!).path);
      return state.fileCount
        ? Array.from({ length: state.fileCount }, (_, i) => ({ path: `result-${String(i).padStart(4, "0")}.txt`, directory: false, size: 2048, modified: "2026-11-10T16:07:00Z" }))
        : [...(JSON.parse(options.body!).path === "outputs" ? [] : [{ path: "outputs", directory: true, size: 0, modified: "2026-11-10T16:07:00Z" }]), { path: "outputs/report.html", directory: false, size: 2048, modified: "2026-11-10T16:07:00Z" }];
    }
    if (path.endsWith("/workflows/flow")) {
      await state.workflowWait;
      return workflow;
    }
    throw new Error(path);
  },
}));
function renderTestFlower(surface: AutomationFlowerSurfaceProps) {
  state.flowerMounts++;
  state.flowerSurface = surface;
  return surface.embeddedConversation.render({
    conversation: <p>Research sources, verify findings, then prepare the report.</p>,
    composer: <div class="automation-test-flower"><label>Message Redi<textarea rows={3} /></label></div>,
    actionLayout: () => "chat", actions: () => [], actionOverlays: undefined,
    threadID: () => surface.embeddedConversation.threadID ?? "", submit: async () => {}, canSubmit: () => true,
  });
}
let dispose: undefined | (() => void), host: HTMLDivElement;
afterEach(() => {
  dispose?.();
  host?.remove();
  localStorage.clear();
  state.genericAsk = 0;state.editReplyError=false;state.editRequests=[];state.receipts={};state.reviews=[];state.reviewConflicts=[];
  state.saved = undefined;
  state.presentations=[];
  state.revision = 1;
  state.schedule = undefined;
  state.calls = [];
  state.scopedCalls = [];
  state.workflowSkills = [];
  state.plugin = false;
  state.archived = false;
  state.creates = []; state.createWait = undefined; state.createError = false; state.flowerSurface = undefined;
  state.issues = [];
  state.historyWait = undefined; state.historyFailure = false; state.runSelectionWait = undefined;
  state.run = undefined; state.runHistory = []; state.runMutationWait = undefined;
  state.saveWait = undefined;
  state.prepareDesigner = undefined;
  state.previewWait = undefined;
  state.workflowWait = undefined;
  state.downloads = [];
  state.runRequest = undefined; state.previews = []; state.filePaths = []; state.fileCount = 0;
  state.flowerMounts = 0;
  state.publishedVersion = state.publishedRevision = 0;
  state.versions = []; state.versionWait = undefined; state.versionError = false; state.restoreReplyError = false;
  state.usage = undefined;
  state.impactRevision = 4; state.contribution = undefined; state.plans = undefined; state.lostResponse = false; state.submittedBody = "";
  state.publishBody = undefined;
  state.publishWait = undefined; state.publishError = false; state.runUnauthorized = false; state.activity = undefined; state.activeRuns = 0;
  vi.restoreAllMocks();
  document.documentElement.classList.remove("dark");
});
async function mount(width = 1200, canWrite: boolean | (() => boolean) = true, select = true, ready: boolean | (() => boolean) = true, filePicker?: (dir:string, accept:(file:string)=>void)=>void, projectID?: string, initialWorkflowID?: string) {
  await page.viewport(width, 900);
  host = document.createElement("div");
  host.style.cssText = `height:800px;width:${width}px`;
  document.body.append(host);
  dispose = render(
    () => (
      <GlobalFlowerContextMenu label="Ask Redi" editingLabels={{ undo: "Undo", redo: "Redo", cut: "Cut", copy: "Copy", paste: "Paste", selectAll: "Select all", openLink: "Open link", copyLink: "Copy link" }} onError={error => { throw error; }} prepare={() => () => { state.genericAsk++; }}>
      <AutomationWorkspace
        projectID={projectID}
        initialWorkflowID={initialWorkflowID}
        ready={typeof ready === "function" ? ready() : ready}
        canWrite={typeof canWrite === "function" ? canWrite() : canWrite}
        storageKey="acceptance"
        selectFile={filePicker}
        renderFlower={renderTestFlower}
      /></GlobalFlowerContextMenu>
    ),
    host,
  );
  if (!initialWorkflowID) await page.getByRole("button", { name: /^Morning research/ }).click();
  await expect
    .poll(() => host.querySelectorAll(".automation-node").length)
    .toBe(2);
  if (select)
    await page.getByRole("button", { name: "Research", exact: true }).click();
}
it('keeps Project workflow and extension requests in the selected scope', async () => {
  const projectID = '00000000-0000-4000-8000-000000000123';
  versionFixture();
  await mount(1200, true, false, true, undefined, projectID, 'flow');
  await page.getByRole('button',{name:'Version history',exact:true}).click();
  await page.getByRole('button',{name:/^v1 /}).click();
  await page.getByRole('button',{name:'Compare with draft',exact:true}).click();
  await expect.poll(() => state.scopedCalls.some(item => item.path.endsWith('/diff'))).toBe(true);

  const automationCalls = state.scopedCalls.filter(item => item.path.startsWith('/_redeven_proxy/api/automation/'));
  expect(automationCalls.length).toBeGreaterThan(0);
  expect(automationCalls.every(item => item.projectID === projectID)).toBe(true);
  expect(automationCalls.some(item => item.path.endsWith('/extensions/tools'))).toBe(true);
});

it("saves focused input without blur, preserves node focus, and undoes an edit", async () => {
  await mount();
  const field = page.getByRole("textbox", { name: "Instruction", exact: true });
  await field.fill("Verify all original sources");
  await expect
    .poll(() => document.activeElement?.getAttribute("rows"))
    .toBe("6");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved?.nodes[0].instruction).toBe("Verify all original sources");
  await field.fill("A temporary edit");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.element(field).toHaveValue("Verify all original sources");
});
it("preserves input typed while a previous save is in flight", async () => {
  await mount();
  const field = page.getByRole("textbox", { name: "Instruction", exact: true });
  let release!: () => void;
  state.saveWait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await field.fill("First saved instruction");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => state.calls.some((path) => path.endsWith("/save")))
    .toBe(true);
  await field.fill("Newer local instruction");
  release();
  await expect
    .poll(() => state.saved?.nodes[0].instruction)
    .toBe("First saved instruction");
  await expect.element(field).toHaveValue("Newer local instruction");
  state.saveWait = undefined;
  state.previewWait = undefined;
  await expect
    .element(page.getByRole("button", { name: "Save", exact: true }))
    .toBeEnabled();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => state.saved?.nodes[0].instruction)
    .toBe("Newer local instruction");
});
it.each(["light", "dark"])("preserves input without a visual progress bar while the workflow is opening in %s", async theme => {
  document.documentElement.classList.toggle("dark", theme === "dark");
  let release!: () => void;
  state.workflowWait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await mount();
  const field = page.getByRole("textbox", { name: "Instruction", exact: true });
  await field.fill("Typed before loading completed");
  await expect.element(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  const status = page.getByRole("status", { name: "Waiting", exact: true }).element();
  expect(status.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  expect(status.getBoundingClientRect().height).toBeLessThanOrEqual(1);
  expect(getComputedStyle(status).animationName).toBe("none");
  await page.screenshot({ path: `__screenshots__/canvas-entry-${theme}.png` });
  release();
  await expect
    .element(page.getByRole("button", { name: "Save", exact: true }))
    .toBeEnabled();
  await expect.element(field).toHaveValue("Typed before loading completed");
});
it("recovers a stale draft only after reviewing the saved version", async () => {
  await mount();
  const instruction = () =>
    page.getByRole("textbox", { name: "Instruction", exact: true });
  await instruction().fill("Preserved draft");
  dispose?.();
  host.remove();
  state.revision = 2;
  await mount();
  await expect.element(instruction()).toHaveValue("Preserved draft");
  await page
    .getByRole("button", { name: "Review changes", exact: true })
    .click();
  expect(state.reviews.at(-1)?.base?.nodes[0].instruction).toBe("Gather evidence");
  await expect
    .element(page.getByRole("region", { name: "Before", exact: true }))
    .toHaveTextContent("Gather evidence");
  await expect
    .element(page.getByRole("region", { name: "After", exact: true }))
    .toHaveTextContent("Preserved draft");
  expect(state.saved).toBeUndefined();
  await page
    .getByRole("button", { name: "Save reviewed changes", exact: true })
    .click();
  await expect
    .poll(() => state.saved?.nodes[0].instruction)
    .toBe("Preserved draft");
  expect(state.revision).toBe(3);
});
it("keeps revision protection when the saved workflow changes again during review", async () => {
  await mount();
  const field = page.getByRole("textbox", { name: "Instruction", exact: true });
  await field.fill("Preserved after another edit");
  state.revision = 2;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page
    .getByRole("button", { name: "Review changes", exact: true })
    .click();
  state.revision = 3;
  await page
    .getByRole("button", { name: "Save reviewed changes", exact: true })
    .click();
  await expect
    .element(page.getByRole("button", { name: "Review changes", exact: true }))
    .toBeVisible();
  await expect.element(field).toHaveValue("Preserved after another edit");
  expect(state.saved).toBeUndefined();
  await page
    .getByRole("button", { name: "Review changes", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save reviewed changes", exact: true })
    .click();
  await expect.poll(() => state.revision).toBe(4);
});
it("can restore the saved workflow and undo that explicit choice", async () => {
  await mount(390);
  const field = page.getByRole("textbox", { name: "Instruction", exact: true });
  await field.fill("Recoverable local edit");
  state.revision = 2;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page
    .getByRole("button", { name: "Review changes", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use saved version", exact: true })
    .click();
  await expect.element(field).toHaveValue("Gather evidence");
  expect(state.saved).toBeUndefined();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.element(field).toHaveValue("Recoverable local edit");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => state.saved?.nodes[0].instruction)
    .toBe("Recoverable local edit");
});
it.each([390, 1200])(
  "keeps configuration and primary actions reachable at %i px",
  async (width) => {
    await mount(width);
    await page
      .getByRole("button", { name: "Redi task", exact: true })
      .click();
    await expect
      .poll(() => host.querySelectorAll(".automation-node").length)
      .toBe(3);
    const nodes = [
      ...host.querySelectorAll<HTMLButtonElement>(".automation-node"),
    ];
    nodes[2].focus();
    expect(document.activeElement).toBe(nodes[2]);
    await page
      .getByRole("button", { name: "Publish version", exact: true })
      .click();
    await expect
      .element(page.getByRole("dialog", { name: "Publish version", exact: true }))
      .toBeVisible();
    expect(host.getBoundingClientRect().width).toBeLessThanOrEqual(width);
  },
);

it("shows schedule previews without silently enabling a plan", async () => {
  await mount();
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await page
    .getByRole("button", { name: "Preview next runs", exact: true })
    .click();
  await expect
    .poll(
      () => document.querySelectorAll(".automation-panel-content ol li").length,
    )
    .toBe(2);
  expect(state.schedule).toBeUndefined();
  expect(state.calls.some((p) => p.endsWith("/schedule-history"))).toBe(true);
});
it("disables every editor input for a read-only viewer", async () => {
  await mount(1200, false);
  for (const control of document.querySelectorAll<HTMLInputElement>(
    ".automation-editor input,.automation-editor textarea,.automation-editor select",
  ))
    expect(control.matches(":disabled")).toBe(true);
  expect(state.saved).toBeUndefined();
  await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Model", exact: true })).toBeDisabled();
  await expect.element(page.getByRole("textbox", { name: "Goal", exact: true })).toBeDisabled();
  expect(page.getByRole("textbox", { name: "Working directory", exact: true }).elements()).toHaveLength(0);
});
it("pauses an existing schedule while retaining an unsaved draft", async () => {
  state.schedule = {
    id: "flow",
    revision: 1,
    enabled: true,
    version: 1,
    cadence: { kind: "interval", interval_ms: 3600000 },
    overlap: "skip",
    missed: "latest",
    queue_limit: 1,
  };
  await mount();
  await page
    .getByRole("textbox", { name: "Instruction", exact: true })
    .fill("Unsaved requirement");
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await page
    .getByRole("button", { name: "Pause schedule", exact: true })
    .click();
  await expect.poll(() => state.schedule?.enabled).toBe(false);
  expect(state.saved).toBeUndefined();
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect
    .element(page.getByRole("textbox", { name: "Instruction", exact: true }))
    .toHaveValue("Unsaved requirement");
});
it("restricts plugin analysis to host model review", async () => {
  state.plugin = true;
  await mount();
  await expect
    .element(page.getByRole("textbox", { name: "Workflow", exact: true }))
    .toBeDisabled();
  await expect
    .element(page.getByRole("button", { name: "Redi task", exact: true }))
    .toBeDisabled();
  await expect
    .element(page.getByRole("button", { name: "Schedule", exact: true }))
    .toBeDisabled();
  await expect
    .element(page.getByRole("textbox", { name: "Instruction", exact: true }))
    .toBeDisabled();
  await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Goal", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await page.getByRole("menuitem", { name: "Research model", exact: true }).click();
  expect(page.getByRole("textbox", { name: "Working directory", exact: true }).elements()).toHaveLength(0);
  await page.getByText("Advanced settings", { exact: true }).click();
  await expect.element(page.getByRole("spinbutton", { name: "Concurrency", exact: true })).toBeDisabled();
  await page.getByRole("dialog", { name: "Workflow settings", exact: true }).getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved?.model).toBe("provider/research");
  expect(state.saved?.goal).toBe("Evidence from every source");
});
it("retains settings in the workflow draft and saves only explicit edits", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
  await page.getByRole("textbox", { name: "Goal", exact: true }).fill("A concise report with original sources");
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await page.getByRole("menuitem", { name: "Research model", exact: true }).click();
  expect(page.getByRole("textbox", { name: "Working directory", exact: true }).elements()).toHaveLength(0);
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByRole("spinbutton", { name: "Concurrency", exact: true }).fill("4");
  await page.getByRole("spinbutton", { name: "Timeout (seconds)", exact: true }).fill("1200");
  await userEvent.click(page.getByRole("checkbox", { name: "Allow partial results", exact: true }).element().closest("label")!);
  await expect.element(page.getByRole("checkbox", { name: "Allow partial results", exact: true })).toBeChecked();
  expect(state.saved).toBeUndefined();
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved).toMatchObject({ goal: "A concise report with original sources", model: "provider/research", max_concurrent: 4, timeout_seconds: 1200, allow_partial: true });
  await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Goal", exact: true })).toHaveValue("A concise report with original sources");
});
it("saves a zero-step draft, undoes the final removal, and adds a first step manually", async () => {
  await mount();
  await page.getByRole("button", { name: "Remove step", exact: true }).click();
  await page.getByRole("button", { name: "Report", exact: true }).click();
  await page.getByRole("button", { name: "Remove step", exact: true }).click();
  expect(host.querySelectorAll(".automation-node")).toHaveLength(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved?.nodes).toEqual([]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(host.querySelectorAll(".automation-node-wrap:not(.is-hidden) > .automation-node")).toHaveLength(1);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.getByRole("button", { name: "Fixed tool", exact: true }).click();
  await page.getByRole("textbox", { name: "Source URL", exact: true }).fill("https://example.test/news");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved?.nodes).toHaveLength(1);
  expect(state.saved?.nodes[0].kind).toBe("tool");
});
it("inspects a saved run on a read-only canvas independent of the edited definition", async () => {
  state.run = {
    id: "large", workflow_id: "flow", definition_version: 1,
    definition: { title: "Original flow", goal: "", model: "provider/model", working_directory: "/work", max_concurrent: 1, timeout_seconds: 600, allow_partial: false,
      nodes: [{ id: "original", title: "Original task", kind: "task", instruction: "Keep the original evidence" }] },
    status: "running", revision: 2, context_revision: 1, scheduled_at: "2026-11-15T12:00:00Z", contributions: [], artifacts: [],
    attempts: [{ id: "a", node_id: "original", number: 1, state: "submitted", context_revision: 1 }],
  };
  await mount(1200, true, false);
  await page.getByRole("button", { name: /^Runs/ }).click();
  await page.getByRole("button", { name: /large/ }).click();
  await expect.poll(() => host.querySelectorAll(".automation-run-canvas .automation-node").length).toBe(1);
  await page.getByRole("button", { name: "Original task", exact: true }).click();
  await page.getByText("Instructions", { exact: true }).click();
  await expect.element(page.getByRole("dialog", { name: "Original task", exact: true }).getByText("Keep the original evidence", { exact: true })).toBeVisible();
  expect(host.querySelectorAll(".automation-run-canvas .automation-port, .automation-run-canvas .automation-dock").length).toBe(0);
  await expect.element(page.getByRole("button", { name: "Save", exact: true })).not.toBeInTheDocument();
});
it("keeps 500 parallel item identities inspectable with reachable controls", async () => {
  const definition: Definition = {
    title: "Cluster fleet",
    goal: "Inspect every target",
    model: "provider/model",
    working_directory: "/work",
    max_concurrent: 8,
    timeout_seconds: 3600,
    allow_partial: false,
    nodes: [
      {
        id: "fleet",
        title: "Fleet",
        kind: "parallel",
        depends_on: [],
        concurrency: 8,
      },
    ],
  };
  state.run = {
    actions: { terminal: false, stop: true, retry: false, contribute: true },
    id: "large",
    workflow_id: "flow",
    definition_version: 1,
    definition,
    status: "running",
    revision: 501,
    context_revision: 493,
    scheduled_at: "2026-11-09T12:00:00Z",
    contributions: [],
    artifacts: [],
    attempts: Array.from({ length: 500 }, (_, i) => ({
      id: `attempt_${i}`,
      node_id: "fleet",
      item: { id: `cluster_${i}`, label: `Cluster ${i}` },
      number: 1,
      state: i < 492 ? "completed" : "submitted",
      context_revision: 1,
    })),
  };
  await mount();
  await page.getByRole("button", { name: /^Runs/ }).click();
  await page.getByRole("button", { name: /large/ }).click();
  await page.getByRole("button", { name: "Fleet", exact: true }).click();
  expect(document.querySelector(".automation-run-work-header")?.textContent).toContain("Cluster 499");
  await page.getByRole("button", { name: "Attempt", exact: true }).click();
  await page.getByRole("menuitem", { name: "Cluster 0 · Attempt 1 · Completed", exact: true }).click();
  expect(document.querySelector(".automation-run-work-header")?.textContent).toContain("Cluster 0");
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect
    .element(page.getByRole("button", { name: "Stop run", exact: true }))
    .toBeVisible();
  await page
    .getByRole("button", { name: "Shared context", exact: true })
    .click();
  await expect
    .element(page.getByRole("button", { name: "Stop run", exact: true }))
    .toBeVisible();
});
it("downloads retained reports through the environment session transport", async () => {
  state.run = {
    id: "large",
    workflow_id: "flow",
    definition_version: 1,
    definition: {
      title: "Report",
      goal: "Retain evidence",
      model: "",
      working_directory: "",
      max_concurrent: 1,
      timeout_seconds: 60,
      allow_partial: false,
      nodes: [],
    },
    status: "completed",
    revision: 3,
    context_revision: 2,
    scheduled_at: "2026-11-09T12:00:00Z",
    contributions: [],
    attempts: [],
    artifacts: [
      {
        id: "report",
        node_id: "render",
        media_type: "text/html",
        content: "<h1>Retained report</h1>",
        digest: "digest",
        context_revision: 2,
      },
    ],
  };
  const clicked: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this.href);
  });
  await mount();
  await page.getByRole("button", { name: "Runs", exact: true }).click();
  await page.getByRole("button", { name: /large/ }).click();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await page.getByText("Download HTML", { exact: true }).click();
  await expect
    .poll(() => state.downloads)
    .toEqual(["/_redeven_proxy/api/automation/runs/large/artifacts/report"]);
  expect(clicked).toHaveLength(1);
  expect(clicked[0]).toMatch(/^blob:/);
});
it.each(["light", "dark"])(
  "renders an accessible %s canvas at desktop and narrow widths",
  async (theme) => {
    if (theme === "dark") document.documentElement.classList.add("dark");
    await mount();
    const result = await axe.run(document.body, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
    });
    expect(
      result.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
    await page.screenshot({
      element: host,
      path: "__screenshots__/automation-canvas-" + theme + ".png",
    });
    await page.viewport(390, 900);
    host.style.width = "390px";
    await page.screenshot({
      element: host,
      path: "__screenshots__/automation-canvas-" + theme + "-390.png",
    });
    expect(host.scrollWidth).toBeLessThanOrEqual(390);
    for (const button of host.querySelectorAll<HTMLButtonElement>(
      ".automation-toolbar-actions button,.automation-tabs button",
    )) {
      const bounds = button.getBoundingClientRect();
      const container = host.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(container.left);
      expect(bounds.right).toBeLessThanOrEqual(container.right);
    }
  },
);

it("pans, moves nodes, restores layout with undo and retains the view across tabs", async () => {
  await mount(1200, true, false);
  const surface = () =>
    host.querySelector<HTMLElement>(".floe-infinite-canvas__viewport")!;
  const node = () =>
    host.querySelector<HTMLElement>('[data-node-id="research"]')!;
  const beforeView = surface().style.transform;
  await commands.automationGesture(".automation-infinite", 90, 45);
  expect(surface().style.transform).not.toBe(beforeView);
  const before = node().style.cssText;
  await commands.automationGesture(
    '[data-node-id="research"] .automation-node',
    90,
    50,
  );
  const moved = node().style.cssText;
  expect(moved).not.toBe(before);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(node().style.cssText).toBe(before);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  expect(node().style.cssText).toBe(moved);
  await page.getByRole("button", { name: /^Runs/ }).click();
  await page.getByRole("button", { name: "Canvas", exact: true }).click();
  expect(node().style.cssText).toBe(moved);
  expect(state.saved).toBeUndefined();
});
it("cancels a node drag and supports keyboard positioning and context actions", async () => {
  await mount(1200, true, false);
  const node = () =>
    host.querySelector<HTMLElement>('[data-node-id="research"]')!;
  const before = node().style.cssText;
  await commands.automationGesture(
    '[data-node-id="research"] .automation-node',
    100,
    60,
    true,
  );
  expect(node().style.cssText).toBe(before);
  node().querySelector<HTMLButtonElement>("button")!.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(node().style.cssText).not.toBe(before);
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await expect
    .element(page.getByRole("menu", { name: "Step actions" }))
    .toBeVisible();
  await page
    .getByRole("menuitem", { name: "Duplicate step", exact: true })
    .click();
  await expect
    .poll(() => host.querySelectorAll(".automation-node").length)
    .toBe(3);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(host.querySelectorAll(".automation-node")).toHaveLength(2);
});
it("adds typed steps from the dock and connects only acyclic dependencies", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Fixed tool", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Source URL", exact: true })
    .fill("https://example.test/news");
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page
    .getByRole("button", { name: "Connect from Research", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Connect to Fixed tool", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Connect from Report", exact: true })
    .click();
  await expect
    .element(
      page.getByRole("button", { name: "Connect to Research", exact: true }),
    )
    .toBeDisabled();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const tool = state.saved?.nodes.find((n) => n.kind === "tool");
  expect(tool?.parameters).toEqual({ url: "https://example.test/news" });
  expect(tool?.depends_on).toEqual(["research"]);
});
it("accepts palette drops at a canvas location", async () => {
  await mount(1200, true, false);
  await commands.automationDrop("Condition");
  await expect
    .poll(() => host.querySelectorAll(".automation-node").length)
    .toBe(3);
  await expect
    .element(page.getByRole("textbox", { name: "Field path", exact: true }))
    .toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved?.nodes[2].kind).toBe("condition");
});
it("keeps a floating Redi conversation mounted while hidden and the canvas unchanged", async () => {
  await mount(1200, true, false);
  const canvas = host.querySelector(".automation-canvas")!;
  const bounds = canvas.getBoundingClientRect();
  await page
    .getByRole("button", { name: "Design with Redi", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Message Redi", exact: true })
    .fill("Retain this draft");
  await commands.automationGesture(
    ".automation-flower-window [data-floe-floating-window-titlebar]",
    100,
    30,
  );
  expect(canvas.getBoundingClientRect().width).toBe(bounds.width);
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page
    .getByRole("button", { name: "Design with Redi", exact: true })
    .click();
  await expect
    .element(page.getByRole("textbox", { name: "Message Redi", exact: true }))
    .toHaveValue("Retain this draft");
  expect(state.flowerMounts).toBe(1);
});
it('closes the designer on run admission and retains its draft for the editor', async () => {
  state.publishedVersion = state.publishedRevision = 1;
  await mount(1200, true, false);
  const designer = page.getByRole('button', { name: 'Design with Redi', exact: true });
  const composer = page.getByRole('textbox', { name: 'Message Redi', exact: true });
  await designer.click();
  await composer.fill('Continue designing after this run');
  await page.getByRole('button', { name: 'Run now', exact: true }).click();
  const workflow = page.getByRole('button', { name: 'Open workflow', exact: true });
  await expect.element(workflow).toBeVisible();
  await settleFloatingWindows();
  await expect.element(composer).not.toBeInTheDocument();
  expect(state.flowerSurface?.engaged).toBe(false);
  await workflow.click();
  await expect.element(designer).toBeVisible();
  await expect.element(composer).not.toBeInTheDocument();
  await designer.click();
  await expect.element(composer).toHaveValue('Continue designing after this run');
  expect(state.flowerMounts).toBe(1);
});

it('ignores a late designer opening after run admission', async () => {
  state.publishedVersion = state.publishedRevision = 1;
  await mount(1200, true, false);
  let release!: () => void;
  state.prepareDesigner = () => new Promise(resolve => { release = resolve; });
  await page.getByRole('button', { name: 'Design with Redi', exact: true }).click();
  await page.getByRole('button', { name: 'Run now', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Open workflow', exact: true })).toBeVisible();
  release();
  await settleFloatingWindows();
  expect(state.flowerMounts).toBe(0);
});

it("opens the template chooser without persisting a definition", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect
    .element(page.getByText("Create your first workflow", { exact: true }))
    .not.toBeInTheDocument();
  expect(page.getByRole('button', { name: /Use a template/ }).query()).toBeNull();
  await page.getByRole('button', { name: /Blank workflow/ }).click();
  await expect.element(page.getByRole("button", { name: /Invoice reconciliation/ })).toBeVisible();
  expect(state.saved).toBeUndefined();
});

it('opens all three extension catalogs for the current workflow only', async () => {
  await mount(1200, true, false);
  await page.getByRole('button', { name: 'Workflow settings', exact: true }).click();
  await page.getByRole('button', { name: 'Workflow extensions', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /^Workflow extensions/ });
  await expect.element(dialog.getByRole('tab', { name: 'Plugins', exact: true })).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('tab', { name: 'Skills', exact: true }).click();
  await dialog.getByRole('tab', { name: 'MCP', exact: true }).click();
  await dialog.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await expect.poll(() => state.calls.filter(path => path.includes('/extensions/')).map(path => path.slice(path.indexOf('/workflows/'))).sort()).toEqual(expect.arrayContaining(['skills', 'mcp', 'agent-plugins'].map(area => `/workflows/flow/extensions/${area}`)));
  expect(state.calls.some(path => /^\/_redeven_proxy\/api\/ai\/(skills|mcp|agent-plugins)/.test(path))).toBe(false);
});
it.each([1440, 390])('keeps workflow extensions aligned and reachable at %s', async width => {
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  document.documentElement.classList.toggle('dark', width === 1440);
  const names = ['redeven-automation-authoring', 'redeven-environment', 'redeven-app-authoring', 'redeven-tessiven'];
  state.workflowSkills = Array.from({ length: 16 }, (_, index) => {
    const name = names[index] ?? `research-skill-${index}`;
    return { id: name, name, path: `/skills/${name}/SKILL.md`, description: 'Review the project and prepare a concise report for this workflow.', scope: 'system_bundle', enabled: true, effective: true };
  });
  await page.viewport(width, width === 390 ? 740 : 900);
  host = document.createElement('div'); host.style.cssText = 'height:100dvh;width:100%'; document.body.append(host);
  dispose = render(() => <FloeProvider config={{ theme: { defaultTheme: width === 1440 ? 'dark' : 'light' } }}><I18nProvider><AutomationWorkspace ready canWrite canManageExtensions storageKey="acceptance" /></I18nProvider></FloeProvider>, host);
  await page.getByRole('button', { name: /^Morning research/ }).click();
  await page.getByRole('button', { name: automationText('zh-CN', 'settings'), exact: true }).click();
  const launcher = page.getByRole('button', { name: '当前流程的扩展', exact: true });
  await launcher.click();
  const dialog = page.getByRole('dialog', { name: /^当前流程的扩展/ });
  await dialog.getByRole('tab', { name: '技能', exact: true }).click();
  await expect.element(dialog.getByRole('heading', { name: '自动化工作流', exact: true })).toBeVisible();
  await settleFloatingWindows();
  const frame = dialog.element().getBoundingClientRect();
  const list = dialog.element().querySelector('.flower-extension-list')!.getBoundingClientRect();
  expect(frame.width).toBeGreaterThan(width === 390 ? 325 : 800);
  expect(frame.left).toBeGreaterThanOrEqual(4);
  expect(list.left - frame.left).toBeGreaterThanOrEqual(12);
  expect(frame.right - list.right).toBeGreaterThanOrEqual(12);
  await expect.element(dialog.getByText('系统内置', { exact: true }).first()).toBeVisible();
  const search = dialog.getByRole('textbox', { name: '搜索' });
  const create = dialog.getByRole('button', { name: '创建技能', exact: true });
  const field = search.element().getBoundingClientRect();
  const action = create.element().getBoundingClientRect();
  expect(action.right).toBeLessThanOrEqual(frame.right - 10);
  if (width > 390) expect(Math.abs((field.top + field.bottom - action.top - action.bottom) / 2)).toBeLessThan(2);
  else expect(action.top).toBeGreaterThanOrEqual(field.bottom);
  await page.screenshot({ path: `__screenshots__/workflow-extensions-zh-CN-${width}.png` });
  const scroll = dialog.element().querySelector<HTMLElement>('.flower-extensions-content')!;
  scroll.scrollTop = scroll.scrollHeight;
  expect(scroll.scrollTop).toBeGreaterThan(100);
  expect(scroll.scrollWidth).toBe(scroll.clientWidth);
  expect(dialog.getByRole('heading', { name: 'research-skill-15' }).element().getBoundingClientRect().bottom).toBeLessThanOrEqual(frame.bottom);
  expect(Math.abs(search.element().getBoundingClientRect().top - field.top)).toBeLessThan(2);
  await search.fill('tessiven');
  await dialog.getByRole('tab', { name: 'MCP' }).click();
  await dialog.getByRole('tab', { name: '插件' }).click();
  expect(dialog.element().getBoundingClientRect().height).toBeCloseTo(frame.height, 0);
  await dialog.getByRole('tab', { name: '技能' }).click();
  await expect.element(search).toHaveValue('tessiven');
  await create.click();
  const nested = page.getByRole('dialog', { name: '创建技能', exact: true });
  await expect.element(nested).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(nested).not.toBeInTheDocument();
  await expect.element(search).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(launcher).toBeVisible();
  await expect.element(launcher).toHaveFocus();
});
it("keeps the Redi draft when switching from a blank start to manual canvas editing", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: /Blank workflow/ }).click();
  await expect.element(page.getByRole("heading", { name: "What would you like to automate?", exact: true })).toBeVisible();
  expect(state.saved).toBeUndefined();
  const editor = document.querySelector<HTMLTextAreaElement>(".automation-flower-entry textarea")!;
  await userEvent.fill(editor, "Retain my initial goal");
  await page.getByRole("button", { name: "Task", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Instruction", exact: true })).toBeVisible();
  await expect.poll(() => document.querySelector(".automation-flower-entry")?.hasAttribute("hidden")).toBe(true);
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: "Design with Redi", exact: true }).click();
  await expect.poll(() => document.querySelector(".automation-flower-window textarea")).toBe(editor);
  expect(editor.value).toBe("Retain my initial goal");
  expect(state.flowerMounts).toBe(1);
});
it.each(["light", "dark"])(
  "captures the Chinese %s library, canvas and scheduling surfaces",
  async (theme) => {
    if (theme === "dark") document.documentElement.classList.add("dark");
    localStorage.setItem("redeven_ui_language_preference", "zh-CN");
    state.saved = starterDefinition(
      "news",
      (key) => automationText("zh-CN", key),
      "provider/model",
      "/work",
    );
    state.run = {
      id: "large",
      workflow_id: "flow",
      directory: "/work/.redeven-runs/flow/large",
      workspace_ready: true,
      definition_version: 1,
      definition: state.saved,
      status: "completed",
      revision: 7,
      context_revision: 6,
      scheduled_at: "2026-11-10T16:00:00Z",
      attempts: state.saved.nodes.map((node, i) => ({
        id: `attempt_${i}`,
        node_id: node.id,
        number: 1,
        state: "completed",
        context_revision: i + 1,
        result: { verified: true },
      })),
      contributions: [
        {
          id: "sources",
          kind: "finding",
          node_id: state.saved.nodes[0].id,
          text: "已收集可信来源，覆盖开源项目、人工智能与开发者工具。",
          basis: 1,
          revision: 2,
          created_at: "2026-11-10T16:01:00Z",
        },
        {
          id: "verified",
          kind: "finding",
          node_id: state.saved.nodes[1].id,
          text: "逐项核验原始材料，保留发布时间与引用，合并重复报道。",
          basis: 2,
          revision: 3,
          created_at: "2026-11-10T16:04:00Z",
        },
        {
          id: "report",
          kind: "result",
          node_id: state.saved.nodes[3].id,
          text: "日报已经生成，共包含六条要闻及对应来源。",
          basis: 3,
          revision: 6,
          created_at: "2026-11-10T16:07:00Z",
        },
      ],
      artifacts: [
        {
          id: "report",
          node_id: state.saved.nodes[3].id,
          media_type: "text/html",
          content:
            '<!doctype html><html lang="zh-CN"><style>body{font:16px/1.8 system-ui;padding:32px;color:#242424;background:#faf9f6}small{color:#67675f}h1{font-size:32px}article{border-top:1px solid #ddd8ca;padding:20px 0}</style><small>2026.11.10 · 每日精选</small><h1>今日科技日报</h1><p>从原始资料中整理值得关注的进展。</p><article><h2>开源生态持续演进</h2><p>本节呈现已经核验的主要进展、影响与原始来源。</p></article><article><h2>人工智能研究动态</h2><p>本节保留研究结论及其适用范围，便于进一步阅读。</p></article></html>',
          digest: "c74f…97b2",
          context_revision: 6,
        },
      ],
    };
    await page.viewport(1440, 1000);
    host = document.createElement("div");
    host.style.cssText = "height:1000px;width:1440px";
    document.body.append(host);
    dispose = render(
      () => (
        <I18nProvider>
          <AutomationWorkspace
            canWrite
            storageKey="visual-acceptance"
            renderFlower={renderTestFlower}
          />
        </I18nProvider>
      ),
      host,
    );
    await expect
      .element(page.getByRole("heading", { name: "自动化", exact: true }))
      .toBeVisible();
    await page.screenshot({
      element: host,
      path: `__screenshots__/redesign-library-${theme}.png`,
    });
    const cards = host.querySelectorAll<HTMLButtonElement>(
      ".automation-flow-card",
    );
    cards[0].click();
    await expect
      .poll(() => host.querySelectorAll(".automation-node").length)
      .toBe(4);
    await page
      .getByRole("button", { name: "发现新闻来源", exact: true })
      .click({ button: "right" });
    await expect
      .element(page.getByRole("menu", { name: "步骤操作", exact: true }))
      .toBeVisible();
    await page.screenshot({
      path: `__screenshots__/redesign-context-menu-${theme}.png`,
    });
    await page.getByRole("menuitem", { name: "配置步骤", exact: true }).click();
    await settleFloatingWindows();
    await page.screenshot({
      path: `__screenshots__/redesign-inspector-${theme}.png`,
    });
    await page.screenshot({
      element: document.querySelector<HTMLElement>(
        ".automation-inspector-window",
      )!,
      path: `__screenshots__/inspector-detail-${theme}.png`,
    });
    await page
      .getByRole("button", { name: "关闭", exact: true })
      .last()
      .click();
    await page
      .getByRole("button", { name: "用 Redi 设计", exact: true })
      .click();
    await settleFloatingWindows();
    await page.screenshot({
      path: `__screenshots__/redesign-canvas-flower-${theme}.png`,
    });
    await page
      .getByRole("button", { name: "关闭", exact: true })
      .last()
      .click();
    await page.getByRole("button", { name: "流程设置", exact: true }).click();
    await settleFloatingWindows();
    await page.screenshot({ path: `__screenshots__/redesign-settings-${theme}.png` });
    await page.getByRole("button", { name: "关闭", exact: true }).last().click();
    await page.getByRole("button", { name: "定时", exact: true }).click();
    await settleFloatingWindows();
    await page.screenshot({
      path: `__screenshots__/redesign-schedule-${theme}.png`,
    });
    const result = await axe.run(document.body, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
    });
    expect(
      result.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          message: n.failureSummary,
        })),
      })),
    ).toEqual([]);
    await page
      .getByRole("button", { name: "关闭", exact: true })
      .last()
      .click();
    await page.getByRole("button", { name: "发布版本", exact: true }).click();
    await settleFloatingWindows();
    await page.screenshot({
      path: `__screenshots__/redesign-grant-${theme}.png`,
    });
    expect(
      (
        await axe.run(document.body, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
        })
      ).violations.map((v) => v.id),
    ).toEqual([]);
    await page
      .getByRole("button", { name: "关闭", exact: true })
      .last()
      .click();
    await page.getByRole("button", { name: /^运行记录/ }).click();
    await page.getByRole("button", { name: /large/ }).click();
    await settleFloatingWindows();
    await page.screenshot({
      path: `__screenshots__/redesign-runs-${theme}.png`,
    });
    await page.getByRole("button", { name: "流程上下文", exact: true }).click();
    await page.screenshot({
      path: `__screenshots__/redesign-context-${theme}.png`,
    });
    expect(
      (
        await axe.run(document.body, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
        })
      ).violations.map((v) => v.id),
    ).toEqual([]);
    await page.getByRole("button", { name: "文件", exact: true }).click();
    await expect.element(page.getByRole("button", { name: "report.html", exact: true })).toBeVisible();
    await page.screenshot({
      path: `__screenshots__/redesign-artifacts-${theme}.png`,
    });
  },
);

async function settleFloatingWindows() {
  await expect
    .poll(() =>
      [...document.querySelectorAll("[data-floating-presence]")].every(
        (el) =>
          el.hasAttribute("hidden") || el.getAttribute("data-floating-presence") === "open" ||
          el.getAttribute("data-floating-presence") === "closed",
      ),
    )
    .toBe(true);
  await Promise.all(
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations !== Infinity)
      .map((a) => a.finished.catch(() => {})),
  );
}

it("clears a removed step JSON error so the remaining workflow can be saved", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Fixed tool", exact: true }).click();
  await page.getByText("Parameters (JSON)", { exact: true }).first().click();
  await page
    .getByRole("textbox", { name: "Parameters (JSON)", exact: true })
    .fill("{");
  await expect
    .element(
      page.getByRole("textbox", { name: "Parameters (JSON)", exact: true }),
    )
    .toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Remove step", exact: true }).click();
  await expect
    .element(page.getByRole("button", { name: "Save", exact: true }))
    .not.toBeInTheDocument();
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Instruction", exact: true })
    .fill("Retain only this research");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => state.saved?.nodes.length).toBe(2);
});
it("synchronizes raw parameters when the source URL is edited", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Fixed tool", exact: true }).click();
  await page.getByText("Parameters (JSON)", { exact: true }).first().click();
  const raw = page.getByRole("textbox", {
    name: "Parameters (JSON)",
    exact: true,
  });
  await raw.fill("{");
  await page
    .getByRole("textbox", { name: "Source URL", exact: true })
    .fill("https://example.test/updated");
  await expect.element(raw).not.toHaveAttribute("aria-invalid", "true");
  expect(
    JSON.parse(
      (document.querySelector("textarea") as HTMLTextAreaElement).value,
    ),
  ).toEqual({
    url: "https://example.test/updated",
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved?.nodes[2].parameters).toEqual({
    url: "https://example.test/updated",
  });
});

it("publishes the reviewed tools and enables an interval only after the separate schedule action", async () => {
  await mount(1200, true, false);
  await page
    .getByRole("button", { name: "Publish version", exact: true })
    .click();
  await page.getByText("Authorization details", { exact: true }).click();
  await userEvent.click(page.getByRole("checkbox", { name: "Read webpages", exact: true }).element().closest("label")!);
  await page
    .getByRole("button", { name: "Publish version", exact: true })
    .last()
    .click();
  await expect.poll(() => state.publishedVersion).toBe(1);
  expect(state.publishBody?.tools).toEqual(["web_search_pages"]);
  expect(state.publishBody?.revision).toBe(1);
  expect(Date.parse(state.publishBody!.expires_at)).toBeGreaterThan(Date.now());
  expect(state.schedule).toBeUndefined();
  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await page
    .getByRole("button", { name: "Fixed interval", exact: true })
    .click();
  await page.getByRole("button", { name: "Unit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Minutes", exact: true }).click();
  await page
    .getByRole("spinbutton", { name: "Fixed interval", exact: true })
    .fill("90");
  await page
    .getByRole("button", { name: "Enable schedule", exact: true })
    .click();
  await expect.poll(() => state.schedule?.enabled).toBe(true);
  expect(state.schedule?.cadence).toEqual({
    kind: "interval",
    interval_ms: 5400000,
  });
  expect(state.schedule?.version).toBe(1);
});
it("removes an invalid parallel item without retaining a hidden error", async () => {
  await mount(1200, true, false);
  await page
    .getByRole("button", { name: "Parallel group", exact: true })
    .click();
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Item name", exact: true })
    .fill("Cluster A");
  await page.getByText("Item data", { exact: true }).first().click();
  await page.getByRole("textbox", { name: "Item data", exact: true }).fill("{");
  await page.getByRole("button", { name: "Remove item", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => state.saved?.nodes[2].items).toEqual([]);
});

it("retains layout history when returning from the read-only run view", async () => {
  const warnings = vi.spyOn(console, "warn");
  await mount(1200, true, false);
  const node = () =>
    host.querySelector<HTMLElement>('[data-node-id="research"]')!;
  const before = node().style.cssText;
  await commands.automationGesture(
    '[data-node-id="research"] .automation-node',
    80,
    30,
  );
  expect(node().style.cssText).not.toBe(before);
  await page.getByRole("button", { name: /^Runs/ }).click();
  await expect.element(page.getByRole("button", { name: "Undo", exact: true })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Canvas", exact: true }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(node().style.cssText).toBe(before);
  expect(
    warnings.mock.calls
      .flat()
      .some((message) =>
        String(message).includes("computations created outside"),
      ),
  ).toBe(false);
});

it.each(["Condition", "Join", "Render report", "Deliver artifact"])(
  "configures the %s step without requiring raw JSON",
  async (label) => {
    await mount();
    await page.getByRole("button", { name: label, exact: true }).click();
    if (label === "Condition") {
      await page
        .getByRole("textbox", { name: "Field path", exact: true })
        .fill("verified");
      await page
        .getByRole("textbox", { name: "Equals (JSON)", exact: true })
        .fill("true");
    } else if (label === "Join") {
      await userEvent.click(page.getByRole("checkbox", { name: "Allow partial results", exact: true }).element().closest("label")!);
      await page
        .getByRole("spinbutton", {
          name: "Minimum successful items",
          exact: true,
        })
        .fill("1");
    } else if (label === "Render report") {
      await page
        .getByRole("textbox", { name: "HTML template", exact: true })
        .fill("<h1>{{.Title}}</h1>");
    } else {
      await expect
        .element(
          page.getByRole("checkbox", {
            name: "Review before delivery",
            exact: true,
          }),
        )
        .toBeChecked();
    }
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const saved = state.saved?.nodes[2];
    expect(saved?.depends_on).toEqual(["research"]);
    if (label === "Condition")
      expect(saved?.condition).toEqual({
        node_id: "research",
        field: "verified",
        equals: true,
      });
    if (label === "Join")
      expect([saved?.join_policy, saved?.minimum_success]).toEqual([
        "partial",
        1,
      ]);
    if (label === "Render report")
      expect(saved?.template).toBe("<h1>{{.Title}}</h1>");
    if (label === "Deliver artifact") expect(saved?.require_review).toBe(true);
  },
);

it("changes the node type in its titlebar and manages dependency chips without a form", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Report", exact: true }).click();
  await expect
    .poll(
      () => document.querySelector(".automation-dependency-chip")?.textContent,
    )
    .toBe("Research");
  await page.getByRole("button", { name: "Remove prerequisite: Research", exact: true }).click();
  await expect
    .poll(() => document.querySelectorAll(".automation-dependency-chip").length)
    .toBe(0);
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await page.getByRole("menuitem", { name: "Fixed tool", exact: true }).click();
  await expect
    .poll(() =>
      document.querySelector('[data-node-id="render"] .automation-node-art[data-kind="tool"]'),
    )
    .not.toBeNull();
  await expect
    .poll(() =>
      document.querySelector('.automation-node-type-trigger .automation-node-art[data-kind="tool"]'),
    )
    .not.toBeNull();
  expect(getComputedStyle(document.querySelector('.automation-node-type-trigger .automation-node-art[data-kind="tool"]')!).color)
    .toBe(getComputedStyle(document.querySelector('[data-node-id="render"] .automation-node-art[data-kind="tool"]')!).color);
  await page
    .getByRole("textbox", { name: "Source URL", exact: true })
    .fill("https://example.test/report");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved?.nodes[1]).toMatchObject({
    id: "render",
    title: "Report",
    kind: "tool",
    depends_on: [],
    parameters: { url: "https://example.test/report" },
  });
});

// Closing must preserve the visible surface until Floe finishes its exit transition.
it.each([
  ["Workflow settings", ".automation-settings-dialog"],
  ["Schedule", ".automation-control-dialog"],
  ["Publish version", ".automation-control-dialog"],
])("retains %s content through closing and rapid reversal", async (label, selector) => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: label, exact: true }).click();
  await settleFloatingWindows();
  const surface = document.querySelector<HTMLElement>(selector)!;
  const text = surface.textContent;
  (page.getByRole("button", { name: "Close", exact: true }).last().element() as HTMLButtonElement).click();
  expect(surface.isConnected).toBe(true);
  expect(surface.getAttribute("data-floating-presence")).toBe("exiting");
  expect(surface.textContent).toBe(text);
  expect(surface.closest("[data-floe-dialog-overlay-root]")?.getAttribute("aria-hidden")).toBe("true");
  (page.getByRole("button", { name: label, exact: true }).element() as HTMLButtonElement).click();
  await expect.poll(() => surface.getAttribute("data-floating-presence")).toBe("open");
  expect(document.querySelector(selector)).toBe(surface);
});


it("invalidates schedule previews on cadence edits, including a response that arrives late", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await page.getByRole("button", { name: "Preview next runs", exact: true }).click();
  await expect.poll(() => document.querySelectorAll(".automation-schedule-preview li").length).toBe(2);
  await page.getByRole("button", { name: "Fixed interval", exact: true }).click();
  expect(document.querySelector(".automation-schedule-preview")).toBeNull();
  let release!: () => void;
  state.previewWait = new Promise<void>(resolve => { release = resolve; });
  await page.getByRole("button", { name: "Preview next runs", exact: true }).click();
  await page.getByRole("spinbutton", { name: "Fixed interval", exact: true }).fill("4");
  release();
  await expect.element(page.getByRole("button", { name: "Preview next runs", exact: true })).not.toBeDisabled();
  expect(document.querySelector(".automation-schedule-preview")).toBeNull();
});


it("requires an independent confirmation to archive and returns focus on cancel", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByText("Manage workflow", { exact: true }).click();
  await page.getByRole("button", { name: "Delete workflow", exact: true }).click();
  await expect.element(page.getByRole("dialog", { name: "Delete workflow", exact: true })).toBeVisible();
  expect(state.archived).toBe(false);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.poll(() => document.activeElement?.textContent).toBe("Delete workflow");
  expect(state.archived).toBe(false);
  await page.getByRole("button", { name: "Delete workflow", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete workflow", exact: true }).getByRole("button", { name: "Delete workflow", exact: true }).click();
  await expect.poll(() => state.archived).toBe(true);
  await expect.element(page.getByRole("heading", { name: "Automations", exact: true })).toBeVisible();
  expect(state.calls.filter(path => path.endsWith("/archive"))).toHaveLength(1);
});

it.each([{ theme: "light", width: 1440 }, { theme: "dark", width: 1440 }, { theme: "light", width: 390 }, { theme: "dark", width: 390 }])(
  "audits all configuration surfaces and menus ($theme, $width)", async ({ theme, width }) => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    await mount(width, true, false);
    const shot = async (name: string) => {
      await settleFloatingWindows();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      for (const surface of document.querySelectorAll<HTMLElement>('[role="dialog"]:not([aria-hidden="true"])')) {
        const box = surface.getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(-1);
        expect(box.right).toBeLessThanOrEqual(width + 1);
      }
      await page.screenshot({ path: `__screenshots__/audit-${name}-${theme}-${width}.png` });
    };
    const close = async () => {
      await page.getByRole("button", { name: "Close", exact: true }).last().click();
      await settleFloatingWindows();
    };
    for (const [kind, label] of [["agent", "Redi task"], ["tool", "Fixed tool"], ["parallel", "Parallel group"], ["condition", "Condition"], ["join", "Join"], ["render", "Render report"], ["deliver", "Deliver artifact"]]) {
      await page.getByRole("button", { name: label, exact: true }).click();
      if (kind === "join") await userEvent.click(page.getByRole("checkbox", { name: "Allow partial results", exact: true }).element().closest("label")!);
      if (kind === "parallel") await page.getByRole("button", { name: "Add item", exact: true }).click();
      await shot(`node-${kind}`);
      if (kind === "tool") {
        await page.getByRole("button", { name: "Fixed tool", exact: true }).last().click();
        await shot("tool-menu");
        await userEvent.keyboard("{Escape}");
      }
      if (kind === "agent") {
        await userEvent.click(document.querySelector<HTMLElement>(".automation-output-format > summary")!);
        await shot("result-schema");
        await page.getByRole("button", { name: "Type", exact: true }).click();
        await shot("node-type-menu");
        await userEvent.keyboard("{Escape}");
        await page.getByRole("button", { name: "Add prerequisite", exact: true }).click();
        await shot("dependency-menu");
        await userEvent.keyboard("{Escape}");
      }
      await close();
    }
    await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
    await page.getByText("Advanced settings", { exact: true }).click();
    await shot("settings-advanced");
    await page.getByRole("button", { name: "Model", exact: true }).click();
    await shot("settings-model");
    await userEvent.keyboard("{Escape}");
    await close();
    await page.getByRole("button", { name: "Schedule", exact: true }).click();
    await page.getByText("Advanced settings", { exact: true }).click();
    await page.getByRole("button", { name: "When already running", exact: true }).click();
    await shot("schedule-policy");
    await page.getByRole("menuitem", { name: "Queue", exact: true }).click();
    await page.getByRole("spinbutton", { name: "Queue", exact: true }).fill("3");
    await page.getByRole("button", { name: "Preview next runs", exact: true }).click();
    await page.getByText("Schedule history", { exact: true }).click();
    await expect.element(page.getByText("No scheduled runs yet", { exact: true })).toBeVisible();
    await shot("schedule-expanded");
    await page.getByRole("button", { name: "After completion", exact: true }).click();
    await page.getByRole("button", { name: "Unit", exact: true }).click();
    await shot("schedule-unit");
    await page.getByRole("menuitem", { name: "Minutes", exact: true }).click();
    await shot("schedule-completion");
    await close();
    await page.getByRole("button", { name: "Publish version", exact: true }).click();
    await page.getByText("Manage workflow", { exact: true }).click();
    await shot("manage");
    await page.getByRole("button", { name: "Delete workflow", exact: true }).click();
    await shot("delete-confirm");
    expect((await axe.run(document.body, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } })).violations.map(v => v.id)).toEqual([]);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await close();
    state.revision = 2;
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "Review changes", exact: true }).click();
    await shot("revision-review");
    expect(document.querySelectorAll(".automation-revision > details[open]")).toHaveLength(0);
  }, 60000,
);


it.each(["light", "dark"])("keeps validation and errors actionable in the %s theme", async theme => {
  document.documentElement.classList.toggle("dark", theme === "dark");
  await mount(390, true, false);
  state.issues = [{ node_id: "research", field: "instruction", code: "required" }];
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await expect.element(page.getByRole("button", { name: "Research · Instruction", exact: true })).toBeVisible();
  expect(host.querySelector(".automation-validation")).toBeNull();
  await settleFloatingWindows();
  await page.screenshot({ path: `__screenshots__/audit-validation-${theme}-390.png` });
  await page.getByRole("button", { name: "Research · Instruction", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Instruction", exact: true })).toBeVisible();
  expect(state.publishBody).toBeUndefined();
});

it("keeps read-only authorization and schedule controls inert", async () => {
  const [canWrite, setCanWrite] = createSignal(true);
  await mount(390, canWrite, false);
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  setCanWrite(false);
  await expect.element(page.getByRole("button", { name: "Daily", exact: true })).toBeDisabled();
  await page.getByText("Advanced settings", { exact: true }).click();
  await expect.element(page.getByRole("button", { name: "When already running", exact: true })).toBeDisabled();
  await expect.element(page.getByRole("button", { name: "Publish version", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  setCanWrite(true);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByText("Authorization details", { exact: true }).click();
  setCanWrite(false);
  await expect.element(page.getByRole("checkbox", { name: "Web search", exact: true })).toBeDisabled();
  await page.getByText("Manage workflow", { exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Delete workflow", exact: true })).toBeDisabled();
  expect(state.archived).toBe(false);
  expect(state.publishBody).toBeUndefined();
  expect(state.schedule).toBeUndefined();
});

it.each(["light", "dark"])("edits a generic workflow with nested steps, references and precise connections in %s", async theme => {
  document.documentElement.classList.toggle("dark", theme === "dark");
  state.saved = { format: 2, title: "Morning research", goal: "Research and create files", model: "provider/model", working_directory: "/work", max_concurrent: 3, timeout_seconds: 600, allow_partial: false, nodes: [
    { id: "research", title: "Research", kind: "task", instruction: "Discover relevant sources", depends_on: [] },
    { id: "parallel", title: "Verify sources", kind: "parallel", depends_on: [], concurrency: 3, steps: [{ id: "read", title: "Read", kind: "task", instruction: "Read the assigned source", depends_on: [] }, { id: "verify", title: "Verify", kind: "task", instruction: "Verify the evidence", depends_on: ["read"] }] },
  ] };
  await mount(1440, true, false);
  expect(document.querySelector(".automation-node-grip")).toBeNull();
  expect([...document.querySelectorAll(".automation-dock button")].map(button => button.getAttribute("aria-label"))).toEqual(["Trigger", "Task", "Parallel group", "Condition", "Repeat steps", "Wait"]);
  await commands.automationConnect("research", "parallel");
  await expect.poll(() => document.querySelectorAll(".automation-edge-line").length).toBe(1);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[1].depends_on).toEqual(["research"]);
  await page.getByRole("button", { name: "Research → Verify sources", exact: true }).click();
  await userEvent.keyboard("{Delete}");
  await expect.poll(() => document.querySelectorAll(".automation-edge-line").length).toBe(0);
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.poll(() => document.querySelectorAll(".automation-edge-line").length).toBe(1);
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await page.getByRole("button", { name: "Add reference", exact: true }).click();
  await page.getByRole("textbox", { name: "Label", exact: true }).fill("Editorial direction");
  await page.getByRole("textbox", { name: "Content or location", exact: true }).fill("Prioritize primary sources and clearly state uncertainty.");
  await settleFloatingWindows();
  await page.screenshot({ path: `__screenshots__/generic-reference-${theme}.png` });
  await page.getByRole("dialog", { name: "References", exact: true }).getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => document.querySelectorAll(".automation-node-references").length).toBe(1);
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: "Expand block Verify sources", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Read", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Read", exact: true }).click();
  await page.getByRole("textbox", { name: "Instruction", exact: true }).fill("Read and retain the source in this run's files.");
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.screenshot({ path: `__screenshots__/generic-block-${theme}.png` });
  await page.getByRole("button", { name: "Collapse block Verify sources", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[1].steps?.[0].instruction).toContain("this run's files");
  await page.screenshot({ path: `__screenshots__/generic-canvas-${theme}.png` });
});

it.each([1440, 390])("edits daily trigger settings without a second schedule surface at %s", async width => {
  const starter = starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work");
  state.saved = { ...starter, title: "Morning research", nodes: starter.nodes.slice(0, 2) };
  await mount(width, true, false);
  expect(document.querySelector("header")?.textContent).not.toContain("Schedule");
  await page.getByRole("button", { name: "Scheduled", exact: true }).click();
  await page.getByLabelText("Time", { exact: true }).fill("09:30");
  await page.getByLabelText("Timezone", { exact: true }).fill("America/New_York");
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByRole("button", { name: "When already running", exact: true }).click();
  await page.getByRole("menuitem", { name: "Allow concurrent runs", exact: true }).click();
  await page.getByLabelText("Active run limit", { exact: true }).fill("3");
  await page.getByLabelText("Run limit · 0 is unlimited", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[0].trigger).toMatchObject({ cadence: { kind: "daily", hour: 9, minute: 30, timezone: "America/New_York" }, overlap: "allow", capacity: 3, max_runs: 20 });
  await page.getByRole("button", { name: "Scheduled", exact: true }).click();
  await settleFloatingWindows();
  await page.screenshot({ path: `__screenshots__/generic-trigger-${width}.png` });
  expect((await axe.run(document.body, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } })).violations.map(v => v.id)).toEqual([]);
});

it.each([1440, 390])('saves a weekly local time and weekday without enabling the schedule at %s', async width => {
  const starter = starterDefinition('news', key => automationText('en-US', key), 'provider/model', '/work');
  state.saved = {...starter,title:'Morning research',nodes:starter.nodes.slice(0,2)};
  await mount(width,true,false);
  await page.getByRole('button',{name:'Scheduled',exact:true}).click();
  await page.getByLabelText('Time',{exact:true}).fill('09:30');
  await page.getByLabelText('Timezone',{exact:true}).fill('America/New_York');
  await page.getByRole('button',{name:'Schedule',exact:true}).click();
  await page.getByRole('menuitem',{name:'Weekly',exact:true}).click();
  const weekday=page.getByRole('button',{name:'Day of week',exact:true});
  await expect.element(weekday).toHaveTextContent('Monday');
  await weekday.click();
  await page.getByRole('menuitem',{name:'Friday',exact:true}).click();
  await page.getByRole('button',{name:'Close',exact:true}).last().click();
  await page.getByRole('button',{name:'Save',exact:true}).click();
  expect(state.saved.nodes[0].trigger?.cadence).toEqual({kind:'weekly',weekday:5,hour:9,minute:30,timezone:'America/New_York'});
  expect(state.schedule).toBeUndefined();
  await page.getByRole('button',{name:'Scheduled',exact:true}).click();
  await expect.element(weekday).toHaveTextContent('Friday');
  await expect.element(page.getByLabelText('Time',{exact:true})).toHaveValue('09:30');
});

it("collects typed manual input and previews actual run files", async () => {
  const warnings = vi.spyOn(console, "warn");
  const projectID = '00000000-0000-4000-8000-000000000123';
  state.saved = { ...starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work"), title: "Morning research", input_schema: { type: "object", properties: { topic: { type: "string", title: "Topic" }, limit: { type: "integer", title: "Limit", default: 5 } }, required: ["topic"] } };
  state.saved.nodes = state.saved.nodes.slice(0, 2);
  state.publishedVersion = state.publishedRevision = 1;
  state.run = { id: "large", workflow_id: "flow", definition_version: 1, definition: state.saved, status: "running", revision: 1, context_revision: 1, scheduled_at: "2026-11-10T16:00:00Z", directory: "/runs/flow/large", workspace_ready: true, attempts: [], artifacts: [], contributions: [] };
  await mount(1200, true, false, true, undefined, projectID);
  await page.getByRole("button", { name: "Run now", exact: true }).click();
  await page.getByRole("textbox", { name: "Topic", exact: true }).fill("Energy policy");
  await page.getByRole("spinbutton", { name: "Limit", exact: true }).fill("3");
  await page.screenshot({ path: "__screenshots__/generic-run-input.png" });
  await page.getByRole("dialog", { name: "Run now", exact: true }).getByRole("button", { name: "Run now", exact: true }).click();
  expect(state.runRequest).toMatchObject({ entry: "start", input: { topic: "Energy policy", limit: 3 } });
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "report.html", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "report.html", exact: true }).click();
  await expect.element(page.getByRole("dialog", { name: "report.html", exact: true })).toBeVisible();
  await expect.poll(() => state.calls.some(path => path.endsWith("/runs/large/file-content"))).toBe(true);
  expect(state.scopedCalls.filter(call => call.path.includes('/runs/large/')).every(call => call.projectID === projectID)).toBe(true);
  expect(state.previews).toEqual([]);
  await expect.poll(() => document.querySelector('.flower-task-file-preview-dialog iframe')).not.toBeNull();
  await page.screenshot({ path: "__screenshots__/managed-run-file-preview-light.png" });
  document.documentElement.classList.add("dark");
  await new Promise(resolve => requestAnimationFrame(resolve));
  await page.screenshot({ path: "__screenshots__/managed-run-file-preview-dark.png" });
  expect(warnings.mock.calls.filter(([message]) => String(message).includes("computations created outside"))).toEqual([]);
});

it("preserves run input drafts and makes defaults and cleared optional fields match the submitted input", async () => {
  const initial = { ...starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work"), input_schema: { type: "object", properties: {
    topic: { type: "string", title: "Topic", default: "Default topic" },
    targets: { type: "array", title: "Targets", default: ["one"] },
    limit: { type: "integer", title: "Limit", default: 5 },
    dry_run: { type: "boolean", title: "Dry run" },
  }, required: ["topic", "dry_run"] } };
  initial.nodes[0].trigger!.input = { topic: "Trigger topic" };
  const [definition, setDefinition] = createSignal<Definition>(initial);
  let submitted: unknown;
  host = document.createElement("div"); document.body.append(host);
  dispose = render(() => <AutomationRunInput open busy={false} definition={definition()} t={key => automationText("en-US", key)} onClose={() => {}} onRun={(entry, input) => { submitted = { entry, input }; }} />, host);
  await expect.element(page.getByRole("textbox", { name: "Topic", exact: true })).toHaveValue("Trigger topic");
  await expect.element(page.getByRole("textbox", { name: "Targets", exact: true })).toHaveValue('[\n  "one"\n]');
  await page.getByRole("textbox", { name: "Topic", exact: true }).fill("Edited topic");
  await page.getByRole("textbox", { name: "Targets", exact: true }).fill("[unfinished");
  const targetInput = page.getByRole("textbox", { name: "Targets", exact: true }).element() as HTMLTextAreaElement;
  targetInput.setSelectionRange(2, 5);
  setDefinition(value => structuredClone(value));
  await expect.element(page.getByRole("textbox", { name: "Targets", exact: true })).toHaveValue("[unfinished");
  expect(page.getByRole("textbox", { name: "Targets", exact: true }).element()).toBe(targetInput);
  expect(document.activeElement).toBe(targetInput);
  expect([targetInput.selectionStart, targetInput.selectionEnd]).toEqual([2, 5]);
  await expect.element(page.getByRole("button", { name: "Run now", exact: true })).toBeDisabled();
  await page.getByRole("textbox", { name: "Targets", exact: true }).fill("");
  await page.getByRole("spinbutton", { name: "Limit", exact: true }).fill("");
  setDefinition(value => structuredClone(value));
  await expect.element(page.getByRole("textbox", { name: "Topic", exact: true })).toHaveValue("Edited topic");
  await page.getByRole("button", { name: "Run now", exact: true }).click();
  expect(submitted).toEqual({ entry: "start", input: { topic: "Edited topic", dry_run: false } });
});

it.each([["array", ["one"], ["two"]], ["number", 12, 24], ["null", null, null]])("submits %s run input without converting it into an object", async (type, original, edited) => {
  const definition = { ...starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work"), input_schema: { type } };
  definition.nodes[0].trigger!.input = original;
  let submitted: unknown;
  host = document.createElement("div"); document.body.append(host);
  dispose = render(() => <AutomationRunInput open busy={false} definition={definition} t={key => automationText("en-US", key)} onClose={() => {}} onRun={(entry, input) => { submitted = { entry, input }; }} />, host);
  await expect.element(page.getByRole("textbox", { name: "Run input", exact: true })).toHaveValue(JSON.stringify(original, null, 2));
  await page.getByRole("textbox", { name: "Run input", exact: true }).fill(JSON.stringify(edited));
  await page.getByRole("button", { name: "Run now", exact: true }).click();
  expect(submitted).toEqual({ entry: "start", input: edited });
});

it("reviews configured trigger input before a manual run even without an input schema", async () => {
  const starter = starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work");
  state.saved = { ...starter, title: "Morning research", nodes: starter.nodes.slice(0, 2) };
  state.saved.nodes[0].trigger!.input = ["one", "two"];
  state.publishedVersion = state.publishedRevision = 1;
  await mount(1200, true, false);
  await page.getByRole('button', { name: 'Design with Redi', exact: true }).click();
  await page.getByRole('textbox', { name: 'Message Redi', exact: true }).fill('Pending run input');
  await page.getByRole('button', { name: 'Run now', exact: true }).click();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('textbox', { name: 'Message Redi', exact: true })).toHaveValue('Pending run input');
  await page.getByRole("button", { name: "Run now", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Run input", exact: true })).toHaveValue('[\n  "one",\n  "two"\n]');
  expect(state.runRequest).toBeUndefined();
  await page.getByRole("dialog", { name: "Run now", exact: true }).getByRole("button", { name: "Run now", exact: true }).click();
  expect(state.runRequest).toMatchObject({ entry: "start", input: ["one", "two"] });
  await expect.poll(() => state.flowerSurface?.engaged).toBe(false);
});


it("shows large run directories in batches and retains the visible batch on refresh", async () => {
  const definition = starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work");
  const [run, setRun] = createSignal<Run>({ id: "large", workflow_id: "flow", definition_version: 1, definition, status: "running", revision: 1, context_revision: 1, scheduled_at: "2026-11-10T16:00:00Z", directory: "/runs/flow/large", workspace_ready: true, attempts: [], artifacts: [], contributions: [] });
  state.fileCount = 501;
  host = document.createElement("div"); document.body.append(host);
  dispose = render(() => <AutomationRunFiles run={run()} t={key => automationText("en-US", key)} />, host);
  await expect.poll(() => host.querySelectorAll(".automation-file-row").length).toBe(200);
  await page.getByRole("button", { name: "Show more files", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-file-row").length).toBe(400);
  await page.getByRole("button", { name: "Show more files", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-file-row").length).toBe(501);
  await expect.element(page.getByRole("button", { name: "Show more files", exact: true })).not.toBeInTheDocument();
  const focused = page.getByRole("button", { name: "result-0000.txt", exact: true }).element() as HTMLButtonElement;
  focused.focus();
  state.fileCount = 502;
  setRun(value => ({ ...value, revision: 2, status: "completed" }));
  await expect.poll(() => host.querySelectorAll(".automation-file-row").length).toBe(502);
  expect(page.getByRole("button", { name: "result-0000.txt", exact: true }).element()).toBe(focused);
  expect(document.activeElement).toBe(focused);
  await page.getByRole("button", { name: "result-0501.txt", exact: true }).click();
  await expect.element(page.getByRole("dialog", { name: "result-0501.txt", exact: true })).toBeVisible();
  await expect.poll(() => state.calls.some(path => path.endsWith("/runs/large/file-content"))).toBe(true);
});

it("retains the selected run directory across status refresh and waits for workspace readiness", async () => {
  const definition = starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work");
  const [run, setRun] = createSignal<Run>({ id: "large", workflow_id: "flow", definition_version: 1, definition, status: "running", revision: 1, context_revision: 1, scheduled_at: "2026-11-10T16:00:00Z", directory: "/runs/flow/large", attempts: [], artifacts: [], contributions: [] });
  host = document.createElement("div"); document.body.append(host);
  dispose = render(() => <AutomationRunFiles run={run()} t={key => automationText("en-US", key)} />, host);
  expect(state.filePaths).toEqual([]);
  setRun(value => ({ ...value, workspace_ready: true }));
  await expect.element(page.getByRole("button", { name: "outputs", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "outputs", exact: true }).click();
  await expect.poll(() => state.filePaths.at(-1)).toBe("outputs");
  const before = state.filePaths.length;
  setRun(value => ({ ...value, revision: 2, status: "completed" }));
  await expect.poll(() => state.filePaths.length).toBeGreaterThan(before);
  expect(state.filePaths.at(-1)).toBe("outputs");
  await expect.element(page.getByRole("button", { name: "Parent directory", exact: true })).toBeEnabled();
});


it("reviews generic tool grants from the live catalog and keeps invalid parameter edits recoverable", async () => {
  const starter = starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work");
  state.saved = { ...starter, title: "Morning research", nodes: starter.nodes.slice(0, 2) };
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByText("Authorization details", { exact: true }).click();
  await expect.element(page.getByRole("checkbox", { name: "file_write", exact: true })).toBeChecked();
  await page.getByRole("searchbox", { name: "Find a tool", exact: true }).fill("terminal");
  await userEvent.click(page.getByRole("checkbox", { name: "terminal_exec", exact: true }).element().closest("label")!);
  await page.getByRole("dialog").getByRole("button", { name: "Publish version", exact: true }).click();
  await expect.poll(() => state.publishBody?.tools).toContain("terminal_exec");
  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "Scheduled", exact: true }).click();
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByLabelText("Run input", { exact: true }).fill("{broken");
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: "Scheduled", exact: true }).click();
  await expect.element(page.getByLabelText("Run input", { exact: true })).toHaveValue("{broken");
  await page.getByLabelText("Run input", { exact: true }).fill('{"topic":"energy"}');
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[0].trigger?.input).toEqual({ topic: "energy" });
});

it("removes validation belonging to a deleted nested block", async () => {
  const starter = starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work");
  state.saved = { ...starter, title: "Morning research", nodes: [starter.nodes[0], starter.nodes[2]] };
  state.saved.nodes[1].depends_on = ["start"]; state.saved.nodes[1].items_from = undefined;
  await mount(1200, true, false);
  await page.getByRole("button", { name: `Expand block ${state.saved.nodes[1].title}`, exact: true }).click();
  await page.getByRole("button", { name: state.saved.nodes[1].steps![0].title, exact: true }).click();
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByRole("button", { name: "Result format", exact: true }).click();
  await page.getByRole("menuitem", { name: "Custom schema", exact: true }).click();
  await page.getByRole("textbox", { name: "JSON Schema", exact: true }).fill("{unfinished");
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: `Collapse block ${state.saved.nodes[1].title}`, exact: true }).click();
  await page.getByRole("button", { name: state.saved.nodes[1].title, exact: true }).click();
  await page.getByRole("button", { name: "Remove step", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes.map(node => node.id)).toEqual(["start"]);
});

it("keeps condition branches consistent through type and dependency edits", async () => {
  state.saved = { format: 2, title: "Morning research", goal: "Choose the next work", model: "provider/model", working_directory: "/work", max_concurrent: 2, timeout_seconds: 60, allow_partial: false, nodes: [
    { id: "research", title: "Research", kind: "task", instruction: "Read evidence", depends_on: [] },
    { id: "next", title: "Next", kind: "task", instruction: "Continue", depends_on: ["research"] },
  ] };
  await mount();
  expect(document.querySelector(".automation-output-format")).toBeNull();
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await page.getByRole("menuitem", { name: "Condition", exact: true }).click();
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[1].branches).toEqual({ research: "true" });
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Remove prerequisite: Research", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[1].branches?.research).toBeUndefined();
  await page.getByRole("button", { name: "Add prerequisite", exact: true }).click();
  await page.getByRole("menuitem", { name: "Research", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[1].branches).toEqual({ research: "true" });
});


it("reserves a stable header action slot for long task titles", async () => {
  const title = "Review the full inventory and prepare the weekly service report";
  state.saved = { ...starterDefinition("blank", key => automationText("en-US", key), "provider/model", "/work"), title: "Morning research", nodes: [
    { id: "research", title, kind: "task" }, { id: "next", title: "Next", kind: "task" },
  ] };
  await mount(1200, true, false);
  const card = host.querySelector('[data-node-id="research"]')!;
  const bounds = (selector: string) => card.querySelector(selector)!.getBoundingClientRect();
  const menu = bounds(".automation-node-menu"), icon = bounds("header .automation-kind-icon");
  expect(menu.left - bounds("strong").right).toBeGreaterThanOrEqual(6);
  expect(Math.abs((menu.top + menu.bottom - icon.top - icon.bottom) / 2)).toBeLessThan(1);
});

it("explains unavailable predecessors and configures task output without JSON", async () => {
  state.saved = { ...starterDefinition("blank", key => automationText("en-US", key), "provider/model", "/work"), title: "Morning research", nodes: [
    { id: "research", title: "Research", kind: "task" }, { id: "next", title: "Next", kind: "task", depends_on: ["research"] },
  ] };
  await mount();
  await page.getByRole("button", { name: "Add prerequisite", exact: true }).click();
  await expect.element(page.getByText("No prerequisites available to add", { exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  const rows = [...document.querySelectorAll('.automation-task-properties .automation-inspector-row')].map(row => row.getBoundingClientRect());
  expect(rows).toHaveLength(3);
  for (const row of rows) {
    expect(Math.abs(row.left - rows[0].left)).toBeLessThan(1);
    expect(Math.abs(row.right - rows[0].right)).toBeLessThan(1);
    expect(Math.abs(row.height - rows[0].height)).toBeLessThan(1);
  }
  await page.getByText("Advanced settings", { exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Execution method", exact: true })).not.toBeInTheDocument();
  const format = page.getByRole("button", { name: "Result format", exact: true });
  await expect.element(format).toHaveTextContent("Automatic");
  await format.click();
  await page.getByRole("menuitem", { name: "List of items", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[0].output_schema).toEqual({ type: "array" });
  expect(state.saved.nodes[0].tool).toBeUndefined();
  await format.click();
  await page.getByRole("menuitem", { name: "Record with named fields", exact: true }).click();
  await page.getByRole("textbox", { name: "Required field name" }).fill('summary');
  await userEvent.keyboard('{Enter}');
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[0].output_schema).toEqual({ type: 'object', required: ['summary'] });
});

it('preserves custom constraints until explicitly replaced and clears obsolete validation', async () => {
  const schema = { type: 'object', required: ['summary'], properties: { summary: { type: 'string', minLength: 2 } }, additionalProperties: false };
  state.saved = { ...starterDefinition('blank', key => automationText('en-US', key), 'provider/model', '/work'), title: 'Morning research', nodes: [
    { id: 'research', title: 'Research', kind: 'task', output_schema: schema }, { id: 'next', title: 'Next', kind: 'task' },
  ] };
  await mount();
  await page.getByText('Advanced settings', { exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Result format' })).toHaveTextContent('Custom schema');
  await page.getByRole('textbox', { name: 'Instruction', exact: true }).fill('Collect sources');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect(state.saved.nodes[0].output_schema).toEqual(schema);
  await page.getByText('JSON Schema', { exact: true }).click();
  await page.getByRole('textbox', { name: 'JSON Schema' }).fill('{unfinished');
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.getByRole('button', { name: 'Research', exact: true }).click();
  if (!document.querySelector<HTMLDetailsElement>('.automation-task-advanced')?.open) await page.getByText('Advanced settings', { exact: true }).click();
  await expect.element(page.getByRole('textbox', { name: 'JSON Schema' })).toHaveValue('{unfinished');
  await page.getByRole('button', { name: 'Result format' }).click();
  await page.getByRole('menuitem', { name: 'Plain text', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect(state.saved.nodes[0].output_schema).toEqual({ type: 'string' });
  expect(state.saved.nodes[0].tool).toBeUndefined();
});

it('keeps a fixed invocation intact unless the user explicitly returns it to Redi', async () => {
  state.saved = { ...starterDefinition('blank', key => automationText('en-US', key), 'provider/model', '/work'), title: 'Morning research', nodes: [
    { id: 'research', title: 'Research', kind: 'task', tool: 'file_read', parameters: { path: 'notes.md' } }, { id: 'next', title: 'Next', kind: 'task' },
  ] };
  await mount();
  await page.getByText('Advanced settings', { exact: true }).click();
  await expect.element(page.getByText('file_read', { exact: true })).toBeVisible();
  const parameters = page.getByLabelText(automationText('en-US', 'parameters'), { exact: true });
  await parameters.fill('{"path":"brief.md"}');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect(state.saved.nodes[0]).toMatchObject({ tool: 'file_read', parameters: { path: 'brief.md' } });
  await parameters.fill('{unfinished');
  const convert = page.getByRole('button', { name: 'Follow instructions with Redi', exact: true });
  await convert.click();
  await expect.element(page.getByRole('button', { name: 'Result format' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(JSON.parse((parameters.element() as HTMLTextAreaElement).value)).toEqual({ path: 'brief.md' });
  await convert.click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect(state.saved.nodes[0].tool).toBeUndefined();
  expect(state.saved.nodes[0].parameters).toBeUndefined();
});

it('presents the Chinese task settings and inline empty state together', async () => {
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  document.documentElement.classList.add('dark');
  const title = '核查公开仓库并生成每周安全简报';
  state.saved = { ...starterDefinition('blank', key => automationText('zh-CN', key), 'provider/model', '/work'), title: '每周简报', nodes: [
    { id: 'review', title, kind: 'task', instruction: '汇总本周的公开信息，并列出需要跟进的事项。' },
  ] };
  await page.viewport(1200, 900);
  host = document.createElement('div'); host.style.cssText = 'height:800px;width:1200px'; document.body.append(host);
  dispose = render(() => <I18nProvider><AutomationWorkspace canWrite storageKey="acceptance" /></I18nProvider>, host);
  await page.getByRole('button', { name: /^每周简报/ }).click();
  await page.getByRole('button', { name: title, exact: true }).click();
  await page.getByRole('button', { name: '添加前置步骤' }).click();
  await page.getByText('高级设置', { exact: true }).click();
  await expect.element(page.getByText('没有可添加的前置步骤', { exact: true })).toBeVisible();
  await expect.element(page.getByRole('button', { name: '执行方式' })).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', { name: '返回结果格式' })).toHaveTextContent('自动选择');
  expect([...document.querySelectorAll('.automation-task-options :is(button, [role="button"])')].map(button => button.getAttribute('aria-label'))).toEqual(['返回结果格式']);
  await settleFloatingWindows();
  const editor = document.querySelector<HTMLElement>('.automation-editor')!;
  editor.scrollTop = editor.scrollHeight;
  await page.screenshot({ path: '__screenshots__/task-properties-zh-CN.png' });
});

it("opens and edits retained root nodes with null dependencies", async () => {
  state.saved = { ...starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work"), title: "Morning research", nodes: [
    { id: "research", title: "Research", kind: "task", instruction: "Read evidence", depends_on: null },
    { id: "next", title: "Next", kind: "task", instruction: "Use evidence", depends_on: ["research"] },
  ] } as unknown as Definition;
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await page.getByRole("textbox", { name: "Instruction", exact: true }).fill("Retained work remains editable");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[0].instruction).toBe("Retained work remains editable");
});

it("publishes a reviewed scope without running and then runs the explicit version", async () => {
  await mount(1200, true, false);
  await expect.element(page.getByRole("button", { name: "Run now", exact: true })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  expect(document.querySelectorAll('.automation-control-dialog input[type="checkbox"]:not([hidden])').length).toBe(0);
  await expect.element(page.getByText("Access online information", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await expect.poll(() => state.publishedVersion).toBe(1);
  expect(state.runRequest).toBeUndefined();
  await page.getByRole("button", { name: "Start this version", exact: true }).click();
  await expect.poll(() => state.runRequest?.version).toBe(1);
  expect(state.calls.filter(path => path.endsWith("/run"))).toHaveLength(1);
  expect(state.publishBody?.tools).toEqual(["web_search_pages", "web_fetch"]);
  expect(state.schedule).toBeUndefined();
});

it("cancels publication without publishing or running", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  expect(state.publishBody).toBeUndefined(); expect(state.runRequest).toBeUndefined();
});

it("keeps failed publication recoverable without submitting a run", async () => {
  await mount(1200, true, false); state.publishError = true;
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await expect.element(page.getByRole("dialog", { name: "Publish version", exact: true }).getByRole("alert")).toHaveTextContent("Authorization failed");
  expect(state.runRequest).toBeUndefined();
  state.publishError = false;
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await expect.poll(() => state.publishedVersion).toBe(1);
  expect(state.runRequest).toBeUndefined();
});

it("collects typed input only when the user runs the published version", async () => {
  const starter = starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work");
  state.saved = { ...starter, title: "Morning research", nodes: starter.nodes.slice(0, 2), input_schema: { type: "object", properties: { topic: { type: "string", title: "Topic" } }, required: ["topic"] } };
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  expect(state.runRequest).toBeUndefined();
  await page.getByRole("button", { name: "Start this version", exact: true }).click();
  await page.getByRole("textbox", { name: "Topic", exact: true }).fill("Energy");
  await page.getByRole("dialog", { name: "Run now", exact: true }).getByRole("button", { name: "Run now", exact: true }).click();
  expect(state.runRequest).toMatchObject({ version: 1, input: { topic: "Energy" } });
});

it.each(["close", "edit"])("preserves changes after %s during publication without starting a run", async mode => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  let release!: () => void;
  state.publishWait = new Promise<void>(resolve => { release = resolve; });
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await expect.element(page.getByRole("button", { name: "Publish version", exact: true }).last()).toBeDisabled();
  await userEvent.keyboard("{Escape}");
  if (mode === "edit") await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("Changed while publishing");
  release();
  await expect.poll(() => state.publishedVersion).toBe(1);
  expect(state.runRequest).toBeUndefined();
  if (mode === "edit") {
    await expect.element(page.getByRole("textbox", { name: "Workflow", exact: true })).toHaveValue("Changed while publishing");
    await expect.element(page.getByRole("button", { name: "Run now", exact: true })).not.toBeInTheDocument();
  } else await expect.element(page.getByRole("button", { name: "Run now", exact: true })).toBeEnabled();
});

it("shows execution separately from publication and manages workflows from the library", async () => {
  state.activity = { id: "large", status: "running", definition_version: 1, revision: 2, scheduled_at: "2026-11-14T12:00:00Z" }; state.activeRuns = 1;
  state.publishedVersion = 1; state.publishedRevision = 0;
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect.element(page.getByText("Running", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Unpublished changes", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await expect.element(page.getByRole("button", { name: /Morning research.*Running/ })).toBeVisible();
  await page.getByRole("button", { name: "Workflow actions: Morning research", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit workflow", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Workflow", exact: true })).toHaveValue("Morning research");
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: "Workflow actions: Morning research", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete workflow", exact: true }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(state.archived).toBe(false);
  await page.getByRole("button", { name: "Workflow actions: Morning research", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete workflow", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete workflow", exact: true }).getByRole("button", { name: "Delete workflow", exact: true }).click();
  await expect.poll(() => state.archived).toBe(true);
  await expect.poll(() => document.querySelectorAll(".automation-library-card").length).toBe(0);
});

it.each([["light", 1200], ["dark", 1200], ["light", 390], ["dark", 390]] as const)("presents compact authorization in %s at %i", async (theme, width) => {
  document.documentElement.classList.toggle("dark", theme === "dark");
  await mount(width, true, false);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await settleFloatingWindows();
  await page.screenshot({ path: `__screenshots__/authorization-${theme}-${width}.png` });
  expect((await axe.run(document.body, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } })).violations.map(v => v.id)).toEqual([]);
});

it("keeps library card focus and an open management menu through polling", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  const card = document.querySelector(".automation-flow-card")!;
  const bounds = card.getBoundingClientRect();
  const menu = document.querySelector(".automation-card-menu")!.getBoundingClientRect();
  expect(menu.left).toBeGreaterThan(bounds.left);
  expect(menu.right).toBeLessThan(bounds.right);
  expect(menu.top).toBeGreaterThan(bounds.top);
  expect(menu.bottom).toBeLessThan(bounds.bottom);
  await page.getByRole("button", { name: "Workflow actions: Morning research", exact: true }).click();
  const before = state.calls.filter(path => path.endsWith("/workflows")).length;
  state.activity = { id: "large", status: "running", definition_version: 1, revision: 2, scheduled_at: "2026-11-14T12:00:00Z" }; state.activeRuns = 1;
  await expect.poll(() => state.calls.filter(path => path.endsWith("/workflows")).length, { timeout: 4000 }).toBeGreaterThan(before);
  expect(document.querySelector(".automation-flow-card")).toBe(card);
  await expect.element(page.getByRole("menuitem", { name: "Edit workflow", exact: true })).toBeVisible();
  await expect.element(page.getByText("Running", { exact: true })).toBeVisible();
});

it("keeps an expired or revoked existing grant rejected without republishing or replaying", async () => {
  state.publishedVersion = state.publishedRevision = 1;
  state.runUnauthorized = true;
  await mount(1200, true, false);
  await page.getByRole('button', { name: 'Design with Redi', exact: true }).click();
  await page.getByRole("button", { name: "Run now", exact: true }).click();
  await expect.element(page.getByText("This version’s authorization has expired or was revoked. Review and publish again before starting a new run.",{exact:true})).toBeVisible();
  expect(state.flowerSurface?.engaged).toBe(true);
  expect(state.publishBody).toBeUndefined(); expect(state.runRequest).toBeUndefined();
  const intent = localStorage.getItem("acceptance:automation-pending-run:flow");
  expect(intent).toBeNull();
});


it("browses templates and the blank canvas without persisting a workflow or designer", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  const before = state.calls.filter(path => path.endsWith("/designer")).length;
  for (let repeat = 0; repeat < 2; repeat++) {
    await page.getByRole("button", { name: /Blank workflow/ }).click();
    await expect.element(page.getByRole('button', { name: /^Invoice reconciliation/ })).toBeVisible();
    await expect.element(page.getByRole("textbox", { name: "Workflow", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).first().click();
  }
  expect(state.creates).toEqual([]);
  expect(state.calls.filter(path => path.endsWith("/designer"))).toHaveLength(before);
  expect(host.querySelectorAll(".automation-library-card")).toHaveLength(1);
});

it.each([1440, 900, 390])("contains long workflow cards within equal grid columns at %i", async width => {
  await mount(width, true, false);
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("A very long workflow title ".repeat(30));
  await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
  await page.getByRole("textbox", { name: "Goal", exact: true }).fill("https://example.test/" + "unbroken".repeat(100));
  await page.getByRole("dialog", { name: "Workflow settings", exact: true }).getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  const library = host.querySelector<HTMLElement>(".automation-library")!;
  const grid = host.querySelector<HTMLElement>(".automation-grid")!;
  const item = host.querySelector<HTMLElement>(".automation-library-card")!;
  const card = item.querySelector<HTMLElement>(".automation-flow-card")!;
  expect(card.getBoundingClientRect().width).toBeLessThanOrEqual(item.getBoundingClientRect().width + 1);
  expect(card.getBoundingClientRect().right).toBeLessThanOrEqual(grid.getBoundingClientRect().right + 1);
  expect(library.scrollWidth).toBeLessThanOrEqual(library.clientWidth + 1);
});


it("creates once when an edited starter is closed and preserves edits made during creation", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /Blank workflow/ }).click();
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("Edited starter");
  let release!: () => void;
  state.createWait = new Promise<void>(resolve => { release = resolve; });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => state.creates.length).toBe(1);
  const canvas = host.querySelector(".automation-infinite");
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("Edited during creation");
  release();
  await expect.element(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  expect(host.querySelector(".automation-infinite")).toBe(canvas);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.creates).toHaveLength(1);
  expect(state.saved?.title).toBe("Edited during creation");
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /Blank workflow/ }).click();
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("Saved on return");
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  expect(state.creates).toHaveLength(2);
  expect(state.saved?.title).toBe("Saved on return");
});

it("retries the same create intent after an uncertain response without losing later edits", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /Blank workflow/ }).click();
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("Retry this draft");
  state.createError = true;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(page.getByText("Create response unavailable", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("Keep my later edit");
  state.createError = false;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.creates).toHaveLength(2);
  expect(state.creates[1]).toEqual(state.creates[0]);
  await expect.element(page.getByRole("textbox", { name: "Workflow", exact: true })).toHaveValue("Keep my later edit");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved?.title).toBe("Keep my later edit");
});

it("prepares concurrent first submissions once and refuses an abandoned starter route", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /Blank workflow/ }).first().click();
  const route = state.flowerSurface!.prepareTurnRoute;
  let release!: () => void;
  state.createWait = new Promise<void>(resolve => { release = resolve; });
  const first = route("first"), second = route("second");
  await expect.poll(() => state.creates.length).toBe(1);
  release();
  expect(await first).toBe("/_redeven_proxy/api/automation/workflows/flow/designer-turns");
  expect(await second).toBe(await first);
  expect(state.creates).toHaveLength(1);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /Blank workflow/ }).first().click();
  await expect(route("late")).rejects.toThrow();
  expect(state.creates).toHaveLength(1);
});

it.each([['provider/model','provider/model'], ['interactive/only',''], [undefined,'provider/research']])('binds a fresh workflow to the current Redi model %s', async (model, expected) => {
  await mount(1200, true, false);
  await page.getByRole('button', {name:'Close',exact:true}).first().click();
  await page.getByRole('button', {name:/Blank workflow/}).click();
  await state.flowerSurface!.prepareTurnRoute('first', model);
  expect(state.creates[0].definition.model).toBe(expected);
  await state.flowerSurface!.prepareTurnRoute('next', 'provider/research');
  expect(state.saved?.model).toBe(expected);
});

it('preserves an explicit workflow model when Redi first submits the draft', async () => {
  await mount(1200, true, false);
  await page.getByRole('button', {name:'Close',exact:true}).first().click();
  await page.getByRole('button', {name:/Blank workflow/}).click();
  await page.getByRole('button',{name:'Workflow settings',exact:true}).click();
  await page.getByRole('button',{name:'Model',exact:true}).click();
  await page.getByText('Test model',{exact:true}).last().click();
  await state.flowerSurface!.prepareTurnRoute('first','provider/research');
  expect(state.creates[0].definition.model).toBe('provider/model');
});

it("persists and publishes a starter only through explicit publication, then runs separately", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /Blank workflow/ }).click();
  await page.getByRole("button", { name: "Task", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Run now", exact: true })).not.toBeInTheDocument();
  expect(state.creates).toHaveLength(0);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await expect.poll(() => state.publishedVersion).toBe(1);
  expect(state.runRequest).toBeUndefined();
  await page.getByRole("button", { name: "Start this version", exact: true }).click();
  await expect.poll(() => state.runRequest).toBeDefined();
  expect(state.creates).toHaveLength(1);
});

it("does not publish after closing authorization while a starter is being persisted", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /Blank workflow/ }).click();
  await page.getByRole("button", { name: "Task", exact: true }).click();
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  let release!: () => void;
  state.createWait = new Promise<void>(resolve => { release = resolve; });
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await expect.poll(() => state.creates.length).toBe(1);
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  release();
  await expect.element(page.getByRole("button", { name: "Run now", exact: true })).not.toBeInTheDocument();
  expect(state.publishBody).toBeUndefined(); expect(state.runRequest).toBeUndefined();
});

function runCanvasFixture(): Run {
  const nodes: Definition["nodes"] = [
    { id: "start", title: "Daily trigger", kind: "trigger", trigger: { mode: "manual", overlap: "skip", capacity: 1, queue_limit: 0 } },
    { id: "fleet", title: "Inspect clusters", kind: "parallel", depends_on: ["start"], steps: [{ id: "inspect", title: "Inspect services", kind: "task" }] },
    { id: "report", title: "Prepare the report", kind: "task", depends_on: ["fleet"], instruction: "Review the evidence and write the daily report.", references: [{ id: "ref", kind: "text", label: "Report requirements", value: "Keep the evidence links.", mode: "fixed" }] },
  ];
  return { actions:{terminal:false,stop:true,contribute:true,retry:false,approve:["a-west-2","new-report"]}, id: "inspection", workflow_id: "flow", definition_version: 3, definition: { format: 2, title: "Daily inspection", goal: "Inspect the fleet", model: "provider/model", working_directory: "/work", max_concurrent: 4, timeout_seconds: 600, allow_partial: false, nodes },
    execution: [...nodes,
      { id: "east", title: "Inspect services", kind: "task", origin: "fleet/inspect", groups: ["fleet"], assigned_item: { id: "east", label: "East cluster" }, instruction: "Check service health and preserve the evidence." },
      { id: "west", title: "Inspect services", kind: "loop", origin: "fleet/inspect", groups: ["fleet"], assigned_item: { id: "west", label: "West cluster" }, steps: [{ id: "check", title: "Check readiness", kind: "task" }] },
      { id: "west-1", title: "Check readiness", kind: "task", origin: "fleet/inspect/check", groups: ["fleet", "west"], assigned_item: { id: "west", label: "West cluster" }, iteration: 1 },
      { id: "west-2", title: "Check readiness", kind: "task", origin: "fleet/inspect/check", groups: ["fleet", "west"], assigned_item: { id: "west", label: "West cluster" }, iteration: 2 },
    ], status: "running", revision: 4, context_revision: 3, scheduled_at: "2026-11-15T12:00:00Z", contributions: [], artifacts: [], workspace_ready: true,
    attempts: [
      { id: "a-start", node_id: "start", number: 1, state: "completed", context_revision: 1 },
      { id: "a-fleet", node_id: "fleet", number: 1, state: "waiting", context_revision: 1 },
      { id: "a-east", node_id: "east", number: 1, state: "completed", context_revision: 1, result: { summary: "All services are healthy.", files: ["east/inspection.json"] } },
      { id: "a-west", node_id: "west", number: 1, state: "waiting", context_revision: 2 },
      { id: "a-west-1", node_id: "west-1", number: 1, state: "completed", context_revision: 2 },
      { id: "a-west-2", node_id: "west-2", number: 1, state: "submitted", context_revision: 3 },
    ] };
}
async function mountRunCanvas(width = 1200) {
  await page.viewport(width, 900);
  host = document.createElement("div"); host.style.cssText = `width:${width}px;height:800px;display:flex;position:relative`;
  document.body.append(host);
  const [run, setRun] = createSignal(runCanvasFixture());
  const [active, setActive] = createSignal(true);
  const resume = vi.fn(), files = vi.fn(), recover = vi.fn();
  dispose = render(() => <AutomationRunCanvas active={active()} run={run()} storageKey="run-acceptance" t={key => automationText("en-US", key)} busy={false} canWrite onResume={resume} onFiles={files} onRecover={recover} />, host);
  return { run, setRun, resume, files, recover, setActive };
}
it("propagates nested block activity to the card, frame and inspector without settling it early", async () => {
  const fixture = await mountRunCanvas();
  const block = host.querySelector<HTMLElement>('[data-node-id="fleet"] .automation-node')!;
  expect(block.dataset.state).toBe("running");
  await page.getByRole("button", { name: "Inspect clusters", exact: true }).click();
  const header = () => document.querySelector<HTMLElement>('.automation-run-work-header .automation-status')!;
  expect(header().dataset.state).toBe("running");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Expand block Inspect clusters", exact: true }).click();
  const frame = host.querySelector<HTMLElement>('.automation-block-frame.is-expanded')!;
  expect(frame.dataset.state).toBe("running");
  fixture.setRun(value => ({ ...value, attempts: value.attempts.map(attempt => attempt.id === "a-west-2" ? { ...attempt, state: "review" } : attempt) }));
  expect(block.dataset.state).toBe("review");
  expect(frame.dataset.state).toBe("review");
  expect(host.querySelector('.automation-block-controls .automation-status')?.textContent).toBe("Needs review");
  fixture.setRun(value => ({ ...value, attempts: value.attempts.map(attempt => attempt.id === "a-west-2" ? { ...attempt, state: "completed" } : attempt) }));
  expect(block.dataset.state).toBe("running");
  expect(host.querySelector('.automation-run-progress')?.textContent).toContain("1 / 3");
  fixture.setRun(value => ({ ...value, attempts: value.attempts.map(attempt => ["a-fleet", "a-west"].includes(attempt.id) ? { ...attempt, state: "completed" } : attempt) }));
  expect(block.dataset.state).toBe("completed");
  expect(frame.dataset.state).toBe("completed");
  expect(host.querySelector('.automation-run-progress')?.textContent).toContain("2 / 3");
  expect(host.querySelector('[data-node-id="fleet"] .automation-node')).toBe(block);
});
it("distinguishes current block activity from an invalidated historical attempt", async () => {
  const fixture = await mountRunCanvas();
  fixture.setRun(value => ({ ...value, attempts: [
    { id: "old-fleet", node_id: "fleet", number: 1, state: "waiting", invalidated: true, context_revision: 1 },
    ...value.attempts.map(attempt => attempt.id === "a-fleet" ? { ...attempt, number: 2 } : attempt),
  ] }));
  await page.getByRole("button", { name: "Inspect clusters", exact: true }).click();
  await page.getByRole("button", { name: "Attempt", exact: true }).click();
  await expect.element(page.getByRole("menuitem", { name: "Attempt 2 · Running", exact: true })).toBeVisible();
  await page.getByRole("menuitem", { name: /Attempt 1 · Waiting/ }).click();
  expect(document.querySelector('.automation-run-work-header .automation-status')?.getAttribute("data-state")).toBe("waiting");
  expect(host.querySelector('[data-node-id="fleet"] .automation-node')?.getAttribute("data-state")).toBe("running");
});
it.each([["light", 1440], ["dark", 1440], ["light", 390], ["dark", 390]] as const)("communicates whole-card execution states in %s at %s pixels", async (theme, width) => {
  const fixture = await mountRunCanvas(width);
  document.documentElement.classList.toggle("dark", theme === "dark");
  const node = (id: string) => host.querySelector<HTMLElement>(`[data-node-id="${id}"] .automation-node`)!;
  const completed = node("start"), running = node("fleet"), pending = node("report");
  await expect.poll(() => completed.getBoundingClientRect().width).toBeGreaterThan(200);
  const colors = [completed, running, pending].map(item => getComputedStyle(item).backgroundColor);
  expect(new Set(colors).size).toBe(3);
  for (const card of [completed, running, pending]) {
    expect(getComputedStyle(card, "::before").content).toBe("none");
    expect(getComputedStyle(card, "::after").content).toBe("none");
  }
  expect(running.getAttribute("aria-description")).toBe("Running");
  expect(getComputedStyle(running).boxShadow).toBe("none");
  expect(getComputedStyle(running.querySelector('.automation-execution-mark svg')!).animationName).not.toBe("none");
  expect(completed.querySelector('.automation-execution-mark')).not.toBeNull();
  const violations = (await axe.run(host, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } })).violations;
  expect(violations.map(item => item.id)).toEqual([]);
  await page.screenshot({ path: `__screenshots__/execution-state-${theme}-${width}.png` });
  if (width === 1440) await page.screenshot({ element: running, path: `__screenshots__/execution-card-running-${theme}.png` });
  const bounds = running.getBoundingClientRect();
  running.click();
  expect(getComputedStyle(running).outlineStyle).toBe("solid");
  expect(getComputedStyle(running).backgroundColor).toBe(colors[1]);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  fixture.setRun(value => ({ ...value, attempts: value.attempts.map(attempt => attempt.id === "a-fleet" ? { ...attempt, state: "completed" } : attempt) }));
  expect(node("fleet")).toBe(running);
  expect(running.getBoundingClientRect().toJSON()).toEqual(bounds.toJSON());
  expect(getComputedStyle(running).backgroundColor).toBe(colors[0]);
  if (width === 1440) {
    await page.getByRole("button", { name: "Zoom out", exact: true }).click();
    await page.getByRole("button", { name: "Zoom out", exact: true }).click();
    fixture.setRun(value => ({ ...value, attempts: value.attempts.map(attempt => attempt.id === "a-fleet" ? { ...attempt, state: "waiting" } : attempt) }));
    await page.screenshot({ path: `__screenshots__/execution-state-zoom-${theme}.png` });
    await page.getByRole("button", { name: "Expand block Inspect clusters", exact: true }).click();
    await settleFloatingWindows();
    await page.screenshot({ path: `__screenshots__/execution-state-expanded-${theme}.png` });
    await page.getByRole("button", { name: "Collapse block Inspect clusters", exact: true }).click();
    fixture.setRun(value => ({ ...value, attempts: [
      ...value.attempts.map(attempt => attempt.id === "a-west-2" ? { ...attempt, state: "review" } : attempt),
      { id: "a-report", node_id: "report", number: 1, state: "failed", context_revision: 3, error: "The service did not respond." },
    ] }));
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await settleFloatingWindows();
    await page.screenshot({ path: `__screenshots__/execution-state-attention-${theme}.png` });
    expect(new Set([completed, running, pending].map(item => getComputedStyle(item).backgroundColor)).size).toBe(3);
    expect((await axe.run(host, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } })).violations.map(item => item.id)).toEqual([]);
  }
});
it("keeps motion local, pauses hidden activity and honors reduced motion", async () => {
  const fixture = await mountRunCanvas();
  const spinner = host.querySelector('.automation-execution-mark.is-active svg')!;
  fixture.setActive(false);
  expect(getComputedStyle(spinner).animationPlayState).toBe("paused");
  fixture.setActive(true);
  expect(getComputedStyle(spinner).animationPlayState).toBe("running");
  try {
    await commands.emulateMediaPreferences({ reducedMotion: "reduce" });
    expect(getComputedStyle(spinner).animationName).toBe("none");
    expect(getComputedStyle(host.querySelector('.automation-edge-line[data-state="running"]')!).animationName).toBe("none");
    const block = host.querySelector<HTMLElement>('[data-node-id="fleet"] .automation-node')!;
    expect(block.dataset.state).toBe("running");
    expect(block.querySelector('.automation-status')?.textContent).toBe("Running");
  } finally { await commands.emulateMediaPreferences({ reducedMotion: "no-preference" }); }
});
it("keeps runtime scopes, iterations and viewport stable while progress updates", async () => {
  const fixture = await mountRunCanvas();
  await page.getByRole("button", { name: "Expand block Inspect clusters", exact: true }).click();
  expect(host.querySelectorAll(".automation-node-wrap:not(.is-hidden) > .automation-node")).toHaveLength(4);
  await page.getByRole("button", { name: "Inspect services", exact: true }).click();
  await expect.element(page.getByRole("dialog", { name: "Inspect services", exact: true }).getByText("All services are healthy.", { exact: true })).toBeVisible();
  const node = host.querySelector('[data-node-id="east"]');
  const inspector = document.querySelector(".automation-run-inspector");
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  const zoom = host.querySelector(".automation-view-tools output")!.textContent;
  fixture.setRun(value => ({ ...structuredClone(value), revision: value.revision + 1 }));
  await expect.poll(() => host.querySelector('[data-node-id="east"]')).toBe(node);
  expect(document.querySelector(".automation-run-inspector")).toBe(inspector);
  expect(host.querySelector(".automation-view-tools output")!.textContent).toBe(zoom);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Execution item · Inspect clusters", exact: true }).click();
  await settleFloatingWindows();
  await page.getByRole("menuitem", { name: "West cluster · 0/1", exact: true }).click();
  await page.getByRole("button", { name: "Expand block Inspect services", exact: true }).click();
  await page.getByRole("button", { name: "Execution item · Inspect services", exact: true }).click();
  await page.getByRole("menuitem", { name: "West cluster · Iteration 2 · 0/1", exact: true }).click();
  await page.getByRole("button", { name: "Check readiness", exact: true }).click();
  expect(host.querySelector('[data-node-id="west-2"] .automation-node')?.getAttribute("data-state")).toBe("submitted");
  fixture.setRun(value => ({ ...value, revision: value.revision + 1, attempts: value.attempts.map(attempt => attempt.id === "a-west-2" ? { ...attempt, state: "completed", result: "Recovered" } : attempt) }));
  await expect.element(page.getByRole("dialog", { name: "Check readiness", exact: true }).getByText("Recovered", { exact: true })).toBeVisible();
  expect(host.querySelector('[data-node-id="west-2"] .automation-node')?.getAttribute("data-state")).toBe("completed");
  expect(host.querySelector('.automation-run-progress')?.textContent).toContain("1 / 3");
});
it("allows inspection and navigation while refusing node, edge and reference edits", async () => {
  const fixture = await mountRunCanvas();
  const original = JSON.stringify(fixture.run());
  const node = host.querySelector<HTMLElement>('[data-node-id="start"]')!;
  const position = node.style.cssText;
  await commands.automationGesture('[data-node-id="start"] .automation-node', 70, 40);
  expect(node.style.cssText).toBe(position);
  (node.querySelector("button") as HTMLButtonElement).focus();
  await userEvent.keyboard("{ArrowRight}{Delete}{Backspace}");
  expect(node.style.cssText).toBe(position);
  expect(host.querySelectorAll('.automation-node')).toHaveLength(3);
  expect(host.querySelectorAll('.automation-port, .automation-dock, .automation-design-trigger, .automation-node-menu')).toHaveLength(0);
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await expect.element(page.getByRole("menuitem", { name: "View work", exact: true })).toBeVisible();
  expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
  await userEvent.keyboard("{Escape}");
  const transfer = new DataTransfer(); transfer.setData("application/x-redeven-node", "task"); transfer.setData("text/plain", "New reference");
  node.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: transfer }));
  expect(JSON.stringify(fixture.run())).toBe(original);
  await page.getByRole("button", { name: "Zoom out", exact: true }).click();
  expect(host.querySelector('.automation-view-tools output')?.textContent).not.toBe("100%");
});
it("retains failed attempts, supports review and shows unresolved work honestly", async () => {
  const fixture = await mountRunCanvas();
  fixture.setRun(value => ({ ...value, status: "failed", attempts: [...value.attempts,
    { id: "old-report", node_id: "report", number: 1, state: "failed", invalidated: true, error: "Original failure", context_revision: 2 },
    { id: "new-report", node_id: "report", number: 2, state: "review", context_revision: 3 },
  ] }));
  await page.getByRole("button", { name: "Prepare the report", exact: true }).click();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  expect(fixture.resume).toHaveBeenCalledWith("new-report");
  await page.getByRole("button", { name: "Attempt", exact: true }).click();
  await page.getByRole("menuitem", { name: /Attempt 1 · Failed/ }).click();
  await expect.element(page.getByText("Original failure", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Resume", exact: true })).not.toBeInTheDocument();
  fixture.setRun(value => ({ ...value, attempts: value.attempts.map(attempt => attempt.id === "new-report" ? { ...attempt, state: "unknown" } : attempt) }));
  expect(host.querySelector('[data-node-id="report"] .automation-node')?.getAttribute("data-state")).toBe("unknown");
  await page.getByRole("button", { name: "Files", exact: true }).click();
  expect(fixture.files).toHaveBeenCalledOnce();
});
it.each([["light", 1440], ["dark", 1440], ["light", 390], ["dark", 390]] as const)("presents an accessible %s runtime canvas at %s pixels", async (theme, width) => {
  await mountRunCanvas(width);
  document.documentElement.classList.toggle("dark", theme === "dark");
  await page.screenshot({ path: `__screenshots__/run-canvas-${theme}-${width}.png` });
  if (width < 600) await page.getByRole("button", {name:"Fit canvas",exact:true}).click();
  await page.getByRole("button", { name: "Expand block Inspect clusters", exact: true }).click();
  if (width < 600) await page.getByRole("button", {name:"Fit canvas",exact:true}).click();
  await page.getByRole("button", { name: "Inspect services", exact: true }).click();
  await settleFloatingWindows();
  expect(host.scrollWidth).toBeLessThanOrEqual(width + 1);
  const detail = document.querySelector<HTMLElement>('.automation-run-detail')!;
  const files = page.getByRole('button', { name: 'Files', exact: true }).element();
  detail.scrollTop = detail.scrollHeight;
  expect(files.getBoundingClientRect().bottom).toBeLessThanOrEqual(document.querySelector(".automation-run-inspector")!.getBoundingClientRect().bottom + 1);
  if (width > 1200) expect(detail.getBoundingClientRect().left).toBeGreaterThan(width / 2);

  expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth + 1);
  const violations = (await axe.run(document.body, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } })).violations;
  expect(violations.map(item => ({ id: item.id, targets: item.nodes.map(node => node.target) }))).toEqual([]);
  await page.screenshot({ path: `__screenshots__/run-detail-${theme}-${width}.png` });
});


it.each(["cancel", "retry"] as const)("supports run %s and then inspects a separate historical snapshot", async command => {
  const current = command === "cancel" ? { ...runCanvasFixture(), id: "large" } : failedRunFixture();
  const historical = { ...structuredClone(current), id: "previous", actions: {terminal:true, stop:false, contribute:false, retry:false}, status: "completed", scheduled_at: "2026-11-14T12:00:00Z", definition: { ...current.definition, title: "Previous inspection" } };
  state.run = current; state.runHistory = [historical];
  await mount(1200, true, false);
  await page.getByRole("button", { name: /^Runs/ }).click();
  await page.getByRole("button", { name: /large/ }).click();
  let release!: () => void;
  state.runMutationWait = new Promise<void>(resolve => { release = resolve; });
  await page.getByRole("button", { name: command === "cancel" ? "Stop run" : "Continue run", exact: true }).click();
  let actionWidth = 0;
  if (command === "retry") {
    await settleFloatingWindows();
    actionWidth = document.querySelector('.automation-recovery button[type="submit"]')!.getBoundingClientRect().width;
    await page.getByRole("button", { name: "Retry & continue", exact: true }).click();
  }
  await expect.poll(() => state.calls.some(path => path.endsWith(`/runs/large/${command}`))).toBe(true);
  await expect.element(page.getByRole("button", { name: command === "cancel" ? "Stop run" : "Continuing…", exact: true })).toBeDisabled();
  if (command === "retry") expect(document.querySelector('.automation-recovery button[type="submit"]')!.getBoundingClientRect().width).toBeCloseTo(actionWidth, 1);
  release();
  await expect.poll(() => host.querySelector(".automation-run-header .automation-status")?.getAttribute("data-state")).toBe(command === "cancel" ? "canceled" : "running");
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await page.getByRole("button", { name: /previous/ }).click();
  await expect.element(page.getByRole("heading", { name: "Previous inspection", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Daily trigger", exact: true }).click();
  await expect.poll(() => host.querySelector(".automation-run-header .automation-status")?.getAttribute("data-state")).toBe("completed");
  await expect.element(page.getByRole("button", { name: "Stop run", exact: true })).not.toBeInTheDocument();
  expect(document.querySelector(".automation-run-inspector")).not.toBeNull();
});


it("opens node and connection menus, removes the dependency, and restores it with undo", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Research", exact: true }).click({ button: "right" });
  await expect.element(page.getByRole("menuitem", { name: "Ask Redi", exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  const hit = host.querySelector<SVGPathElement>(".automation-edge-hit")!;
  const point = hit.getPointAtLength(hit.getTotalLength() * 0.3).matrixTransform(hit.getScreenCTM()!);
  expect(document.elementFromPoint(point.x, point.y)).toBe(hit);
  await commands.automationEdgeClick(0, "right");
  await expect.element(page.getByRole("menuitem", { name: "Remove connection", exact: true })).toBeVisible();
  await page.screenshot({ path: "__screenshots__/automation-connection-menu.png" });
  await page.getByRole("menuitem", { name: "Remove connection", exact: true }).click();
  expect(host.querySelectorAll(".automation-edge-hit")).toHaveLength(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(host.querySelectorAll(".automation-edge-hit")).toHaveLength(1);
  await commands.automationEdgeClick();
  await userEvent.keyboard("{Delete}");
  expect(host.querySelectorAll(".automation-edge-hit")).toHaveLength(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved?.nodes.find(node => node.id === "render")?.depends_on).toEqual([]);
  expect(state.genericAsk).toBe(0);
});

it('discards a late designer response after leaving and reopening the same workflow', async () => {
  await mount(1200, true, false);
  let release!: () => void, pending: AbortSignal | undefined;
  state.prepareDesigner = signal => { pending = signal; return new Promise(resolve => { release = resolve; }); };
  const launch = page.getByRole('button', {name:'Design with Redi',exact:true});
  await launch.click();
  await expect.element(launch).toBeDisabled();
  await page.getByRole('button', {name:'Close',exact:true}).first().click();
  expect(pending?.aborted).toBe(true);
  await page.getByRole('button', {name:/^Morning research/}).click();
  release();
  await expect.element(launch).toBeEnabled();
  expect(state.flowerMounts).toBe(0);
  state.prepareDesigner = undefined;
  await launch.click();
  await expect.element(page.getByRole('textbox', {name:'Message Redi',exact:true})).toBeVisible();
  expect(state.flowerMounts).toBe(1);
});

it("routes a canvas-level Ask Redi to the workflow designer without submitting", async () => {
  await mount(1200, true, false);
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("Unsaved workflow title");
  await page.getByRole("textbox", { name: "Workflow", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ask Redi", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Message Redi", exact: true })).toBeVisible();
  expect(state.genericAsk).toBe(0);
  expect(state.flowerSurface?.embeddedConversation.scope).toBe("automation:flow");
  expect(state.flowerSurface?.embeddedConversation.threadID).toBe("design-thread");
  expect(state.saved).toBeUndefined();
  expect(state.flowerSurface?.embeddedConversation.request?.context?.content).toContain("Unsaved workflow title");
});


it("keeps edge and node selection exclusive and captures the exact connection for Redi", async () => {
  await mount(1200, true, false);
  await commands.automationEdgeClick();
  await page.getByRole("button", { name: "Research", exact: true }).click({ button: "right" });
  await userEvent.keyboard("{Escape}");
  await userEvent.keyboard("{Delete}");
  expect(host.querySelector('[data-node-id="research"]')).toBeNull();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(host.querySelectorAll(".automation-node")).toHaveLength(2);
  await commands.automationEdgeClick(0, "right");
  await page.getByRole("menuitem", { name: "Ask Redi", exact: true }).click();
  await expect.poll(() => state.flowerSurface?.embeddedConversation.request?.context?.content).toContain("subject.kind: edge");
  const context = state.flowerSurface!.embeddedConversation.request!.context!.content;
  expect(context).toContain("subject.source: research"); expect(context).toContain("subject.target: render");
  expect(state.genericAsk).toBe(0);
});


it("removes nested condition connections without retaining branch metadata and undoes the exact edit", async () => {
  state.saved = { ...starterDefinition("blank", key => automationText("en-US", key), "provider/model", "/work"),
    title: "Morning research", nodes: [
      { id: "research", title: "Research", kind: "parallel", steps: [
        { id: "condition", title: "Check evidence", kind: "condition" },
        { id: "task", title: "Publish evidence", kind: "task", depends_on: ["condition"], branches: { condition: "false" } },
      ] },
      { id: "render", title: "Report", kind: "task", depends_on: ["research"] },
    ] };
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Expand block Research", exact: true }).click();
  await commands.automationEdgeClick(0, "right");
  await page.getByRole("menuitem", { name: "Remove connection", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[0].steps![1]).toMatchObject({ depends_on: [], branches: {} });
  expect(state.saved.nodes[1].depends_on).toEqual(["research"]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[0].steps![1]).toMatchObject({ depends_on: ["condition"], branches: { condition: "false" } });
});

it("keeps read-only connection actions disabled for both menus and keyboard", async () => {
  await mount(1200, false, false);
  await commands.automationEdgeClick(0, "right");
  await expect.element(page.getByRole("menuitem", { name: "Remove connection", exact: true })).toBeDisabled();
  await expect.element(page.getByRole("menuitem", { name: "Ask Redi", exact: true })).toBeDisabled();
  await userEvent.keyboard("{Escape}");
  await userEvent.keyboard("{Delete}");
  expect(host.querySelectorAll(".automation-edge-hit")).toHaveLength(1);
  expect(state.saved).toBeUndefined();
});


it("freezes workflow facts when the node menu opens", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Research", exact: true }).click({ button: "right" });
  // A subsequent in-memory edit must not change the context captured by this menu.
  const title = host.querySelector<HTMLInputElement>('input[aria-label="Workflow"]')!;
  expect(title).not.toBeNull();
  title.value = "Later title"; title.dispatchEvent(new InputEvent("input", { bubbles: true }));
  await page.getByRole("menuitem", { name: "Ask Redi", exact: true }).click();
  await expect.poll(() => state.flowerSurface?.embeddedConversation.request?.context?.content).toContain("title: Morning research");
  expect(state.flowerSurface?.embeddedConversation.request?.context?.content).not.toContain("Later title");
});


it("keeps connection hit targets usable when the canvas is zoomed out", async () => {
  await mount(1200, true, false);
  for (let index = 0; index < 3; index++) await page.getByRole("button", { name: "Zoom out", exact: true }).click();
  const hit = host.querySelector<SVGPathElement>(".automation-edge-hit")!;
  const point = hit.getPointAtLength(hit.getTotalLength() * 0.3).matrixTransform(hit.getScreenCTM()!);
  expect(document.elementFromPoint(point.x, point.y + 6)).toBe(hit);
  await commands.automationEdgeClick(0, "right");
  await expect.element(page.getByRole("menuitem", { name: "Remove connection", exact: true })).toBeVisible();
});


it("opens Runs as a history list and scopes context and files to the chosen instance", async () => {
  state.run = { ...runCanvasFixture(), id: "large" };
  state.runHistory = [{ ...structuredClone(state.run), id: "previous", status: "completed", scheduled_at: "2026-11-14T12:00:00Z" }];
  await mount(1200, true, false);
  await expect.element(page.getByRole("button", { name: "Shared context", exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Files", exact: true })).not.toBeInTheDocument();
  await page.getByRole("button", { name: /^Runs/ }).click();
  await expect.poll(() => host.querySelectorAll(".automation-history-row").length).toBe(2);
  expect(host.querySelector(".automation-run-canvas")).toBeNull();
  await page.getByRole("button", { name: /large/ }).click();
  await expect.poll(() => host.querySelector(".automation-run-canvas")).not.toBeNull();
  await page.getByRole("button", { name: "Shared context", exact: true }).click();
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-history-row").length).toBe(2);
  await expect.element(page.getByRole("button", { name: "Shared context", exact: true })).not.toBeInTheDocument();
  await page.getByRole("button", { name: /previous/ }).click();
  await expect.poll(() => host.querySelector(".automation-run-canvas")).not.toBeNull();
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-history-row").length).toBe(2);
});


it("pages through every run and restores the list position and focused row", async () => {
  state.run = { ...runCanvasFixture(), id: "large" };
  state.runHistory = Array.from({ length: 116 }, (_, i) => ({ ...structuredClone(state.run!), id: `history-${i}`, scheduled_at: new Date(Date.UTC(2026, 10, 14, 12, 0, -i)).toISOString(), status: "completed" }));
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Runs", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-history-row").length).toBe(50);
  await page.getByRole("button", { name: "Older", exact: true }).click();
  await expect.element(page.getByText("Page 2", { exact: true })).toBeVisible();
  const row = page.getByRole("button", { name: /history-80 / });
  row.element().scrollIntoView({ block: "center" });
  const scroll = host.querySelector(".automation-history-scroll")!;
  const position = scroll.scrollTop;
  await row.click();
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  expect(scroll.scrollTop).toBe(position);
  expect(document.activeElement?.getAttribute("data-run-id")).toBe("history-80");
  await page.getByRole("button", { name: "Older", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-history-row").length).toBe(17);
  await expect.element(page.getByRole("button", { name: /history-115 / })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Older", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Newer", exact: true }).click();
  await expect.element(page.getByText("Page 2", { exact: true })).toBeVisible();
});

it("keeps loading and failed history distinct from an empty list and recovers on refresh", async () => {
  let release!: () => void;
  state.historyWait = new Promise<void>(resolve => { release = resolve; });
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Runs", exact: true }).click();
  await expect.element(page.getByRole("region", { name: "Runs", exact: true }).getByText("Loading runs…", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("region", { name: "Runs", exact: true }).getByText("No runs yet", { exact: true })).not.toBeInTheDocument();
  state.historyFailure = true; release();
  await expect.element(page.getByRole("region", { name: "Runs", exact: true }).getByText("History temporarily unavailable", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("region", { name: "Runs", exact: true }).getByText("No runs yet", { exact: true })).not.toBeInTheDocument();
  state.historyFailure = false;
  await page.getByRole("button", { name: "Refresh", exact: true }).last().click();
  await expect.element(page.getByRole("region", { name: "Runs", exact: true }).getByText("No runs yet", { exact: true })).toBeVisible();
});

it("fences late instance loads and mutations when navigating to a different run", async () => {
  state.run = { ...runCanvasFixture(), id: "large" };
  state.runHistory = [{ ...structuredClone(state.run), id: "previous", status: "completed", scheduled_at: "2026-11-14T12:00:00Z" }];
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Runs", exact: true }).click();
  let loaded!: () => void;
  state.runSelectionWait = new Promise<void>(resolve => { loaded = resolve; });
  await page.getByRole("button", { name: /large/ }).click();
  await page.getByRole("button", { name: /previous/ }).click();
  loaded();
  await expect.poll(() => host.querySelector(".automation-run-chrome")?.getAttribute("data-run-id")).toBe("previous");
  state.runSelectionWait = undefined;
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await page.getByRole("button", { name: /large/ }).click();
  let mutated!: () => void;
  state.runMutationWait = new Promise<void>(resolve => { mutated = resolve; });
  await page.getByRole("button", { name: "Stop run", exact: true }).click();
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await page.getByRole("button", { name: /previous/ }).click();
  mutated();
  await expect.poll(() => state.run?.status).toBe("canceled");
  expect(host.querySelector(".automation-run-chrome")?.getAttribute("data-run-id")).toBe("previous");
  expect(host.querySelector(".automation-run-header .automation-status")?.getAttribute("data-state")).toBe("completed");
});

it.each([["light", 1440], ["dark", 1440], ["light", 390], ["dark", 390]] as const)("presents clear %s run history and scoped details at %s pixels", async (theme, width) => {
  state.run = { ...runCanvasFixture(), id: "large", directory: "/runs/flow/large", contributions: [{ id: "context-1", created_at: "2026-11-15T12:00:00Z", revision: 3, basis: 2, node_id: "report", kind: "finding", text: "Both clusters were inspected. The west cluster is still processing its second verification." }] };
  state.runHistory = ["completed", "failed", "canceled", "partial", "completed"].map((status, i) => ({ ...structuredClone(state.run!), id: `run-202611${14 - i}-inspection`, status, scheduled_at: new Date(Date.UTC(2026, 10, 14 - i, 9, 0, 0)).toISOString() }));
  await mount(width, true, false);
  document.documentElement.classList.toggle("dark", theme === "dark");
  await page.getByRole("button", { name: "Runs", exact: true }).click();
  await page.screenshot({ path: `__screenshots__/history-list-${theme}-${width}.png` });
  for (const target of ["list", "execution", "context", "files", "metadata"]) {
    if (target === "execution") await page.getByRole("button", { name: /large/ }).click();
    if (target === "context") await page.getByRole("button", { name: "Shared context", exact: true }).click();
    if (target === "files") await page.getByRole("button", { name: "Files", exact: true }).click();
    if (target === "metadata") {
      await page.getByRole("button", { name: "Run details", exact: true }).click();
      await settleFloatingWindows();
      const panel = page.getByRole("dialog", { name: "Run details", exact: true }).element();
      await expect.poll(() => panel.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
      expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(width);
    }
    expect(host.scrollWidth).toBeLessThanOrEqual(width + 1);
    const results = await axe.run(document.body, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    expect(results.violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) }))).toEqual([]);
    await page.screenshot({ path: `__screenshots__/history-${target}-${theme}-${width}.png` });
  }
});

it("discloses the selected run metadata with keyboard access and returns to the retained workflow draft", async () => {
  state.run = { ...runCanvasFixture(), id: "large" };
  const historical = { ...structuredClone(state.run), id: "run_c1351513c248172c5c1c55d32a08524", status: "completed", definition_version: 12, scheduled_at: "2025-11-14T12:35:09Z", definition: { ...state.run.definition, title: "Historical inspection" } };
  state.runHistory = [historical];
  await mount(1200, true, false);
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("My unsaved workflow title");
  await page.getByRole("button", { name: "Runs", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(historical.id) }).click();
  await expect.element(page.getByRole("heading", { name: "Historical inspection", exact: true })).toBeVisible();
  expect(host.querySelector(".automation-run-chrome code")).toBeNull();
  const details = page.getByRole("button", { name: "Run details", exact: true });
  (details.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  const panel = page.getByRole("dialog", { name: "Run details", exact: true });
  await expect.element(panel).toBeVisible();
  await expect.element(panel.getByText(historical.id, { exact: true })).toBeVisible();
  await expect.element(panel.getByText("v12", { exact: true })).toBeVisible();
  expect(panel.element().querySelector("time")?.dateTime).toBe(historical.scheduled_at);
  expect(panel.element().querySelector("time")?.textContent).toContain("2025");
  await expect.element(panel.getByRole("button", { name: "Close", exact: true })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(details).toHaveFocus();
  await expect.element(panel).not.toBeInTheDocument();
  await details.click();
  await page.getByRole("button", { name: "Shared context", exact: true }).click();
  await expect.element(panel).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Open workflow", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Workflow", exact: true })).toHaveValue("My unsaved workflow title");
  expect(state.saved).toBeUndefined();
  await page.getByRole("button", { name: "Runs", exact: true }).click();
  expect(host.querySelector(".automation-run-canvas")).toBeNull();
  expect(host.querySelectorAll(".automation-history-row")).toHaveLength(2);
});

it("expands blocks on the same canvas, edits scoped steps, and restores the view when collapsing", async () => {
  const warnings = vi.spyOn(console, "warn");
  state.saved = { ...starterDefinition("blank", key => automationText("en-US", key), "provider/model", "/work"), title: "Morning research", nodes: [
    { id: "research", kind: "parallel", title: "Inspect regions", steps: [
      { id: "research", kind: "task", title: "Inspect east", instruction: "Read east evidence." },
      { id: "verify", kind: "task", title: "Verify east", depends_on: ["research"] },
    ] },
    { id: "render", kind: "task", title: "Continue the workflow", depends_on: ["research"] },
  ] };
  await mount(1200, true, false);
  const canvas = host.querySelector(".automation-infinite");
  const before = JSON.parse(localStorage.getItem("acceptance:automation-view:flow:") ?? "{}");
  expect(before.viewport).toBeDefined();
  const sibling = host.querySelector<HTMLElement>('[data-node-id="render"]')!;
  const oldLeft = sibling.style.left;
  await page.getByRole("button", { name: "Expand block Inspect regions", exact: true }).click();
  expect(host.querySelector(".automation-infinite")).toBe(canvas);
  await expect.element(page.getByRole("button", { name: "Continue the workflow", exact: true })).toBeVisible();
  expect(sibling.style.left).not.toBe(oldLeft);
  expect(host.querySelector(".automation-block-breadcrumb")).toBeNull();
  expect(JSON.parse(localStorage.getItem("acceptance:automation-view:flow:") ?? "{}").viewport).toEqual(before.viewport);
  await page.getByRole("button", { name: "Inspect east", exact: true }).click();
  await page.getByRole("textbox", { name: "Instruction", exact: true }).fill("Updated east evidence.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes[0].steps![0].instruction).toBe("Updated east evidence.");
  expect(state.saved.nodes[0].instruction).toBeUndefined();
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await settleFloatingWindows();
  const child = host.querySelector<HTMLElement>('[data-node-id="research/research"]')!;
  const original = child.style.left;
  await commands.automationGesture('[data-node-id="research/research"] .automation-node', 40, 0);
  expect(child.style.left).not.toBe(original);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(child.style.left).toBe(original);
  await page.getByRole("button", { name: "Inspect east", exact: true }).click();
  await settleFloatingWindows();
  const closingTitle = page.getByRole("textbox", { name: "Step", exact: true }).element() as HTMLInputElement;
  (page.getByRole("button", { name: "Collapse block Inspect regions", exact: true }).element() as HTMLButtonElement).click();
  expect(closingTitle.value).toBe("Inspect east");
  await settleFloatingWindows();
  expect(child.inert).toBe(true);
  await expect.element(child).not.toBeVisible();
  expect(sibling.style.left).toBe(oldLeft);
  expect(host.querySelector(".automation-infinite")).toBe(canvas);
  await page.getByRole("button", { name: "Expand block Inspect regions", exact: true }).click();
  await page.getByRole("button", { name: "Add step · Inspect regions", exact: true }).click();
  await page.getByRole("textbox", { name: "Step", exact: true }).fill("New scoped task");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(state.saved.nodes).toHaveLength(2);
  expect(state.saved.nodes[0].steps).toHaveLength(3);
  expect(state.saved.nodes[0].steps![2].title).toBe("New scoped task");
  expect(warnings.mock.calls.flat().some(message => String(message).includes("computations created outside"))).toBe(false);
});

it.each([["light", 1440], ["dark", 1440], ["light", 390], ["dark", 390]] as const)("refines inline groups and long instruction editing in %s at %s pixels", async (theme, width) => {
  const instruction = "Review the supplied service inventory and retain all evidence in this run’s workspace.\n\n" + Array.from({ length: 10 }, (_, i) => `${i + 1}. Verify the original source, record the observation and link the supporting evidence.`).join("\n\n");
  state.saved = { ...starterDefinition("blank", key => automationText("en-US", key), "provider/model", "/work"), title: "Morning research", nodes: [
    { id: "research", kind: "parallel", title: "Inspect production regions", steps: [
      { id: "east", kind: "task", title: "Inspect east region", instruction, references: [{ id: "r", label: "Service inventory", kind: "text", value: "Only inspect the supplied services.", mode: "fixed" }] },
      { id: "west", kind: "task", title: "Inspect west region", instruction: "Verify the west region." },
    ] },
    { id: "render", kind: "task", title: "Review the collected evidence", depends_on: ["research"] },
  ] };
  await mount(width, true, false);
  document.documentElement.classList.toggle("dark", theme === "dark");
  await page.getByRole("button", { name: "Expand block Inspect production regions", exact: true }).click();
  await settleFloatingWindows();
  await page.getByRole("button", { name: "Fit canvas", exact: true }).click();
  await page.screenshot({ path: `__screenshots__/inline-block-${theme}-${width}.png` });
  await page.getByRole("button", { name: "Inspect east region", exact: true }).click();
  await settleFloatingWindows();
  const prompt = page.getByRole("textbox", { name: "Instruction", exact: true }).element() as HTMLTextAreaElement;
  expect(prompt.scrollHeight).toBeLessThanOrEqual(prompt.clientHeight + 1);
  const editor = document.querySelector<HTMLElement>(".automation-editor")!;
  const footer = page.getByRole("button", { name: "Ask Redi", exact: true }).element();
  expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
  await page.screenshot({ path: `__screenshots__/inline-inspector-${theme}-${width}.png` });
  editor.scrollTop = editor.scrollHeight;
  await expect.element(page.getByRole("button", { name: "Add reference", exact: true })).toBeVisible();
  expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
  expect(editor.scrollWidth).toBeLessThanOrEqual(editor.clientWidth + 1);
  const results = await axe.run(document.body, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
  expect(results.violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) }))).toEqual([]);
  await page.screenshot({ path: `__screenshots__/inline-inspector-tail-${theme}-${width}.png` });
});

 it("keeps an expanded block attached to the pointer while crossing other nodes", async () => {
  state.saved = { ...starterDefinition("blank", key => automationText("en-US", key), "provider/model", "/work"), title: "Morning research", nodes: [
    { id: "research", kind: "parallel", title: "Inspect regions", steps: [{ id: "east", kind: "task", title: "Inspect east" }] },
    { id: "render", kind: "task", title: "Continue", depends_on: ["research"] },
  ] };
  await mount(1440, true, false);
  await page.getByRole("button", { name: "Expand block Inspect regions", exact: true }).click();
  await settleFloatingWindows();
  const samples = await commands.automationDragTrace('[data-node-id="research"] > .automation-node', 450, 40);
  expect(Math.max(...samples.map(p => Math.hypot(p.x,p.y)))).toBeLessThan(2);
});

it.each(["mouse", "keyboard"])("offers workflow management from the card %s context menu", async input => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  const card = page.getByRole("button", { name: /^Morning research/ });
  if (input === "mouse") await card.click({ button: "right" });
  else { (card.element() as HTMLElement).focus(); await userEvent.keyboard("{Shift>}{F10}{/Shift}"); }
  for (const label of ["Edit workflow", "Publish version", "Ask Redi", "Workflow settings", "Runs", "Delete workflow"])
    await expect.element(page.getByRole("menuitem", { name: label, exact: true })).toBeVisible();
  expect(state.genericAsk).toBe(0);
  await page.getByRole("menuitem", { name: "Delete workflow", exact: true }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(state.archived).toBe(false);
});

it("shows bounded final outputs on the canvas and opens the selected real file", async () => {
  state.run = { ...runCanvasFixture(), id: "large", directory: "/runs/large", workspace_ready: true };
  state.fileCount = 20;
  const preview = vi.fn(), files = vi.fn();
  const [run, setRun] = createSignal(state.run);
  host = document.createElement("div"); document.body.append(host);
  dispose = render(() => <AutomationRunOutputs run={run()} t={key => automationText("en-US", key)} onPreview={preview} onFiles={files} />, host);
  await expect.poll(() => host.querySelectorAll(".automation-output-file").length).toBe(6);
  const first = host.querySelector<HTMLButtonElement>(".automation-output-file")!;
  await userEvent.click(first);
  expect(preview).toHaveBeenCalledWith("result-0000.txt");
  await page.getByRole("button", { name: "Show more files", exact: true }).click();
  expect(files).toHaveBeenCalledTimes(1);
  await userEvent.click(host.querySelector<HTMLButtonElement>(".automation-output-heading")!);
  expect(host.querySelector(".automation-output-content")?.hasAttribute("inert")).toBe(true);
  setRun({ ...state.run, revision: 3 });
  expect(host.querySelector(".automation-output-content")?.hasAttribute("inert")).toBe(true);
  setRun({ ...state.run, id: "other", workspace_ready: false });
  await expect.element(page.getByText("No output files yet", { exact: true })).toBeVisible();
});

it('shows an explicit Redi presentation with its title, node and run-relative preview',async()=>{
  const run={...runCanvasFixture(),id:'large',directory:'/runs/large',workspace_ready:true};
  state.presentations=[{path:'outputs/report.html',title:'Morning brief',node_id:'work',status:'available'}];
  const preview=vi.fn(); host=document.createElement('div');document.body.append(host);
  dispose=render(()=><AutomationRunOutputs run={run} t={key=>automationText('en-US',key)} onFiles={()=>{}} onPreview={preview}/>,host);
  await page.getByRole('button',{name:/Morning brief/}).click();expect(preview).toHaveBeenCalledWith('outputs/report.html');
  expect(host.querySelectorAll('.automation-output-file')).toHaveLength(1);
});

it('counts unique outputs and shares six preview slots across Redi and directory entries', async () => {
  const run = { ...runCanvasFixture(), id: 'large', directory: '/runs/large' };
  state.fileCount = 9;
  state.presentations = Array.from({ length: 4 }, (_, index) => ({ path: `result-000${index}.txt`, title: `Note ${index}`, node_id: 'report', status: index ? 'available' : 'missing' }));
  host = document.createElement('div'); document.body.append(host);
  const directory = vi.fn();
  dispose = render(() => <AutomationRunOutputs run={run} t={key => automationText('en-US', key)} onFiles={vi.fn()} onOpenDirectory={directory} />, host);
  await expect.element(page.getByRole('button', { name: /Note 0/ })).toBeDisabled();
  const rows = [...host.querySelectorAll('.automation-output-file')];
  expect(rows).toHaveLength(6);
  expect(rows[4].textContent).toContain('result-0004.txt');
  expect(host.querySelector('.automation-output-heading span')?.textContent).toBe('9');
  await page.getByRole('button', { name: 'Show more files', exact: true }).click();
  expect(directory).toHaveBeenCalledWith('outputs');
});

it.each([['light', 1100], ['dark', 390]] as const)('keeps long output titles in compact keyboard-accessible rows in %s at %i', async (theme, width) => {
  const title = 'AI Agent 每日调研简报：论文、热点、趋势、项目与新闻 2026-11-19';
  const path = `outputs/${'agent-research-'.repeat(14)}brief.html`;
  state.presentations = [
    { path, title, node_id: 'report', status: 'available' },
    { path: 'outputs/report.html', title: 'AI Agent 深度研究报告 2026-11-19', node_id: 'report', status: 'available' },
  ];
  await page.viewport(width, 700);
  document.documentElement.classList.toggle('dark', theme === 'dark');
  host = document.createElement('div'); document.body.append(host);
  const preview = vi.fn(), directory = vi.fn();
  const run = { ...runCanvasFixture(), id: 'large', directory: '/runs/large' };
  dispose = render(() => <AutomationRunOutputs run={run} t={key => automationText('zh-CN', key)} onFiles={vi.fn()} onPreview={preview} onOpenDirectory={directory} />, host);
  await expect.poll(() => host.querySelectorAll('.automation-output-file').length).toBe(2);
  const panel = host.querySelector<HTMLElement>('.automation-run-outputs')!;
  const content = panel.querySelector<HTMLElement>('.automation-output-content')!;
  expect(content.scrollWidth).toBeLessThanOrEqual(content.clientWidth + 1);
  expect(panel.getBoundingClientRect().height).toBeLessThanOrEqual(124);
  await page.screenshot({ element: panel, path: `__screenshots__/compact-run-outputs-${theme}.png` });
  const row = panel.querySelector<HTMLButtonElement>('.automation-output-file')!;
  expect(row.querySelector('[data-file-icon-kind="html"][data-file-icon-size="compact"]')).not.toBeNull();
  expect(row.title).toContain(path);
  expect(row.title).toContain('Prepare the report');
  row.focus(); await userEvent.keyboard('{Enter}');
  expect(preview).toHaveBeenCalledWith(path);
  const heading = panel.querySelector<HTMLButtonElement>('.automation-output-heading')!;
  heading.focus(); await userEvent.keyboard(' ');
  expect(heading.getAttribute('aria-expanded')).toBe('false');
  expect(panel.getBoundingClientRect().width).toBeLessThan(200);
  await userEvent.keyboard('{Tab}{Enter}');
  expect(directory).toHaveBeenCalledWith('outputs');
});

it('saves a shared canvas attachment and task reasoning without creating execution dependencies',async()=>{
  state.saved={format:2,title:'Morning research',goal:'Summarize',model:'provider/model',working_directory:'/work',max_concurrent:2,timeout_seconds:90,allow_partial:false,nodes:[{id:'one',kind:'task',title:'Read chart',instruction:'Read'},{id:'two',kind:'task',title:'Review chart',instruction:'Review'}]};
  await mount(1200,true,false,true,(_dir,accept)=>accept('/work/chart.png'));
  await page.getByRole('button',{name:'Attach file',exact:true}).click();
  for(const title of ['Read chart','Review chart']) {
    await page.getByRole('button',{name:'Connect from chart.png'}).click();await page.getByRole('button',{name:`Connect to ${title}`}).click();
  }
  await page.getByRole('button',{name:'Save',exact:true}).click();
  const id=state.saved.attachments![0].id;
  for(const n of state.saved.nodes){expect(n.attachment_ids).toEqual([id]);expect(n.depends_on ?? []).toEqual([]);}
  await page.screenshot({path:'__screenshots__/canvas-linked-context.png'});
  await page.getByRole('button',{name:'Read chart',exact:true}).click();
  await page.getByRole('button',{name:'Model',exact:true}).click(); await page.getByText('Research model',{exact:true}).last().click();
  await page.getByRole('button',{name:'Reasoning',exact:true}).click();await page.getByText('Low',{exact:true}).last().click();
  await page.getByRole('button',{name:'Save',exact:true}).last().click();
  expect(state.saved.nodes[0]).toMatchObject({model:'provider/research',reasoning_level:'low'});expect(state.saved.nodes[1].model).toBeUndefined();
  await page.getByRole('button',{name:'Delete chart.png'}).click();await page.getByRole('button',{name:'Save',exact:true}).click();
  expect(state.saved.attachments ?? []).toHaveLength(0);for(const n of state.saved.nodes) expect(n.attachment_ids ?? []).toHaveLength(0);
});

it("keeps completed execution results out of workflow lifecycle badges", async () => {
  state.activity = { id: "finished", status: "completed", definition_version: 1, revision: 2, scheduled_at: "2026-11-16T12:00:00Z" };
  state.publishedVersion = state.publishedRevision = 1;
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  expect(host.querySelector(".automation-flow-card")?.textContent).not.toContain("Completed");
  expect(host.querySelector(".automation-flow-card")?.textContent).toContain("Published");
});

function globalHistoryFixture() {
  state.run = { ...runCanvasFixture(), id: "large", workflow_id: "flow", definition: { ...runCanvasFixture().definition, title: "Morning research" } };
  state.runHistory = Array.from({ length: 61 }, (_, i) => ({ ...structuredClone(state.run!), id: `instance-${String(i).padStart(3, "0")}`, workflow_id: i % 2 ? "flow" : "evening", definition: { ...structuredClone(state.run!.definition), title: i % 2 ? "Morning research" : "Evening inspection" }, status: i % 3 === 0 ? "failed" : "completed", scheduled_at: new Date(Date.UTC(2026, 10, 16, 10, -i * 20)).toISOString() }));
}

it("browses all workflow runs and restores the list after inspecting another workflow", async () => {
  globalHistoryFixture();
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("tab", { name: "Runs", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-global-runs .automation-history-row").length).toBe(50);
  await page.getByRole("button", { name: "Older", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-global-runs .automation-history-row").length).toBe(12);
  const scroll = host.querySelector<HTMLElement>(".automation-global-runs-scroll")!;
  scroll.scrollTop = 200; const top = scroll.scrollTop;
  const row = host.querySelector<HTMLButtonElement>('.automation-global-runs [data-run-id="instance-050"]')!;
  row.focus({ preventScroll: true }); row.click();
  await expect.poll(() => host.querySelector(".automation-run-header h1")?.textContent).toBe("Evening inspection");
  expect(host.querySelector(".automation-home")?.hasAttribute("hidden")).toBe(true);
  await page.getByRole("button", { name: "Shared context", exact: true }).click();
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await expect.element(page.getByText("Page 2", { exact: true })).toBeVisible();
  expect(host.querySelector(".automation-global-runs-scroll")).toBe(scroll);
  expect(scroll.scrollTop).toBe(top);
  await expect.poll(() => document.activeElement?.getAttribute("data-run-id")).toBe("instance-050");
  await page.getByRole("searchbox", { name: "Search workflows or runs", exact: true }).fill("Evening");
  await expect.poll(() => host.querySelectorAll(".automation-global-runs .automation-history-row").length).toBe(31);
  await page.getByRole("button", { name: "Status", exact: true }).click();
  await page.getByRole("menuitem", { name: "Failed", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-global-runs .automation-history-row").length).toBe(11);
  expect([...host.querySelectorAll(".automation-global-runs .automation-history-title")].every(el => el.textContent === "Evening inspection")).toBe(true);
  await page.getByRole("searchbox", { name: "Search workflows or runs", exact: true }).fill("does-not-exist");
  await expect.element(page.getByText("No matching runs", { exact: true })).toBeVisible();
});

it.each([["light", 1440], ["dark", 1440], ["light", 390], ["dark", 390]] as const)("presents the global runs list in %s at %i pixels", async (theme, width) => {
  globalHistoryFixture();
  state.runHistory = state.runHistory.slice(0, 5);
  document.documentElement.classList.toggle("dark", theme === "dark");
  await mount(width, true, false);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("tab", { name: "Runs", exact: true }).click();
  await expect.poll(() => host.querySelectorAll(".automation-global-runs .automation-history-row").length).toBe(6);
  expect(host.scrollWidth).toBeLessThanOrEqual(width);
  for (const row of host.querySelectorAll<HTMLElement>(".automation-global-runs .automation-history-row")) expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  expect((await axe.run(host, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } })).violations.map(v => v.id)).toEqual([]);
  await page.screenshot({ path: `__screenshots__/global-runs-${theme}-${width}.png` });
});

it("keeps global history loading, failure, retry and canceled navigation distinct", async () => {
  globalHistoryFixture();
  const projectID = '00000000-0000-4000-8000-000000000123';
  await mount(1200, true, false, true, undefined, projectID);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  let release!: () => void;
  state.historyWait = new Promise<void>(resolve => { release = resolve; });
  await page.getByRole("tab", { name: "Runs", exact: true }).click();
  await expect.element(page.getByText("Loading runs…", { exact: true })).toBeVisible();
  expect(host.querySelector(".automation-global-runs .automation-empty")).toBeNull();
  state.historyFailure = true; release();
  await expect.element(page.getByText("History temporarily unavailable", { exact: true })).toBeVisible();
  expect(state.scopedCalls.find(call => call.path.endsWith('/automation/runs'))?.projectID).toBe(projectID);
  state.historyFailure = false; state.historyWait = undefined;
  await page.getByRole("button", { name: "Refresh", exact: true }).last().click();
  await expect.poll(() => host.querySelectorAll(".automation-global-runs .automation-history-row").length).toBe(50);
  state.runSelectionWait = new Promise<void>(resolve => { release = resolve; });
  host.querySelector<HTMLButtonElement>('.automation-global-runs [data-run-id="large"]')!.click();
  await page.getByRole("tab", { name: "Workflows", exact: true }).click();
  release();
  await expect.poll(() => host.querySelector('.automation-global-runs [data-run-id="large"]')?.getAttribute("aria-busy")).toBe("false");
  expect(host.querySelector(".automation-run-header")).toBeNull();
  await expect.element(page.getByRole("button", { name: /^Morning research/ })).toBeVisible();
});

it('recovers a committed edit receipt after reopening without replaying or losing the draft',async()=>{
 state.saved={format:2,title:'Morning research',goal:'Evidence from every source',model:'provider/model',working_directory:'/work',max_concurrent:2,timeout_seconds:600,allow_partial:false,nodes:[{id:'research',title:'Research',kind:'task',instruction:'Gather evidence',depends_on:[]},{id:'report',title:'Report',kind:'task',instruction:'Use the evidence',depends_on:['research']}]};
 await mount();state.editReplyError=true;await page.getByRole('textbox',{name:'Instruction',exact:true}).fill('Inspect the last 48 hours');await page.getByRole('button',{name:'Save',exact:true}).click();await expect.element(page.getByText('Edit response unavailable',{exact:true})).toBeVisible();
 expect(state.revision).toBe(2);expect(state.editRequests).toHaveLength(1);expect(state.editRequests[0].operations).toEqual([{op:'set',target:{node_path:['research']},path:'/instruction',value:'Inspect the last 48 hours'}]);
 dispose?.();host.remove();await mount();await expect.element(page.getByRole('textbox',{name:'Instruction',exact:true})).toHaveValue('Inspect the last 48 hours');await expect.element(page.getByRole('button',{name:'Save',exact:true})).not.toBeInTheDocument();expect(state.editRequests).toHaveLength(1);expect(state.revision).toBe(2);
 await page.getByRole('textbox',{name:'Instruction',exact:true}).fill('Inspect the last 72 hours');await page.getByRole('button',{name:'Save',exact:true}).click();await expect.poll(()=>state.revision).toBe(3);
 expect(state.saved.nodes[1].instruction).toBe('Use the evidence');
 await page.getByRole('button',{name:'View latest edit',exact:true}).click();
 await expect.poll(()=>document.querySelector('.automation-saved-changes')?.textContent).toContain('72');
 expect(host.querySelector('.automation-edit-receipt .automation-change-list')).toBeNull();
 await page.getByRole('button',{name:'Research',exact:true}).last().click();
 await expect.element(page.getByRole('textbox',{name:'Instruction',exact:true})).toHaveValue('Inspect the last 72 hours');
});

it("requires explicit publication before a draft can run", async () => {
  await mount(1200, true, false);
  await expect.element(page.getByRole("button", { name: "Run now", exact: true })).not.toBeInTheDocument();
  expect(state.publishBody).toBeUndefined();
  expect(state.runRequest).toBeUndefined();
});

it("keeps conflict feedback in the toolbar without moving the canvas", async () => {
  await mount(1200, true, false);
  const canvas = host.querySelector(".automation-body")!;
  const top = canvas.getBoundingClientRect().top;
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("My draft");
  state.revision++;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Review changes", exact: true })).toBeVisible();
  expect(canvas.getBoundingClientRect().top).toBe(top);
  expect(host.querySelector(".automation-conflict")).toBeNull();
});

function versionFixture(count = 3) {
  const starter = starterDefinition("news", key => automationText("en-US",key), "provider/model", "/work");
  state.saved = {...starter,title:"Morning research",nodes:starter.nodes.slice(0,2)};
  state.versions = Array.from({length:count},(_,i)=>({workflow_id:"flow",version:i+1,definition:{...structuredClone(state.saved!),goal:`Evidence window ${i+1}`,nodes:state.saved!.nodes.map((n,index)=>({...n,...(index ? {instruction:`Review evidence from version ${i+1}. Preserve source links.`} : {})}))},published_at:new Date(Date.UTC(2026,10,16-count+i,8)).toISOString()}));
  state.saved=structuredClone(state.versions.at(-1)!.definition);
  state.publishedVersion=count;state.publishedRevision=state.revision;
}
it.each([["light",1440],["dark",1440],["light",390],["dark",390]] as const)("reviews version history in %s at %s without altering the editor",async(theme,width)=>{
  versionFixture();document.documentElement.classList.toggle("dark",theme==="dark");
  await mount(width,true,false);
  const canvas=host.querySelector(".automation-canvas"), top=host.querySelector(".automation-body")!.getBoundingClientRect().top;
  await page.getByRole("button",{name:"Version history",exact:true}).click();
  await expect.poll(()=>document.querySelectorAll(".automation-version-item").length).toBe(3);
  await page.getByRole("button",{name:/^v1 /}).click();
  await expect.poll(()=>document.querySelector(".automation-version-heading strong")?.textContent).toBe("v1");
  await settleFloatingWindows();
  expect(document.querySelectorAll(".automation-version-canvas .automation-port, .automation-version-canvas .automation-dock").length).toBe(0);
  await page.screenshot({path:`__screenshots__/versions-${theme}-${width}.png`});
  await page.getByRole("button",{name:"Compare with draft",exact:true}).click();
  await expect.element(page.getByText("Evidence window 1",{exact:true})).toBeVisible();
  await expect.element(page.getByRole("dialog").getByText("Evidence window 3",{exact:true})).toBeVisible();
  await settleFloatingWindows();
  await page.screenshot({path:`__screenshots__/version-changes-${theme}-${width}.png`});
  const window=document.querySelector<HTMLElement>(".automation-versions-window")!;
  expect(window.scrollWidth).toBeLessThanOrEqual(window.clientWidth+1);
  expect((await axe.run(window,{runOnly:{type:"tag",values:["wcag2a","wcag2aa"]}})).violations.map(v=>v.id)).toEqual([]);
  await page.getByRole("button",{name:"Close",exact:true}).last().click();
  expect(host.querySelector(".automation-canvas")).toBe(canvas);
  expect(host.querySelector(".automation-body")!.getBoundingClientRect().top).toBe(top);
  expect(state.revision).toBe(1);expect(state.runRequest).toBeUndefined();
});
it("restores history as a draft and requires publication before running",async()=>{
  versionFixture();await mount(1200,true,false);
  await page.getByRole("button",{name:"Version history",exact:true}).click();
  await page.getByRole("button",{name:/^v1 /}).click();
  await page.getByRole("button",{name:"Restore as draft",exact:true}).click();
  await expect.poll(()=>state.saved?.goal).toBe("Evidence window 1");
  expect(state.publishedVersion).toBe(3);expect(state.versions[2].definition.goal).toBe("Evidence window 3");
  expect(state.schedule).toBeUndefined();expect(state.runRequest).toBeUndefined();
  await expect.element(page.getByRole("button",{name:"Run now",exact:true})).not.toBeInTheDocument();
  await expect.element(page.getByRole("button",{name:"Undo change",exact:true})).toBeEnabled();
});
it("protects local draft edits and exposes history failures with retry",async()=>{
  versionFixture();state.versionError=true;await mount(1200,true,false);
  await page.getByRole("textbox",{name:"Workflow",exact:true}).fill("Local changes");
  await page.getByRole("button",{name:"Version history",exact:true}).click();
  await expect.element(page.getByText("History unavailable",{exact:true})).toBeVisible();
  state.versionError=false;await page.getByRole("button",{name:"Try again",exact:true}).click();
  await page.getByRole("button",{name:/^v1 /}).click();
  await expect.element(page.getByRole("button",{name:"Save changes first",exact:true})).toBeEnabled();
  await expect.element(page.getByText("Save your changes before restoring a version.",{exact:true})).toBeVisible();
  await expect.element(page.getByRole("textbox",{name:"Workflow",exact:true})).toHaveValue("Local changes");
});
it("pages older versions and fences late preview responses",async()=>{
  versionFixture(65);await mount(1200,true,false);
  await page.getByRole("button",{name:"Version history",exact:true}).click();
  await expect.poll(()=>document.querySelectorAll(".automation-version-item").length).toBe(30);
  await page.getByRole("button",{name:"Older versions",exact:true}).click();
  await expect.poll(()=>document.querySelectorAll(".automation-version-item").length).toBe(60);
  await page.getByRole("button",{name:"Older versions",exact:true}).click();
  await expect.poll(()=>document.querySelectorAll(".automation-version-item").length).toBe(65);
  let release!:()=>void;state.versionWait=new Promise<void>(resolve=>{release=resolve;});
  await page.getByRole("button",{name:/^v1 /}).click();
  state.versionWait=undefined;
  await page.getByRole("button",{name:/^v2 /}).click();
  await expect.poll(()=>document.querySelector(".automation-version-heading strong")?.textContent).toBe("v2");
  release();
  await expect.poll(()=>document.querySelector(".automation-version-heading strong")?.textContent).toBe("v2");
  expect(state.saved?.goal).toBe("Evidence window 65");
});
it("retries an uncertain restoration with the original identity",async()=>{
  versionFixture();await mount(1200,true,false);
  await page.getByRole("button",{name:"Version history",exact:true}).click();
  await page.getByRole("button",{name:/^v1 /}).click();
  state.restoreReplyError=true;
  await page.getByRole("button",{name:"Restore as draft",exact:true}).click();
  await expect.element(page.getByRole("alert")).toHaveTextContent("Response unavailable");
  await page.getByRole("button",{name:"Restore as draft",exact:true}).click();
  await expect.poll(()=>document.querySelector(".automation-saved-changes")).not.toBeNull();
  expect(state.revision).toBe(2);expect(Object.keys(state.receipts)).toHaveLength(1);
});
it("provides complete version vocabulary in every shipped locale",()=>{
  const keys=Object.keys(automationVersionMessages['en-US']).sort();
  for(const copy of Object.values(automationVersionMessages)){expect(Object.keys(copy).sort()).toEqual(keys);expect(Object.values(copy).every(value=>value.trim())).toBe(true);}
});
it("keeps saved draft changes distinct from the last published version in every run entry",async()=>{
  versionFixture();await mount(1200,true,false);
  await page.getByRole("textbox",{name:"Workflow",exact:true}).fill("Updated workflow");
  await expect.element(page.getByRole("button",{name:"Run now",exact:true})).not.toBeInTheDocument();
  await page.getByRole("button",{name:"Save",exact:true}).click();
  await expect.element(page.getByRole("button",{name:"Version history",exact:true})).toHaveTextContent("Unpublished changes");
  await expect.element(page.getByRole("button",{name:"Run now",exact:true})).not.toBeInTheDocument();
  await page.getByRole("button",{name:"Runs",exact:true}).click();
  await expect.element(page.getByRole("button",{name:"Publish version",exact:true})).toBeEnabled();
  await page.getByRole("button",{name:"Close",exact:true}).first().click();
  await page.getByRole("button",{name:"Workflow actions: Updated workflow",exact:true}).click();
  await expect.element(page.getByRole("menuitem",{name:"Publish version",exact:true})).toBeEnabled();
  expect(state.runRequest).toBeUndefined();expect(state.publishedVersion).toBe(3);
});
it("shows an empty version history and allows read-only version inspection",async()=>{
  await mount(1200,false,false);
  await page.getByRole("button",{name:"Version history",exact:true}).click();
  await expect.element(page.getByText("No published versions",{exact:true})).toBeVisible();
  expect(document.querySelector(".automation-version-footer button")).toBeNull();
  await userEvent.keyboard("{Escape}");
  versionFixture();
  dispose?.();host.remove();await mount(1200,false,false);
  await page.getByRole("button",{name:"Version history",exact:true}).click();
  await page.getByRole("button",{name:/^v1 /}).click();
  await expect.element(page.getByRole("button",{name:"Restore as draft",exact:true})).toBeDisabled();
  await page.getByRole("button",{name:"Compare with draft",exact:true}).click();
  await expect.element(page.getByRole("dialog").getByText("Evidence window 1",{exact:true})).toBeVisible();
});
it("reopens a restored and republished workflow without a phantom draft conflict",async()=>{
  versionFixture();await mount(1200,true,false);
  await page.getByRole("button",{name:"Version history",exact:true}).click();
  await page.getByRole("button",{name:/^v1 /}).click();
  await page.getByRole("button",{name:"Restore as draft",exact:true}).click();
  await expect.poll(()=>document.querySelector(".automation-saved-changes")).not.toBeNull();
  await page.getByRole("button",{name:"Close",exact:true}).last().click();
  await page.getByRole("button",{name:"Publish version",exact:true}).click();
  await page.getByRole("button",{name:"Publish version",exact:true}).last().click();
  await expect.element(page.getByRole("button",{name:"Run now",exact:true})).toBeEnabled();
  dispose?.();host.remove();await mount(1200,true,false);
  await expect.element(page.getByRole("button",{name:"Version history",exact:true})).toBeVisible();
  await expect.element(page.getByRole("button",{name:"Run now",exact:true})).toBeEnabled();
  expect(state.saved?.goal).toBe("Evidence window 1");
});

it('retires the last draft edit on publication and shows the next saved edit after reopening', async () => {
  versionFixture(1);
  await mount(1200, true, false);
  const changeLink = () => host.querySelector<HTMLButtonElement>('.automation-changes-toggle');
  const edit = async (text: string) => {
    await page.getByRole('textbox', {name:'Workflow', exact:true}).fill(text);
    await page.getByRole('button', {name:'Save', exact:true}).click();
    await expect.poll(changeLink).not.toBeNull();
  };
  await edit('Morning research with verified sources');
  await page.getByRole('button', {name:'Publish version', exact:true}).click();
  await page.getByRole('button', {name:'Publish version', exact:true}).last().click();
  await expect.element(page.getByRole('button', {name:'Start this version', exact:true})).toBeVisible();
  expect(changeLink()).toBeNull();
  dispose?.(); host.remove(); await mount(1200, true, false);
  await expect.element(page.getByRole('button', {name:'Run now', exact:true})).toBeEnabled();
  expect(changeLink()).toBeNull();
  await edit('Also verify release dates.');
  changeLink()!.click();
  await expect.element(page.getByRole('button', {name:'Undo change', exact:true})).toBeEnabled();
  expect(host.ownerDocument.querySelector('.automation-saved-changes')?.textContent).toContain('Also verify release dates.');
});

it('dismisses a Redi edit review when that edit is published elsewhere', async () => {
  versionFixture(1);
  await mount(1200, true, false);
  await page.getByRole('textbox', {name:'Workflow', exact:true}).fill('Morning research with publication dates');
  await page.getByRole('button', {name:'Save', exact:true}).click();
  await page.getByRole('button', {name:'Design with Redi', exact:true}).click();
  await page.getByRole('button', {name:'View latest edit', exact:true}).click();
  await expect.element(page.getByRole('button', {name:'Undo change', exact:true}).last()).toBeVisible();
  state.publishedVersion++; state.publishedRevision = ++state.revision;
  await expect.poll(() => document.querySelector('.automation-control-dialog') === null, {timeout:5000}).toBe(true);
  expect(document.querySelector('.automation-edit-receipt')).toBeNull();
  expect(state.editRequests).toHaveLength(1);
});


it("offers an enabled primary action when a concurrent edit prevents saving", async () => {
  await mount(1200, true, false);
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("My draft");
  state.revision++;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Review changes", exact: true })).toBeVisible();
  const primary = host.querySelector<HTMLButtonElement>(".automation-toolbar-actions .automation-primary");
  expect(primary?.disabled).toBe(false);
  expect(primary?.textContent).toContain("Review changes");
  await expect.element(page.getByRole("button", { name: "Version history", exact: true })).toBeEnabled();
});


it("refreshes a review before saving edits made after dismissal", async () => {
  await mount(1200, true, false);
  const title = page.getByRole("textbox", { name: "Workflow", exact: true });
  await title.fill("First local edit");
  state.revision++;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Review changes", exact: true }).click();
  await userEvent.keyboard("{Escape}");
  await title.fill("New edit during review");
  await page.getByRole("button", { name: "Review changes", exact: true }).click();
  expect(state.saved).toBeUndefined();
  await expect.element(page.getByRole("region", { name: "After", exact: true })).toHaveTextContent("New edit during review");
  await page.getByRole("button", { name: "Save reviewed changes", exact: true }).click();
  await expect.poll(() => state.saved?.title).toBe("New edit during review");
  await expect.element(page.getByRole("button", { name: "Publish version", exact: true })).toBeEnabled();
  expect(state.publishBody).toBeUndefined(); expect(state.runRequest).toBeUndefined();
});

it("routes publication issues to the precise nested node without moving the canvas", async () => {
  state.saved = { ...starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work"), title: "Morning research", nodes: [
    { id: "branch", title: "Source review", kind: "parallel", concurrency: 2, steps: [{ id: "research", kind: "task", title: "Nested research", instruction: "", depends_on: [] }] },
    { id: "research", title: "Root research", kind: "task", instruction: "Retain this instruction", depends_on: [] },
  ] };
  await mount(1200, true, false);
  const canvas = host.querySelector(".automation-body")!, top = canvas.getBoundingClientRect().top;
  state.issues = [{ node_path: ["branch", "research"], node_id: "research", field: "instruction", code: "required" }];
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await page.getByRole("button", { name: "Nested research · Instruction", exact: true }).click();
  const instruction = page.getByRole("textbox", { name: "Instruction", exact: true });
  await expect.element(instruction).toHaveValue("");
  await instruction.fill("Review this source");
  state.issues = [];
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await expect.poll(() => state.publishedVersion).toBe(1);
  expect(state.saved.nodes[0].steps?.[0].instruction).toBe("Review this source");
  expect(state.saved.nodes[1].instruction).toBe("Retain this instruction");
  expect(canvas.getBoundingClientRect().top).toBe(top);
  expect(state.runRequest).toBeUndefined();
  await expect.element(page.getByRole("button", { name: "Run now", exact: true })).toBeEnabled();
});

it('publishes with workflow high after removing only the unsupported task override', async () => {
  state.saved = { ...starterDefinition('news', key => automationText('en-US', key), 'provider/research', '/work'), title:'Morning research', reasoning_level:'high', nodes:[
    {id:'group',title:'Review',kind:'parallel',concurrency:2,steps:[{id:'finish',kind:'task',title:'Finalize delivery',instruction:'Prepare manifest',reasoning_level:'medium'}]},
    {id:'finish',kind:'task',title:'Draft',instruction:'Gather sources',reasoning_level:'low'},
  ]};
  await mount(1200, true, false);
  state.issues = [{node_path:['group','finish'],field:'reasoning_level',code:'unsupported_override',value:'medium'}];
  const publish = page.getByRole('button',{name:'Publish version',exact:true});
  await publish.click(); await publish.last().click();
  await expect.element(page.getByRole('button',{name:'Finalize delivery · Reasoning: Med · Not supported by this model'})).toBeVisible();
  expect(state.publishBody).toBeUndefined();
  await page.getByRole('button',{name:'Workflow default · High',exact:true}).click();
  state.issues = [];
  await publish.last().click();
  await expect.poll(() => state.publishedVersion).toBe(1);
  expect(state.saved.reasoning_level).toBe('high');
  expect(state.saved.nodes[0].steps![0].reasoning_level).toBeUndefined();
  expect(state.saved.nodes[1].reasoning_level).toBe('low');
  expect(state.runRequest).toBeUndefined();
});

it.each([[1440,"light"],[1440,"dark"],[390,"light"],[390,"dark"]] as const)("keeps the next action clear and stable at %s in %s", async (width,theme) => {
  document.documentElement.classList.toggle("dark", theme === "dark");
  versionFixture(); state.publishedVersion = state.publishedRevision = 0; state.versions = [];
  await mount(width, true, false);
  const canvas = host.querySelector(".automation-body")!, top = canvas.getBoundingClientRect().top;
  const primary = () => host.querySelector<HTMLButtonElement>(".automation-toolbar .automation-next-action")!;
  const checkLayout = () => {
    expect(canvas.getBoundingClientRect().top).toBe(top);
    expect(primary().disabled).toBe(false);
    expect(primary().getBoundingClientRect().right).toBeLessThanOrEqual(width);
    expect(host.querySelectorAll(".automation-toolbar-actions button:disabled")).toHaveLength(0);
    expect(host.scrollWidth).toBeLessThanOrEqual(width);
  };
  checkLayout(); expect(primary().textContent).toContain("Publish version");
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("Morning research · my changes");
  checkLayout();
  state.revision++;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Review changes", exact: true })).toBeEnabled();
  checkLayout();
  await page.screenshot({ path: `__screenshots__/next-action-conflict-${theme}-${width}.png` });
  primary().focus(); await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("button", { name: "Save reviewed changes", exact: true })).toBeEnabled();
  await settleFloatingWindows();
  await page.screenshot({ path: `__screenshots__/next-action-review-${theme}-${width}.png` });
  expect((await axe.run(document.body, { runOnly: {type:"tag", values:["wcag2a","wcag2aa"]} })).violations.map(v=>v.id)).toEqual([]);
  await page.getByRole("button", { name: "Save reviewed changes", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Publish version", exact: true })).toBeEnabled();
  checkLayout();
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByRole("button", { name: "Publish version", exact: true }).last().click();
  await expect.element(page.getByRole("button", { name: "Run now", exact: true })).toBeEnabled();
  checkLayout(); expect(primary().textContent).toContain("v1");
  await page.screenshot({ path: `__screenshots__/next-action-published-${theme}-${width}.png` });
  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "Workflow actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Publish version", exact: true }).click();
  await expect.element(page.getByRole("dialog", { name: "Publish version", exact: true })).toBeVisible();
  expect(state.publishedVersion).toBe(1); expect(state.runRequest).toBeUndefined();
});


it.each([1440,390])("presents the actionable Chinese conflict review at %s", async width => {
  localStorage.setItem("redeven_ui_language_preference", "zh-CN");
  versionFixture();
  state.saved!.title = "AI 情报日报";
  await page.viewport(width, 900);
  host = document.createElement("div"); host.style.cssText = `height:800px;width:${width}px`; document.body.append(host);
  dispose = render(() => <I18nProvider><AutomationWorkspace canWrite storageKey="acceptance" renderFlower={renderTestFlower}/></I18nProvider>,host);
  await page.getByRole("button", { name: /^AI 情报日报/ }).click();
  await page.getByRole("textbox", { name: "工作流程", exact: true }).fill("AI 情报日报 · 每日深度调研");
  state.revision++;
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "查看变更", exact: true })).toBeEnabled();
  await page.screenshot({ path: `__screenshots__/next-action-zh-CN-${width}.png` });
  await page.getByRole("button", { name: "查看变更", exact: true }).click();
  await settleFloatingWindows();
  await page.screenshot({ path: `__screenshots__/next-action-review-zh-CN-${width}.png` });
  await expect.element(page.getByRole("button", { name: "确认并保存", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "确认并保存", exact: true }).click();
  await expect.poll(() => state.saved!.title).toBe("AI 情报日报 · 每日深度调研");
  await expect.element(page.getByRole("button", { name: "发布版本", exact: true })).toBeEnabled();
});


it("explains disconnection and read-only access instead of presenting unavailable primary actions", async () => {
  const [ready,setReady] = createSignal(true), [canWrite,setCanWrite] = createSignal(true);
  await mount(1200,canWrite,false,ready);
  setReady(false);
  await expect.element(page.getByRole("button",{name:"Publish version",exact:true})).toBeDisabled();
  await expect.element(page.getByRole("button",{name:"Publish version",exact:true})).toHaveTextContent("Waiting for connection…");
  expect(state.publishBody).toBeUndefined();
  setReady(true);
  await expect.element(page.getByRole("button",{name:"Publish version",exact:true})).toBeEnabled();
  setCanWrite(false);
  await expect.element(page.getByText("View only",{exact:true})).toBeVisible();
  expect(host.querySelector(".automation-next-action")).toBeNull();
  await expect.element(page.getByRole("button",{name:"Version history",exact:true})).toBeEnabled();
});

function overlappingFixture() {
  versionFixture();
  state.reviewConflicts = [
    { target: {node_path: []}, path: "/title", kind: "modified", before: {exists:true,value:"Shared research"}, after: {exists:true,value:"My research"} },
    { target: {node_path: []}, path: "/max_concurrent", kind: "modified", before: {exists:true,value:4}, after: {exists:true,value:2} },
    { target: {node_path: ["research"]}, path: "/instruction", kind: "modified", before: {exists:true,value:"Saved evidence. ".repeat(100)}, after: {exists:true,value:"My evidence. ".repeat(100)} },
  ];
  state.saved!.nodes = [{id:"research",title:"Research",kind:"task",instruction:"My evidence. ".repeat(100),depends_on:[]}, {id:"end",title:"Finish",kind:"wait",wait:{mode:"duration",seconds:1},depends_on:["research"]}];
}
it("keeps multiple conflict choices visible and leads through save publication and run", async () => {
  overlappingFixture(); await mount(1200,true,false);
  await page.getByRole("textbox",{name:"Workflow",exact:true}).fill("My research");
  state.saved!.title="Shared research"; state.revision++;
  await page.getByRole("button",{name:"Save",exact:true}).click();
  await page.getByRole("button",{name:"Review changes",exact:true}).click();
  await expect.element(page.getByRole("button",{name:"Review next choice",exact:true})).toBeEnabled();
  await expect.element(page.getByText("3 choices left",{exact:true})).toBeVisible();
  const cards=[...document.querySelectorAll(".automation-review-choice")];
  await page.getByText("Show full content",{exact:true}).first().click();
  expect(document.querySelector(".automation-review-options details")?.hasAttribute("open")).toBe(true);
  await expect.element(page.getByText("3 choices left",{exact:true})).toBeVisible();
  await page.getByText("Show full content",{exact:true}).first().click();
  await page.getByRole("button",{name:"My value",exact:true}).first().click();
  await expect.element(page.getByText("2 choices left",{exact:true})).toBeVisible();
  expect([...document.querySelectorAll(".automation-review-choice")]).toEqual(cards);
  await page.getByRole("button",{name:"Review next choice",exact:true}).click();
  expect(document.activeElement).toBe(cards[1]);
  await page.getByRole("button",{name:"Use saved for all choices",exact:true}).click();
  await page.getByRole("button",{name:"My value",exact:true}).first().click();
  expect(document.querySelectorAll('.automation-review-choice[data-resolved="true"]')).toHaveLength(3);
  await page.getByRole("button",{name:"Save & continue to publish",exact:true}).click();
  await expect.element(page.getByRole("dialog",{name:"Publish version",exact:true})).toBeVisible();
  expect(state.saved!.title).toBe("My research");expect(state.saved!.max_concurrent).toBe(4);
  expect(state.runRequest).toBeUndefined();
  await page.getByRole("dialog",{name:"Publish version",exact:true}).getByRole("button",{name:"Publish version",exact:true}).click();
  await expect.element(page.getByText("Ready to run",{exact:true})).toBeVisible();
  expect(state.runRequest).toBeUndefined();
  await page.getByRole("dialog").getByRole("button",{name:"Start this version",exact:true}).click();
  await expect.poll(()=>state.runRequest?.version).toBe(4);
});

it.each([[1440,"light","en-US"],[1440,"dark","en-US"],[390,"light","en-US"],[390,"dark","en-US"],[1440,"light","zh-CN"],[390,"light","zh-CN"]] as const)("reviews real choices accessibly at %s in %s %s", async (width,theme,locale) => {
  overlappingFixture();document.documentElement.classList.toggle("dark",theme==="dark");
  localStorage.setItem("redeven_ui_language_preference",locale);await page.viewport(width,900);
  host=document.createElement("div");host.style.cssText=`height:800px;width:${width}px`;document.body.append(host);
  dispose=render(()=><I18nProvider><AutomationWorkspace canWrite storageKey="acceptance"/></I18nProvider>,host);
  await page.getByRole("button",{name:/^Morning research/}).click();
  await page.getByRole("textbox",{name:automationText(locale,"workflow"),exact:true}).fill("My research");state.revision++;
  await page.getByRole("button",{name:locale==="zh-CN"?"保存":"Save",exact:true}).click();
  await page.getByRole("button",{name:automationVersionMessages[locale].review,exact:true}).click();
  await settleFloatingWindows();
  const window=document.querySelector<HTMLElement>(".automation-control-dialog")!;
  expect(window.scrollWidth).toBeLessThanOrEqual(window.clientWidth+1);
  expect((await axe.run(window,{runOnly:{type:"tag",values:["wcag2a","wcag2aa"]}})).violations.map(v=>v.id)).toEqual([]);
  await page.screenshot({path:`__screenshots__/lifecycle-choices-${locale}-${theme}-${width}.png`});
  const scroll=document.querySelector<HTMLElement>(".automation-conflict-review")!;
  if (width >= 1000) {
    // Three field choices, including a long instruction, fit before any scrolling.
    const cards=scroll.querySelectorAll(".automation-review-choice");
    expect(cards[2].getBoundingClientRect().bottom).toBeLessThanOrEqual(scroll.getBoundingClientRect().bottom);
  }
  const buttons=document.querySelectorAll<HTMLButtonElement>('.automation-review-options button');
  buttons[0].focus();await userEvent.keyboard("{Enter}");
  await expect.poll(()=>buttons[0].getAttribute("aria-pressed")).toBe("true");
  const disclosure=scroll.querySelector<HTMLDetailsElement>(".automation-review-options details")!;
  disclosure.open=true;
  await commands.automationWheel(".automation-conflict-review",1800);
  await expect.poll(()=>scroll.scrollTop).toBeGreaterThan(0);
  const footer=document.querySelector(".automation-review-footer")!.getBoundingClientRect();
  expect(footer.bottom).toBeLessThanOrEqual(window.getBoundingClientRect().bottom);
  await page.screenshot({path:`__screenshots__/lifecycle-choices-scrolled-${locale}-${theme}-${width}.png`});
});
it("refreshes server changes during choice review and preserves the local draft", async () => {
  overlappingFixture();await mount(1200,true,false);
  await page.getByRole("textbox",{name:"Workflow",exact:true}).fill("My research");state.revision++;
  await page.getByRole("button",{name:"Save",exact:true}).click();await page.getByRole("button",{name:"Review changes",exact:true}).click();
  state.revision++;
  await page.getByRole("button",{name:"My value",exact:true}).first().click();
  await expect.element(page.getByRole("button",{name:"Review latest edits",exact:true})).toBeEnabled();
  await page.getByRole("button",{name:"Review latest edits",exact:true}).click();
  await expect.element(page.getByText("3 choices left",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Use mine for all choices",exact:true}).click();
  await page.getByRole("button",{name:"Save reviewed changes",exact:true}).click();
  await expect.poll(()=>state.saved?.title).toBe("My research");expect(state.revision).toBe(4);
});
it("saves before restoring without leaving history and offers publication after restoring",async()=>{
  versionFixture();await mount(1200,true,false);
  await page.getByRole("textbox",{name:"Workflow",exact:true}).fill("Preserved before restore");
  await page.getByRole("button",{name:"Version history",exact:true}).click();await page.getByRole("button",{name:/^v1 /}).click();
  await page.getByRole("button",{name:"Save changes first",exact:true}).click();
  await expect.poll(()=>state.saved?.title).toBe("Preserved before restore");
  await page.getByRole("button",{name:"Restore as draft",exact:true}).click();
  await expect.element(page.getByRole("button",{name:"Continue to publish",exact:true})).toBeEnabled();
  await page.getByRole("button",{name:"Continue to publish",exact:true}).click();
  await expect.element(page.getByRole("dialog",{name:"Publish version",exact:true})).toBeVisible();
  expect(state.runRequest).toBeUndefined();
});
it("explains a missing required run choice instead of disabling the submit action",async()=>{
  const initial={...starterDefinition("news",key=>automationText("en-US",key),"provider/model","/work"),input_schema:{type:"object",properties:{region:{type:"string",title:"Region",enum:["west","east"]}},required:["region"]}};
  let submitted=false;host=document.createElement("div");document.body.append(host);
  dispose=render(()=><AutomationRunInput open busy={false} definition={initial} t={key=>automationText("en-US",key)} requiredMessage="Complete the required fields to run." onClose={()=>{}} onRun={()=>{submitted=true;}}/>,host);
  await expect.element(page.getByRole("button",{name:"Run now",exact:true})).toBeEnabled();
  await page.getByRole("button",{name:"Run now",exact:true}).click();
  await expect.element(page.getByRole("alert")).toHaveTextContent("Complete the required fields to run. Region");expect(submitted).toBe(false);
});
it("takes an unpublished trigger directly to publication without enabling it",async()=>{
  const warnings = vi.spyOn(console, "warn");
  versionFixture();state.publishedVersion=state.publishedRevision=0;state.versions=[];
  await mount(1200,true,false);
  await page.getByRole("button",{name:"Scheduled",exact:true}).click();
  const inspector=page.getByRole("dialog").filter({has:page.getByRole("button",{name:"Publish version",exact:true})});
  await inspector.getByRole("button",{name:"Publish version",exact:true}).click();
  await page.getByRole("dialog",{name:"Publish version",exact:true}).getByRole("button",{name:"Publish version",exact:true}).click();
  await expect.poll(()=>state.publishedVersion).toBe(1);
  expect(state.schedule).toBeUndefined();expect(state.runRequest).toBeUndefined();
  expect(warnings.mock.calls.filter(([message]) => String(message).includes("computations created outside"))).toEqual([]);
});
it("takes empty workflow run history to publication before a first run",async()=>{
  versionFixture();state.publishedVersion=state.publishedRevision=0;state.versions=[];
  await mount(1200,true,false);await page.getByRole("button",{name:"Runs",exact:true}).click();
  await page.getByRole("button",{name:"Publish version",exact:true}).click();
  await expect.element(page.getByRole("dialog",{name:"Publish version",exact:true})).toBeVisible();
  expect(state.runRequest).toBeUndefined();
});


it.each(["Workflow settings", "Schedule", "Publish version"])("dismisses the temporary %s dialog outside and with Escape without committing", async label => {
  await mount(1200, true, false);
  const trigger = page.getByRole("button", { name: label, exact: true });
  const opener = trigger.element();
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: label, exact: true });
  await expect.element(dialog).toHaveAttribute("aria-modal", "true");
  expect(dialog.element().querySelector("[data-floe-floating-window-titlebar]")).toBeNull();
  await userEvent.click(document.querySelector<HTMLElement>("[data-floe-dialog-backdrop]")!, { position: { x: 8, y: 100 } });
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.poll(() => document.activeElement).toBe(opener);
  await trigger.click();
  await expect.element(dialog).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.poll(() => document.activeElement).toBe(opener);
  expect(state.saved).toBeUndefined();
  expect(state.schedule).toBeUndefined();
  expect(state.publishBody).toBeUndefined();
  expect(state.runRequest).toBeUndefined();
});


async function dismissAutomationBackdrop() {
  await userEvent.click([...document.querySelectorAll<HTMLElement>("[data-floe-dialog-backdrop]")].at(-1)!, { position: { x: 8, y: 100 } });
  await settleFloatingWindows();
}
it("retains settings after backdrop dismissal and consumes nested menu Escape first", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Workflow settings", exact: true });
  await page.getByRole("textbox", { name: "Goal", exact: true }).fill("Keep these draft requirements");
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).toBeVisible();
  await expect.poll(() => document.activeElement?.getAttribute("aria-label")).toBe("Model");
  await dismissAutomationBackdrop();
  expect(state.saved).toBeUndefined();
  await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Goal", exact: true })).toHaveValue("Keep these draft requirements");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => state.saved?.goal).toBe("Keep these draft requirements");
  await expect.element(dialog).not.toBeInTheDocument();
  expect(state.publishBody).toBeUndefined();
});
it("retains publication choices across backdrop dismissal without publishing", async () => {
  await mount(1200, true, false);
  const trigger = page.getByRole("button", { name: "Publish version", exact: true });
  await trigger.click();
  const expires = document.querySelector<HTMLInputElement>('.automation-control-dialog input[type="date"]')!;
  await userEvent.fill(expires, "2030-12-31");
  await page.getByText("Authorization details", { exact: true }).click();
  await userEvent.click(page.getByRole("checkbox", { name: "Read webpages", exact: true }).element().closest("label")!);
  await dismissAutomationBackdrop();
  expect(state.publishBody).toBeUndefined(); expect(state.runRequest).toBeUndefined();
  await trigger.click();
  expect(document.querySelector<HTMLInputElement>('.automation-control-dialog input[type="date"]')!.value).toBe("2030-12-31");
  await page.getByText("Authorization details", { exact: true }).click();
  await expect.element(page.getByRole("checkbox", { name: "Read webpages", exact: true })).not.toBeChecked();
  await page.getByRole("dialog", { name: "Publish version", exact: true }).getByRole("button", { name: "Publish version", exact: true }).click();
  await expect.poll(() => state.publishedVersion).toBe(1);
  expect(state.publishBody?.tools).toEqual(["web_search_pages"]);
  expect(new Date(state.publishBody!.expires_at).getFullYear()).toBe(2030);
  expect(state.runRequest).toBeUndefined();
});
it("retains an existing schedule draft across backdrop dismissal", async () => {
  state.schedule = { id: "flow", revision: 1, enabled: true, version: 1, cadence: { kind: "interval", interval_ms: 3600000 }, overlap: "skip", missed: "latest", queue_limit: 1 };
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await page.getByRole("spinbutton", { name: "Fixed interval", exact: true }).fill("7");
  await dismissAutomationBackdrop();
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await expect.element(page.getByRole("spinbutton", { name: "Fixed interval", exact: true })).toHaveValue(7);
  expect(state.schedule.cadence.interval_ms).toBe(3600000);
});
it("retains conflict choices across dismissal and invalidates them for a newer saved revision", async () => {
  overlappingFixture(); await mount(1200, true, false);
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("My research"); state.revision++;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Review changes", exact: true }).click();
  await page.getByRole("button", { name: "My value", exact: true }).first().click();
  await dismissAutomationBackdrop();
  await page.getByRole("button", { name: "Review changes", exact: true }).click();
  await expect.element(page.getByText("2 choices left", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "My value", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await dismissAutomationBackdrop(); state.revision++;
  await page.getByRole("button", { name: "Review changes", exact: true }).click();
  await expect.element(page.getByText("3 choices left", { exact: true })).toBeVisible();
  expect(state.publishBody).toBeUndefined(); expect(state.runRequest).toBeUndefined();
});
it("dismisses only the nested delete confirmation and returns to publication", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByText("Manage workflow", { exact: true }).click();
  const parent = page.getByRole("dialog", { name: "Publish version", exact: true });
  const trigger = parent.getByRole("button", { name: "Delete workflow", exact: true });
  for (const method of ["backdrop", "escape"]) {
    await trigger.click();
    await expect.element(page.getByRole("dialog", { name: "Delete workflow", exact: true })).toBeVisible();
    if (method === "backdrop") await dismissAutomationBackdrop();
    else await userEvent.keyboard("{Escape}");
    await expect.element(parent).toBeVisible();
    await expect.poll(() => document.activeElement).toBe(trigger.element());
    expect(state.archived).toBe(false);
  }
});
it("returns from publication settings to Redi without a blocking overlay", async () => {
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await page.getByRole("dialog", { name: "Publish version", exact: true }).getByRole("button", { name: "Workflow settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Workflow settings", exact: true });
  await expect.element(settings).toHaveAttribute("aria-modal", "true");
  await settings.getByRole("button", { name: "Design with Redi", exact: true }).click();
  await page.getByRole("textbox", { name: "Message Redi", exact: true }).fill("Refine my workflow");
  await expect.poll(() => document.querySelector("[data-floe-dialog-overlay-root]")).toBeNull();
  expect(state.publishBody).toBeUndefined();
});


it.each([[960, 480, "light"], [390, 560, "dark"]] as const)("keeps transient dialog actions reachable in a short viewport at %s by %s in %s", async (width, height, theme) => {
  document.documentElement.classList.toggle("dark", theme === "dark");
  await mount(width, true, false); await page.viewport(width, height);
  await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByRole("textbox", { name: "Goal", exact: true }).fill("Retain this short-window draft");
  await settleFloatingWindows();
  const dialog = document.querySelector<HTMLElement>(".automation-settings-dialog")!;
  const body = dialog.querySelector<HTMLElement>(".automation-editor")!;
  const footer = dialog.querySelector<HTMLElement>("[data-floe-dialog-footer]")!;
  expect(dialog.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(height);
  expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
  expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(height);
  await commands.automationWheel(".automation-settings-dialog .automation-editor", 900);
  await expect.poll(() => body.scrollTop).toBeGreaterThan(0);
  const partial = page.getByRole("checkbox", { name: "Allow partial results", exact: true });
  await expect.element(page.getByText("Allow partial results", { exact: true })).toBeInViewport();
  await userEvent.click(partial.element().closest("label")!);
  await expect.element(partial).toBeChecked();
  await page.screenshot({ path: `__screenshots__/transient-settings-short-${theme}-${width}.png` });
  await page.getByRole("dialog", { name: "Workflow settings", exact: true }).getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => state.saved?.goal).toBe("Retain this short-window draft");
});
it("keeps a reference dialog above settings and dismisses only that child", async () => {
  const starter = starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work");
  state.saved = { ...starter, nodes: starter.nodes.slice(0, 2), title: "Morning research" };
  await mount(1200, true, false);
  await page.getByRole("button", { name: "Workflow settings", exact: true }).click();
  const parent = page.getByRole("dialog", { name: "Workflow settings", exact: true });
  const trigger = page.getByRole("button", { name: automationText("en-US", "flow.addReference"), exact: true });
  await trigger.click();
  const child = page.getByRole("dialog", { name: automationText("en-US", "flow.references"), exact: true });
  await expect.element(child).toHaveAttribute("aria-modal", "true");
  await child.getByRole("textbox", { name: automationText("en-US", "flow.label"), exact: true }).fill("Unsaved reference");
  await dismissAutomationBackdrop();
  await expect.element(child).not.toBeInTheDocument();
  await expect.element(parent).toBeVisible();
  await expect.poll(() => document.activeElement).toBe(trigger.element());
  expect(state.saved.references ?? []).toEqual([]);
});

it("offers recovery where a failed task is inspected", async () => {
 const fixture = await mountRunCanvas();
 fixture.setRun(current => ({...current, actions: {terminal:true, stop:false,contribute:false,retry:true,steps:["report"]}, status: "failed", attempts: [...current.attempts.filter(a => a.node_id !== "report"), {id: "failed-report", node_id: "report", number: 1, state: "failed", error: "cancelled", context_revision: 3}]}));
 await page.getByRole("button", {name: "Prepare the report", exact: true}).click();
 await expect.element(page.getByRole("button", {name: "Continue run", exact: true})).toBeVisible();
});

function failedRunFixture(): Run {
  const run = runCanvasFixture();
  return { ...run, actions:{terminal:true,stop:false,contribute:false,retry:true,steps:["report"]}, id: "large", status: "failed", attempts: [...run.attempts.map(a => ({...a, state: "completed"})), {id: "failed-report", node_id: "report", number: 1, state: "failed", error: "cancelled", context_revision: 3}] };
}
it.each([["light",1440],["dark",1440],["light",390],["dark",390]] as const)("presents compact block work and recovery in %s at %s pixels",async(theme,width)=>{
  const fixture = await mountRunCanvas(width);
  document.documentElement.classList.toggle("dark",theme==="dark");
  fixture.setRun(run=>({...run,attempts:run.attempts.map(a=>a.id==="a-fleet"?{...a,result:{completed:1,iterations:1,context_revision:3,gap_count:0}}:a)}));
  if (width < 600) await page.getByRole("button", {name:"Fit canvas",exact:true}).click();
  await page.getByRole("button",{name:"Inspect clusters",exact:true}).click();
  await settleFloatingWindows();
  const panel=()=>document.querySelector<HTMLElement>(".automation-run-inspector")!;
  expect(panel().querySelectorAll(".automation-run-child")).toHaveLength(2);
  expect(panel().querySelector<HTMLDetailsElement>(".automation-attempt")?.open).toBe(false);
  expect(panel().querySelector(".automation-block-report")!.getBoundingClientRect().height).toBeLessThan(240);
  await page.screenshot({path:`__screenshots__/recovery-block-${theme}-${width}.png`});
  await page.getByRole("button",{name:/Inspect services East cluster/}).click();
  await expect.element(page.getByRole("button",{name:/Back to block/})).toBeVisible();
  await page.getByRole("button",{name:/Back to block/}).click();
  expect(panel().querySelectorAll(".automation-run-child")).toHaveLength(2);
  expect((await axe.run(panel(),{runOnly:{type:"tag",values:["wcag2a","wcag2aa"]}})).violations.map(v=>v.id)).toEqual([]);
  dispose?.();host.remove();
  state.run=failedRunFixture();
  await mount(width,true,false);
  await page.getByRole("button",{name:"Runs",exact:true}).click();
  await page.getByRole("button",{name:/large/}).click();
  await page.getByRole("button",{name:"Continue run",exact:true}).click();
  await page.getByRole("textbox",{name:"Guidance for Redi · optional"}).fill("Reuse the existing sources and finish verification.");
  const dialog=page.getByRole("dialog",{name:"Continue run",exact:true});
  await expect.element(dialog).toBeVisible();
  await settleFloatingWindows();
  await page.screenshot({path:`__screenshots__/recovery-dialog-${theme}-${width}.png`});
  expect((await axe.run(document.body,{runOnly:{type:"tag",values:["wcag2a","wcag2aa"]}})).violations.map(v=>v.id)).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
});
it("retains exact recovery guidance after an uncertain reply and reconciles safely",async()=>{
 await page.viewport(900,800);
 host=document.createElement("div");document.body.append(host);
 const [run,setRun]=createSignal(failedRunFixture()),[open,setOpen]=createSignal(true);
 const retry=vi.fn(async (_request: import("./api").RetryRequest)=>{ if(retry.mock.calls.length===1)throw new Error("lost response");setRun(r=>({...r,status:"running"})); });
 dispose=render(()=><I18nProvider><AutomationRunRecovery open={open()} run={run()} t={key=>automationText("en-US",key)} ready canWrite onClose={()=>setOpen(false)} onRetry={retry} onRefresh={async()=>{}}/></I18nProvider>,host);
 await page.getByRole("textbox").fill("Keep prior verified sources.");
 await page.getByRole("button",{name:"Retry & continue",exact:true}).click();
 await expect.element(page.getByRole("alert")).toHaveTextContent("Could not confirm the request");
 await expect.element(page.getByRole("textbox")).toBeDisabled();
 await page.getByRole("button",{name:"Retry & continue",exact:true}).click();
 await expect.poll(()=>open()).toBe(false);
 expect(retry.mock.calls[0][0]).toEqual(retry.mock.calls[1][0]);
 expect(retry.mock.calls[0][0].instruction).toBe("Keep prior verified sources.");
});
it.each(["unknown","active","canceled","limit"] as const)("explains the %s recovery boundary and provides the next action",async(reason)=>{
 host=document.createElement("div");document.body.append(host);
 const run=failedRunFixture();
 run.actions={terminal:reason!=="active",stop:false,contribute:false,retry:false,reason};
 if(reason==="unknown")run.attempts.at(-1)!.state="unknown";
 if(reason==="active")run.status="running";
 if(reason==="canceled")run.cancel_requested=true;
 if(reason==="limit")run.attempts.at(-1)!.number=10;
 const refresh=vi.fn(async()=>{}),workflow=vi.fn();
 dispose=render(()=><I18nProvider><AutomationRunRecovery open run={run} t={key=>automationText("en-US",key)} ready canWrite onClose={()=>{}} onRetry={async()=>{throw new Error("must not retry")}} onRefresh={refresh} onWorkflow={workflow}/></I18nProvider>,host);
 await expect.element(page.getByText(automationText("en-US",`recovery.${reason}`),{exact:true})).toBeVisible();
 await expect.element(page.getByRole("button",{name:"Retry & continue",exact:true})).not.toBeInTheDocument();
 await page.getByRole("button",{name:"Refresh",exact:true}).click();expect(refresh).toHaveBeenCalledOnce();
 await page.getByRole("button",{name:"Open workflow",exact:true}).click();expect(workflow).toHaveBeenCalledOnce();
});
it.each(["light","dark"] as const)("expands four independent tasks into a coherent %s block",async theme=>{
 const fixture=await mountRunCanvas(1440);
 document.documentElement.classList.toggle("dark",theme==="dark");
 fixture.setRun(run=>{const tasks=["Open-source projects","Research papers","Product announcements","Independent analysis"].map((title,i)=>({id:`source-${i}`,title,kind:"task" as const,groups:["fleet"],iteration:1}));return {...run,execution:[...run.definition.nodes,...tasks],attempts:[{id:"a-fleet",node_id:"fleet",number:1,state:"completed",context_revision:1,result:{completed:4,iterations:1,context_revision:5,gap_count:0}},...tasks.map(node=>({id:`a-${node.id}`,node_id:node.id,number:1,state:"completed",context_revision:1,result:{summary:"Verified sources and saved findings."}}))]};});
 await page.getByRole("button",{name:"Expand block Inspect clusters",exact:true}).click();
 await page.getByRole("button",{name:"Inspect clusters",exact:true}).click();
 await settleFloatingWindows();
 const frame=host.querySelector<HTMLElement>(".automation-block-frame.is-expanded")!;
 expect(frame.classList.contains("is-selected")).toBe(true);
 await expect.element(page.getByRole("button",{name:"Collapse block Inspect clusters",exact:true})).toHaveTextContent("4");
 expect(host.querySelector(".automation-block-controls .automation-choice")).toBeNull();
 expect(getComputedStyle(host.querySelector(".automation-node-wrap.is-expanded > .automation-node")!).outlineStyle).toBe("none");
 expect(frame.offsetHeight).toBeLessThan(520);
 await page.getByRole("button",{name:"Fit canvas",exact:true}).click();
 await settleFloatingWindows();
 await expect.poll(() => frame.getBoundingClientRect().top - host.getBoundingClientRect().top).toBeGreaterThan(20);
 await page.screenshot({path:`__screenshots__/recovery-expanded-${theme}.png`});
});
it.each([403,409] as const)("keeps guidance and offers an actionable recovery after HTTP %s",async status=>{
 host=document.createElement("div");document.body.append(host);
 const workflow=vi.fn(),refresh=vi.fn(async()=>{});
 dispose=render(()=><I18nProvider><AutomationRunRecovery open run={failedRunFixture()} t={key=>automationText("en-US",key)} ready canWrite onClose={()=>{}} onRetry={async()=>{throw new LocalApiError({message:"Rejected",status});}} onRefresh={refresh} onWorkflow={workflow}/></I18nProvider>,host);
 await page.getByRole("textbox").fill("Retain the checked sources.");
 await page.getByRole("button",{name:"Retry & continue",exact:true}).click();
 await expect.element(page.getByRole("alert")).toHaveTextContent(automationText("en-US",status===403?"recovery.denied":"recovery.stale"));
 expect((document.querySelector("textarea")as HTMLTextAreaElement).value).toBe("Retain the checked sources.");
 await page.getByRole("button",{name:status===403?"Open workflow":"Refresh",exact:true}).click();
 expect(status===403?workflow:refresh).toHaveBeenCalledOnce();
});
it("follows the recovered attempt while retaining selectable failure history",async()=>{
 const fixture=await mountRunCanvas();
 fixture.setRun(r=>({...r,status:"failed",attempts:[...r.attempts,{id:"old-report",node_id:"report",number:1,state:"failed",error:"cancelled",context_revision:3}]}));
 await page.getByRole("button",{name:"Prepare the report",exact:true}).click();
 fixture.setRun(r=>({...r,status:"running",retries:[{id:"resume",revision:r.revision,instruction:"Use retained sources."}],attempts:[...r.attempts.map(a=>a.id==="old-report"?{...a,invalidated:true}:a),{id:"new-report",node_id:"report",number:2,state:"pending",context_revision:4}]}));
 expect(document.querySelector(".automation-run-work-header")?.textContent).toContain("Attempt 2");
 await page.getByRole("button",{name:"Attempt",exact:true}).click();
 await page.getByRole("menuitem",{name:/Attempt 1 · Failed/}).click();
 expect(document.querySelector(".automation-run-work-header")?.textContent).toContain("Attempt 1");
 await expect.element(page.getByRole("button",{name:"Continue run",exact:true})).not.toBeInTheDocument();
});
it.each(["read-only", "disconnected"] as const)("does not admit recovery for a %s client",async mode=>{
 host=document.createElement("div");document.body.append(host);
 const retry=vi.fn(async()=>{});
 dispose=render(()=><I18nProvider><AutomationRunRecovery open run={failedRunFixture()} t={key=>automationText("en-US",key)} ready={mode!=="disconnected"} canWrite={mode!=="read-only"} onClose={()=>{}} onRetry={retry} onRefresh={async()=>{}}/></I18nProvider>,host);
 await expect.element(page.getByRole("button",{name:"Retry & continue",exact:true})).toBeDisabled();
 expect(retry).not.toHaveBeenCalled();
});

it('opens a previously rejected draft without saving its retired directory before Redi', async () => {
  const definition = { ...starterDefinition('news', key => automationText('en-US', key), 'provider/model', ''), title: 'Morning research' };
  definition.nodes = definition.nodes.slice(0, 2);
  state.saved = definition;
  localStorage.setItem('acceptance:automation-draft:flow', JSON.stringify({revision: 1, base: definition, definition: {...definition, working_directory:'/retired'}}));
  await mount(1200, true, false);
  await expect.element(page.getByRole('button', {name:'Save', exact:true})).not.toBeInTheDocument();
  await page.getByRole('button', {name:'Design with Redi', exact:true}).click();
  expect(await state.flowerSurface!.prepareTurnRoute('retry')).toMatch(/\/workflows\/flow\/designer-turns$/);
  expect(state.creates).toHaveLength(0); expect(state.editRequests).toHaveLength(0);
});

it("retains local draft edits while retiring their physical storage setting", async () => {
  const definition = { ...starterDefinition("news", key => automationText("en-US", key), "provider/model", "/work"), title: "Morning research" };
  definition.nodes = [{ id: "research", title: "Research", kind: "task", instruction: "Gather evidence" }, { id: "finish", title: "Finish", kind: "task", depends_on: ["research"] }];
  state.saved = definition;
  state.saved.working_directory = '';
  localStorage.setItem("acceptance:automation-draft:flow", JSON.stringify({ revision: 1, base: { ...definition, output_directory: "/old-runs" }, definition: { ...definition, title: "My retained draft", working_directory: '/retired', output_directory: "/old-runs" } }));
  await mount(1200, true, false);
  const cached = JSON.parse(localStorage.getItem("acceptance:automation-draft:flow")!);
  expect(cached.definition.title).toBe("My retained draft");
  expect(cached.definition).not.toHaveProperty("output_directory");
  expect(cached.base).not.toHaveProperty("output_directory");
  await page.getByRole('button', {name:'Save', exact:true}).click();
  expect(state.editRequests.at(-1)?.operations.map(op => op.path)).toEqual(['/title']);
});


it('automation invariant replaces a rejected input and request id', async () => {
  const starter=starterDefinition('news',key=>automationText('en-US',key),'provider/model','/work');
  state.saved={...starter,title:'Morning research',nodes:starter.nodes.slice(0,2),input_schema:{type:'object',properties:{qty:{type:'integer',minimum:1,title:'Quantity'}}}};
  state.publishedVersion=state.publishedRevision=1;
  await mount(1200,true,false);
  const button={name:'Run now',exact:true};
  await page.getByRole('button',button).click();
  const field=page.getByRole('spinbutton',{name:'Quantity',exact:true});
  const submit=page.getByRole('dialog',button).getByRole('button',button);
  await field.fill('0');
  await submit.click();
  await expect.poll(()=>state.runRequest?.input).toEqual({qty:0});
  const before=state.runRequest;
  await field.fill('5');
  await submit.click();
  await expect.poll(()=>state.calls.filter(p=>p.endsWith('/run')).length).toBe(2);
  expect(state.runRequest?.input).toEqual({qty:5});
  expect(state.runRequest?.request_id).not.toBe(before?.request_id);
});

it('automation invariant retains invalid JSON on dismissal',async() => {
  const starter=starterDefinition('news',key=>automationText('en-US',key),'provider/model','/work');
  state.saved={...starter,title:'Morning research',nodes:starter.nodes.slice(0,2)};
  state.saved.nodes[0].trigger!.input=['initial'];
  state.publishedVersion=state.publishedRevision=1;
  await mount(1200,true,false);
  const button={name:'Run now',exact:true};
  await page.getByRole('button',button).click();
  const field=page.getByRole('textbox',{name:'Run input',exact:true});
  await field.fill('[unfinished');
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('dialog',button)).not.toBeInTheDocument();
  await page.getByRole('button',button).click();
  await expect.element(field).toBeVisible();
  expect((field.element() as HTMLTextAreaElement).value).toBe('[unfinished');
});

it('automation invariant skipped run has no stop or context submission',async() => {
  state.run={...runCanvasFixture(),id:'large',status:'skipped',actions:{terminal:true,stop:false,contribute:false,retry:false},attempts:[],contributions:[]};
  await mount(1200,true,false);
  await page.getByRole('button',{name:/^Runs/}).click();
  await page.getByRole('button',{name:/large/}).click();
  await expect.element(page.getByRole('button',{name:'Stop run',exact:true})).not.toBeInTheDocument();
  await page.getByRole('button',{name:'Shared context',exact:true}).click();
  await expect.poll(()=>host.querySelector('.automation-context-compose textarea')).toBeNull();
});

it('automation invariant export failure shows reason without empty retry',async() => {
  const r=runCanvasFixture();
  state.run={...r,id:'large',status:'failed',actions:{terminal:true,stop:false,contribute:false,retry:false,reason:'exportStopped'},export_directory:'/selected/exports',export_state:'incomplete',attempts:r.attempts.map(a=>({...a,state:'completed',error:undefined,invalidated:false}))} as Run;
  await mount(1200,true,false);
  await page.getByRole('button',{name:/^Runs/}).click();
  await page.getByRole('button',{name:/large/}).click();
  await expect.element(page.getByRole('button',{name:'Continue run',exact:true})).not.toBeInTheDocument();
  expect(document.body.textContent).toContain('Export stopped.');
  expect(document.body.textContent).toContain('/selected/exports');
  expect(document.querySelector('.automation-recovery button[type=submit]')).toBeNull();
});

it('automation invariant event wait identifies the external event',async() => {
  const fixture=await mountRunCanvas();
  const node={id:'wait',kind:'wait',title:'Review paused',depends_on:[],wait:{mode:'event',event:'review_event_618'}};
  fixture.setRun(v=>({...v,definition:{...v.definition,format:2,nodes:[node]},execution:[node],attempts:[{id:'one',node_id:'wait',number:1,state:'waiting',context_revision:2,result:{}}]} as Run));
  await page.getByRole('button',{name:'Review paused',exact:true}).click();
  await expect.poll(()=>document.querySelector('.automation-run-detail')).not.toBeNull();
  expect(document.querySelector('.automation-run-inspector')!.textContent).toContain('review_event_618');
});

it('automation invariant looks up the original run after losing its response and preserves later edits', async () => {
  const starter = starterDefinition('news', key => automationText('en-US',key), 'provider/model', '/work');
  state.saved = {...starter, title:'Morning research', nodes: starter.nodes.slice(0,2)};
  state.saved.nodes[0].trigger!.input = [1];
  state.publishedVersion = state.publishedRevision = 1;
  state.lostResponse = true;
  state.run = {...runCanvasFixture(), id:'large'};
  await mount(1200,true,false);
  const button = { name:'Run now', exact:true };
  await page.getByRole('button',button).click();
  const field = page.getByRole('textbox',{name:'Run input',exact:true});
  await field.fill('[9007199254740993, 0.00000000000000000012, null]');
  const dialog = page.getByRole('dialog',button);
  await dialog.getByRole('button',button).click();
  await expect.poll(() => state.submittedBody).toContain('[9007199254740993,0.00000000000000000012,null]');
  await field.fill('[42]');
  await dialog.getByRole('button',{name:'Check the previous request',exact:true}).click();
  await expect.poll(() => state.calls.filter(p=>p.endsWith('/requests/'+state.runRequest?.request_id))).toHaveLength(1);
  expect(state.calls.filter(p=>p.endsWith('/run'))).toHaveLength(1);
  expect(localStorage.getItem('acceptance:automation-input:flow:1:'+state.saved.nodes[0].id)).toContain('[42]');
});

it.each([false,true])('automation invariant reviews a removed trigger and submits keep=%s', async keep => {
  state.publishedVersion=1;
  state.plans = {retired: {version:1, revision:4, enabled:true, mode:'schedule', queued:0, unresolved:0,capacity:1,cadence:{kind:'interval',interval_ms:2000}}};
  await mount(1200,true,false);
  const button = {name:'Publish version', exact:true};
  await page.getByRole('button',button).click();
  const check = page.getByRole('checkbox',{name:'Keep this version active'});
  await expect.element(check).not.toBeChecked();
  await expect.element(page.getByText('retired · v1',{exact:true})).toBeVisible();
  if (keep) await check.click();
  await page.getByRole('dialog',button).getByRole('button',button).click();
  await expect.poll(()=>state.publishBody).toMatchObject({plans:{retired:{revision:4,keep}}});
});

it('automation invariant fences a stale scoped requirement preview and retains its draft', async () => {
  state.run = {...runCanvasFixture(), id: 'large'};
  state.impactRevision = 5;
  await mount(1200,true,false);
  await page.getByRole('button',{name:/^Runs/}).click();
  await page.getByRole('button',{name:/large/}).click();
  await page.getByRole('button',{name:'Shared context',exact:true}).click();
  const submit = page.getByRole('button',{name:'Add context',exact:true});
  const requirement=page.getByRole('textbox',{name:'New requirement'});
  await requirement.fill('Include totals');
  await page.getByRole('button',{name:'Usage',exact:true}).click();
  await page.getByRole('button',{name:'Shared context',exact:true}).click();
  await expect.element(requirement).toHaveValue('Include totals');
  await page.getByRole('button',{name:'Affected steps',exact:true}).click();
  await page.getByRole('menuitem',{name:'Prepare the report'}).click();
  await expect.element(submit).toBeDisabled();
  state.impactRevision = 4;
  await expect.poll(() => document.querySelector('.automation-context-compose button[type=button]:not(.automation-choice)')?.textContent).toContain('Refresh');
  (document.querySelector('.automation-context-compose button[type=button]:not(.automation-choice)') as HTMLButtonElement).click();
  await expect.element(submit).toBeEnabled();
  await submit.click();
  await expect.poll(() => state.contribution).toMatchObject({text:'Include totals', target:'report', basis:3, revision:4});
});

it('shows the localized token unit in the automation usage heading', async () => {
  await page.viewport(1200, 900);
  const locale = 'ja-JP';
  localStorage.setItem('redeven_ui_language_preference', locale);
  const run = { ...runCanvasFixture(), id: 'large' };
  state.run = run;
  state.usage = () => ({
    run_id: run.id, at: run.scheduled_at, recorded: false, total: 0, steps: [], max: '0', retries: 0,
    input: '0', read: '0', ordinary: '0', write: '0', output: '0', execution: '0', covered: '0', hits: '0',
  });
  host = document.createElement('div');
  host.style.cssText = 'height:800px;width:1200px';
  document.body.append(host);
  dispose = render(() => <I18nProvider><AutomationWorkspace ready canWrite storageKey="acceptance" renderFlower={renderTestFlower} /></I18nProvider>, host);
  await page.getByRole('button', { name: /^Morning research/ }).click();
  await page.getByRole('button', { name: automationText(locale, 'runs'), exact: true }).click();
  await page.getByRole('button', { name: /large/ }).click();
  await page.getByRole('button', { name: automationText(locale, 'usage.title'), exact: true }).click();
  await expect.element(page.getByRole('heading', { name: '使用量 トークン' })).toBeVisible();
});

it('shows automation usage on demand, sorts and locates a nested attempt, and clears revoked totals', async () => {
  state.run = { ...runCanvasFixture(), id:'large' };
  const step = (id:string, input:string, read:string) => {
    const counts = { input, read, ordinary:String(BigInt(input)-BigInt(read)), covered:input, hits:read, write:'0', output:'7', execution:'0', recorded:true };
    return {...counts,id,node_id:id,attempts:[{...counts,id:'a-'+id,number:1,state:'completed',model:'flash'}]};
  };
  let status = 200;
  state.usage = path => {
    if (status!==200) throw new LocalApiError({message:'unavailable',status});
    const miss=path.includes('sort=miss');
    const steps=[step('east','900','810'),step('west-1','100','0')];
    return {...step('all','1000','810'),run_id:'large',retries:0,total:2,steps:miss?steps.reverse():steps,max:miss?'100':'900',at:state.run!.scheduled_at};
  };
  await mount(1200,true,false);
  await page.getByRole('button',{name:'Runs',exact:true}).click();
  await page.getByRole('button',{name:/large/}).click();
  expect(state.calls.filter(p=>p.includes('/usage?'))).toHaveLength(0);
  expect(state.calls.filter(p=>p.includes('usage=1'))).toHaveLength(1);
  const usage = page.getByRole('button',{name:'Usage',exact:true});
  await usage.click();
  const region=()=>host.querySelector<HTMLElement>('.automation-usage')!;
  await expect.poll(()=>region().innerText).toContain('81.0%');
  expect(region().querySelector('.au-detail')).toBeNull();
  const sortMiss = page.getByRole('button',{name:'Uncached',exact:true});
  const selectedSort = () => region().querySelector('.au-switch [aria-pressed=true]')?.textContent;
  status=500;
  await sortMiss.click();
  await expect.poll(()=>region().innerText).toContain('Could not update usage');
  expect(selectedSort()).toBe('Total input');
  expect(region().querySelector('.au-list')?.getAttribute('data-order')).toBe('input');
  status=200;
  await sortMiss.click();
  await expect.poll(selectedSort).toBe('Uncached');
  const first = ()=>region().querySelector<HTMLButtonElement>('.au-row')!;
  await expect.poll(()=>first().innerText).toContain('West cluster');
  first().focus(); await userEvent.keyboard('{Enter}');
  expect(first().getAttribute('aria-expanded')).toBe('true');
  await page.getByRole('button',{name:'Locate step',exact:true}).click();
  await expect.poll(()=>host.innerText).toContain('Check readiness');
  await usage.click();
  expect(first().getAttribute('aria-expanded')).toBe('true');
  status=500;
  await page.getByRole('button',{name:'Refresh',exact:true}).first().click();
  await expect.poll(()=>region().innerText).toContain('Could not update usage');
  expect(region().innerText).toContain('81.0%');
  status=403; region().querySelector<HTMLButtonElement>('.au-alert button')!.click();
  await expect.poll(()=>region().innerText).not.toContain('81.0%');
});
it('distinguishes unknown and zero cache in automation usage after selecting a different run with a late response', async () => {
  state.run = {...runCanvasFixture(),id:'large'};
  state.runHistory=[{...state.run,id:'older',scheduled_at:'2026-11-14T12:00:00Z',status:'completed'}];
  let late!: (value:unknown) => void;
  const wait = new Promise(resolve=>{ late=resolve; });
  const sample = {input:'530',ordinary:'530',covered:'0',read:'0',hits:'0',write:'0',output:'10',execution:'0',cache_partial:true,recorded:true,retries:0,at:state.run.scheduled_at,steps:[],max:'0',total:0};
  let zero = false;
  state.usage = path => path.includes('/large/') ? wait : {...sample,run_id:'older',cache_partial:!zero,covered:zero?'530':'0'};
  await mount(1200,true,false);
  await page.getByRole('button',{name:'Runs',exact:true}).click();
  await page.getByRole('button',{name:/large/}).click();
  await page.getByRole('button',{name:'Usage',exact:true}).click();
  await page.getByRole('button',{name:'Run instance',exact:true}).click();
  await page.getByRole('menuitem',{name:/older/}).click();
  const panel=()=>host.querySelector<HTMLElement>('.automation-usage')!;
  await expect.poll(()=>panel().innerText).toContain('530');
  late({...sample,input:'999',run_id:'large'});
  await new Promise(resolve=>requestAnimationFrame(resolve));
  expect(panel().innerText).not.toContain('999');
  expect(panel().querySelector('.au-legend b')?.textContent).toBe('—');
  expect(panel().innerText).not.toContain('0.0%');
  zero=true;
  await page.getByRole('button',{name:'Refresh',exact:true}).first().click();
  await expect.poll(()=>panel().innerText).toContain('0.0%');
  expect(panel().querySelector('.au-legend b')?.textContent).toBe('0');
});
const recordedUsage = import.meta.env.VITE_AUTOMATION_AUDIT;
it.skipIf(!recordedUsage)('renders recorded automation usage at every viewport',async()=>{
  const u = JSON.parse(recordedUsage) as import('./runUsage').RunUsage;
  const fixture=runCanvasFixture();
  state.run={...fixture,id:u.run_id,status:'completed',actions:undefined,execution:['inspect','summary','verify'].map((id,i)=>({id,title:['Inspect clusters','Summarize observations','Independent verification'][i],kind:'task'})),attempts:u.steps.flatMap(s=>s.attempts.map(a=>({id:a.id,number:a.number,state:a.state,node_id:s.node_id,context_revision:1})))};
  state.runHistory=[{...state.run,id:'earlier',scheduled_at:'2026-11-14T12:00:00Z'}];
  state.usage=()=>structuredClone(u);
  await mount(1440,true,false);
  await page.getByRole('button',{name:'Runs',exact:true}).click();
  await page.getByRole('button',{name:new RegExp(u.run_id)}).click();
  await page.getByRole('button',{name:'Usage',exact:true}).click();
  const region=host.querySelector<HTMLElement>('.automation-usage')!;
  const count=(n:string)=>BigInt(n).toLocaleString('en-US');
  await expect.poll(()=>region.innerText).toContain(count(u.input));
  expect(region.innerText).toContain((100*Number(u.read)/Number(u.input)).toFixed(1)+'%');
  if (u.reasoning) expect(region.innerText).toContain(count(u.reasoning));
  for(const n of [u.read,u.output,u.peak!.input,u.peak!.window])expect(region.innerText).toContain(count(n));
  for(const step of u.steps){const row=region.querySelector<HTMLButtonElement>('[data-step="'+step.id+'"] .au-row')!;expect(row.innerText).toContain(count(step.input));row.click(); const detail=row.parentElement!.querySelector('.au-detail')!;if (step.reasoning) expect(detail.textContent).toContain(count(step.reasoning));for(const n of [step.input,step.output,step.read,step.ordinary])expect(detail.textContent).toContain(count(n));row.click();}
  for(const width of [1440,768,390,320]){
    await page.viewport(width,960);host.style.width=width+'px';host.style.height='940px';
    document.documentElement.classList.toggle('dark',width===390||width===768);
    await new Promise(r=>setTimeout(r,320));
    console.log('usage',width,region.clientWidth,region.scrollWidth,region.querySelectorAll('.au-row').length,region.querySelector('.au-metrics')?.textContent);
    if (import.meta.env.VITE_USAGE_SCREENSHOTS) await page.screenshot({path:'usage-'+width+'.png'});
    for(const name of region.querySelectorAll<HTMLElement>('.au-name')) expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth+1);
    expect(region.clientWidth).toBeGreaterThan(240);expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth+1);
  }
  await page.viewport(780,960);host.style.width='780px';region.style.zoom='2';
  await new Promise(r=>setTimeout(r,240));
  expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth+1);
  region.style.removeProperty('zoom');host.style.width='320px';await page.viewport(320,960);
  await commands.emulateMediaPreferences({reducedMotion:'reduce',forcedColors:'active'});
  region.dir='rtl';const first=region.querySelector<HTMLButtonElement>('.au-row')!;first.focus();await userEvent.keyboard('{Enter}');
  expect(first.getAttribute('aria-expanded')).toBe('true');expect(getComputedStyle(region.querySelector('.au-fold')!).transitionDuration).toBe('0s');
  expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth+1);
  await commands.emulateMediaPreferences({reducedMotion:null,forcedColors:null});
});
