import { expectFlowerColumn } from "../flowerConversationLayout.test-support";
import { GlobalFlowerContextMenu } from "../../../../../flower_ui/src/GlobalFlowerContextMenu";
import "../../index.css";
import { DialogPlacementProvider } from "@floegence/floe-webapp-core/ui";
import { ENV_APP_FLOATING_LAYER } from "../utils/envAppLayers";
import "../flower-feature.css";
import { FlowerContextSource } from "../../../../../flower_ui/src/FlowerContextSource";
import { AIReadinessBoundary } from "../flower/AIReadinessBoundary";
import type { AIReadinessController, AIReadinessSnapshot } from "../flower/aiReadiness";
import { Show, Suspense, createResource, createSignal, type JSX } from "solid-js";
import { createFlowerComposerDraftCoordinator } from "../../../../../flower_ui/src";
import { AutomationRunCanvas } from "./AutomationRunCanvas";
import type { Run } from "./api";
import { render } from "solid-js/web";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, commands, userEvent } from "vitest/browser";
import { FlowerSurface } from "../../../../../flower_ui/src";
import type { FlowerSurfaceAdapter } from "../../../../../flower_ui/src/contracts/flowerSurfaceContracts";
import { withModelDirectoryFixture } from "../../../../../flower_ui/testing/modelDirectoryFixture";
import { streamingFixture } from "../../../../../flower_ui/testing/streamingFixture";
import { createLocalizedFlowerSurfaceCopy } from "../../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy";
import {
  adapter,
  checkFlowerComputationOwnership,
  thread,
  liveBootstrap,
} from "../FlowerSurface.navigation.testHarness";
import { I18nProvider, useI18n, type EnvAppTranslationKey } from "../i18n";
import type { EnvAIPageProps } from "../pages/EnvAIPage";
import EnvAutomationPage from "../pages/EnvAutomationPage";
import type { Definition } from "./api";
import { starterDefinition } from "./testing/legacyStarterFixture";
import { automationText } from "./messages";

beforeEach(checkFlowerComputationOwnership);
let runtime: FlowerSurfaceAdapter;
let mounts = 0;
const genericAsk = vi.fn();
function AutomationHost(props: { visible?: boolean }) {
  return <GlobalFlowerContextMenu label="询问 Flower" editingLabels={{ undo: "Undo", redo: "Redo", cut: "Cut", copy: "Copy", paste: "Paste", selectAll: "Select all", openLink: "Open link", copyLink: "Copy link" }} onError={error => { throw error; }} prepare={() => genericAsk}>
    <DialogPlacementProvider mode="global" globalZIndex={ENV_APP_FLOATING_LAYER.productModal}>
      <EnvAutomationPage visible={props.visible} />
    </DialogPlacementProvider>
  </GlobalFlowerContextMenu>;
}
const fixture = vi.hoisted(() => ({ starter: "news" as "news" | "blank", designerThreadID: "news-design", designerWait: undefined as Promise<void> | undefined, creates: 0, designs: 0, routes: [] as string[], definition: undefined as Definition | undefined }));
vi.mock("../pages/EnvAIPage", () => ({
  EnvAIPage: (props: EnvAIPageProps) => {
    mounts++;
    const i18n = useI18n();
    const base = runtime;
    const routed = { ...base, get canMutate() { return !props.readOnly && base.canMutate !== false; }, launchTurn: async (input: Parameters<FlowerSurfaceAdapter["launchTurn"]>[0]) => {
      if (props.prepareTurnRoute) fixture.routes.push(await props.prepareTurnRoute(input.client_request_id, input.model_id));
      return base.launchTurn(input);
    } };
    const ready = (): AIReadinessSnapshot => ({ state: "ready", reason_code: "", retryable: false, safe_to_retry: false });
    const controller: AIReadinessController = { snapshot: ready, loading: () => false, retryPending: () => false,
      busyStartedAt: () => null, startupElapsedMs: () => null, longStartupReadySequence: () => 0,
      refresh: async () => ready(), retry: async () => ready(), stop: async () => ready(), resume: async () => ready(), pause: () => {}, dispose: () => {} };
    return (
      <FlowerContextSource id="flower:conversation" pageID="ai" pageName="Flower" mode="overlay">
      <AIReadinessBoundary controller={controller} embedded presentation="companion" onOpenUpdate={() => {}} onOpenPermissions={() => {}} onReviewIssues={() => {}} canRetryGeneration focusEnabled={props.engaged ?? true} renderContent={() => <FlowerSurface
        draftCoordinator={props.draftCoordinator}
        presentation={props.presentation}
        engaged={props.engaged}
        transcriptVisible={props.transcriptVisible}
        embeddedConversation={props.embeddedConversation}
        adapter={routed}
        notify={vi.fn()}
        copy={createLocalizedFlowerSurfaceCopy({
          locale: i18n.locale(),
          t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
          tn: (key, count, params) =>
            i18n.tn(key as EnvAppTranslationKey, count, params),
        })}
      />} /></FlowerContextSource>
    );
  },
}));
vi.mock("../pages/EnvContext", () => ({
  useEnvContext: () => ({
    env: () => ({ permissions: { can_write: true, can_execute: true } }),
    env_id: () => "automation-flower-acceptance",
    resourceCacheAccess: () => ({ phase: "ready", generation: 1 }),
  }),
}));
vi.mock("../services/filesystemPicker", () => ({
  useEnvFilesystemPicker: () => ({
    scopeKey: "automation-picker-audit",
    pathContext: { homePathAbs: "/work", defaultRootId: "work", roots: [{ id: "work", label: "Workspace", pathAbs: "/work" }] },
    loadDirectory: async (path: string) => path === "/work" ? [
      { id: "reports", name: "reports", path: "/work/reports", type: "folder" },
      { id: "sources", name: "sources", path: "/work/sources", type: "folder" },
      { id: 'brief', name: 'brief [Q1].md', path: '/work/brief [Q1].md', type: 'file' },
    ] : [],
  }),
}));
vi.mock("../services/sessionHTTP", () => ({
  fetchSessionHTTP: vi.fn(),
  fetchSessionJSON: async (path: string, options: { method: string; body?: string }) => {
    const definition = fixture.definition ?? starterDefinition(
      fixture.starter,
      (key) => automationText("zh-CN", key),
      "provider/model",
      "/work",
    );
    const workflow = {
      id: "news",
      revision: 1,
      definition,
      published_version: 0,
    };
    if (path.endsWith("/extensions/tools")) return [];
    if (path.endsWith("/options"))
      return {
        models: [{ id: "provider/model", label: "Research model" }],
        default_model_id: "provider/model",
      };
    if (path.endsWith("/workflows")) {
      if (options.method === "POST") {
        fixture.creates++;
        // Format 2 clears retired host paths and serializes the historical field even when omitted.
        fixture.definition = { ...JSON.parse(options.body!).definition, working_directory: '' };
        return { ...workflow, definition: fixture.definition };
      }
      return [workflow];
    }
    if (path.endsWith("/workflows/news")) return workflow;
    if (path.endsWith("/runs")) return [];
    if (path.endsWith("/latest-edit")) return null;
    if (path.endsWith("/designer")) { fixture.designs++; await fixture.designerWait; return { thread_id: fixture.designerThreadID }; }
    throw new Error(path);
  },
}));

