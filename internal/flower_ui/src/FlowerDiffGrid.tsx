import { For, Show } from 'solid-js';
import { formatGitPatchLineNumber, type GitPatchRenderedLine } from './gitPatch';

export function FlowerDiffGrid(props: { lines: readonly GitPatchRenderedLine[]; emptyLabel: string }) {
  return <div class="flower-activity-file-diff-grid">
    <Show when={props.lines.length} fallback={<div class="flower-activity-file-diff-empty">{props.emptyLabel}</div>}>
      <div class="flower-activity-file-diff-unified" tabindex="0">
        <For each={props.lines}>{line => <div class={`flower-activity-file-diff-line flower-activity-file-diff-line-${line.kind}`}>
          <span class="flower-activity-file-diff-line-number">{formatGitPatchLineNumber(line.oldLine)}</span>
          <span class="flower-activity-file-diff-line-number flower-activity-file-diff-line-number-new">{formatGitPatchLineNumber(line.newLine)}</span>
          <code>{line.text}</code>
        </div>}</For>
      </div>
    </Show>
  </div>;
}
