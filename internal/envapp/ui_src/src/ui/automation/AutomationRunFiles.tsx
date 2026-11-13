import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { Button, Dropdown } from "@floegence/floe-webapp-core/ui";
import {
  ArrowUp,
  ChevronDown,
  Download,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
} from "lucide-solid";
import { base, request, type Run, type RunSummary } from "./api";
import { fetchSessionHTTP } from "../services/sessionHTTP";

type Entry = {
  path: string;
  directory: boolean;
  size: number;
  modified: string;
};
export function AutomationRunFiles(props: {
  ready?: boolean;
  onPreview?: (path: string) => void;
  runs: RunSummary[];
  run?: Run;
  t: (key: string) => string;
  onSelect: (id: string) => void;
  onOpen?: (path: string) => void;
}) {
  const [path, setPath] = createSignal("");
  const [files, setFiles] = createStore<Entry[]>([]);
  const [error, setError] = createSignal("");
  const [loading, setLoading] = createSignal(false);
  const [revision, setRevision] = createSignal(0);
  const [visibleCount, setVisibleCount] = createSignal(200);
  const runID = createMemo(() => props.run?.id);
  createEffect(on(runID, () => { setPath(""); setError(""); }));
  createEffect(on([runID, path], () => setVisibleCount(200)));
  createEffect(() => {
    const id = props.run?.id,
      directory = path();
    void revision();
    if (
      !id ||
      !props.run?.directory ||
      props.ready === false ||
      !props.run.workspace_ready
    ) {
      setFiles(reconcile([])); setError(""); setLoading(false);
      return;
    }
    const controller = new AbortController();
    let current = true,
      pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      setLoading(true);
      try {
        const values = await request<Entry[]>(
          `/runs/${id}/files`,
          { path: directory },
          controller.signal,
        );
        if (current) {
          setFiles(reconcile(
            values.sort(
              (a, b) =>
                Number(b.directory) - Number(a.directory) ||
                a.path.localeCompare(b.path),
            ),
            { key: "path" },
          ));
          setError("");
        }
      } catch (error) {
        if (current) setError(String(error));
      } finally {
        pending = false;
        if (current) setLoading(false);
      }
    };
    void refresh();
    const timer = [
      "completed",
      "failed",
      "partial",
      "canceled",
      "skipped",
    ].includes(props.run?.status ?? "")
      ? undefined
      : setInterval(() => void refresh(), 4000);
    onCleanup(() => {
      current = false;
      controller.abort();
      clearInterval(timer);
    });
  });
  const download = async (entry: Entry) => {
    try {
      const response = await fetchSessionHTTP(
        `${base}/runs/${props.run!.id}/file`,
        { method: "POST", body: JSON.stringify({ path: entry.path }) },
      );
      if (!response.ok) throw new Error(await response.text());
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = entry.path.split("/").at(-1)!;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setError(String(error));
    }
  };
  return (
    <section class="automation-run-files">
      <header>
        <h2>{props.t("flow.files")}</h2>
        <div>
          <Show when={props.runs.length}>
            <Dropdown
              triggerAriaLabel={props.t("runs")}
              trigger={
                <>
                  <span>
                    {props.run
                      ? new Date(props.run.scheduled_at).toLocaleString()
                      : props.t("runs")}
                  </span>
                  <ChevronDown size={13} />
                </>
              }
              items={props.runs.map((run) => ({
                id: run.id,
                label: new Date(run.scheduled_at).toLocaleString(),
              }))}
              onSelect={props.onSelect}
            />
          </Show>
          <Button
            variant="ghost"
            size="icon"
            aria-label={props.t("refresh")}
            disabled={props.ready === false || loading()}
            onClick={() => setRevision((n) => n + 1)}
          >
            <RefreshCw size={15} />
          </Button>
        </div>
      </header>
      <Show when={props.run?.directory}>
        <nav>
          <Button
            variant="ghost"
            size="icon"
            disabled={props.ready === false || !path()}
            aria-label={props.t("flow.parentDirectory")}
            onClick={() => setPath(path().split("/").slice(0, -1).join("/"))}
          >
            <ArrowUp size={15} />
          </Button>
          <span title={props.run?.directory}>
            {path() || props.run?.directory}
          </span>
          <Show when={props.onOpen}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                props.onOpen?.(`${props.run!.directory}/${path()}`)
              }
            >
              <FolderOpen size={15} />
              {props.t("flow.openFiles")}
            </Button>
          </Show>
        </nav>
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <Show
        when={files.length}
        fallback={
          <div class="automation-files-empty" aria-busy={loading()}>
            <FolderOpen size={30} />
            <p>{props.t(loading() ? "waiting" : "flow.noFiles")}</p>
          </div>
        }
      >
        <div class="automation-files-list">
          <For each={files.slice(0, visibleCount())}>
            {(entry) => (
              <div class="automation-file-row">
                <button
                  type="button"
                  class="automation-file-open"
                  disabled={props.ready === false}
                  onClick={() =>
                    entry.directory
                      ? setPath(entry.path)
                      : props.onPreview
                        ? props.onPreview(
                            `${props.run!.directory}/${entry.path}`,
                          )
                        : void download(entry)
                  }
                >
                  <span class="automation-file-symbol">
                    {entry.directory ? (
                      <Folder size={20} />
                    ) : (
                      <FileText size={20} />
                    )}
                  </span>
                  <strong>{entry.path.split("/").at(-1)}</strong>
                </button>
                <span>
                  {entry.directory
                    ? ""
                    : `${Math.max(1, Math.ceil(entry.size / 1024))} KB`}
                </span>
                <span>
                  {new Date(entry.modified).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <Show when={!entry.directory}>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`${props.t("download")} ${entry.path.split("/").at(-1)}`}
                    disabled={props.ready === false}
                    onClick={() => void download(entry)}
                  >
                    <Download size={14} />
                  </Button>
                </Show>
              </div>
            )}
          </For>
          <Show when={files.length > visibleCount()}>
            <div class="automation-files-more">
              <Button variant="ghost" onClick={() => setVisibleCount(value => value + 200)}>
                {props.t("flow.moreFiles")}
              </Button>
            </div>
          </Show>
        </div>
      </Show>
    </section>
  );
}