it('keeps the canvas and publication controls in place while the designer opens cold and warm', async () => {
  await page.viewport(1280, 900);
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  const requests = fixture.designs;
  let finishDesigner!: () => void, finishThread!: () => void;
  fixture.designerWait = new Promise<void>(resolve => { finishDesigner = resolve; });
  const detail = new Promise<void>(resolve => { finishThread = resolve; });
  const loadThread = vi.fn(async () => {
    await detail;
    return liveBootstrap(thread({thread_id: 'news-design'}));
  });
  const base = adapter();
  runtime = {...base, loadThread, loadSettings: async () => withModelDirectoryFixture(await base.loadSettings())};
  const host = document.createElement('div'); host.style.cssText = 'width:1200px;height:800px'; document.body.append(host);
  const dispose = render(() => <I18nProvider><Suspense fallback={<p>Loading activity</p>}><AutomationHost/></Suspense></I18nProvider>, host);
  onTestFinished(() => { dispose(); finishDesigner(); finishThread(); fixture.designerWait = undefined; host.remove(); localStorage.clear(); });
  await page.getByRole('button', {name:/^新闻日报/}).last().click();
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const graph = host.querySelector<HTMLElement>('.automation-infinite')!;
  const node = graph.querySelector<HTMLElement>('.automation-node')!;
  await document.fonts.ready;
  await Promise.all(graph.getAnimations({subtree: true}).filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
  const before = node.getBoundingClientRect().toJSON();
  const launch = page.getByRole('button',{name:'用 Flower 设计',exact:true});
  const publish = host.querySelector<HTMLButtonElement>('.automation-next-action')!;
  await launch.click();
  expect(fixture.designs).toBe(requests + 1);
  await expect.element(launch).toHaveAttribute('aria-busy', 'true');
  expect(publish.disabled, 'opening a designer is not a publication').toBe(false);
  expect(publish.querySelector('.automation-action-spinner')).toBeNull();
  finishDesigner();
  await expect.poll(() => loadThread.mock.calls.length).toBeGreaterThan(0);
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  expect(host.textContent).not.toContain('Loading activity');
  expect(node.isConnected, 'pending Flower content must not replace the activity').toBe(true);
  finishThread();
  await expect.element(page.getByRole('dialog',{name:'Flower',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'关闭',exact:true}).last().click();
  await launch.click();
  await expect.element(page.getByRole('dialog',{name:'Flower',exact:true})).toBeVisible();
  expect(fixture.designs).toBe(requests + 1);
  expect(node.getBoundingClientRect().toJSON()).toEqual(before);
  expect(graph.isConnected).toBe(true);
  await userEvent.click(document.querySelector<HTMLElement>('.automation-flower-window [data-flower-actions-trigger]')!);
  await page.getByRole('menuitem', {name: '打开子代理', exact: true}).click();
  await expect.poll(() => document.querySelector('.flower-subagents-dropdown')?.checkVisibility()).toBe(true);
  await expect.poll(() => document.querySelector('.flower-subagents-dropdown')?.contains(document.activeElement)).toBe(true);
  await userEvent.keyboard('{Escape}');
});

it.each(["light", "dark"])(
  "embeds the real Flower conversation and retains its editor in the %s canvas",
  async (theme) => {
    await page.viewport(1440, 1000);
    localStorage.setItem("redeven_ui_language_preference", "zh-CN");
    document.documentElement.classList.toggle("dark", theme === "dark");
    const snapshot = thread({
      thread_id: "news-design",
      title: "新闻日报",
      permission_type: "approval_required",
      messages: [
        {
          id: "plan",
          role: "assistant",
          content:
            "日报流程已经准备好了。\n\n1. 发现可靠的新闻来源\n2. 并行研究并核验原始材料\n3. 汇总要点，生成 HTML 日报\n\n你可以在画布上调整步骤，也可以告诉我希望重点关注的领域。",
          status: "complete",
          created_at_ms: 1,
        },
      ],
    });
    const base = adapter();
    runtime = {
      ...base,
      loadSettings: async () =>
        withModelDirectoryFixture(await base.loadSettings()),
      loadModelDirectory: async () =>
        withModelDirectoryFixture(await base.loadSettings()).model_directory!,
      setThreadModel: vi.fn(async () => liveBootstrap(snapshot)),
      setThreadPermissionType: vi.fn(async () => liveBootstrap(snapshot)),
      listThreads: async () => [snapshot],
      loadThread: async () => liveBootstrap(snapshot),
      connectLiveStream: async function* ({ signal }) {
        yield {
          schema_version: 3,
          kind: "ready",
          baseline_complete: true,
          summaries: [snapshot],
        };
        if (!signal.aborted)
          await new Promise<void>((resolve) =>
            signal.addEventListener("abort", () => resolve(), { once: true }),
          );
      },
    };
    const host = document.createElement("div");
    host.style.cssText = "width:1440px;height:1000px";
    document.body.append(host);
    mounts = 0;
    const dispose = render(
      () => (
        <I18nProvider>
          <AutomationHost />
        </I18nProvider>
      ),
      host,
    );
    onTestFinished(() => {
      dispose();
      host.remove();
      localStorage.clear();
      document.documentElement.classList.remove("dark");
    });
    await page
      .getByRole("button", { name: /^新闻日报/ })
      .last()
      .click();
    await page
      .getByRole("button", { name: "用 Flower 设计", exact: true })
      .click();
    await expect
      .element(page.getByText("日报流程已经准备好了。", { exact: true }))
      .toBeVisible();
    // Exercise the actual Environment context/readiness nesting, not a direct child surface.
    const surface = host.querySelector<HTMLElement>(".automation-flower-layer .flower-surface-embedded")!;
    expect(getComputedStyle(surface).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    const graph = host.querySelector<HTMLElement>(".automation-infinite")!;
    const graphBounds = graph.getBoundingClientRect();
    expect(document.elementFromPoint(graphBounds.right - 100, graphBounds.top + 100)?.closest(".automation-infinite")).toBe(graph);
    // The workflow title is another textbox; the retained Flower editor is the textarea.
    const editor = document.querySelector<HTMLTextAreaElement>(
      ".automation-flower-window textarea",
    )!;
    expect(editor).not.toBeNull();
    await userEvent.fill(
      editor,
      "重点关注开源与人工智能，每条新闻附上原始来源。",
    );
    await expect
      .poll(() =>
        document
          .querySelector(".automation-flower-window")
          ?.closest("[data-floating-presence]")
          ?.getAttribute("data-floating-presence"),
      )
      .toBe("open");
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    );
    await page.screenshot({
      path: `__screenshots__/redesign-real-flower-${theme}.png`,
    });
    const auditShot = async (name: string) => {
      await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})));
      await page.screenshot({ path: `__screenshots__/audit-flower-${name}-${theme}.png` });
    };
    const more = document.querySelector<HTMLButtonElement>(".automation-flower-window .flower-composer-more-button");
    if (more && more.getBoundingClientRect().width) {
      await userEvent.click(more);
      await expect.poll(() => document.querySelector<HTMLElement>(".flower-composer-more-panel")?.getAttribute("data-floating-presence")).toBe("open");
      await auditShot("more");
    }
    const model = document.querySelector<HTMLButtonElement>(".flower-composer-more-panel button.flower-model-reasoning-model-trigger:not(:disabled)")
      ?? document.querySelector<HTMLButtonElement>(".automation-flower-window button.flower-model-reasoning-model-trigger:not(:disabled)");
    await userEvent.click(model!);
    await expect.poll(() => document.querySelector<HTMLElement>(".flower-model-menu")?.getAttribute("data-floating-presence")).toBe("open");
    await auditShot("model");
    await userEvent.keyboard("{Escape}");
    const permission = document.querySelector<HTMLButtonElement>(".flower-composer-more-panel button.flower-permission-trigger:not(:disabled)")
      ?? document.querySelector<HTMLButtonElement>(".automation-flower-window button.flower-permission-trigger:not(:disabled)");
    await userEvent.click(permission!);
    await expect.poll(() => document.querySelector<HTMLElement>(".flower-permission-menu")?.getAttribute("data-floating-presence")).toBe("open");
    await auditShot("permissions");
    await userEvent.keyboard("{Escape}");
    if (document.querySelector(".flower-composer-more-panel:not([inert])")) await userEvent.keyboard("{Escape}");
    await commands.automationGesture('[role="dialog"]:has(> .automation-flower-window) [data-floe-floating-window-resize-handle="se"]', -100, 0);
    const overflow = document.querySelector<HTMLButtonElement>(".automation-flower-window .flower-composer-more-button");
    expect(overflow).not.toBeNull();
    await userEvent.click(overflow!);
    await expect.poll(() => document.querySelector<HTMLElement>(".flower-composer-more-panel")?.getAttribute("data-floating-presence")).toBe("open");
    await auditShot("more");
    await userEvent.keyboard("{Escape}");
    await commands.automationGesture('[role="dialog"]:has(> .automation-flower-window) [data-floe-floating-window-resize-handle="se"]', 100, 0);


    await page
      .getByRole("button", { name: "关闭", exact: true })
      .last()
      .click();
    await expect.poll(() => document.querySelector(".automation-flower-window")).toBeNull();
    const target = host.querySelector<HTMLButtonElement>(".automation-node")!;
    const nodeID = target.closest<HTMLElement>("[data-node-id]")!.dataset.nodeId!;
    await userEvent.click(target, { button: "right" });
    await page.getByRole("menuitem", { name: "询问 Flower", exact: true }).click();
    await expect.poll(() => document.activeElement).toBe(editor);
    await expect.poll(() => document.querySelector("[data-reference-kind=page_context]")?.textContent).toContain(target.getAttribute("aria-label"));
    expect(genericAsk).not.toHaveBeenCalled();
    await userEvent.click(document.querySelector<HTMLButtonElement>(".flower-composer-reference-chip-remove")!);
    await page.getByRole("button", { name: "关闭", exact: true }).last().click();
    await expect.poll(() => document.querySelector(".automation-flower-window")).toBeNull();
    await page.getByRole("button", { name: "用 Flower 设计", exact: true }).click();
    expect(document.querySelector("[data-reference-kind=page_context]")).toBeNull();
    expect(editor.value).toContain("重点关注开源");
    await page.getByRole("button", { name: "关闭", exact: true }).last().click();
    await expect.poll(() => document.querySelector(".automation-flower-window")).toBeNull();
    await userEvent.click(target, { button: "right" });
    await page.getByRole("menuitem", { name: "询问 Flower", exact: true }).click();
    await expect.poll(() => document.querySelector("[data-reference-kind=page_context]")?.textContent).toContain(target.getAttribute("aria-label"));
    await expect.poll(() => document.querySelector(".automation-flower-window")?.closest("[data-floating-presence]")?.getAttribute("data-floating-presence")).toBe("open");
    await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
    await page.screenshot({ path: `__screenshots__/canvas-scoped-ask-${theme}.png` });
    expect(vi.mocked(base.launchTurn)).not.toHaveBeenCalled();
    expect(document.querySelector(".automation-flower-window textarea")).toBe(
      editor,
    );
    expect(editor.value).toContain("重点关注开源");
    expect(mounts).toBe(1);
    await userEvent.click(editor);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect
      .poll(() => vi.mocked(base.launchTurn).mock.calls.length)
      .toBe(1);
    expect(vi.mocked(base.launchTurn).mock.calls[0][0].thread_id).toBe(
      "news-design",
    );
    const sent = vi.mocked(base.launchTurn).mock.calls[0][0];
    expect((sent.context_action as { context: unknown[] })?.context).toEqual([expect.objectContaining({ kind: "text_snapshot", content: expect.stringContaining(`subject.id: ${nodeID}`) })]);
    expect(JSON.stringify(sent.context_action)).toContain("workflow_id: news");
    expect(fixture.routes.at(-1)).toBe("/_redeven_proxy/api/automation/workflows/news/designer-turns");
    await page.getByRole("button", { name: "关闭", exact: true }).last().click();
    await page.getByRole("button", { name: "流程设置", exact: true }).click();
    const workflowModel = page.getByRole("button", { name: "模型", exact: true });
    await expect.element(workflowModel).toHaveTextContent("Research model");
    await workflowModel.click();
    await expect.element(page.getByText("Research model", { exact: true }).last()).toBeVisible();
    await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})));
    await page.screenshot({ path: `__screenshots__/audit-workflow-model-${theme}.png` });
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("dialog", { name: "流程设置", exact: true })).toBeVisible();
    await expect.element(workflowModel).toHaveTextContent("Research model");
    await expect.element(page.getByRole("button", { name: "工作目录", exact: true })).not.toBeInTheDocument();

  },
);

