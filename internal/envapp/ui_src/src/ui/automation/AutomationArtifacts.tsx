import { For, Show, createMemo, createSignal } from "solid-js";
import { Button, Dropdown } from "@floegence/floe-webapp-core/ui";
import { ArrowRight, ChevronDown, Download, FileText, History, RefreshCw } from "lucide-solid";
import type { RedevenLocale } from "../i18n";
import { FlowerIcon } from "../icons/FlowerIcon";
import { reportDocument, type Artifact, type Run, type RunSummary } from "./api";
import { automationArtifactMessages } from "./automationArtifactMessages";
import "./automation-artifacts.css";

export type AutomationArtifactsProps = {
  runs: RunSummary[];
  run?: Run;
  locale: RedevenLocale;
  busy: boolean;
  canDesign: boolean;
  t: (key: string) => string;
  onSelectRun: (id: string) => void;
  onRefresh: () => void;
  onDesign: () => void;
  onDownload: (runID: string, artifactID: string) => void;
};

function DeliveryIllustration() {
  return (
    <svg class="automation-delivery-illustration" viewBox="0 0 128 112" fill="none" aria-hidden="true">
      <path d="M26 25a7 7 0 0 1 7-7h48a7 7 0 0 1 7 7v66H33a7 7 0 0 1-7-7V25Z" fill="var(--automation-delivery-ink)" opacity=".09" transform="rotate(-9 57 55)" />
      <path d="M43 15h34l19 19v57a7 7 0 0 1-7 7H43a7 7 0 0 1-7-7V22a7 7 0 0 1 7-7Z" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <path d="M77 15v13a6 6 0 0 0 6 6h13" fill="var(--automation-delivery-ink)" fill-opacity=".1" stroke="var(--border)" stroke-width="1.5" />
      <rect x="47" y="40" width="18" height="18" rx="4" fill="var(--automation-delivery-ink)" opacity=".18" />
      <path d="M72 43h12m-12 8h9M48 68h35M48 77h28M48 86h17" stroke="var(--automation-delivery-ink)" stroke-opacity=".36" stroke-width="3" stroke-linecap="round" />
      <circle cx="97" cy="83" r="15" fill="var(--automation-delivery-accent)" />
      <path d="m90 83 5 5 9-10" stroke="var(--card)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export function AutomationArtifacts(props: AutomationArtifactsProps) {
  const copy = () => automationArtifactMessages[props.locale];
  const [selection, setSelection] = createSignal<{ run: string; artifact: string }>();
  const selectedArtifact = createMemo(() => {
    const run = props.run;
    if (!run) return undefined;
    const selected = selection();
    return (selected?.run === run.id ? run.artifacts.find((item) => item.id === selected.artifact) : undefined)
      ?? run.artifacts[0];
  });
  const artifactTitle = (artifact: Artifact) =>
    props.run?.definition.nodes.find((node) => node.id === artifact.node_id)?.title || props.t("kinds.render");
  const date = (value: string) => new Date(value).toLocaleString(props.locale, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
  const runLabel = (run: RunSummary) => `${date(run.scheduled_at)} · ${props.t(`states.${run.status}`)}`;
  const finished = () => ["completed", "failed", "partial", "canceled"].includes(props.run?.status ?? "");
  return (
    <section class="automation-delivery" aria-label={props.t("artifacts")}>
      <header class="automation-delivery-heading">
        <div>
          <h2>{props.t("artifacts")}</h2>
          <p>{copy().introduction}</p>
        </div>
        <Show when={props.runs.length > 0}>
          <div class="automation-delivery-actions">
            <Dropdown
              triggerAriaLabel={props.t("runs")}
              triggerClass="automation-delivery-run-trigger"
              trigger={<><History size={14} /><span>{props.run ? date(props.run.scheduled_at) : copy().selectRun}</span><ChevronDown size={13} /></>}
              value={props.run?.id}
              items={props.runs.map((run) => ({ id: run.id, label: runLabel(run) }))}
              onSelect={props.onSelectRun}
              disabled={props.busy}
              align="end"
            />
            <Button variant="ghost" size="icon" aria-label={props.t("refresh")} title={props.t("refresh")} disabled={props.busy} onClick={props.onRefresh}>
              <RefreshCw size={15} />
            </Button>
          </div>
        </Show>
      </header>
      <Show when={!props.run && props.runs.length > 0}>
        <div class="automation-delivery-runs">
          <h3>{copy().selectRun}</h3>
          <For each={props.runs}>
            {(run) => (
              <Button variant="ghost" class="automation-delivery-run" disabled={props.busy} onClick={() => props.onSelectRun(run.id)}>
                <span class="automation-delivery-run-icon"><History size={17} /></span>
                <span><strong>{date(run.scheduled_at)}</strong><small>{props.t("pinnedVersion")} {run.definition_version}</small></span>
                <span class="automation-status" data-state={run.status}>{props.t(`states.${run.status}`)}</span>
                <ArrowRight size={15} />
              </Button>
            )}
          </For>
        </div>
      </Show>
      <Show when={props.run || !props.runs.length}>
        <Show when={selectedArtifact()} fallback={
          <div class="automation-delivery-empty">
            <DeliveryIllustration />
            <h3>{props.t("noArtifacts")}</h3>
            <p>{!props.run ? copy().emptyDescription : finished() ? copy().finishedDescription : copy().pendingDescription}</p>
            <Show when={props.canDesign}>
              <Button variant="secondary" size="sm" disabled={props.busy} onClick={props.onDesign}>
                <FlowerIcon size={16} />{props.t("flower")}<ArrowRight size={14} />
              </Button>
            </Show>
          </div>
        }>
          {(artifact) => (
            <div class="automation-delivery-workspace">
              <aside class="automation-delivery-files" aria-label={copy().documents}>
                <header><h3>{copy().documents}</h3><span>{props.run!.artifacts.length}</span></header>
                <For each={props.run!.artifacts}>
                  {(item) => (
                    <Button variant="ghost" class="automation-delivery-file" aria-pressed={artifact().id === item.id} onClick={() => setSelection({ run: props.run!.id, artifact: item.id })}>
                      <span class="automation-delivery-file-icon"><FileText size={22} /></span>
                      <span><strong>{artifactTitle(item)}</strong><small>{item.invalidated ? props.t("invalidated") : item.media_type === "text/html" ? "HTML" : item.media_type}</small></span>
                    </Button>
                  )}
                </For>
                <div class="automation-delivery-run-note">
                  <span class="automation-status" data-state={props.run!.status}>{props.t(`states.${props.run!.status}`)}</span>
                  <time dateTime={props.run!.scheduled_at}>{date(props.run!.scheduled_at)}</time>
                </div>
              </aside>
              <article class="automation-delivery-document">
                <header>
                  <div><h3>{artifactTitle(artifact())}</h3><Show when={artifact().invalidated}><span class="automation-status" data-state="unknown">{props.t("invalidated")}</span></Show></div>
                  <Button variant="secondary" size="sm" disabled={props.busy} onClick={() => props.onDownload(props.run!.id, artifact().id)}>
                    <Download size={14} />{props.t("download")}
                  </Button>
                </header>
                <iframe title={props.t("artifacts")} sandbox="" referrerPolicy="no-referrer" srcdoc={reportDocument(artifact().content)} />
                <details class="automation-delivery-details">
                  <summary>{copy().details}<ChevronDown size={13} /></summary>
                  <dl>
                    <div><dt>{props.t("basis")}</dt><dd>{artifact().context_revision}</dd></div>
                    <div><dt>SHA-256</dt><dd><code>{artifact().digest}</code></dd></div>
                  </dl>
                </details>
              </article>
            </div>
          )}
        </Show>
      </Show>
    </section>
  );
}
