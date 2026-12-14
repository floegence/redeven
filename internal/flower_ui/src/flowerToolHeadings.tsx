import { Show, createMemo, type Accessor } from 'solid-js';
import type { FlowerSurfaceCopy } from './copy';
import type { FlowerActivityItem, FlowerArgumentPreview, FlowerChatMessage, FlowerToolCallPreviewBlock } from './contracts/flowerSurfaceContracts';
import type { FlowerActivityPresentation, FlowerActivityTitle } from './flowerActivityPresentation';
import { FlowerThinkingIcon } from './icons/FlowerThinkingIcon';
import { FlowerToolIcon } from './FlowerToolIcon';
import { FlowerSequenceHeadingPart } from './FlowerToolSequenceNode';
import { useFlowerActivityTitleReveal } from './flowerActivityTitleReveal';
import { flowerToolCallPreviewIdentity } from './toolCallPreview';
import { historicalToolName } from './historicalToolName';

export const formatActivityDuration = (durationMs: number | undefined): string => {
  const value = Number(durationMs ?? 0);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1000) return `${Math.round(value)}ms`;
  if (value < 60_000) return `${Math.round(value / 1000)}s`;
  const minutes = Math.floor(value / 60_000);
  const seconds = Math.round((value % 60_000) / 1000);
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
};

export function thinkingDisclosureTiming(timing: Accessor<FlowerChatMessage['thinking_timing']>, live: Accessor<boolean>, now: Accessor<number>, copy: Accessor<FlowerSurfaceCopy>) {
  const elapsed = createMemo(() => {
    const interval = timing();
    if (!interval) return live() ? '' : copy().chat.thinkingTimingUnavailable;
    const end = interval.ended_at_ms ?? (live() ? now() : undefined);
    if (end === undefined) return copy().chat.thinkingTimingUnavailable;
    const duration = end - interval.started_at_ms;
    return duration < 1 ? '<1ms' : formatActivityDuration(duration);
  });
  const elapsedTitle = () => timing()?.source === 'runtime' ? copy().chat.thinkingTimingDescription
    : timing() ? copy().chat.thinkingTimingObservedDescription : copy().chat.thinkingTimingUnavailableDescription;
  return { elapsed, elapsedTitle };
}

