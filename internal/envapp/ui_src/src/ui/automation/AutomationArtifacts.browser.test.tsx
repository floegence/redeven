import "../../index.css";
import "./automation.css";
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import axe from "axe-core";
import { AutomationArtifacts } from "./AutomationArtifacts";
import { automationText } from "./messages";
import { starterDefinition } from "./templates";
import type { Run } from "./api";

let dispose: (() => void) | undefined;
let host: HTMLDivElement;
afterEach(() => {
  dispose?.();
  host?.remove();
  document.documentElement.classList.remove("dark");
});

function mountHost() {
  host = document.createElement("div");
  host.className = "automation-workspace";
  host.style.cssText = "width:1200px;height:850px";
  document.body.append(host);
}
const t = (key: string) => automationText("zh-CN", key);
function completedRun(): Run {
  return {
    id: "news-today", workflow_id: "news", definition_version: 2, revision: 4,
    definition: starterDefinition("news", t, "provider/model", "/work"),
    status: "completed", context_revision: 3, scheduled_at: "2026-11-10T16:00:00Z",
    attempts: [], contributions: [], artifacts: [
      {
        id: "report", node_id: "report", media_type: "text/html", context_revision: 3,
        digest: "d2f488db13da596cde100f9b33b0f4213ecf25e2197949bc2f27341e09542314",
        content: "<h1>今日科技日报</h1><p>原始资料中的关键进展</p>",
      },
      {
        id: "coverage", node_id: "coverage", media_type: "text/html", context_revision: 2,
        invalidated: true, digest: "old-digest", content: "<h1>Coverage</h1>",
      },
    ],
  };
}

it.each(["light", "dark"])("presents the %s empty delivery page without execution actions", async (theme) => {
  await page.viewport(1200, 850);
  if (theme === "dark") document.documentElement.classList.add("dark");
  mountHost();
  const design = vi.fn();
  dispose = render(() => <AutomationArtifacts runs={[]} locale="zh-CN" busy={false} canDesign t={t} onSelectRun={() => {}} onRefresh={() => {}} onDesign={design} onDownload={() => {}} />, host);
  await expect.element(page.getByRole("heading", { name: t("noArtifacts") })).toBeVisible();
  await expect.element(page.getByRole("button", { name: t("run"), exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: t("runs"), exact: true })).not.toBeInTheDocument();
  await page.getByRole("button", { name: t("flower"), exact: true }).click();
  expect(design).toHaveBeenCalledOnce();
  const results = await axe.run(host, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
  expect(results.violations).toEqual([]);
  await page.screenshot({ element: host, path: `__screenshots__/delivery-empty-${theme}.png` });
  await page.viewport(390, 850);
  host.style.width = "390px";
  expect(host.scrollWidth).toBeLessThanOrEqual(390);
  await page.screenshot({ element: host, path: `__screenshots__/delivery-empty-${theme}-390.png` });
});

it.each(["light", "dark"])("retains %s document selection during refresh and isolates HTML preview", async (theme) => {
  await page.viewport(1200, 850);
  if (theme === "dark") document.documentElement.classList.add("dark");
  mountHost();
  const initial = completedRun();
  initial.artifacts[0].content = '<!doctype html><html lang="zh-CN"><style>body{font:15px/1.8 system-ui;padding:32px;color:#242424;background:#faf9f6}small{color:#67675f}h1{font-size:30px}article{border-top:1px solid #ddd8ca;padding:16px 0}</style><small>2026.11.10 · 每日精选</small><h1>今日科技日报</h1><p>从原始资料中整理值得关注的进展。</p><article><h2>开源生态持续演进</h2><p>本节呈现已经核验的主要进展、影响与原始来源。</p></article><article><h2>人工智能研究动态</h2><p>本节保留研究结论及其适用范围，便于进一步阅读。</p></article></html>';
  const [run, setRun] = createSignal(initial);
  const download = vi.fn();
  dispose = render(() => <AutomationArtifacts runs={[run()]} run={run()} locale="zh-CN" busy={false} canDesign t={t} onSelectRun={() => {}} onRefresh={() => {}} onDesign={() => {}} onDownload={download} />, host);
  const iframe = host.querySelector("iframe")!;
  expect(iframe.getAttribute("sandbox")).toBe("");
  expect(iframe.referrerPolicy).toBe("no-referrer");
  expect(iframe.srcdoc).toContain("default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'");
  await page.getByRole("button", { name: t("download"), exact: true }).click();
  expect(download).toHaveBeenCalledWith("news-today", "report");
  await page.screenshot({ element: host, path: `__screenshots__/delivery-documents-${theme}.png` });
  const files = host.querySelectorAll<HTMLButtonElement>(".automation-delivery-file");
  files[1].click();
  await expect.poll(() => iframe.srcdoc).toContain("Coverage");
  setRun({ ...run(), revision: 5, artifacts: [...run().artifacts] });
  await expect.poll(() => iframe.srcdoc).toContain("Coverage");
  setRun({ ...run(), id: "news-yesterday" });
  await expect.poll(() => iframe.srcdoc).toContain("今日科技日报");
  const results = await axe.run(host, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
  expect(results.violations).toEqual([]);
  const detail = host.querySelector<HTMLDetailsElement>(".automation-delivery-details")!;
  (detail.querySelector("summary") as HTMLElement).click();
  await page.screenshot({ element: host, path: `__screenshots__/delivery-details-${theme}.png` });
  expect(detail.open).toBe(true);
  await page.viewport(390, 850);
  host.style.width = "390px";
  expect(host.scrollWidth).toBeLessThanOrEqual(390);
  await page.screenshot({ element: host, path: `__screenshots__/delivery-documents-${theme}-390.png` });
});
