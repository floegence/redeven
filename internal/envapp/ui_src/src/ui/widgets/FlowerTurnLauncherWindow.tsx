import { useLayout } from '@floegence/floe-webapp-core';
import { Show, createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import {
  FlowerTurnLauncherPanel as SharedFlowerTurnLauncherPanel,
  FlowerTurnLauncherWindow as SharedFlowerTurnLauncherWindow,
  type FlowerTurnLauncherSubmitInput,
  type FlowerTurnLauncherPanelProps,
} from '../../../../../flower_ui/src/FlowerTurnLauncherWindow';
import type { FlowerTurnLauncherIntent } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import '../flower-feature.css';
import type {
  FlowerTurnLauncherContextAction,
  FlowerTurnLauncherContextChip,
} from '../../../../../flower_ui/src/flowerTurnLauncherCopy';
import {
  describeFilePreview,
  FALLBACK_TEXT_FILE_PREVIEW_DESCRIPTOR,
  isLikelyTextContent,
  type FilePreviewDescriptor,
} from '../utils/filePreview';
import { basenameFromPath, fileItemFromPath } from '../utils/filePreviewItem';
import { TEXT_PAGE_BYTES, textPageBytes } from '../../../../../flower_ui/src/preview/filePreviewPolicy';
import { getRedevenFilePreviewReadPlan } from '../file-preview/readPlan';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { createFlowerTurnLauncherCopy } from '../flower/turnLauncherCopy';
import { createLocalizedFlowerSurfaceCopy } from '../../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { useFilePreviewContext } from './FilePreviewContext';
import { FlowerContextPreviewWindow, type FlowerContextPreviewState } from './FlowerContextPreviewWindow';
import { PreviewWindow } from './PreviewWindow';
import { RemoteFileBrowser } from './RemoteFileBrowser';
import { REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS } from '../workbench/surface/workbenchWheelInteractive';
import { useEnvAppFloatingWindowStack } from '../context/EnvAppFloatingWindowStackContext';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { desktopWindowChromeBridge } from '../services/desktopWindowChrome';
import { createAskFlowerWindowViewportInsets } from '../../../../../../desktop/src/shared/askFlowerWindowViewport';
import { captureManualScreenshot, type ManualScreenshotSource } from '../../../../../flower_ui/src/manualScreenshot';

const INLINE_TEXT_PREVIEW_MAX_CHARS = 120_000;
const FLOWER_TURN_LAUNCHER_STACK_ID = 'flower-turn-launcher';

type FlowerTurnLauncherWindowProps = Readonly<{
  open: boolean;
  intent: FlowerTurnLauncherIntent | null;
  anchor?: { x: number; y: number } | null;
  placement?: 'window' | 'panel';
  draft?: string;
  onDraftChange?: (draft: string) => void;
  onLockedChange?: (locked: boolean) => void;
  autoFocus?: boolean;
  modelSource?: FlowerTurnLauncherPanelProps['modelSource'];
  screenshot?: FlowerTurnLauncherPanelProps['screenshot'];
  screenshotSource?: () => ManualScreenshotSource | undefined;
  externalScreenshot?: () => ((signal: AbortSignal) => Promise<File>) | undefined;
  onClose: () => void;
  onSubmit: (input: FlowerTurnLauncherSubmitInput) => Promise<void>;
}>;

type ContextBrowserState = Readonly<{
  path: string;
  title: string;
  subtitle: string;
}>;

function trimPreviewBody(content: string): { body: string; truncated: boolean } {
  if (content.length <= INLINE_TEXT_PREVIEW_MAX_CHARS) {
    return { body: content, truncated: false };
  }
  return {
    body: content.slice(0, INLINE_TEXT_PREVIEW_MAX_CHARS),
    truncated: true,
  };
}

function fileItemForContextPreview(path: string, name: string | undefined, fallbackTitle: string): FileItem {
  const normalizedPath = String(path ?? '').trim() || name || fallbackTitle;
  return fileItemFromPath(normalizedPath, String(name ?? '').trim() || basenameFromPath(normalizedPath));
}

function revokeContextPreviewResources(preview: FlowerContextPreviewState | null) {
  const objectUrl = String(preview?.objectUrl ?? '').trim();
  if (!objectUrl) return;
  URL.revokeObjectURL(objectUrl);
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer()) as Uint8Array<ArrayBuffer>;
  }

  if (typeof FileReader !== 'undefined') {
    return await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read file.'));
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(new Uint8Array(reader.result) as Uint8Array<ArrayBuffer>);
          return;
        }
        reject(new Error('Failed to read file.'));
      };
      reader.readAsArrayBuffer(blob);
    });
  }

  return new Uint8Array(await new Response(blob).arrayBuffer()) as Uint8Array<ArrayBuffer>;
}