it.each([
  { theme: "light", width: 1440 },
  { theme: "dark", width: 1440 },
  { theme: "light", width: 390 },
])("keeps the full transcript reachable above the composer ($theme, $width)", async ({ theme, width }) => {
  await page.viewport(width, 900);
  localStorage.setItem("redeven_ui_language_preference", "zh-CN");
  document.documentElement.classList.toggle("dark", theme === "dark");
  const stream = streamingFixture(32, 8);
  fixture.designerThreadID = stream.thread.thread_id;
  stream.replace({ ...stream.current(), queue: [] });
  stream.append("A complete final paragraph must remain reachable.");
  runtime = {
    ...stream.adapter,
    loadSettings: async () => withModelDirectoryFixture(await stream.adapter.loadSettings()),
    loadModelDirectory: async () => withModelDirectoryFixture(await stream.adapter.loadSettings()).model_directory!,
  };
  const host = document.createElement("div");
  host.style.cssText = `width:${width}px;height:900px`;
  document.body.append(host);
  const [active, setActive] = createSignal(true);
  const dispose = render(() => <I18nProvider><AutomationHost visible={active()} /></I18nProvider>, host);
  onTestFinished(() => {
    dispose(); host.remove(); localStorage.clear(); document.documentElement.classList.remove("dark");
    fixture.designerThreadID = "news-design";
  });
  await page.getByRole("button", { name: /^新闻日报/ }).last().click();
  await page.getByRole("button", { name: "用 Flower 设计", exact: true }).click();
  await expect.poll(() => document.querySelector(".automation-flower-window")?.closest("[data-floating-presence]")?.getAttribute("data-floating-presence")).toBe("open");
  const transcript = () => document.querySelector<HTMLElement>(".automation-flower-window .flower-chat-transcript")!;
  const tail = () => [...document.querySelectorAll<HTMLElement>('[data-flower-message-id="streaming-tail"] p')].at(-1)!;
  await expect.poll(() => transcript()?.getAttribute("data-flower-tail-preparing")).toBeNull();
  await expect.poll(() => tail()?.textContent).toContain("A complete final paragraph");
  await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})));
  const assertReachable = async () => {
    const viewport = transcript();
    // A real scroll viewport, not an oversized child clipped by its host.
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight + 100);
    viewport.scrollTop = viewport.scrollHeight;
    await expect.poll(() => Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop)).toBeLessThanOrEqual(1);
    await expect.poll(() => {
      const composer = document.querySelector<HTMLElement>(".automation-flower-window .automation-flower-composer")!.getBoundingClientRect();
      return viewport.getBoundingClientRect().bottom - composer.top;
    }).toBeLessThanOrEqual(1);
    await expect.poll(() => tail().getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom).toBeLessThanOrEqual(1);
    expect(tail().getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top - 1);
  };
  await assertReachable();
  await expectFlowerColumn(document.querySelector('.automation-flower-window')!);
  const editor = document.querySelector<HTMLTextAreaElement>(".automation-flower-window textarea")!;
  const initialHeight = transcript().clientHeight;
  const draft = Array.from({ length: 6 }, (_, index) => `Keep draft line ${index + 1}.`).join("\n");
  await userEvent.fill(editor, draft);
  await expect.poll(() => transcript().clientHeight).toBeLessThan(initialHeight);
  await assertReachable();

  stream.append("\n\nNew streamed output stays above the input.");
  await expect.poll(() => tail()?.textContent).toContain("New streamed output");
  await expect.poll(() => tail().getBoundingClientRect().bottom - transcript().getBoundingClientRect().bottom).toBeLessThanOrEqual(1);
  const scrollCommands = commands as unknown as {
    wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<{ before: number; after: number }>;
  };
  const wheel = await scrollCommands.wheelScrollRegion({ regionSelector: ".automation-flower-window .flower-chat-transcript", deltaY: -240, preserveScroll: true });
  expect(wheel.after).toBeLessThan(wheel.before);
  const readingOffset = transcript().scrollTop;
  stream.append("\n\nFurther output must not interrupt reading.");
  await expect.poll(() => tail()?.textContent).toContain("Further output");
  expect(Math.abs(transcript().scrollTop - readingOffset)).toBeLessThanOrEqual(1);
  await assertReachable();

  setActive(false);
  host.style.display = 'none';
  await expect.poll(() => document.querySelector('.automation-flower-window')).toBeNull();
  expect(host.querySelector('[data-flower-transcript-visible]')?.getAttribute('data-flower-transcript-visible')).toBe('false');
  stream.append("\n\nArrived while viewing another page.");
  host.style.removeProperty('display');
  setActive(true);
  await expect.poll(() => tail()?.textContent).toContain('Arrived while viewing another page');
  await expect.poll(() => document.querySelector('.automation-flower-window')?.closest('[data-floating-presence]')?.getAttribute('data-floating-presence')).toBe('open');
  expect(document.querySelector('.automation-flower-window textarea')).toBe(editor);
  expect(editor.value).toBe(draft);
  await assertReachable();

  if (width > 560) {
    await commands.automationGesture('[role="dialog"]:has(> .automation-flower-window) [data-floe-floating-window-resize-handle="se"]', -100, -120);
    await assertReachable();
    await page.getByRole("button", { name: "展开", exact: true }).last().click();
    await assertReachable();
    await page.getByRole("button", { name: "还原", exact: true }).last().click();
    await assertReachable();
  }
  await page.getByRole("button", { name: "关闭", exact: true }).last().click();
  await expect.poll(() => document.querySelector(".automation-flower-window")).toBeNull();
  await page.getByRole("button", { name: "用 Flower 设计", exact: true }).click();
  await expect.poll(() => document.querySelector(".automation-flower-window")?.closest("[data-floating-presence]")?.getAttribute("data-floating-presence")).toBe("open");
  expect(document.querySelector(".automation-flower-window textarea")).toBe(editor);
  expect(editor.value).toBe(draft);
  await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})));
  await assertReachable();
  await expect.poll(() => {
    const rect = tail().getBoundingClientRect();
    return tail().contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  }).toBe(true);
  await page.screenshot({ path: `__screenshots__/transcript-bottom-${theme}-${width}.png` });
});

