import { FlowerConversationLayout } from '../../../../../flower_ui/src/FlowerConversationLayout';
import { Show, Suspense, createEffect, createMemo, createSignal, untrack, type JSX } from "solid-js";
import { Dropdown, FloatingWindow, createFloatingPresence } from "@floegence/floe-webapp-core/ui";
import type { FlowerConversationParts, FlowerEmbeddedConversation } from "../../../../../flower_ui/src/FlowerSurface";
import { MoreHorizontal } from "@floegence/floe-webapp-core/icons";
import { createFlowerConversationMenu } from "../../../../../flower_ui/src/flowerConversationMenu";
import { useI18n, type RedevenLocale } from "../i18n";
import { FlowerIcon } from "../icons/FlowerIcon";
import { automationFlowerMessages } from "./automationFlowerMessages";
import { automationStudioMessages } from './automationStudioMessages';
import { AutomationTemplateGallery, type GalleryHost } from './AutomationTemplateGallery';
import "./automation-flower.css";

export type AutomationFlowerSurfaceProps = {
  embeddedConversation: FlowerEmbeddedConversation;
  prepareTurnRoute: (requestID: string, modelID?: string) => Promise<string>;
  engaged: boolean;
  transcriptVisible: boolean;
};

/** Canvas placement over one canonical Flower surface and its retained composer. */
export function AutomationFlowerPanel(props: GalleryHost & {
  threadID: string;
  request?: FlowerEmbeddedConversation["request"];
  autoSubmit?: boolean;
  onAutoSubmit?: () => void;
  onError?: (error: unknown) => void;
  workflowID: string;
  open: boolean;
  workspaceVisible?: boolean;
  canvasActive: boolean;
  onOpenChange: (open: boolean) => void;
  boundary?: HTMLElement;
  initialComposer: boolean;
  locale: RedevenLocale;
  t: (key: string) => string;
  prepareTurnRoute: (requestID: string, modelID?: string) => Promise<string>;
  onChanged: NonNullable<FlowerEmbeddedConversation["onAccepted"]>;
  onDraftPresence?: (present: boolean) => void;
  changeSummary?: JSX.Element;
  renderSurface: (props: AutomationFlowerSurfaceProps) => JSX.Element;
}) {
  const i18n = useI18n();
  const [started, setStarted] = createSignal(!props.initialComposer);
  const [preparedText, setPreparedText] = createSignal('');
  const initial = () => props.initialComposer && !started();
  const visible = () => props.workspaceVisible !== false && props.open && (props.canvasActive || !initial());
  const windowOpen = createMemo(() => visible() && !initial());
  const copy = () => automationFlowerMessages[props.locale];
  const renderConversation = (parts: FlowerConversationParts) => {
    // Keep the action trigger with the retained conversation across window remounts.
    const menu = createFlowerConversationMenu(() => windowOpen() ? parts : undefined);
    const header = <>
      <Show when={menu.items().length}>
        <Dropdown align="end" triggerClass="flower-header-icon-button" triggerAriaLabel={i18n.t('common.actions.more')}
          trigger={<span ref={menu.bind} data-flower-actions-trigger class="inline-flex"><MoreHorizontal class="h-4 w-4" /></span>}
          items={menu.items} onSelect={menu.select} />
      </Show>
      {parts.trailingActions}
    </>;
    createEffect(() => { if (parts.hasConversationContent?.()) setStarted(true); });
    createEffect(() => {
      if (!props.autoSubmit || !props.request?.prompt || preparedText() !== props.request.prompt || !visible() || !parts.canSubmit()) return;
      // The explicit creation action prefills the canonical composer. Consume once;
      // Flower's durable outbox owns admission, errors and uncertain outcomes.
      untrack(() => {
        props.onAutoSubmit?.();
        void parts.submit().catch(error => props.onError?.(error));
      });
    });
    const [entry, setEntry] = createSignal<HTMLDivElement>();
    const [composerHost, setComposerHost] = createSignal<HTMLDivElement>();
    const presence = createFloatingPresence({ open: () => visible() && initial(), element: entry });
    // The composer and transcript belong to Flower, outside the window's presence lifecycle.
    const composer = parts.composer;
    return (
      <>
        <div ref={setEntry} class="automation-flower-entry floe-floating-presence floe-floating-menu"
          data-floating-presence={presence.state()} hidden={!presence.mounted()}
          inert={!visible() || !initial()} aria-hidden={!visible() || !initial()}>
            <div class="automation-entry-content"><header class="automation-flower-welcome">
              <span><FlowerIcon size={24} /></span>
              <h2>{copy().welcome}</h2>
            </header>
            <Show when={initial()}>
              <div ref={setComposerHost} data-flower-starter="" class="automation-flower-composer">{composer}</div>
              <Show when={props.galleryEnabled && `${props.storageKey}:${props.locale}:${props.workflowID}`} keyed>{owner => <AutomationTemplateGallery
                locale={props.locale} storageKey={props.storageKey} bindingKey={owner} directory={props.directory}
                onInputSelected={props.onInputSelected}
                text={preparedText()} enabled={visible()} composerHost={composerHost()} replace={parts.replaceDraftText} selectFile={props.selectFile} selectDirectory={props.selectDirectory} />}</Show>
            </Show>
            </div>
        </div>
        <FloatingWindow open={windowOpen()} onOpenChange={props.onOpenChange}
          boundary={props.boundary} title="Flower" titleIcon={<FlowerIcon size={18} />}
          defaultPosition={{ x: 20, y: 20 }} defaultSize={{ width: 400, height: 560 }}
          minSize={{ width: 300, height: 280 }} compactBelow={560}
          viewportInsets={{ top: 16, left: 16, right: 16, bottom: 96 }}
          labels={{ close: props.t("close"), maximize: props.t("expand"), restore: props.t("restore") }}
          class="automation-flower-window" zIndex={25} headerActions={header}>
          <div class="automation-flower-chat flower-surface flower-surface-companion">
            <FlowerConversationLayout parts={parts} composerElsewhere={initial()}
              transcriptClass="automation-flower-conversation" composerClass="automation-flower-composer">
              {props.changeSummary}
            </FlowerConversationLayout>
          </div>
        </FloatingWindow>
        {parts.actionOverlays}
      </>
    );
  };
  return (
    <div class="automation-flower-layer" data-floe-dialog-surface-host="true" data-floe-surface-portal-layer="true">
      <Suspense fallback={<Show when={visible()}><span class="automation-flower-loading" role="status">{props.t('waiting')}</span></Show>}>{props.renderSurface({
        prepareTurnRoute: props.prepareTurnRoute,
        get engaged() { return visible(); },
        get transcriptVisible() { return windowOpen(); },
        embeddedConversation: {
          get scope() { return `automation:${props.workflowID}`; },
          get threadID() { return props.threadID; },
          get request() { return props.request; },
          get placeholder() { return copy().placeholder; },
          get pathReferencePicker(): FlowerEmbeddedConversation['pathReferencePicker'] {
            const file = props.selectFile, directory = props.selectDirectory;
            if (!file || !directory) return undefined;
            const labels = automationStudioMessages[props.locale];
            return { labels: { file: labels.chooseFile, directory: labels.chooseDirectory },
              open: (kind, root, accept) => kind === 'file' ? file(root, accept) : directory(root, accept, 'prompt') };
          },
          htmlPreviews: false,
          onAccepted: props.onChanged,
          onDraftPresence: props.onDraftPresence,
          onDraftChange: snapshot => setPreparedText(snapshot.value.text),
          onSubmit: () => { props.onAutoSubmit?.(); setStarted(true); props.onOpenChange(true); },
          render: renderConversation,
        },
      })}</Suspense>
    </div>
  );
}
