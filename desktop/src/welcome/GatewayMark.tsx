import { createUniqueId, Show } from 'solid-js';

export function GatewayMark(props: { monochrome?: boolean }) {
  const id = createUniqueId();
  const front = () => props.monochrome ? undefined : `url(#${id}-front)`;
  const side = () => props.monochrome ? undefined : `url(#${id}-side)`;

  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"
      aria-hidden="true" class="redeven-gateway-mark" data-gateway-mark>
      <Show when={!props.monochrome}>
        <defs>
          <linearGradient id={`${id}-front`} x2="75%" y2="100%">
            <stop stop-color="var(--gateway-front-light)" />
            <stop offset="1" stop-color="var(--gateway-front-shadow)" />
          </linearGradient>
          <linearGradient id={`${id}-side`} x2="75%" y2="100%">
            <stop stop-color="var(--gateway-side-light)" />
            <stop offset="1" stop-color="var(--gateway-side-shadow)" />
          </linearGradient>
        </defs>
      </Show>
      <path fill={side()} d="M11 8.6 16 3.8l4 1.7a4 4 0 0 1 2 3.46V17q0 2.2-2 3.3l-3.5 1.95V13.4q0-1.65-1.45-2.5Z" />
      <path fill={front()} d="M7.5 22.25 4 20.3Q2 19.2 2 17V8.96A4 4 0 0 1 4 5.5l6-3.4q2-1.1 4 0l6 3.4q1 .55 1.5 1.5-1.8-1.95-4.65-.4L9 10.9q-1.5.85-1.5 2.5Z" />
      <path class="redeven-gateway-mark__door" fill={front()} d="M10 15.4q0-1.65 1.5-2.5l2.5-1.4v6.1q0 1.65-1.5 2.5L10 21.5Z" />
    </svg>
  );
}