it.each([
  { theme: "light", width: 1440, history: false, reduced: false },
  { theme: "dark", width: 1440, history: false, reduced: false },
  { theme: "light", width: 390, history: false, reduced: false },
  { theme: "light", width: 1440, history: false, reduced: true },
  { theme: "dark", width: 1440, history: true, reduced: false },
])("opens an unconfigured workflow directly in Flower and keeps the composer through first submission ($theme, $width, history=$history, reduced=$reduced)", async ({ theme, width, history, reduced }) => {
  fixture.starter = "blank";
  const media = commands as unknown as { emulateMediaPreferences: (p: { reducedMotion: "reduce" | "no-preference" }) => Promise<void> };
  await media.emulateMediaPreferences({ reducedMotion: reduced ? "reduce" : "no-preference" });
  onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: "no-preference" }));
  await page.viewport(width, 900);
  localStorage.setItem("redeven_ui_language_preference", "zh-CN");
  document.documentElement.classList.toggle("dark", theme === "dark");
  const snapshot = thread({ thread_id: "news-design", messages: history ? [{ id: "history", role: "assistant", content: "Your previous workflow discussion is retained.", status: "complete", created_at_ms: 1 }] : [], turns: [] });
  const base = adapter();
  runtime = {
    ...base,
    loadSettings: async () => withModelDirectoryFixture(await base.loadSettings()),
    loadModelDirectory: async () => withModelDirectoryFixture(await base.loadSettings()).model_directory!,
    listThreads: async () => [snapshot],
    loadThread: async () => liveBootstrap(snapshot),
    connectLiveStream: async function* ({ signal }) {
      yield { schema_version: 3, kind: "ready", baseline_complete: true, summaries: [snapshot] };
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
    },
  };
  const host = document.createElement("div");
  host.style.cssText = `width:${width}px;height:900px`;
  document.body.append(host);
  mounts = 0;
  const dispose = render(() => <I18nProvider><AutomationHost /></I18nProvider>, host);
  onTestFinished(() => {
    dispose(); host.remove(); localStorage.clear(); document.documentElement.classList.remove("dark"); fixture.starter = "news";
  });
  await page.getByRole("button", { name: /工作流程 工作目标/ }).click();
  expect(document.querySelectorAll(".automation-node")).toHaveLength(0);
  expect(document.querySelector(".automation-tabs")).toBeNull();
  expect(page.getByRole("button", { name: "立即运行", exact: true }).query()).toBeNull();
  if (history) {
    await expect.element(page.getByText("Your previous workflow discussion is retained.")).toBeVisible();
    await expect.poll(() => document.querySelector(".automation-flower-entry")?.hasAttribute("hidden")).toBe(true);
    expect(document.querySelector(".automation-flower-window textarea")).not.toBeNull();
    expect(mounts).toBe(1);
    return;
  }
  await expect.element(page.getByRole("heading", { name: "你希望自动完成什么？", exact: true })).toBeVisible();
  expect(document.querySelector(".automation-flower-history")).toBeNull();
  const editor = document.querySelector<HTMLTextAreaElement>(".automation-flower-entry textarea")!;
  expect(editor).not.toBeNull();
  const prompt = "每天早上八点研究人工智能新闻，输出一份 HTML 日报。";
  await userEvent.fill(editor, prompt);
  await expect.poll(() => host.querySelector('[data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-id')).toBe(snapshot.thread_id);
  expect(editor.value).toBe(prompt);
  await expect.poll(() => document.querySelector(".automation-flower-entry")?.getAttribute("data-floating-presence")).toBe("open");
  expect(document.querySelector(".automation-flower-window")).toBeNull();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  const toolbar = document.querySelector<HTMLElement>(".automation-toolbar")!.getBoundingClientRect();
  const cards = document.querySelectorAll<HTMLElement>('.automation-recipe-card');
  expect(cards.length).toBe(8);
  for (const card of cards) expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  expect(toolbar.height).toBeLessThanOrEqual(60);
  if (!reduced) {
    await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})));
    await page.screenshot({ path: `__screenshots__/flower-initial-${theme}-${width}.png` });
  }
  await userEvent.click(editor);
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  const bubble = document.querySelector(".automation-flower-window .flower-message-bubble-user")!;
  expect(getComputedStyle(bubble).animationName).toBe(reduced ? "none" : "flower-message-arrival");
  expect(getComputedStyle(bubble).transform).toBe("none");
  await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(1);
  expect(vi.mocked(base.launchTurn).mock.calls[0][0].thread_id).toBe("news-design");
  await expect.poll(() => document.querySelector(".automation-flower-window textarea")).toBe(editor);
  expect(mounts).toBe(1);
  await userEvent.fill(editor, "请保留每条新闻的原始来源。");
  await expect.poll(() => document.querySelector(".automation-flower-window")?.getAttribute("data-floating-presence")).toBe("open");
  const window = document.querySelector<HTMLElement>(".automation-flower-window")!;
  const close = page.getByRole("button", { name: "关闭", exact: true }).last().element() as HTMLButtonElement;
  close.click();
  expect(window.getAttribute("data-floating-presence")).toBe("exiting");
  expect(window.closest("[role=dialog]")?.getAttribute("aria-hidden")).toBe("true");
  expect(window.contains(editor)).toBe(true);
  if (!reduced) expect(getComputedStyle(window).transitionDuration).not.toBe("0s");
  const reopen = page.getByRole("button", { name: "用 Flower 设计", exact: true }).element() as HTMLButtonElement;
  reopen.click();
  await expect.poll(() => window.getAttribute("data-floating-presence")).toBe("open");
  expect(document.querySelector(".automation-flower-window textarea")).toBe(editor);
  close.click();
  await expect.poll(() => document.querySelector(".automation-flower-window")).toBeNull();
  await page.getByRole("button", { name: "用 Flower 设计", exact: true }).click();
  await expect.poll(() => document.querySelector(".automation-flower-window textarea")).toBe(editor);
  expect(editor.value).toBe("请保留每条新闻的原始来源。");
  expect(mounts).toBe(1);
});


