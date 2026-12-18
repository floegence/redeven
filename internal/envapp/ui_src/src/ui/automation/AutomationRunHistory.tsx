import { For, Show, createMemo } from "solid-js";
import { Button } from "@floegence/floe-webapp-core/ui";
import { ChevronLeft, ChevronRight, History, LoaderCircle, Play, RefreshCw } from "lucide-solid";
import { numbers } from "./runUsage";
import type { GlobalRunSummary, RunSummary } from "./api";

export function AutomationRunHistory(props: {
  runs: (RunSummary | GlobalRunSummary)[];
  global?: boolean;
  filtered?: boolean;
  locale: string;
  t: (key: string) => string;
  ready: boolean;
  loading: boolean;
  loaded: boolean;
  error: string;
  opening: string;
  page: number;
  hasNext: boolean;
  canRun: boolean;
  actionLabel?: string;
  onOpen: (id: string) => void;
  onRefresh: () => void;
  onPage: (direction: -1 | 1) => void;
  onRun: () => void;
}) {
  const formatter = createMemo(() => numbers(props.locale));
  const summary = (run: RunSummary) => {
    const usage = run.usage;
    if (!usage || (usage.partial && usage.input === '0')) return '—';
    const fmt = formatter();
    return fmt.short(usage.input) + (usage.partial ? '*' : '') + ' · ' + fmt.rate(usage);
  };
  const date = (value: string) => new Date(value).toLocaleDateString(props.locale, { year: "numeric", month: "short", day: "numeric" });
  const time = (value: string) => new Date(value).toLocaleTimeString(props.locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return <section class="automation-history" aria-label={props.t("runs")}>
    <Show when={!props.global}><header class="automation-history-heading">
      <h2>{props.t("runs")}</h2>
      <Button variant="ghost" size="icon" aria-label={props.t("refresh")} disabled={!props.ready || props.loading} onClick={props.onRefresh}><RefreshCw size={15} /></Button>
    </header></Show>
    <Show when={props.error}><div class="automation-history-error" role="alert"><p>{props.error}</p><Button variant="secondary" size="sm" disabled={!props.ready || props.loading} onClick={props.onRefresh}>{props.t("refresh")}</Button></div></Show>
    <Show when={props.loaded} fallback={<Show when={!props.error}><p class="automation-history-pending" role="status">{props.t("history.loading")}</p></Show>}>
      <Show when={props.runs.length} fallback={<div class="automation-empty"><History size={30} /><h3>{props.t(props.filtered ? "history.noMatches" : "noRuns")}</h3><Show when={props.canRun}><Button variant="secondary" size="sm" onClick={props.onRun}><Play size={14} />{props.actionLabel ?? props.t("run")}</Button></Show></div>}>
        <div class="automation-history-table" classList={{"au-history":!props.global}} role="list" aria-label={props.t("runs")} aria-busy={props.loading}>
          <div class="automation-history-columns" aria-hidden="true"><span>{props.t(props.global ? "workflow" : "history.instance")}</span><span>{props.t(props.global ? "history.started" : "history.status")}</span><span>{props.t(props.global ? "history.status" : "history.version")}</span><Show when={!props.global}><span>{props.t("usage.column")}</span></Show><span /></div>
          <For each={props.runs}>{run => <div role="listitem"><button type="button" class="automation-history-row" data-run-id={run.id} aria-busy={props.opening === run.id} disabled={!props.ready} onClick={() => props.onOpen(run.id)}>
            <Show when={props.global} fallback={<><span class="automation-history-identity"><span class="automation-history-time"><time dateTime={run.scheduled_at}>{date(run.scheduled_at)}</time><span>{time(run.scheduled_at)}</span></span><Show when={run.usage}><span class="au-mobile">{summary(run)}</span></Show><code title={run.id}>{run.id}</code></span>
            <span class="automation-status" data-state={run.status}>{props.t(`states.${run.status}`)}</span>
            <span class="automation-history-version" aria-label={`${props.t("history.version")} ${run.definition_version}`}>v{run.definition_version}</span><span class="au-wide">{summary(run)}</span></>}>
              <span class="automation-history-identity"><strong class="automation-history-title">{"workflow_title" in run ? run.workflow_title : ""}</strong><span class="automation-history-subtitle"><code title={run.id}>{run.id.slice(0, 12)}</code><span>v{run.definition_version}</span></span></span>
              <span class="automation-history-started"><time dateTime={run.scheduled_at}>{date(run.scheduled_at)}</time><span>{time(run.scheduled_at)}</span></span>
              <span class="automation-status" data-state={run.status}>{props.t(`states.${run.status}`)}</span>
            </Show>
            <Show when={props.opening === run.id} fallback={<ChevronRight size={16} class="automation-history-arrow" />}><LoaderCircle size={16} class="automation-history-spinner" /></Show>
          </button></div>}</For>
        </div>
      </Show>
    </Show>
    <Show when={props.page > 0 || props.hasNext}><nav class="automation-history-pagination" aria-label={props.t("runs")}>
      <Button variant="ghost" size="sm" disabled={!props.ready || props.loading || props.page === 0} onClick={() => props.onPage(-1)}><ChevronLeft size={14} />{props.t("history.newer")}</Button>
      <span>{props.t("history.page")} {props.page + 1}</span>
      <Button variant="ghost" size="sm" disabled={!props.ready || props.loading || !props.hasNext} onClick={() => props.onPage(1)}>{props.t("history.older")}<ChevronRight size={14} /></Button>
    </nav></Show>
  </section>;
}
