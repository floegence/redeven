import { Show, createEffect, createSignal, useContext } from "solid-js";
import { FlowerTaskFilePreview, type FlowerTaskFilePreviewSource } from "../../../../../flower_ui/src/FlowerTaskFilePreview";
import { taskFilesEnUS, type TaskFilesCopy } from "../../../../../flower_ui/src/taskFilesCopy";
import { FlowerTaskFilePreviewContent } from "../flower/FlowerTaskFilePreviewContent";
import { DownloadContext } from "../downloads/DownloadContext";
import { loadFlowerTaskFile } from "../downloads/flowerTaskFileDownload";
import { useI18n } from "../i18n";
import { readAutomationFile, downloadAutomationFile, type AutomationFileTarget } from "./automationFiles";
export type { AutomationFileTarget } from "./automationFiles";

/** Run identity, rather than a machine path, follows previews and download retries. */
export function AutomationFilePreview(props: { target?: AutomationFileTarget; onClose: () => void }) {
  const i18n = useI18n();
  const downloads = useContext(DownloadContext);
  const copy = () => Object.fromEntries(Object.keys(taskFilesEnUS).map(key => [key, i18n.t(("flowerSurface.taskFiles." + key) as Parameters<typeof i18n.t>[0])])) as TaskFilesCopy;
  const [source, setSource] = createSignal<FlowerTaskFilePreviewSource>();
  const [downloadID, setDownloadID] = createSignal<string>();
  createEffect(() => {
    const target = props.target;
    setDownloadID(undefined);
    setSource(target ? { id: target.runID + ":" + target.path, name: target.path.split("/").at(-1) || "file", location: target.location, mimeType: "",
      load: (signal, read) => loadFlowerTaskFile(target.path, offset => readAutomationFile(target, offset, signal), signal, read),
      download: downloads ? () => setDownloadID(downloadAutomationFile(downloads, target)) : undefined,
    } : undefined);
  });
  const task = () => downloads?.tasks().find(item => item.id === downloadID());
  return <Show when={source()} keyed>{value => <FlowerTaskFilePreview source={value} copy={copy()} onClose={props.onClose}
    downloading={Boolean(task() && !["completed", "failed", "canceled"].includes(task()!.status))}
    actionError={task()?.error?.title} renderContent={FlowerTaskFilePreviewContent} />}</Show>;
}
