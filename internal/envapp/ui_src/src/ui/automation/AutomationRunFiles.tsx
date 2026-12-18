import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, useContext } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { Button } from "@floegence/floe-webapp-core/ui";
import {
  ArrowUp,
  Download,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
} from "lucide-solid";
import { request, type Run } from "./api";
import { DownloadContext } from "../downloads/DownloadContext";
import { AutomationFilePreview } from "./AutomationFilePreview";
import { downloadAutomationFile, type AutomationFileTarget } from "./automationFiles";

type Entry = {
  path: string;
  directory: boolean;
  size: number;
  modified: string;
};
export function AutomationRunFiles(props: {
  projectID?: string;
  ready?: boolean;
  active?: boolean;
  initialPath?: string;
  onPreview?: (path: string) => void;
  run?: Run;
  t: (key: string) => string;
  onOpen?: (path: string) => void;
}) {
  const downloads = useContext(DownloadContext);
  const [preview, setPreview] = createSignal<AutomationFileTarget>();
  const [path, setPath] = createSignal("");
  const [files, setFiles] = createStore<Entry[]>([]);
  const [error, setError] = createSignal("");
  const [loading, setLoading] = createSignal(false);
  const [revision, setRevision] = createSignal(0);
  const [visibleCount, setVisibleCount] = createSignal(200);
  const runID = createMemo(() => props.run?.id);
  createEffect(on(() => [runID(), props.initialPath], () => { setPath(props.initialPath ?? ""); setError(""); setPreview(undefined); }));
  createEffect(on([runID, path], () => setVisibleCount(200)));
  createEffect(() => {
    if (props.active === false) return;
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
          props.projectID,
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
  const download = (entry: Entry) => {
    if (downloads && props.run) downloadAutomationFile(downloads, { runID: props.run.id, path: entry.path, projectID: props.projectID });
  };
  return (
    <section class="automation-run-files">
      <header>
        <h2>{props.t("flow.files")}</h2>
        <div>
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
                        ? props.onPreview(entry.path)
                        : setPreview({ runID: props.run!.id, path: entry.path, projectID: props.projectID })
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
                <Show when={!entry.directory && downloads}>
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
      <AutomationFilePreview target={preview()} onClose={() => setPreview(undefined)} />
    </section>
  );
}