async function mountStarter(width: number, height: number, locale = 'en-US') {
  fixture.creates = fixture.designs = 0; fixture.routes = [];
  await page.viewport(width, height);
  localStorage.setItem("redeven_ui_language_preference", locale);
  const snapshot = thread({ thread_id: "new-designer", messages: [], turns: [] });
  const base = adapter();
  runtime = {
    ...base,
    loadSettings: async () => withModelDirectoryFixture(await base.loadSettings()),
    loadModelDirectory: async () => withModelDirectoryFixture(await base.loadSettings()).model_directory!,
    listThreads: async () => [], loadThread: async () => liveBootstrap(snapshot),
    launchTurn: vi.fn(async input => ({ client_request_id: input.client_request_id, thread_id: "new-designer" })),
    connectLiveStream: async function* ({ signal }) { yield { schema_version: 3, kind: "ready", baseline_complete: true, summaries: [] }; if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true })); },
  };
  const host = document.createElement("div"); host.style.cssText = `width:${width}px;height:${height}px`; document.body.append(host);
  mounts = 0;
  const dispose = render(() => <I18nProvider><AutomationHost /></I18nProvider>, host);
  onTestFinished(() => { dispose(); host.remove(); localStorage.clear(); fixture.routes = []; fixture.definition = undefined; });
  return host;
}

it.each([390, 1440])('offers an optional path picker at a typed @ in the designer at %ipx', async width => {
  const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  if (width === 390) {
    await touch.emulateTouchInput(true);
    onTestFinished(() => touch.emulateTouchInput(false));
  }
  const host = await mountStarter(width, 820);
  document.documentElement.classList.toggle('dark', width === 1440);
  onTestFinished(() => document.documentElement.classList.remove('dark'));
  await page.getByRole('button', { name: /^Blank workflow/ }).click();
  const editor = host.querySelector<HTMLTextAreaElement>('.automation-flower-entry textarea')!;
  const files = page.getByRole('option', { name: 'Choose file' });
  const directories = page.getByRole('option', { name: 'Choose directory' });
  await userEvent.click(editor);
  await userEvent.keyboard('Contact team@');
  await expect.element(files).toBeVisible();
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(files).toHaveAttribute('aria-selected', 'true');
  expect(document.activeElement).toBe(editor);
  const option = files.element(), menu = option.closest('[role="listbox"]')!;
  const frame = menu.getBoundingClientRect(), bounds = option.getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(width);
  expect(frame.width).toBeLessThan(170);
  if (width === 390) expect(bounds.height).toBeGreaterThanOrEqual(44);
  else expect(bounds.height).toBeLessThanOrEqual(32);
  const inset = bounds.left - frame.left;
  expect(bounds.top - frame.top).toBeCloseTo(inset);
  expect(parseFloat(getComputedStyle(menu).borderTopLeftRadius) - parseFloat(getComputedStyle(option).borderTopLeftRadius)).toBeCloseTo(inset);
  expect(getComputedStyle(option).boxShadow).toBe('none');
  await page.screenshot({ path: `__screenshots__/designer-path-picker-${width}.png` });
  await userEvent.keyboard('example.org');
  await expect.element(files).not.toBeInTheDocument();
  expect(editor.value).toBe('Contact team@example.org');

  const original = 'Contact team@example.org about sources';
  await userEvent.fill(editor, original);
  const offset = original.indexOf('sources');
  editor.setSelectionRange(offset, offset);
  await userEvent.keyboard('@{Escape}');
  await expect.element(files).not.toBeInTheDocument();
  expect(editor.value).toBe(original.replace('sources', '@sources'));
  await userEvent.keyboard('{Backspace}@');
  await files.click();
  const picker = page.getByRole('dialog', { name: 'Choose file' });
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => document.activeElement).toBe(editor);
  expect(editor.selectionStart).toBe(offset + 1);
  expect(editor.value).toBe(original.replace('sources', '@sources'));
  await userEvent.keyboard('{Backspace}@');
  await files.click();
  await picker.getByRole('textbox').fill('/work');
  await picker.getByRole('button', { name: 'Go', exact: true }).click();
  await picker.getByText('brief [Q1].md', { exact: true }).click();
  await picker.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(() => editor.value).toBe(original);
  await expect.poll(() => document.activeElement === editor).toBe(true);
  await expect.poll(() => editor.selectionStart).toBe(offset);
  expect(host.querySelector('[data-reference-kind="file"]')?.getAttribute('title')).toBe('/work/brief [Q1].md');

  await userEvent.keyboard('@');
  await expect.element(directories).toBeVisible();
  await userEvent.keyboard('{ArrowDown}{ArrowDown}');
  await expect.element(directories).toHaveAttribute('aria-selected', 'true');
  expect(getComputedStyle(directories.element()).backgroundColor).not.toBe(getComputedStyle(files.element()).backgroundColor);
  await userEvent.keyboard('{Enter}');
  const folder = page.getByRole('dialog', { name: 'Choose directory' });
  await folder.getByRole('textbox').fill('/work/sources');
  await folder.getByRole('button', { name: 'Go', exact: true }).click();
  await folder.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(() => editor.value).toBe(original);
  expect(host.querySelector('[data-reference-kind="directory"]')?.getAttribute('title')).toBe('/work/sources');
  expect(runtime.launchTurn).not.toHaveBeenCalled();
  await expect.poll(() => document.activeElement === editor).toBe(true);
  await expect.poll(() => editor.selectionStart).toBe(offset);
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  await expect.poll(() => vi.mocked(runtime.launchTurn).mock.calls.length).toBe(1);
  expect(vi.mocked(runtime.launchTurn).mock.calls[0][0]).toMatchObject({ prompt: original, context_action: { context: [
    { kind: 'file_path', path: '/work/brief [Q1].md', is_directory: false },
    { kind: 'file_path', path: '/work/sources', is_directory: true },
  ] } });
});