function contextPreviewStateForText(params: {
  title: string;
  subtitle: string;
  item: FileItem;
  text: string;
  snapshot?: boolean;
  helper?: string;
  actionLabel?: string;
  onAction?: () => void;
}): FlowerContextPreviewState {
  return {
    title: params.title,
    subtitle: params.subtitle,
    item: params.item,
    descriptor: FALLBACK_TEXT_FILE_PREVIEW_DESCRIPTOR,
    text: params.text,
    snapshot: params.snapshot,
    helper: params.helper,
    actionLabel: params.actionLabel,
    onAction: params.onAction,
  };
}

function contextPreviewStateForMessage(params: {
  title: string;
  subtitle: string;
  item: FileItem;
  descriptor?: FilePreviewDescriptor;
  message: string;
  helper?: string;
  actionLabel?: string;
  onAction?: () => void;
  error?: string | null;
}): FlowerContextPreviewState {
  return {
    title: params.title,
    subtitle: params.subtitle,
    item: params.item,
    descriptor: params.descriptor ?? { mode: 'unsupported' },
    message: params.message,
    helper: params.helper,
    actionLabel: params.actionLabel,
    onAction: params.onAction,
    error: params.error ?? null,
  };
}

function contextPreviewStateLoading(params: {
  title: string;
  subtitle: string;
  item: FileItem;
  helper?: string;
}): FlowerContextPreviewState {
  return {
    title: params.title,
    subtitle: params.subtitle,
    item: params.item,
    descriptor: FALLBACK_TEXT_FILE_PREVIEW_DESCRIPTOR,
    loading: true,
    helper: params.helper,
  };
}

function friendlyAttachmentPreviewError(error: unknown, copy: ReturnType<typeof useI18n>): string {
  const message = error instanceof Error ? String(error.message ?? '').trim() : String(error ?? '').trim();
  if (message.toLowerCase().includes('maximum call stack size exceeded')) {
    return copy.t('flowerTurnLauncher.preview.attachmentRendererFailed');
  }
  if (!message) {
    return copy.t('flowerTurnLauncher.preview.attachmentPreviewFailedShort');
  }
  return copy.t('flowerTurnLauncher.preview.attachmentPreviewFailed');
}

function buildFileLikeContextPreview(params: {
  title: string;
  subtitle: string;
  item: FileItem;
  descriptor: FilePreviewDescriptor;
  bytes: Uint8Array<ArrayBuffer>;
  truncated: boolean;
  actionLabel?: string;
  onAction?: () => void;
  copy: ReturnType<typeof useI18n>;
}): FlowerContextPreviewState {
  const { descriptor, bytes, copy, truncated, ...base } = params;
  if (descriptor.mode === 'text' || descriptor.mode === 'html' || descriptor.mode === 'markdown') {
    return { ...base, descriptor, bytes, truncated, text: new TextDecoder().decode(bytes) };
  }
  if (['pdf', 'docx', 'pptx', 'xlsx'].includes(descriptor.mode)) {
    return { ...base, descriptor, bytes };
  }
  if (isLikelyTextContent(bytes)) {
    const preview = trimPreviewBody(new TextDecoder().decode(bytes));
    return contextPreviewStateForText({ ...base, text: preview.body,
      helper: truncated || preview.truncated ? copy.t('flowerTurnLauncher.preview.showingPartialContent') : undefined,
    });
  }
  return contextPreviewStateForMessage({ ...base, message: copy.t('flowerTurnLauncher.preview.unavailableFileType') });
}

