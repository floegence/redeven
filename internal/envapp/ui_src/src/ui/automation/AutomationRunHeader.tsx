import { For, Show, createSignal, onMount } from "solid-js";
import { Button, Popover } from "@floegence/floe-webapp-core/ui";
import { ArrowUpRight, ChevronLeft, Info, Pause, RefreshCw, X } from "lucide-solid";
import type { Run } from "./api";

export function AutomationRunHeader(props: {
  run: Run; locale: string; t: (key: string) => string;
  page: string; onPage: (page: string) => void;
  canOpenWorkflow?: boolean; onBack: () => void; onWorkflow: () => void;
  ready: boolean; busy: boolean; canWrite: boolean; refreshing: boolean;
  canStop?: boolean;
  onRefresh: () => void; onStop: () => void; onRetry: () => void;
}) {
  const [details, setDetails] = createSignal(false);
  let detailsTrigger: HTMLButtonElement | undefined;
  const date = () => new Date(props.run.scheduled_at);
  const fullTime = () => date().toLocaleString(props.locale, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short" });
  const closeDetails = () => { setDetails(false); detailsTrigger?.focus({ preventScroll: true }); };
  const Details = () => {
    let close: HTMLButtonElement | undefined;
    onMount(() => queueMicrotask(() => { if (details()) close?.focus({ preventScroll: true }); }));
    return <>
      <header><h2>{props.t("history.details")}</h2><Button ref={close} variant="ghost" size="icon" aria-label={props.t("close")} onClick={closeDetails}><X size={14} /></Button></header>
      <dl>
        <div><dt>{props.t("time")}</dt><dd><time dateTime={props.run.scheduled_at}>{fullTime()}</time></dd></div>
        <div><dt>{props.t("pinnedVersion")}</dt><dd>v{props.run.definition_version}</dd></div>
        <div class="automation-run-metadata-id"><dt>{props.t("history.id")}</dt><dd><code>{props.run.id}</code></dd></div>
      </dl>
    </>;
  };
  return <div class="automation-run-chrome" data-run-id={props.run.id}>
    <header class="automation-run-header">
      <Button variant="ghost" size="icon" class="automation-run-back" aria-label={props.t("history.back")} title={props.t("history.back")} onClick={props.onBack}><ChevronLeft size={18} /></Button>
      <h1 title={props.run.definition.title}>{props.run.definition.title}</h1>
      <div class="automation-run-identity">
        <time dateTime={props.run.scheduled_at} title={fullTime()}>{date().toLocaleDateString(props.locale, { month: "short", day: "numeric" })}<span aria-hidden="true">·</span>{date().toLocaleTimeString(props.locale, { hour: "2-digit", minute: "2-digit" })}</time>
        <span class="automation-status" data-state={props.run.status}>{props.t(`states.${props.run.status}`)}</span>
      </div>
      <div class="automation-run-actions">
        <Show when={props.run.actions?.stop}><Button variant="ghost" size="sm" disabled={!props.ready || props.busy || !(props.canStop ?? props.canWrite)} onClick={props.onStop}><Pause size={14} />{props.t("stop")}</Button></Show>
        <Show when={props.run.actions?.retry}><Button variant="secondary" size="sm" disabled={!props.ready || props.busy || !props.canWrite} onClick={props.onRetry}>{props.t("recovery.continue")}</Button></Show>
        <Button variant="ghost" size="icon" aria-label={props.t("refresh")} title={props.t("refresh")} disabled={!props.ready || props.refreshing} onClick={props.onRefresh}><RefreshCw size={15} /></Button>
        <Popover open={details()} onOpenChange={setDetails} placement="bottom-end" ariaLabel={props.t("history.details")} class="automation-run-metadata"
          trigger={binding => <Button {...binding} ref={detailsTrigger} variant="ghost" size="icon" aria-label={props.t("history.details")} title={props.t("history.details")}><Info size={16} /></Button>}>
          <Details />
        </Popover>
      </div>
    </header>
    <Show when={props.run.queue}>{q => <div class="automation-run-notice" role="status">{props.t('states.queued')} · #{q().ahead + 1} · {props.t('flow.capacity')} {q().capacity}</div>}</Show>
    <Show when={props.run.error || props.run.actions?.reason}><div class="automation-run-notice" role="status">
      <Show when={props.run.actions?.reason}>{reason => <span>{props.t((["capacity", "loopLimit", "effect", "exportStopped", "workspace"].includes(reason()) ? "runtime." : "recovery.") + reason())}</span>}</Show>
      <Show when={props.run.export_directory}><code>{props.run.export_directory}</code></Show>
    </div></Show>
    <div class="automation-run-section-bar">
      <nav class="automation-run-tabs" aria-label={props.t("history.instance")}>
        <For each={["execution", "context", "files", "usage"]}>{value => <Button variant="ghost" size="sm" aria-current={props.page === value ? "page" : undefined} onClick={() => props.onPage(value)}>
          {props.t(value === "execution" ? "history.process" : value === "files" ? "flow.files" : value === "usage" ? "usage.title" : "context")}
        </Button>}</For>
      </nav>
      <Show when={props.canOpenWorkflow !== false}><Button variant="ghost" size="sm" class="automation-run-open-workflow" aria-label={props.t("history.openWorkflow")} title={props.t("history.openWorkflow")} onClick={props.onWorkflow}><span>{props.t("history.openWorkflow")}</span><ArrowUpRight size={14} /></Button></Show>
    </div>
  </div>;
}
