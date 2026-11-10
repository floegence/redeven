import "../../index.css";
import "../flower-feature.css";
import { render } from "solid-js/web";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { FlowerSurface } from "../../../../../flower_ui/src";
import type { FlowerSurfaceAdapter } from "../../../../../flower_ui/src/contracts/flowerSurfaceContracts";
import { withModelDirectoryFixture } from "../../../../../flower_ui/testing/modelDirectoryFixture";
import { createLocalizedFlowerSurfaceCopy } from "../../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy";
import {
  adapter,
  thread,
  liveBootstrap,
} from "../FlowerSurface.navigation.testHarness";
import { I18nProvider, useI18n, type EnvAppTranslationKey } from "../i18n";
import type { EnvAIPageProps } from "../pages/EnvAIPage";
import EnvAutomationPage from "../pages/EnvAutomationPage";
import { starterDefinition } from "./templates";
import { automationText } from "./messages";

let runtime: FlowerSurfaceAdapter;
let mounts = 0;
vi.mock("../pages/EnvAIPage", () => ({
  EnvAIPage: (props: EnvAIPageProps) => {
    mounts++;
    const i18n = useI18n();
    return (
      <FlowerSurface
        draftCoordinator={props.draftCoordinator}
        presentation={props.presentation}
        engaged={props.engaged}
        transcriptVisible={props.transcriptVisible}
        embeddedConversation={props.embeddedConversation}
        adapter={runtime}
        notify={vi.fn()}
        copy={createLocalizedFlowerSurfaceCopy({
          locale: i18n.locale(),
          t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
          tn: (key, count, params) =>
            i18n.tn(key as EnvAppTranslationKey, count, params),
        })}
      />
    );
  },
}));
vi.mock("../pages/EnvContext", () => ({
  useEnvContext: () => ({
    env: () => ({ permissions: { can_write: true, can_execute: true } }),
    env_id: () => "automation-flower-acceptance",
  }),
}));
vi.mock("../services/filesystemPicker", () => ({
  useEnvFilesystemPicker: () => ({}),
}));
vi.mock("../services/sessionHTTP", () => ({
  fetchSessionHTTP: vi.fn(),
  fetchSessionJSON: async (path: string) => {
    const definition = starterDefinition(
      "news",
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
    if (path.endsWith("/options"))
      return {
        models: [{ id: "provider/model", label: "Research model" }],
        default_directory: "/work",
      };
    if (path.endsWith("/workflows")) return [workflow];
    if (path.endsWith("/workflows/news")) return workflow;
    if (path.endsWith("/runs")) return [];
    if (path.endsWith("/designer")) return { thread_id: "news-design" };
    throw new Error(path);
  },
}));

it.each(["light", "dark"])(
  "embeds the real Flower conversation and retains its editor in the %s canvas",
  async (theme) => {
    await page.viewport(1440, 1000);
    localStorage.setItem("redeven_ui_language_preference", "zh-CN");
    document.documentElement.classList.toggle("dark", theme === "dark");
    const snapshot = thread({
      thread_id: "news-design",
      title: "新闻日报",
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
          <EnvAutomationPage />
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
      .getByRole("button", { name: /新闻日报/ })
      .last()
      .click();
    await page
      .getByRole("button", { name: "用 Flower 设计", exact: true })
      .click();
    await expect
      .element(page.getByText("日报流程已经准备好了。", { exact: true }))
      .toBeVisible();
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
    await page
      .getByRole("button", { name: "关闭", exact: true })
      .last()
      .click();
    await page
      .getByRole("button", { name: "用 Flower 设计", exact: true })
      .click();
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
  },
);