export function FlowerTurnLauncherWindow(props: FlowerTurnLauncherWindowProps) {
  const filePreview = useFilePreviewContext();
  const i18n = useI18n();
  const modelCopy = createMemo(() => createLocalizedFlowerSurfaceCopy({
    locale: i18n.locale(),
    t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params),
  }));
  const floatingWindowStack = useEnvAppFloatingWindowStack();
  const layout = useLayout();
  const viewportInsets = createAskFlowerWindowViewportInsets({
    open: () => props.open && props.placement !== 'panel',
    chrome: desktopWindowChromeBridge(),
  });
  const [contextPreview, setContextPreview] = createSignal<FlowerContextPreviewState | null>(null);
  const [contextBrowser, setContextBrowser] = createSignal<ContextBrowserState | null>(null);
  let previewRequestSeq = 0;

  createEffect(() => {
    if (!props.open || props.placement === 'panel' || !floatingWindowStack) return;
    const unregister = floatingWindowStack.register(FLOWER_TURN_LAUNCHER_STACK_ID);
    onCleanup(unregister);
  });

  const activateLauncher = () => floatingWindowStack?.activate(FLOWER_TURN_LAUNCHER_STACK_ID);

  const updateContextPreview = (next: FlowerContextPreviewState | null) => {
    setContextPreview((current) => {
      if (current?.objectUrl && current.objectUrl !== next?.objectUrl) {
        revokeContextPreviewResources(current);
      }
      return next;
    });
  };

  const closeContextPreview = () => {
    previewRequestSeq += 1;
    updateContextPreview(null);
  };

  const closeContextBrowser = () => {
    setContextBrowser(null);
  };

  createEffect(on(() => props.open, open => {
    if (!open) { closeContextPreview(); closeContextBrowser(); }
  }));

  onCleanup(() => {
    closeContextPreview();
    closeContextBrowser();
  });

  const openFullFilePreview = async (path: string) => {
    closeContextPreview();
    closeContextBrowser();
    await filePreview.openPreview(fileItemFromPath(path));
  };

  const openAttachmentPreview = async (
    action: Extract<FlowerTurnLauncherContextAction, { type: 'open_attachment_snapshot_preview' }>,
    offset = 0,
  ) => {
    const seq = ++previewRequestSeq;
    const livePath = String(action.live_path ?? '').trim();
    const queuedAttachmentLabel = i18n.t('flowerTurnLauncher.context.queuedAttachment');
    const item = fileItemForContextPreview(
      livePath || (action.subtitle === queuedAttachmentLabel ? action.file.name : action.subtitle),
      action.file.name,
      i18n.t('flowerTurnLauncher.contextPreviewTitle'),
    );
    const descriptor = describeFilePreview(action.file.name || item.name);
    const actionLabel = livePath ? i18n.t('flowerTurnLauncher.preview.openLiveFilePreviewAction') : undefined;
    const onAction = livePath ? () => void openFullFilePreview(livePath) : undefined;

    // The queued File is the exact frozen attachment; never resolve a live path.
    if (descriptor.mode === 'image') {
      updateContextPreview({ title: action.title, subtitle: action.subtitle, item, descriptor,
        objectUrl: URL.createObjectURL(action.file), actionLabel, onAction });
      return;
    }

    updateContextPreview(contextPreviewStateLoading({
      title: action.title,
      subtitle: action.subtitle,
      item,
    }));

    try {
      const plan = getRedevenFilePreviewReadPlan(descriptor, action.file.name);
      const truncated = action.file.size > plan.maxBytes;
      if (descriptor.mode === 'text' && !plan.rejectOversizedBeforeRead && truncated) {
        const slice = action.file.slice(offset, offset + TEXT_PAGE_BYTES + 3);
        const bytes = textPageBytes(await readBlobBytes(slice), offset);
        if (seq !== previewRequestSeq) return;
        updateContextPreview({ title: action.title, subtitle: action.subtitle, item, descriptor, actionLabel, onAction,
          text: new TextDecoder('utf-8', { ignoreBOM: offset > 0 }).decode(bytes), truncated: true,
          controls: { page: { offset, size: action.file.size }, seek: next => void openAttachmentPreview(action, next), cancel: closeContextPreview },
        });
        return;
      }
      if (truncated && plan.rejectOversizedBeforeRead) {
        updateContextPreview(contextPreviewStateForMessage({ title: action.title, subtitle: action.subtitle, item, actionLabel, onAction,
          message: i18n.t(descriptor.mode === 'pdf' ? 'flowerTurnLauncher.preview.pdfTooLarge'
            : descriptor.mode === 'xlsx' ? 'flowerTurnLauncher.preview.spreadsheetTooLarge' : 'flowerTurnLauncher.preview.documentTooLarge'),
        }));
        return;
      }
      const bytes = await readBlobBytes(truncated ? action.file.slice(0, plan.readBytes) : action.file);
      if (seq !== previewRequestSeq) return;
      updateContextPreview(buildFileLikeContextPreview({
        title: action.title,
        subtitle: action.subtitle,
        item,
        descriptor,
        bytes,
        truncated,
        copy: i18n,
        actionLabel,
        onAction,
      }));
    } catch (error) {
      if (seq !== previewRequestSeq) return;
      const message = friendlyAttachmentPreviewError(error, i18n);
      updateContextPreview(contextPreviewStateForMessage({
        title: action.title,
        subtitle: action.subtitle,
        item,
        message,
        error: message,
        actionLabel,
        onAction,
      }));
    }
  };

  const executeContextAction = async (action: FlowerTurnLauncherContextAction, _entry: FlowerTurnLauncherContextChip): Promise<void> => {
    if (action.type === 'open_live_file_preview') {
      await openFullFilePreview(action.path);
      return;
    }
    if (action.type === 'open_directory_browser') {
      setContextBrowser({
        path: action.path,
        title: basenameFromPath(action.path),
        subtitle: action.path,
      });
      return;
    }
    closeContextPreview();
    if (action.type === 'open_text_context_preview') {
      const preview = trimPreviewBody(action.body);
      updateContextPreview(contextPreviewStateForText({
        title: action.title,
        subtitle: action.subtitle,
        item: fileItemForContextPreview(action.source_path || action.subtitle, action.title, i18n.t('flowerTurnLauncher.contextPreviewTitle')),
        text: preview.body,
        snapshot: true,
        helper: preview.truncated ? i18n.t('flowerTurnLauncher.preview.showingFirstContextPart') : undefined,
      }));
      return;
    }
    if (action.type === 'open_process_snapshot_preview') {
      const preview = trimPreviewBody(action.body);
      updateContextPreview(contextPreviewStateForText({
        title: action.title,
        subtitle: action.subtitle,
        item: fileItemForContextPreview(`process://${action.pid}`, action.title, i18n.t('flowerTurnLauncher.contextPreviewTitle')),
        text: preview.body,
        snapshot: true,
        helper: preview.truncated ? i18n.t('flowerTurnLauncher.preview.showingFirstProcessSnapshotPart') : undefined,
      }));
      return;
    }
    await openAttachmentPreview(action);
  };

  return (
    <>
      <Show
        when={props.placement === 'panel'}
        fallback={(
          <SharedFlowerTurnLauncherWindow
            open={props.open}
            intent={props.intent}
            anchor={props.anchor}
            viewportInsets={viewportInsets()}
            modelCopy={modelCopy()}
            copy={createFlowerTurnLauncherCopy(i18n)}
            draft={props.draft}
            onDraftChange={props.onDraftChange}
            onLockedChange={props.onLockedChange}
            autoFocus={props.autoFocus}
            screenshot={props.screenshot ?? (props.screenshotSource ? {
              label: i18n.t('flowerTurnLauncher.screenshot'), failed: i18n.t('flowerTurnLauncher.screenshotFailed'),
              capture: signal => {
                const external = props.externalScreenshot?.();
                if (external) return external(signal);
                const source = props.screenshotSource?.();
                return source ? captureManualScreenshot(source, signal, window.redevenDesktopShell?.captureScreenshot)
                  : Promise.reject(new Error('source_unavailable'));
              },
            } : undefined)}
            modelSource={props.modelSource}
            onClose={props.onClose}
            onSubmit={props.onSubmit}
            onContextAction={executeContextAction}
            zIndex={layout.isMobile() ? ENV_APP_FLOATING_LAYER.mobileAskFlower : floatingWindowStack?.zIndex(FLOWER_TURN_LAUNCHER_STACK_ID) ?? ENV_APP_FLOATING_LAYER.windowBase}
            onActivate={activateLauncher}
            windowClass="flower-turn-launcher-window"
            localScrollProps={REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
          />
        )}
      >
        <SharedFlowerTurnLauncherPanel
          open={props.open}
          intent={props.intent}
          modelCopy={modelCopy()}
          copy={createFlowerTurnLauncherCopy(i18n)}
          draft={props.draft}
          onDraftChange={props.onDraftChange}
            onLockedChange={props.onLockedChange}
          autoFocus={props.autoFocus}
          onClose={props.onClose}
          onSubmit={props.onSubmit}
          onContextAction={executeContextAction}
          localScrollProps={REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
          contentClass="flower-activity-inline-launcher"
        />
      </Show>

      <PreviewWindow
        open={!!contextBrowser()}
        onOpenChange={(open) => {
          if (!open) closeContextBrowser();
        }}
        title={contextBrowser()?.title || i18n.t('flowerTurnLauncher.linkedContextTitle')}
        description={contextBrowser()?.subtitle || undefined}
        stackId="flower-turn-context-browser"
        persistenceKey="flower-turn-context-browser"
        defaultSize={{ width: 760, height: 580 }}
        minSize={{ width: 420, height: 320 }}
        floatingClass="flower-turn-launcher-related-surface flower-turn-context-surface"
        mobileClass="flower-turn-launcher-related-surface flower-turn-context-surface"
      >
        <div class="h-full min-h-0 overflow-hidden bg-background">
          <Show when={contextBrowser()} keyed>
            {(browser) => (
              <RemoteFileBrowser
                stateScope="flower-turn-context-browser"
                initialPathOverride={browser.path}
              />
            )}
          </Show>
        </div>
      </PreviewWindow>

      <FlowerContextPreviewWindow preview={contextPreview()} onClose={closeContextPreview} />
    </>
  );
}