it('fits short localized path actions without shifting the highlight or the caret', async () => {
  const host = await mountStarter(1280, 800, 'zh-CN');
  const root = document.documentElement;
  root.classList.add('dark'); root.dataset.floeShellTheme = 'ember';
  onTestFinished(() => { root.classList.remove('dark'); delete root.dataset.floeShellTheme; });
  await page.getByRole('button', { name: /^空白流程/ }).click();
  const editor = host.querySelector<HTMLTextAreaElement>('.automation-flower-entry textarea')!;
  await userEvent.click(editor);
  await userEvent.keyboard('@');
  const files = page.getByRole('option', { name: '选择文件' });
  const directories = page.getByRole('option', { name: '选择目录' });
  await files.hover();
  await expect.element(files).toHaveAttribute('aria-selected', 'true');
  const menu = files.element().closest('[role="listbox"]')!;
  const geometry = () => [menu, files.element(), directories.element()].map(item => item.getBoundingClientRect().toJSON());
  const initial = geometry();
  expect(initial[0].width).toBeLessThanOrEqual(120);
  expect(initial[0].height).toBeLessThanOrEqual(72);
  await page.screenshot({ element: editor.closest('.automation-flower-composer')!, path: '__screenshots__/designer-path-picker-zh-CN.png' });
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(directories).toHaveAttribute('aria-selected', 'true');
  expect(geometry()).toEqual(initial);
  expect(document.activeElement).toBe(editor);
  expect(editor.selectionStart).toBe(1);
});

it('does not turn pasted or composed text into picker intent, or apply a late pick to a revised draft', async () => {
  const host = await mountStarter(1024, 820);
  await page.getByRole('button', { name: /^Blank workflow/ }).click();
  const editor = host.querySelector<HTMLTextAreaElement>('.automation-flower-entry textarea')!;
  const files = page.getByRole('option', { name: 'Choose file' });
  const edit = (value: string, inputType: string, isComposing = false) => {
    editor.value = value;
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data: '@', isComposing }));
  };
  editor.focus();
  edit('Pasted @', 'insertFromPaste');
  expect(files.query()).toBeNull();
  edit('Composed @', 'insertCompositionText', true);
  expect(files.query()).toBeNull();
  await userEvent.keyboard('@');
  await files.click();
  const picker = page.getByRole('dialog', { name: 'Choose file' });
  const before = editor.value;
  edit('A different draft', 'insertReplacementText');
  edit(before, 'insertReplacementText');
  await picker.getByRole('textbox').fill('/work');
  await picker.getByRole('button', { name: 'Go', exact: true }).click();
  await picker.getByText('brief [Q1].md', { exact: true }).click();
  await picker.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(() => document.activeElement === editor).toBe(true);
  await userEvent.keyboard('literal');
  expect(editor.value).toBe(`${before}literal`);
  expect(host.querySelector('[data-reference-kind="file"]')).toBeNull();
  expect(runtime.launchTurn).not.toHaveBeenCalled();
});

it.each([390, 1440])('keeps template browsing and the writing area stationary at %i pixels', async width => {
  const host = await mountStarter(width, 760);
  await page.getByRole('button', {name:/^Blank workflow/}).click();
  const entry = host.querySelector<HTMLElement>('.automation-flower-entry')!;
  await expect.poll(() => entry.dataset.floatingPresence).toBe('open');
  const editor = entry.querySelector('textarea')!;
  const grid = entry.querySelector<HTMLElement>('.automation-recipe-grid')!;
  const settle = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const geometry = () => [editor.clientHeight, grid.getBoundingClientRect().top - entry.getBoundingClientRect().top + entry.scrollTop,
    entry.querySelector('.flower-composer-footer')!.getBoundingClientRect().top - entry.getBoundingClientRect().top + entry.scrollTop].map(Math.round);
  await Promise.all(entry.getAnimations().map(animation => animation.finished));
  await settle(); const initial = geometry();
  for (const id of ['project', 'invoices', 'meeting']) {
    const card = grid.querySelector<HTMLButtonElement>(`[data-recipe=${id}]`)!;
    // Playwright may scroll a card into view before pressing it, just as a user would.
    let top: number | undefined;
    card.addEventListener('pointerdown', () => { top = entry.scrollTop; }, {once:true});
    await userEvent.click(card); await settle();
    expect(entry.scrollTop).toBe(top);
    expect(geometry()).toEqual(initial);
    expect(document.activeElement).toBe(card);
    expect(editor.scrollTop).toBe(0);
  }
  await userEvent.fill(editor, 'One more line.\n'.repeat(80)); await settle();
  expect(geometry()).toEqual(initial);
  expect(editor.scrollHeight).toBeGreaterThan(editor.clientHeight);
  editor.scrollTop = editor.scrollHeight; expect(editor.scrollTop).toBeGreaterThan(0);
  await page.getByRole('button', {name:/^Invoice reconciliation/}).click(); await settle();
  expect(editor.scrollTop).toBe(0);
  expect(runtime.launchTurn).not.toHaveBeenCalled();
});

