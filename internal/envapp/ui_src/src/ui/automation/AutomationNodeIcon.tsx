import { Paperclip, Zap } from "@floegence/floe-webapp-core/icons";
import { ClipboardCheck, Repeat } from "lucide-solid";
import { Match, Switch } from "solid-js";
import { FlowerIcon } from "../icons/FlowerIcon";
import type { FlowNode } from "./api";
import "./automation-icons.css";

export function AttachFileIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <Paperclip size={21} />
      <path d="M18.5 15v7M15 18.5h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>
  );
}

/** Compact workflow symbols share their silhouette between the dock and canvas. */
export function NodeIcon(props: { kind: FlowNode["kind"]; size?: number }) {
  const size = () => props.size ?? 18;
  return (
    <span
      class="automation-kind-icon automation-node-art"
      data-kind={props.kind}
      aria-hidden="true"
    >
      <Switch>
        <Match when={props.kind === "agent"}>
          <FlowerIcon size={size()} />
        </Match>
        <Match when={props.kind === "trigger"}>
          <Zap size={size()} />
        </Match>
        <Match when={props.kind === "task"}>
          <ClipboardCheck size={size()} strokeWidth={1.8} />
        </Match>
        <Match when={props.kind === "loop"}>
          <Repeat size={size()} strokeWidth={1.8} />
        </Match>
        <Match when={true}>
          <svg
            viewBox="0 0 24 24"
            width={size()}
            height={size()}
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <Switch>
              <Match when={props.kind === "wait"}>
                <path d="M5 2.5h14M5 21.5h14M6.5 2.5V5c0 3.5 3 5 5.5 7 2.5-2 5.5-3.5 5.5-7V2.5M6.5 21.5V19c0-3.5 3-5 5.5-7 2.5 2 5.5 3.5 5.5 7v2.5" />
                <path d="M8 21.5 12 17l4 4.5Z" fill="currentColor" stroke="none" />
              </Match>
              <Match when={props.kind === "tool"}>
                <rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor" fill-opacity=".12" />
                <path d="m13 6.5-5 6h4l-1 5 5-6h-4l1-5Z" fill="currentColor" stroke="none" />
              </Match>
              <Match when={props.kind === "parallel"}>
                <path d="M8 6H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2M16 6h2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2M2 12h2m16 0h2" />
                <rect x="8" y="3" width="8" height="6" rx="1.75" fill="currentColor" fill-opacity=".16" />
                <rect x="8" y="15" width="8" height="6" rx="1.75" fill="currentColor" fill-opacity=".16" />
              </Match>
              <Match when={props.kind === "condition"}>
                <path d="M12 2 18 8l-6 6-6-6Z" fill="currentColor" fill-opacity=".16" />
                <path d="M6 8a2 2 0 0 0-2 2v10m-2.5-2.5L4 20l2.5-2.5M18 8a2 2 0 0 1 2 2v10m-2.5-2.5L20 20l2.5-2.5" />
              </Match>
              <Match when={props.kind === "join"}>
                <path d="M4.5 7v2a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V7M12 7v8" opacity=".7" />
                <circle cx="4.5" cy="4.5" r="1.75" fill="currentColor" stroke="none" />
                <circle cx="12" cy="4.5" r="1.75" fill="currentColor" stroke="none" />
                <circle cx="19.5" cy="4.5" r="1.75" fill="currentColor" stroke="none" />
                <rect x="8" y="15" width="8" height="6" rx="2.5" fill="currentColor" fill-opacity=".2" />
              </Match>
              <Match when={props.kind === "render"}>
                <path d="M7 2.75h7l5 5v12a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.75v-15a2 2 0 0 1 2-2Z" fill="currentColor" fill-opacity=".12" />
                <path d="M14 2.75v4a1 1 0 0 0 1 1h4M9 16.75h6M9 12.75h6" />
              </Match>
              <Match when={props.kind === "deliver"}>
                <path d="M6.5 10.5 3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4l-3.5-4.5" fill="currentColor" fill-opacity=".15" />
                <path d="M3 15h5l1.5 2h5l1.5-2h5M12 3v9m-3-3 3 3 3-3" />
              </Match>
            </Switch>
          </svg>
        </Match>
      </Switch>
    </span>
  );
}
