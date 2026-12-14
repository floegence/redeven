import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { onTestFinished } from 'vitest';
import { FlowerThinkingDisclosure } from '../../../../flower_ui/src/FlowerThinkingDisclosure';
import { createFlowerMotionPreference } from '../../../../flower_ui/src/flowerMotionPreference';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import type { FlowerChatMessage } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { thinkingDisclosureTiming } from '../../../../flower_ui/src/flowerToolHeadings';

export function renderThinkingComponent(initial: string, copy = DEFAULT_FLOWER_SURFACE_COPY) {
  const root = document.createElement('div');
  root.className = 'flower-surface flower-component-shell';
  root.style.cssText = 'display:block;width:min(100%, 360px);height:600px';
  document.body.append(root);
  const [content, setContent] = createSignal(initial);
  const [live, setLive] = createSignal(true);
  const [timing, setTiming] = createSignal<FlowerChatMessage['thinking_timing']>({ started_at_ms: 1000 });
  const [now, setNow] = createSignal(5000);
  const dispose = render(() => <FlowerThinkingDisclosure contentID="component:0" content={content}
    live={live} liveConfirmed={() => true} reducedMotion={createFlowerMotionPreference()}
    label={() => live() ? copy.chat.thinkingActiveLabel : copy.chat.thinkingLabel}
    expandLabel={() => copy.chat.expandThinking} collapseLabel={() => copy.chat.collapseThinking}
    {...thinkingDisclosureTiming(timing, live, now, () => copy)} contentBody={() => <div style={{ 'white-space': 'pre-wrap' }}>{content()}</div>} />, root);
  onTestFinished(() => { dispose(); root.remove(); });
  return { root, setContent, setLive, setTiming, setNow, toggle: root.querySelector<HTMLButtonElement>('.flower-thinking-toggle')!,
    row: root.querySelector<HTMLElement>('.flower-thinking-disclosure')! };
}