it.each(["blank", "guided", "template"]) ("binds the first real Flower submission from the %s path", async method => {
  await mountStarter(1440, 900);
  if (method !== "blank") {
    if (method === "guided") await page.getByRole("button", { name: /^Design with Flower/ }).click();
    else {
      expect(page.getByRole('button', { name: /^Use a template/ }).query()).toBeNull();
      await page.getByRole('button', { name: /^Blank workflow/ }).click();
      const editor = document.querySelector<HTMLTextAreaElement>('.automation-flower-entry textarea')!;
      await userEvent.fill(editor, 'My original request');
      await page.getByRole('button', { name: /^Release notes/ }).click();
      await expect.poll(() => editor.value).toContain('[Project directory]');
      editor.focus(); const offset = editor.value.indexOf('[Project directory]') + 1; editor.setSelectionRange(offset, offset);
      await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
      await page.getByRole('button', { name: 'Choose file', exact: true }).click();
      const picker = page.getByRole('dialog', { name: 'Choose file' });
      await picker.getByRole('textbox').fill('/work');
      await picker.getByRole('button', { name: 'Go', exact:true }).click();
      await picker.getByText('brief [Q1].md', { exact: true }).click();
      await picker.getByRole('button', { name: 'Confirm' }).click();
      await expect.poll(() => editor.value).toContain('[/work/brief [Q1].md]');
      expect(editor.value).toContain('[Run artifacts]');
      await page.getByRole("button", { name: /^Invoice reconciliation/ }).click();
      await expect.poll(() => editor.value).toContain('unmatched invoices');
      await page.getByRole('button', { name: 'Project directory', exact: true }).click();
      await page.getByRole('button', { name: 'Choose directory' }).click();
      await page.getByRole('dialog', { name: 'Choose directory' }).getByRole('button', { name: 'Cancel' }).click();
      const invoiceDefaults = editor.value;
      await userEvent.fill(editor, 'Convert each input file.\nKeep the originals.');
      await page.getByRole('button', { name: 'My draft', exact: true }).click();
      await expect.poll(() => editor.value).toBe('My original request');
      await page.getByRole('button', { name: /^Invoice reconciliation/ }).click();
      await expect.poll(() => editor.value).toBe(invoiceDefaults);
      expect(document.querySelector('.automation-flower-entry textarea')).toBe(editor);
      expect(fixture.creates).toBe(0); expect(runtime.launchTurn).not.toHaveBeenCalled();
      await userEvent.fill(editor, 'Convert each input file.\nKeep the originals.');
      await userEvent.click(editor); await userEvent.keyboard('{Control>}{Enter}{/Control}');
    }
    await expect.poll(() => vi.mocked(runtime.launchTurn).mock.calls.length).toBe(1);
    const input = vi.mocked(runtime.launchTurn).mock.calls[0][0];
    if (method === "guided") expect(input.prompt).toContain("asking what I want to accomplish");
    else expect(input.prompt).toBe("Convert each input file.\nKeep the originals.");
    expect(fixture.creates).toBe(1);
    expect(fixture.routes).toEqual(["/_redeven_proxy/api/automation/workflows/news/designer-turns"]);
    await expect.poll(() => document.querySelector(".automation-flower-window textarea")).not.toBeNull();
    return;
  }
  await page.getByRole("heading", { name: "Automations", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "询问 Flower", exact: true }).click();
  await expect.element(page.getByRole("heading", { name: "What would you like to automate?", exact: true })).toBeVisible();
  let editor = document.querySelector<HTMLTextAreaElement>(".automation-flower-entry textarea")!;
  await page.getByRole("textbox", { name: "Workflow", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "询问 Flower", exact: true }).click();
  await expect.poll(() => document.querySelector("[data-reference-kind=page_context]")).not.toBeNull();
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /Blank workflow/ }).first().click();
  await expect.poll(() => document.querySelector("[data-reference-kind=page_context]")).not.toBeNull();
  editor = document.querySelector<HTMLTextAreaElement>(".automation-flower-entry textarea")!;
  await userEvent.fill(editor, "Keep my unsent workflow request");
  expect(fixture.creates).toBe(0); expect(fixture.designs).toBe(0);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /Blank workflow/ }).first().click();
  await expect.poll(() => document.querySelector<HTMLTextAreaElement>(".automation-flower-entry textarea")?.value).toBe("Keep my unsent workflow request");
  expect(fixture.creates).toBe(0); expect(fixture.designs).toBe(0);
  await page.getByRole("textbox", { name: "Workflow", exact: true }).fill("Saved unsent workflow");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: /^Saved unsent workflow/ }).click();
  await expect.poll(() => document.querySelector<HTMLTextAreaElement>(".automation-flower-entry textarea")?.value).toBe("Keep my unsent workflow request");
  expect(fixture.creates).toBe(1); expect(fixture.designs).toBe(0);
  editor = document.querySelector<HTMLTextAreaElement>(".automation-flower-entry textarea")!;
  await userEvent.click(editor); await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await expect.poll(() => vi.mocked(runtime.launchTurn).mock.calls.length).toBe(1);
  expect(fixture.creates).toBe(1);
  expect(fixture.routes).toEqual(["/_redeven_proxy/api/automation/workflows/news/designer-turns"]);
  await expect.poll(() => document.querySelector(".automation-flower-window textarea")).toBe(editor);
  expect(mounts).toBe(4);
  await userEvent.fill(editor, "Keep the next request");
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: "Design with Flower", exact: true }).click();
  await expect.poll(() => document.querySelector<HTMLTextAreaElement>(".automation-flower-window textarea")?.value).toBe("Keep the next request");
});

function RunReadinessHost(props: { children: JSX.Element }) {
  const ready = (): AIReadinessSnapshot => ({ state: "ready", reason_code: "", retryable: false, safe_to_retry: false });
  const controller: AIReadinessController = { snapshot: ready, loading: () => false, retryPending: () => false,
    busyStartedAt: () => null, startupElapsedMs: () => null, longStartupReadySequence: () => 0,
    refresh: async () => ready(), retry: async () => ready(), stop: async () => ready(), resume: async () => ready(), pause: () => {}, dispose: () => {} };
  return <I18nProvider><FlowerContextSource id="run:conversation" pageID="ai" pageName="Flower" mode="overlay"><AIReadinessBoundary controller={controller} embedded presentation="companion" onOpenUpdate={() => {}} onOpenPermissions={() => {}} onReviewIssues={() => {}} canRetryGeneration={false} focusEnabled renderContent={() => props.children} /></FlowerContextSource></I18nProvider>;
}

