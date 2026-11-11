import { Match, Switch } from "solid-js";
import { FlowerIcon } from "../icons/FlowerIcon";
import type { FlowNode } from "./api";
import "./automation-icons.css";

/** Compact workflow symbols share their silhouette between the dock and canvas. */
export function NodeIcon(props: { kind: FlowNode["kind"]; size?: number }) {
  return (
    <span
      class="automation-kind-icon automation-node-art"
      data-kind={props.kind}
      aria-hidden="true"
    >
      <Switch>
        <Match when={(props.kind === "agent" || props.kind === "task")}>
          <FlowerIcon size={props.size ?? 18} />
        </Match>
        <Match when={(props.kind !== "agent" && props.kind !== "task")}>
          <svg
            viewBox="0 0 24 24"
            width={props.size ?? 18}
            height={props.size ?? 18}
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <Switch>
              <Match when={props.kind === "trigger"}><circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity=".12" /><path d="M12 6.5V12l3.5 2M6 3.5 3.5 6M18 3.5 20.5 6" /></Match>
              <Match when={props.kind === "loop"}><path d="M18.5 8a7 7 0 0 0-12-2L3 9m0-5v5h5M5.5 16a7 7 0 0 0 12 2L21 15m0 5v-5h-5" /><circle cx="12" cy="12" r="2.2" fill="currentColor" fill-opacity=".2" stroke="none" /></Match>
              <Match when={props.kind === "wait"}><rect x="4" y="3" width="16" height="18" rx="6" fill="currentColor" fill-opacity=".12" /><path d="M9 8v8m6-8v8" stroke-width="2" /></Match>
              <Match when={props.kind === "tool"}>
                <rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor" fill-opacity=".12" />
                <path d="m13 6.5-5 6h4l-1 5 5-6h-4l1-5Z" fill="currentColor" stroke="none" />
              </Match>
              <Match when={props.kind === "parallel"}>
                <path d="M12 3v2m-6 3V7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" opacity=".65" />
                <rect x="2.75" y="9" width="6.5" height="11" rx="2.5" fill="currentColor" fill-opacity=".18" />
                <rect x="14.75" y="9" width="6.5" height="11" rx="2.5" fill="currentColor" fill-opacity=".18" />
                <path d="M6 12.5v4m12-4v4" />
              </Match>
              <Match when={props.kind === "condition"}>
                <path d="m12 2.75 5.75 5.75L12 14.25 6.25 8.5 12 2.75Z" fill="currentColor" fill-opacity=".16" />
                <path d="M12 14.25v1.25a2 2 0 0 1-2 2H6a2 2 0 0 0-2 2v1M12 14.25v1.25a2 2 0 0 0 2 2h4a2 2 0 0 1 2 2v1" opacity=".7" />
                <circle cx="12" cy="8.5" r="1.5" fill="currentColor" stroke="none" />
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
