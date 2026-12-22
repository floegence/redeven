import { createEffect, createMemo, createSignal, createUniqueId, For, on, onCleanup, onMount, Show } from 'solid-js';
import { ChevronRight } from '@floegence/floe-webapp-core/icons';
import { ArrowDown, Check, CircleAlert, CircleDashed } from 'lucide-solid';
import { FlowerToolIcon } from '../../../../../flower_ui/src/FlowerToolIcon';
import { useI18n } from '../i18n';
import { runText } from '../i18n/locales/projectRuns';
import { CopyButton } from './settings/SettingsPrimitives';

const icons = {read:'file_read', write:'file_write', edit:'file_apply_patch', search:'file_search', command:'terminal_exec', tool:''};
type WorkerStep = {
  seq: number; kind: keyof typeof icons; tool: string; state: 'running' | 'completed' | 'failed' | 'finished';
  detail?: string; output?: string; exit_code?: number; clipped?: boolean;
};
export type WorkerActivity = {steps: WorkerStep[]; omitted?: number};

export function ProjectWorkerSteps(props: {activity: WorkerActivity; ended: boolean; hasReport: boolean; failure: string}) {
  const i18n = useI18n();
  const labels = () => runText[i18n.locale()];
  const [expanded, expand] = createSignal<boolean>();
  const [following, follow] = createSignal(true);
  const open = createMemo(() => expanded() ?? (!props.ended || !props.hasReport || !following()));
  let toggle!: HTMLButtonElement;
  const region = createUniqueId();
  let section!: HTMLElement;
  let timeline!: HTMLDivElement;
  let content!: HTMLOListElement;
  let latest = () => {};
  onMount(() => {
    const panel = section.closest<HTMLElement>('.pr-panel-body');
    if (!panel) return;
    const motion = matchMedia('(prefers-reduced-motion: no-preference)');
    let lastHeight: number | undefined;
    let animation: Animation | undefined;
    let ownScroll = panel.scrollTop;
    let frame = 0;
    const distance = () => panel.scrollHeight - panel.clientHeight - panel.scrollTop;
    const stop = () => { cancelAnimationFrame(frame); frame = 0; };
    const tick = () => {
      frame = 0;
      if (!following() || !open() || props.ended || !panel.clientHeight || content.contains(document.activeElement)) return;
      const gap = distance();
      if (gap <= 0) return;
      panel.scrollTop += !motion.matches || gap < 3 ? gap : Math.max(2, gap * .28);
      ownScroll = panel.scrollTop;
      if (distance() > 0) frame = requestAnimationFrame(tick);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(tick); };
    latest = () => { follow(true); schedule(); };
    const onScroll = () => {
      if (props.ended || !open() || panel.scrollTop === ownScroll) return;
      const near = distance() < 40;
      follow(near);
      if (!near) stop();
      ownScroll = panel.scrollTop;
    };
    // Retarget from the painted height even when the next snapshot arrives mid-transition.
    let measurement = 0;
    const measure = () => {
      measurement = 0;
      if (!panel.clientHeight) return;
      const height = open() ? content.getBoundingClientRect().height : 0;
      if (lastHeight !== height) {
        const previous = animation?.playState === 'running' ? timeline.getBoundingClientRect().height : lastHeight;
        animation?.cancel();
        timeline.style.height = height + 'px';
        lastHeight = height;
        if (previous !== undefined && motion.matches && Math.abs(previous - height) > 1) {
          animation = timeline.animate([{height:previous+'px'}, {height:height+'px'}], {duration:220, easing:'cubic-bezier(.2,.7,.25,1)'});
        }
      }
      schedule();
    };
    const requestMeasure = () => { if (!measurement) measurement = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(requestMeasure);
    observer.observe(content);
    // Opening and closing do not change the natural height of the list.
    const resize = new ResizeObserver(schedule);
    resize.observe(timeline);
    createEffect(on(open, visible => {
      if (!visible && content.contains(document.activeElement)) toggle.focus({preventScroll:true});
      requestMeasure();
    }));
    panel.addEventListener('scroll', onScroll, {passive:true});
    onCleanup(() => {
      stop(); cancelAnimationFrame(measurement); animation?.cancel(); observer.disconnect(); resize.disconnect();
      panel.removeEventListener('scroll',onScroll);
    });
  });
  return <section class="pr-activity" ref={section} aria-label={labels().activity}>
    <button ref={toggle} class="pr-activity-title" type="button" aria-controls={region} aria-expanded={open()} onClick={() => expand(!open())}>
      <ChevronRight size={14}/>{labels().activity}<span>{props.activity.steps.length + (props.activity.omitted ?? 0)}</span>
    </button>
    <div class="pr-activity-fold" id={region} ref={timeline} inert={!open()} aria-hidden={!open()}>
      <ol ref={content}>
      <Show when={props.activity.omitted}>{count => <li class="pr-activity-skip">{labels().omitted.replace('{count}', String(count()))}</li>}</Show>
      <For each={props.activity.steps}>{step => <WorkerStepRow step={step} ended={props.ended} failure={props.failure}/>}</For>
      </ol>
    </div>
    <Show when={open() && !props.ended && !following()}>
      <button type="button" class="pr-activity-jump" onClick={()=>latest()}><ArrowDown size={14}/>{labels().jump}</button>
    </Show>
  </section>;
}

function WorkerStepRow(props: {step: WorkerStep; ended: boolean; failure: string}) {
  const i18n = useI18n();
  const labels = () => runText[i18n.locale()];
  const step = props.step;
  const command = step.kind === 'command';
  const label = () => step.tool === 'verification' ? labels().check : step.kind === 'command' ? i18n.t('shellBlock.command')
    : step.kind === 'tool' ? step.tool : labels()[step.kind];
  const state = () => step.state === 'running' && props.ended ? 'finished' : step.state;
  const live = () => state() === 'running';
  const status = () => live() ? labels().running : state() === 'failed' ? props.failure : state() === 'completed' ? labels().finished : labels().unsure;
  const [expanded, expand] = createSignal<boolean>();
  const open = () => expanded() ?? (live() || state() === 'failed');
  const row = () => <>
    <span class="pr-step-icon" aria-hidden="true"><FlowerToolIcon running={live()} toolName={icons[step.kind] || step.tool}/></span>
    <span class="pr-step-label">
      <Show when={!command || !step.detail || step.tool === 'verification'}><span>{label()}</span></Show>
      <Show when={step.detail}><code dir="auto">{step.detail}</code></Show>
    </span>
    <span class="pr-step-status" role="img" aria-label={status()} title={status()}>
      <Show when={step.exit_code != null}><span>{i18n.t('projectReview.exit',{code:step.exit_code!})}</span></Show>
      <Show when={live()}>{status()}</Show>
      <Show when={state() === 'failed'}><CircleAlert size={15}/></Show>
      <Show when={state() === 'completed'}><Check size={15}/></Show>
      <Show when={state() === 'finished'}><CircleDashed size={15}/></Show>
    </span>
  </>;
  return <li class="pr-step" data-state={state()}>
    <Show when={command && !!(step.detail || step.output || step.clipped)} fallback={<div class="pr-step-line">{row()}</div>}>
      <button type="button" class="pr-step-line" aria-expanded={open()} onClick={() => expand(!open())}>{row()}<ChevronRight size={13}/></button>
      <Show when={open()}>
        <div class="pr-step-body">
          <Show when={step.output}>{output => <pre dir="auto">{output()}</pre>}</Show>
          <div>
            <Show when={step.clipped}><span>{labels().clipped}</span></Show>
            <Show when={step.detail}>{detail => <CopyButton value={detail()} label={i18n.t('shellBlock.copyCommand')}/>}</Show>
            <Show when={step.output}>{output => <CopyButton value={output()} label={i18n.t('settings.copyValue',{value:i18n.t('shellBlock.output')})}/>}</Show>
          </div>
        </div>
      </Show>
    </Show>
  </li>;
}