export function createFlowerToolHeadings(copy: Accessor<FlowerSurfaceCopy>, livePresentationConfirmed: Accessor<boolean>, reducedMotionPreferred: Accessor<boolean>, activityClockNow: Accessor<number>) {
  const activityTitle = (title: FlowerActivityTitle, fileVerbLabel?: string) => {
    if (title.kind === 'file') {
      return (
        <>
          <strong class="flower-activity-inline-title-verb">{fileVerbLabel}</strong>
          <span class="flower-activity-inline-title-target">{title.display_name}</span>
        </>
      );
    }
    if (title.kind === 'web_search') {
      return <>
        <span class="flower-activity-inline-title-target" title={title.url || title.text}>{title.text || copy().chat.webSearch.search}</span>
      </>;
    }
    if (title.kind === 'web_fetch') {
      return (
        <>
          <strong class="flower-activity-inline-title-verb">{copy().chat.toolActivity.fetch}</strong>
          <span class="flower-activity-inline-title-target flower-activity-web-fetch-title-url" title={title.url}>{title.url}</span>
        </>
      );
    }
    return <span class="flower-activity-inline-title-target">{title.kind === 'command' ? title.command : title.text}</span>;
  };

  const changeStats = (stats: Accessor<FlowerArgumentPreview | undefined>, preview: Accessor<boolean>) => (
    <Show when={stats()}>
      {(value) => <span class="flower-activity-inline-change-stats" title={preview() ? copy().chat.outputProgress.previewTooltip : undefined}>
        <Show when={value().additions !== undefined}><span class="flower-activity-file-stat-add">+{value().additions}</span></Show>
        <Show when={value().additions !== undefined && value().deletions !== undefined}><span aria-hidden="true"> / </span></Show>
        <Show when={value().deletions !== undefined}><span class="flower-activity-file-stat-del">−{value().deletions}</span></Show>
      </span>}
    </Show>
  );

  const argumentPreviewHeading = (block: Accessor<FlowerToolCallPreviewBlock>, confirmed = livePresentationConfirmed) => {
    const Icon = () => <span class="flower-activity-inline-icon"><FlowerToolIcon toolName={block().call.name} running={confirmed()} reducedMotion={reducedMotionPreferred()} /></span>;
    const Title = () => {
      const reveal = useFlowerActivityTitleReveal(() => flowerToolCallPreviewIdentity(block().call));
      return <span ref={reveal.bind} class="flower-activity-inline-title" data-floe-progress-shimmer={confirmed() && !reveal.revealing() ? 'text' : undefined}>
        <span class="flower-activity-inline-title-verb">{historicalToolName(block().call.name ?? '') === 'goal_manage' ? copy().chat.goalTitle : copy().chat.outputProgress.proposedEdit}</span>
        <Show when={block().call.preview?.display_name}>{name => <span class="flower-activity-inline-title-target" title={name()}>{name()}</span>}</Show>
      </span>;
    };
    return <><FlowerSequenceHeadingPart><Icon /></FlowerSequenceHeadingPart>
      <span class="flower-activity-inline-copy"><FlowerSequenceHeadingPart><Title /></FlowerSequenceHeadingPart>
        <FlowerSequenceHeadingPart>{changeStats(() => block().call.preview ?? undefined, () => true)}</FlowerSequenceHeadingPart></span></>;
  };

  const argumentPreviewRow = (block: Accessor<FlowerToolCallPreviewBlock>, confirmed = livePresentationConfirmed) => {
    return (
      <div class="flower-activity-inline-row flower-activity-inline-row-generating" data-flower-tool-call-id={block().call.call_id} data-flower-argument-generation="true" data-flower-activity-active={confirmed() ? 'true' : undefined}>
        <div class="flower-activity-inline-line">
          <div class="flower-activity-inline-button flower-activity-inline-button-static">
            {argumentPreviewHeading(block, confirmed)}
          </div>
        </div>
      </div>
    );
  };

  const renderToolHeading = (heading: Accessor<FlowerActivityItem>, present: (item: FlowerActivityItem) => FlowerActivityPresentation, bindTitle?: (el: HTMLElement, id: Accessor<string>) => void, confirmed = livePresentationConfirmed) => {
    const presented = createMemo(() => present(heading()));
    const active = () => heading().status === 'running' && confirmed();
    const webOperation = () => { const title = presented().title; return title.kind === 'web_search' ? title.operation : undefined; };
    const duration = () => {
      const { started_at_unix_ms: start, ended_at_unix_ms: end } = heading();
      if (start && (end || active())) return formatActivityDuration((end || activityClockNow()) - start);
    };
    return <><span class="flower-activity-inline-icon"><FlowerToolIcon toolName={heading().tool_name} webOperation={webOperation()} running={active()} reducedMotion={reducedMotionPreferred()} /></span>
      <span ref={element => bindTitle?.(element, () => heading().item_id)} class="flower-activity-inline-title" data-floe-progress-shimmer={active() ? 'text' : undefined}>{activityTitle(presented().title, presented().fileVerbLabel)}</span>
      <Show when={presented().title.kind === 'web_search' && presented().meta}>{meta => <span class="flower-activity-inline-detail">{meta()}</span>}</Show>
      {changeStats(() => presented().changeStats, active)}
      <Show when={duration()}>{elapsed => <span class="flower-activity-inline-duration">{elapsed()}</span>}</Show></>;
  };
  const thinkingHeading = (message: Accessor<FlowerChatMessage>, confirmed = livePresentationConfirmed) => {
    const active = () => message().live && confirmed();
    const duration = () => {
      const timing = message().thinking_timing;
      if (timing && (timing.ended_at_ms || active())) return formatActivityDuration((timing.ended_at_ms ?? activityClockNow()) - timing.started_at_ms);
    };
    return <><span class="flower-activity-inline-icon" data-flower-thinking-active={active()}><FlowerThinkingIcon /></span>
      <span class="flower-activity-inline-title" data-floe-progress-shimmer={active() ? 'text' : undefined}>{active() ? copy().chat.thinkingActiveLabel : copy().chat.thinkingLabel}</span>
      <Show when={duration()}>{elapsed => <span class="flower-activity-inline-duration">{elapsed()}</span>}</Show></>;
  };
  return { thinkingHeading, activityTitle, changeStats, argumentPreviewHeading, argumentPreviewRow, renderToolHeading };
}
