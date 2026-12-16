import { isHTMLFile } from '../../../../../flower_ui/src/preview/filePreviewPolicy';
import { loadFlowerTaskFile, openFlowerTaskFile, type FlowerTaskFileChunk } from "../downloads/flowerTaskFileDownload";
import type { DownloadManager } from "../downloads/types";
import type { FlowerSurfaceAdapter } from "../../../../../flower_ui/src";
import { request, type Run } from "./api";

import { selectFileLinkTarget, type FilePreviewLocation } from '../../../../../flower_ui/src/preview/fileLinkTarget';

export type AutomationFileTarget = { runID: string; path: string; location?: FilePreviewLocation; projectID?: string };
export type PreviewRunFile = (path: string, location?: FilePreviewLocation) => void;
export const readAutomationFile = (target: AutomationFileTarget, offset: number, signal: AbortSignal) =>
  request<FlowerTaskFileChunk>(`/runs/${target.runID}/file-content`, { path: target.path, offset }, signal, target.projectID);

export function downloadAutomationFile(manager: DownloadManager, selected: AutomationFileTarget) {
  const target = { ...selected };
  return manager.enqueue({ origin: "file_preview", entryKind: "file", source: {
    kind: "automation_file", runID: target.runID, path: target.path, name: target.path.split("/").at(-1) || "file",
    open: signal => openFlowerTaskFile(offset => readAutomationFile(target, offset, signal), signal),
  } });
}


// These aliases are navigation facts only. The run endpoint reauthorizes the
// owner and opens the relative path through its retained workspace handle.
export function automationRelativePath(run: Pick<Run, "directory" | "previous_directory">, path: string): string | undefined {
  for (const root of [run.directory, run.previous_directory]) {
    if (!root || path !== root && !path.startsWith(root + "/")) continue;
    const relative = path.slice(root.length + 1);
    if (relative.split("/").some(part => part === ".." || part === ".") || [...relative].some(char => char === '\\' || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return undefined;
    return relative;
  }
  return undefined;
}

export function automationFileNavigation(
  run: () => Run,
  defaults: Pick<FlowerSurfaceAdapter, "loadMessageFile" | "openMessageFile">,
  actions: { onPreview?: PreviewRunFile; onOpenDirectory?: (path: string) => void },
  projectID?: string,
): Pick<FlowerSurfaceAdapter, "loadMessageFile" | "openMessageFile"> {
  const { loadMessageFile, openMessageFile } = defaults;
  return {
    loadMessageFile: async input => {
      const current = run(), path = automationRelativePath(current, input.path);
      if (path === undefined) {
        if (!loadMessageFile) throw new Error("File preview is unavailable.");
        return loadMessageFile(input);
      }
      const target = { runID: current.id, path, projectID };
      const blob = await loadFlowerTaskFile(path, offset => readAutomationFile(target, offset, input.signal), input.signal, input);
      // Flower's inline HTML contract consumes inert source, never a document URL.
      return isHTMLFile(path) ? blob.slice(0, blob.size, 'text/plain') : blob;
    },
    openMessageFile: async input => {
      input.signal?.throwIfAborted();
      const current = run();
      const path = automationRelativePath(current, input.path);
      if (path === undefined) {
        if (!openMessageFile) throw new Error("File preview is unavailable.");
        return openMessageFile(input);
      }
      if (input.action === "reveal" || input.kind === "directory") actions.onOpenDirectory?.(input.kind === "directory" ? path : path.split("/").slice(0, -1).join("/"));
      else {
        const signal = input.signal ?? new AbortController().signal;
        const literalPath = input.literalPath && automationRelativePath(current, input.literalPath);
        const target = await selectFileLinkTarget({path, literalPath, location: input.location}, async literal => {
          await readAutomationFile({ runID: current.id, path: literal, projectID }, 0, signal);
        });
        signal.throwIfAborted();
        if (run().id !== current.id) return;
        if (target.location) actions.onPreview?.(target.path, target.location);
        else actions.onPreview?.(target.path);
      }
    },
  };
}
