import { Show, createEffect, createMemo, createSignal, type JSX } from "solid-js";
import { FloatingWindow, createFloatingPresence } from "@floegence/floe-webapp-core/ui";
import type { FlowerConversationParts, FlowerEmbeddedConversation } from "../../../../../flower_ui/src/FlowerSurface";
import type { RedevenLocale } from "../i18n";
import { FlowerIcon } from "../icons/FlowerIcon";
import { automationFlowerMessages } from "./automationFlowerMessages";
import "./automation-flower.css";

export type AutomationFlowerSurfaceProps = {
  embeddedConversation: FlowerEmbeddedConversation;
  prepareTurnRoute: (requestID: string) => Promise<string>;
  engaged: boolean;
  transcriptVisible: boolean;
};

/** Canvas placement over one canonical Flower surface and its retained composer. */
export function AutomationFlowerPanel(props: {
  threadID: string;
  request?: FlowerEmbeddedConversation["request"];
  workflowID: string;
  open: boolean;
  canvasActive: boolean;
  onOpenChange: (open: boolean) => void;
  boundary?: HTMLElement;
  initialComposer: boolean;
  locale: RedevenLocale;
  t: (key: string) => string;
  prepareTurnRoute: (requestID: string) => Promise<string>;
  onChanged: NonNullable<FlowerEmbeddedConversation["onAccepted"]>;
  onDraftPresence?: (present: boolean) => void;
  changeSummary?: JSX.Element;
  renderSurface: (props: AutomationFlowerSurfaceProps) => JSX.Element;
}) {
  const [started, setStarted] = createSignal(!props.initialComposer);
  const initial = () => props.initialComposer && !started();
  const windowOpen = createMemo(() => props.open && !initial());
  const visible = () => props.open && (props.canvasActive || !initial());
  const copy = () => automationFlowerMessages[props.locale];
  const renderConversation = (parts: FlowerConversationParts) => {
    createEffect(() => { if (parts.hasConversationContent?.()) setStarted(true); });
    const [entry, setEntry] = createSignal<HTMLDivElement>();
    const presence = createFloatingPresence({ open: () => visible() && initial(), element: entry });
    // The composer and transcript belong to Flower, outside the window's presence lifecycle.
    const composer = parts.composer;
    const conversation = parts.conversation;
    return (
      <>
        <div ref={setEntry} class="automation-flower-entry floe-floating-presence floe-floating-menu"
          data-floating-presence={presence.state()} hidden={!presence.mounted()}
          inert={!visible() || !initial()} aria-hidden={!visible() || !initial()}>
            <header class="automation-flower-welcome">
              <span><FlowerIcon size={24} /></span>
              <h2>{copy().welcome}</h2>
            </header>
            <Show when={initial()}>
              <div class="automation-flower-composer">{composer}</div>
            </Show>
        </div>
        <FloatingWindow open={windowOpen()} onOpenChange={props.onOpenChange}
          boundary={props.boundary} title="Flower" titleIcon={<FlowerIcon size={18} />}
          defaultPosition={{ x: 20, y: 20 }} defaultSize={{ width: 400, height: 560 }}
          minSize={{ width: 300, height: 280 }} compactBelow={560}
          viewportInsets={{ top: 16, left: 16, right: 16, bottom: 96 }}
          labels={{ close: props.t("close"), maximize: props.t("expand"), restore: props.t("restore") }}
          class="automation-flower-window" zIndex={25} headerActions={parts.trailingActions}>
          <div class="automation-flower-chat flower-surface flower-surface-companion">
            <div class="flower-chat-main" data-flower-action-layout={parts.actionLayout()}>
              <div class="automation-flower-conversation">{conversation}</div>
              {props.changeSummary}
              <Show when={!initial()}><div class="automation-flower-composer">{composer}</div></Show>
            </div>
          </div>
        </FloatingWindow>
        {parts.actionOverlays}
      </>
    );
  };
  return (
    <div class="automation-flower-layer" data-floe-dialog-surface-host="true" data-floe-surface-portal-layer="true">
      {props.renderSurface({
        prepareTurnRoute: props.prepareTurnRoute,
        get engaged() { return visible(); },
        get transcriptVisible() { return props.open && !initial(); },
        embeddedConversation: {
          get scope() { return `automation:${props.workflowID}`; },
          get threadID() { return props.threadID; },
          get request() { return props.request; },
          get placeholder() { return copy().placeholder; },
          htmlPreviews: false,
          onAccepted: props.onChanged,
          onDraftPresence: props.onDraftPresence,
          onSubmit: () => { setStarted(true); props.onOpenChange(true); },
          render: renderConversation,
        },
      })}
    </div>
  );
}
