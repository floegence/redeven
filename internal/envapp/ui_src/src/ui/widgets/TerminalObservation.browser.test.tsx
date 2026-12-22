import { render } from 'solid-js/web';
import { expect, it, onTestFinished } from 'vitest';
import { FlowerThreadToolPreview } from '../../../../../flower_ui/src/FlowerThreadToolPreview';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../../flower_ui/src/copy';

function preview(data: object) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const dispose = render(() => <FlowerThreadToolPreview
    loading={false} failed={false} retry={() => undefined} copy={DEFAULT_FLOWER_SURFACE_COPY.chat}
    preview={{ tool_name: 'shared_terminal_observe_screen', terminal_ref: 'original', inputs: [], has_more: false,
      rows: [{ format: 'text', content: JSON.stringify({ data }) }] }}
  />, host);
  onTestFinished(() => { dispose(); host.remove(); });
  return host;
}

it('keeps every saved physical row and the footer without a false truncation notice', () => {
  const screen = ['header', ...Array(46).fill(''), '› 界', '⣿', ''];
  const host = preview({ rows: 50, screen, screen_complete: true, style_fidelity: 'compact' });
  expect(host.querySelector('[data-terminal-observation]')?.textContent).toBe(screen.join('\n'));
  expect(host.querySelector('[data-screen-note]')).toBeNull();
});

it('distinguishes the old incomplete observation, a detail window and a history page', () => {
  const screen = Array(27).fill('⣿');
  const old = preview({ rows: 50, screen, truncated: true, omitted_rows: 23 });
  expect(old.querySelector('[data-screen-note]')?.textContent).toBe('Observed rows 1–27 of 50');
  const page = preview({ rows: 50, screen, row_start: 23, truncated: true, frame_reviewed: true });
  expect(page.querySelector('[data-screen-note]')?.textContent).toBe('Observed rows 24–50 of 50');
  const history = preview({ rows: 50, screen, history_offset: 10, history_page_rows: 27 });
  expect(history.querySelector('[data-screen-note]')).toBeNull();
});

it('labels styling and graphics independently of text coverage', () => {
  const host = preview({ rows: 1, screen: ['text'], style_fidelity: 'simplified', graphics_omitted: true });
  expect(Array.from(host.querySelectorAll('[data-screen-note]'), (node) => node.textContent))
    .toEqual(['Some styles were omitted', 'Graphics were omitted']);
});
