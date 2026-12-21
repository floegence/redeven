import { createUniqueId, Match, Switch } from 'solid-js';

// Native library resources use the file browser's folded-paper silhouette, with
// distinct motifs even when color isn't available. No external file format is implied.
export type ResourceKind = 'document' | 'workbook' | 'dashboard';
const palette = {
  document: ['#62adff', '#2764db'],
  workbook: ['#36c995', '#098560'],
  dashboard: ['#af91ff', '#7042d7'],
};
export const resourceKind = (item: { dashboard?: unknown; spreadsheet?: unknown }): ResourceKind =>
  item.dashboard ? 'dashboard' : item.spreadsheet ? 'workbook' : 'document';

export function ResourceIcon(props: { kind: ResourceKind; size?: number }) {
  const id = 'resource-' + createUniqueId();
  return (
    <svg
      class="docs-file-art"
      data-kind={props.kind}
      width={props.size ?? 26}
      height={props.size ?? 26}
      viewBox="0 0 32 32"
      aria-hidden="true"
      fill="none"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.28" y2="1">
          <stop stop-color={palette[props.kind][0]} />
          <stop offset="1" stop-color={palette[props.kind][1]} />
        </linearGradient>
      </defs>
      <path
        d="M5 5.5A3.5 3.5 0 0 1 8.5 2H19l8 8v16.5a3.5 3.5 0 0 1-3.5 3.5h-15A3.5 3.5 0 0 1 5 26.5z"
        fill={`url(#${id})`}
        stroke="#15202a"
        stroke-opacity=".12"
      />
      <path d="m19 7 8 3v5l-7-5z" fill="#15202a" opacity=".14" />
      <path d="M19 2v5a3 3 0 0 0 3 3h5z" fill="#fff" opacity=".64" />
      <g fill="#fff">
        <Switch>
          <Match when={props.kind === 'document'}>
            <rect x="9" y="10" width="7" height="2.5" rx="1" />
            <path d="M10 16h12m-12 4h12m-12 4h8" stroke="#fff" stroke-width="2" stroke-linecap="round" />
          </Match>
          <Match when={props.kind === 'workbook'}>
            <path
              fill-rule="evenodd"
              d="M8.5 14q0-1.5 1.5-1.5h12q1.5 0 1.5 1.5v10q0 1.5-1.5 1.5H10q-1.5 0-1.5-1.5zM10 16v3h4v-3zm5.5 0v3H22v-3zM10 20.5V24h4v-3.5zm5.5 0V24H22v-3.5z"
            />
          </Match>
          <Match when={props.kind === 'dashboard'}>
            <rect x="9" y="9" width="7" height="2.5" rx="1" opacity=".8" />
            <rect x="9" y="18" width="3.5" height="7" rx="1" />
            <rect x="14.25" y="13" width="3.5" height="12" rx="1" />
            <rect x="19.5" y="16" width="3.5" height="9" rx="1" />
          </Match>
        </Switch>
      </g>
    </svg>
  );
}