it.each([{ theme: "light", width: 1440 }, { theme: "dark", width: 1440 }, { theme: "light", width: 390 }, { theme: "dark", width: 390 }])("inspects node execution through the canonical Flower transcript ($theme, $width)", async ({ theme, width }) => {
  await page.viewport(width, 900);
  localStorage.setItem("redeven_ui_language_preference", "en-US");
  document.documentElement.classList.toggle("dark", theme === "dark");
  const stream = streamingFixture(32, 8);
  stream.replace({ ...stream.current(), queue: [] });
  stream.append("Final node evidence remains fully visible.");
  const coordinator = createFlowerComposerDraftCoordinator();
  const launch = vi.fn(stream.adapter.launchTurn), stop = vi.fn(stream.adapter.stopThread);
  const runtime: FlowerSurfaceAdapter = { ...stream.adapter, canMutate: false, launchTurn: launch, stopThread: stop,
    loadSettings: async () => withModelDirectoryFixture(await stream.adapter.loadSettings()),
    loadModelDirectory: async () => withModelDirectoryFixture(await stream.adapter.loadSettings()).model_directory!,
  };
  const node = { id: "work", title: "Inspect cluster health", kind: "task" as const };
  const [run, setRun] = createSignal<Run>({ id: "run", workflow_id: "flow", definition_version: 1, definition: { format: 2, title: "Inspection", goal: "Inspect", model: "fixture/model", working_directory: "/workspace", max_concurrent: 1, timeout_seconds: 600, allow_partial: false, nodes: [node] }, execution: [node], status: "running", revision: 1, context_revision: 1, scheduled_at: "2026-11-15T12:00:00Z", artifacts: [], contributions: [], attempts: [{ id: "attempt", node_id: "work", number: 1, state: "submitted", context_revision: 1, thread_id: stream.thread.thread_id }] });
  const host = document.createElement("div"); host.style.cssText = `width:${width}px;height:850px;display:flex;position:relative`; document.body.append(host);
  const dispose = render(() => <AutomationRunCanvas run={run()} storageKey="flower-run" t={key => automationText("en-US", key)} busy={false} canWrite onResume={() => {}} onFiles={() => {}} renderFlower={surface => <RunReadinessHost><FlowerSurface adapter={runtime} notify={vi.fn()} draftCoordinator={coordinator} presentation="companion" embeddedConversation={surface.embeddedConversation} engaged={surface.engaged} transcriptVisible={surface.transcriptVisible} /></RunReadinessHost>} />, host);
  onTestFinished(() => { dispose(); coordinator.dispose(); host.remove(); localStorage.clear(); document.documentElement.classList.remove("dark"); });
  await page.getByRole("button", { name: "Inspect cluster health", exact: true }).click();
  const transcript = () => document.querySelector<HTMLElement>(".automation-run-inspector .flower-chat-transcript")!;
  const tail = () => [...document.querySelectorAll<HTMLElement>('[data-flower-message-id="streaming-tail"] p')].at(-1)!;
  await expect.poll(() => tail()?.textContent).toContain("Final node evidence");
  await expect.poll(() => document.querySelector('.automation-run-inspector')?.getAttribute('data-floating-presence')).toBe('open');
  const assertTail = async () => {
    expect(transcript().scrollHeight).toBeGreaterThan(transcript().clientHeight);
    transcript().scrollTop = transcript().scrollHeight;
    await expect.poll(() => tail().getBoundingClientRect().bottom - transcript().getBoundingClientRect().bottom).toBeLessThanOrEqual(1);
    expect(transcript().clientHeight).toBeGreaterThan(150);
    expect(transcript().getBoundingClientRect().bottom).toBeLessThanOrEqual(document.querySelector('.automation-run-inspector')!.getBoundingClientRect().bottom);
  };
  await assertTail();
  await expect.poll(() => document.querySelector('.automation-run-inspector .flower-model-status-lane--conversation .flower-model-status-indicator')?.getBoundingClientRect().height ?? 0).toBeGreaterThan(0);
  const beforeWheel = transcript().scrollTop;
  await commands.automationWheel(".automation-run-inspector .flower-chat-transcript", -420);
  await expect.poll(() => transcript().scrollTop).toBeLessThan(beforeWheel - 100);
  expect(document.querySelectorAll('.automation-run-inspector [data-flower-activity-item-id]').length).toBeGreaterThan(0);
  expect(document.querySelector('.automation-run-inspector textarea')).toBeNull();
  expect(transcript().querySelector('[data-flower-message-arrival]')).toBeNull();
  const viewport = transcript();
  setRun(value => ({ ...structuredClone(value), revision: 2 }));
  await expect.poll(transcript).toBe(viewport);
  stream.append("\n\nNew live work is visible in the same Flower transcript.");
  await expect.poll(() => tail()?.textContent).toContain("New live work");
  const latest = () => document.querySelector<HTMLButtonElement>('.automation-run-inspector [data-flower-scroll-to-latest]');
  await expect.poll(latest).toBeTruthy();
  expect(latest()!.getAttribute('aria-label')).toBeTruthy();
  await userEvent.click(latest()!);
  await expect.poll(() => viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight).toBeLessThanOrEqual(1);
  await expect.poll(latest).toBeNull();
  await assertTail();
  const close = page.getByRole('button', { name: 'Close', exact: true }).last();
  await close.click();
  await expect.poll(() => document.querySelector('.automation-run-inspector')).toBeNull();
  await page.getByRole('button', { name: 'Inspect cluster health', exact: true }).click();
  await expect.poll(transcript).toBe(viewport);
  await assertTail();
  expect(launch).not.toHaveBeenCalled(); expect(stop).not.toHaveBeenCalled();
  await page.screenshot({ path: `__screenshots__/run-flower-${theme}-${width}.png` });
});

it("keeps review actions with the canonical transcript and isolates historical attempt output", async () => {
  await page.viewport(1440, 900);
  const base = adapter();
  const snapshots = [
    thread({ thread_id: "old-attempt", messages: [{ id: "old-message", role: "assistant", content: "Original attempt evidence.", status: "complete", created_at_ms: 1 }], turns: [] }),
    thread({ thread_id: "new-attempt", messages: [{ id: "new-message", role: "assistant", content: "Current attempt evidence.", status: "complete", created_at_ms: 2 }], turns: [] }),
  ];
  const load = vi.fn(async (id: string) => liveBootstrap(snapshots.find(item => item.thread_id === id)!));
  const surfaceMount = vi.fn();
  let releaseReadiness!: () => void;
  const readiness = new Promise<boolean>(resolve => { releaseReadiness = () => resolve(true); });
  const runtime: FlowerSurfaceAdapter = { ...base, canMutate: false, listThreads: async () => snapshots, loadThread: load };
  const node = { id: "work", title: "Inspect service", kind: "task" as const };
  const run: Run = { actions:{terminal:false, stop:true, contribute:true, retry:false, approve:["new"]}, id: "run", workflow_id: "flow", definition_version: 1, definition: { format: 2, title: "Inspection", goal: "Inspect", model: "provider/model", working_directory: "/workspace", max_concurrent: 1, timeout_seconds: 600, allow_partial: false, nodes: [node] }, status: "running", revision: 3, context_revision: 2, scheduled_at: "2026-11-15T12:00:00Z", artifacts: [], contributions: [], attempts: [
    { id: "old", node_id: "work", number: 1, state: "failed", invalidated: true, error: "The original attempt failed.", context_revision: 1, thread_id: "old-attempt" },
    { id: "new", node_id: "work", number: 2, state: "review", context_revision: 2, thread_id: "new-attempt" },
  ] };
  const coordinator = createFlowerComposerDraftCoordinator(), resume = vi.fn();
  const host = document.createElement("div"); host.style.cssText = "width:1440px;height:850px;display:flex;position:relative"; document.body.append(host);
  const dispose = render(() => <Suspense fallback={<p>Loading page</p>}><AutomationRunCanvas run={run} storageKey="attempt-review" t={key => automationText("en-US", key)} busy={false} canWrite onResume={resume} onFiles={() => {}} renderFlower={surface => { surfaceMount(); const [ready] = createResource(() => readiness); return <Show when={ready()}><FlowerSurface adapter={runtime} notify={vi.fn()} draftCoordinator={coordinator} presentation="companion" embeddedConversation={surface.embeddedConversation} engaged={surface.engaged} transcriptVisible={surface.transcriptVisible} /></Show>; }} /></Suspense>, host);
  onTestFinished(() => { dispose(); coordinator.dispose(); host.remove(); localStorage.clear(); });
  const retainedCanvas = host.querySelector(".automation-run-stage");
  await page.getByRole("button", { name: "Inspect service", exact: true }).click();
  await expect.element(page.getByText("Reading work…", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Loading page", { exact: true })).not.toBeInTheDocument();
  expect(host.querySelector(".automation-run-stage")).toBe(retainedCanvas);
  releaseReadiness();
  await expect.element(page.getByText("Current attempt evidence.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  expect(resume).toHaveBeenCalledWith("new");
  await page.getByRole("button", { name: "Attempt", exact: true }).click();
  await page.getByRole("menuitem", { name: /Attempt 1 · Failed/ }).click();
  await expect.element(page.getByText("Original attempt evidence.", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Current attempt evidence.", { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByText("The original attempt failed.", { exact: true })).toBeVisible();
  expect(document.querySelector(".automation-run-work-header .automation-status")?.getAttribute("data-state")).toBe("failed");
  await expect.element(page.getByRole("button", { name: "Resume", exact: true })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Attempt", exact: true }).click();
  await page.getByRole("menuitem", { name: /Attempt 2/ }).click();
  await expect.element(page.getByText("Current attempt evidence.", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Original attempt evidence.", { exact: true })).not.toBeInTheDocument();
  expect(surfaceMount).toHaveBeenCalledTimes(1);
  expect(host.querySelector(".automation-run-stage")).toBe(retainedCanvas);
  expect(base.launchTurn).not.toHaveBeenCalled(); expect(base.stopThread).not.toHaveBeenCalled();
});
