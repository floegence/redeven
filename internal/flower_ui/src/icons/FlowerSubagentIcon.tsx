import type { Component } from 'solid-js';

/** A compact robot portrait for the generic subagent entry point. */
export const FlowerSubagentIcon: Component<{ class?: string }> = (props) => (
  <svg
    class={props.class}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    data-flower-subagent-icon
  >
    <path d="M12 4.5v2.25M2 11.5v4M22 11.5v4" />
    <circle cx="12" cy="3.25" r="1.25" fill="currentColor" stroke="none" />
    <rect x="4.5" y="6.75" width="15" height="13.25" rx="3.75" />
    <path d="M8.75 11.5v2M15.25 11.5v2M10 16.5h4" />
  </svg>
);
