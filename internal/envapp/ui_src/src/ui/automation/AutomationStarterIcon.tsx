import { createUniqueId, Match, Switch } from "solid-js";
import type { Starter } from "./templates";
import { FlowerIcon } from '../icons/FlowerIcon';
import "./automation-icons.css";

/** Product artwork for creation methods; colors follow Floe's palette. */
export function AutomationStarterIcon(props: { kind: Starter }) {
  const fillID = `automation-starter-${createUniqueId()}`;
  return (
    <span class="automation-starter-icon" data-starter={props.kind} aria-hidden="true">
      <svg viewBox="0 0 48 48" width="48" height="48" fill="none">
        <defs>
          <linearGradient id={fillID} x1="10" y1="8" x2="38" y2="42" gradientUnits="userSpaceOnUse">
            <stop stop-color="var(--automation-art-light)" />
            <stop offset="1" stop-color="var(--automation-art-ink)" />
          </linearGradient>
        </defs>
        <g stroke-linecap="round" stroke-linejoin="round">
          <Switch>
            <Match when={props.kind === "blank"}>
              <path d="M19 23v7a5 5 0 0 0 5 5h8M24 17h6a5 5 0 0 1 5 5v7" stroke="var(--automation-art-ink)" stroke-width="1.8" opacity=".55" />
              <rect x="8" y="8" width="20" height="20" rx="6" fill={`url(#${fillID})`} />
              <path d="M14 18h8m-4-4v8" stroke="var(--automation-art-paper)" stroke-width="1.8" />
              <rect x="29" y="28" width="12" height="12" rx="4" fill="var(--automation-art-accent)" />
              <rect x="31.5" y="30.5" width="7" height="7" rx="2" stroke="var(--automation-art-paper)" stroke-opacity=".5" />
              <circle cx="37" cy="11" r="2.5" fill="var(--automation-art-ink)" opacity=".4" />
            </Match>
            <Match when={props.kind === "guided"}>
              <path d="M11 9h23a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6H23l-9 7v-7h-3a6 6 0 0 1-6-6V15a6 6 0 0 1 6-6Z" fill={`url(#${fillID})`} />
              <FlowerIcon x="12.5" y="12" size={20} />
            </Match>
          </Switch>
        </g>
      </svg>
    </span>
  );
}
