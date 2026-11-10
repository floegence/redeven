import { createUniqueId, Match, Switch } from "solid-js";
import type { Starter } from "./templates";
import "./automation-icons.css";

/** Product artwork for the three starter workflows; colors follow Floe's palette. */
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
            <Match when={props.kind === "news"}>
              <rect x="8" y="13" width="26" height="29" rx="4" fill="var(--automation-art-ink)" opacity=".2" />
              <path d="M17 7h14l9 9v20a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4V11a4 4 0 0 1 4-4Z" fill={`url(#${fillID})`} />
              <path d="M31 7v6a3 3 0 0 0 3 3h6" fill="var(--automation-art-paper)" fill-opacity=".5" />
              <path d="M19 15h7" stroke="var(--automation-art-paper)" stroke-width="2" />
              <rect x="18" y="21" width="8" height="9" rx="1.5" fill="var(--automation-art-paper)" fill-opacity=".9" />
              <path d="M30 22h4m-4 4h4m-4 4h4m-15 5h15" stroke="var(--automation-art-paper)" stroke-width="1.6" stroke-opacity=".85" />
            </Match>
            <Match when={props.kind === "inspection"}>
              <path d="M24 15v19M16 34h16" stroke="var(--automation-art-ink)" stroke-width="1.6" opacity=".45" />
              <rect x="9" y="8" width="29" height="11" rx="4" fill={`url(#${fillID})`} />
              <rect x="9" y="22" width="29" height="11" rx="4" fill={`url(#${fillID})`} />
              <path d="M15 13.5h8m-8 14h8" stroke="var(--automation-art-paper)" stroke-width="1.7" stroke-opacity=".9" />
              <circle cx="32" cy="13.5" r="1.5" fill="var(--automation-art-paper)" />
              <circle cx="32" cy="27.5" r="1.5" fill="var(--automation-art-paper)" />
              <circle cx="35" cy="36" r="7.5" fill="var(--automation-art-accent)" stroke="var(--automation-art-surface)" stroke-width="2" />
              <path d="m31.5 36 2.3 2.3 4.2-4.6" stroke="var(--automation-art-paper)" stroke-width="1.7" />
            </Match>
          </Switch>
        </g>
      </svg>
    </span>
  );
}
