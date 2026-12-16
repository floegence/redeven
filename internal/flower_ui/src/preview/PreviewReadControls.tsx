import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { Button, createTextSearch, TextSearchBar } from '@floegence/floe-webapp-core/ui';
import { ChevronLeft, ChevronRight, Search } from '@floegence/floe-webapp-core/icons';
import type { TaskFilesCopy } from '../taskFilesCopy';
import type { RegisterPreviewSearch } from './previewSearch';
import type { FilePreviewLocation } from './fileLinkTarget';
import { previewSize, TEXT_PAGE_BYTES, type PreviewProgress, type TextPage } from './filePreviewPolicy';

export type PreviewControls = {
  page?: TextPage;
  progress?: PreviewProgress;
  tooLarge?: number;
  canceled?: boolean;
  cancel: () => void;
  seek: (offset: number) => void;
};

export { previewSize };

export function PreviewLoading(props: { copy: TaskFilesCopy; progress?: PreviewProgress; cancel: () => void }) {
  const [visible, setVisible] = createSignal(false);
  const timer = setTimeout(() => setVisible(true), 180);
  onCleanup(() => clearTimeout(timer));
  return <div class="flex h-full w-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
    <Show when={visible()}>
      <Show when={props.progress} fallback={<span role="status">{props.copy.loading}</span>}>{p => <>
        <progress aria-label={props.copy.loading} class="h-1.5 w-48 max-w-full" max={p().total} value={p().loaded} />
        <span class="tabular-nums">{previewSize(p().loaded)} / {previewSize(p().total)}</span>
      </>}</Show>
      <Button size="sm" variant="ghost" onClick={props.cancel}>{props.copy.cancel}</Button>
    </Show>
  </div>;
}

// Keep the text selectable and searchable without creating a node per line.
// Give the browser bounded groups to skip when painting offscreen content.
function sections(text: string) {
  const groups: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10 && i - start >= 16384) {
      groups.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) groups.push(text.slice(start));
  return groups;
}

function TextGroups(props: {text: string}) {
  return <For each={sections(props.text)}>{part => <span class="block" style={{'content-visibility':'auto','contain-intrinsic-size':'auto 400px'}}>{part}</span>}</For>;
}

export function PagedTextPreview(props: {
  location?: FilePreviewLocation; page: TextPage; text: string; copy: TaskFilesCopy; active?: boolean;
  seek: (offset: number) => void; registerSearch?: RegisterPreviewSearch;
}) {
  const index = () => 1 + Math.floor(props.page.offset / TEXT_PAGE_BYTES);
  const count = () => Math.ceil(props.page.size / TEXT_PAGE_BYTES);
  const atEnd = () => index() === count();
  const range = createMemo(() => {
    const start = props.page.offset;
    const end = Math.min(props.page.size, start + TEXT_PAGE_BYTES);
    const display = previewSize(start) === previewSize(end) ? start.toLocaleString() + ' – ' + end.toLocaleString() + ' B'
      : previewSize(start) + ' – ' + previewSize(end);
    return display + ' / ' + previewSize(props.page.size);
  });
  // Resolve a citation only where its absolute line number is known. Never
  // scan the preceding file or label a chunk-relative line as an absolute one.
  const target = createMemo(() => {
    const location = props.location;
    if (props.page.offset || !location || !('line' in location)) return;
    let line = 1, from = 0;
    const end = location.endLine ?? location.line;
    const breaks = /\r\n|[\r\n]/g;
    for (let match; (match = breaks.exec(props.text));) {
      if (line === end) return {from, to: match.index};
      if (++line === location.line) from = breaks.lastIndex;
    }
    return line >= location.line && from < props.text.length ? {from, to: props.text.length} : null;
  });
  const [content, setContent] = createSignal<HTMLPreElement>();
  const search = createTextSearch({ content, identity: () => props.page.offset, active: () => props.active !== false });
  props.registerSearch?.({show: search.show, enabled: () => props.active !== false, expanded: search.open});
  const go = (n: number) => {
    if (Number.isInteger(n) && n >= 1 && n <= count() && n !== index()) props.seek((n - 1) * TEXT_PAGE_BYTES);
  };
  createEffect(() => {
    const el = content();
    const selection = target();
    if (!el || !(atEnd() || selection)) return;
    const id = requestAnimationFrame(() => {
      if (selection) el.querySelector('mark')?.scrollIntoView({block: 'center'});
      else el.scrollTop = el.scrollHeight;
    });
    onCleanup(() => cancelAnimationFrame(id));
  });
  return <div class="relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden" onKeyDown={search.onKeyDown}>
    <div class="flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-border px-2 py-1 text-xs text-muted-foreground">
      <span role="status" class="tabular-nums">{range()} · {props.copy.sectionScope}
        <Show when={target() === null}> · {props.copy.unavailable} L{props.location && 'line' in props.location && props.location.line}</Show></span>
      <div class="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" disabled={index() === 1} onClick={() => go(1)}>{props.copy.fileStart}</Button>
        <Button size="sm" variant="ghost" aria-label={props.copy.previousSection} title={props.copy.previousSection} disabled={index() === 1} onClick={() => go(index()-1)}><ChevronLeft class="size-4" /></Button>
        <input class="h-7 w-14 rounded border border-border bg-background px-1 text-center tabular-nums text-foreground" type="number" min="1" max={count()} value={index()} aria-label={props.copy.sectionNumber}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); go(event.currentTarget.valueAsNumber); } }}
          onBlur={event => { event.currentTarget.value = String(index()); }} /> / {count()}
        <Button size="sm" variant="ghost" aria-label={props.copy.nextSection} title={props.copy.nextSection} disabled={atEnd()} onClick={() => go(index()+1)}><ChevronRight class="size-4" /></Button>
        <Button size="sm" variant="ghost" disabled={atEnd()} onClick={() => go(count())}>{props.copy.fileEnd}</Button>
        <Button size="sm" variant="ghost" aria-label={props.copy.findText} title={props.copy.findText} onClick={event => search.show(event.currentTarget)}><Search class="size-4" /></Button>
      </div>
    </div>
    <div class="absolute right-2 top-10 z-10 max-w-full" hidden={!search.open()}><TextSearchBar search={search} labels={{find: props.copy.findText, previous: props.copy.previousMatch, next: props.copy.nextMatch, close: props.copy.close, noMatches: props.copy.noSectionMatches, matches: (i,n) => i+' / '+n}} /></div>
    <pre ref={setContent} tabindex="0" data-floe-scroll-viewport class="m-0 min-h-0 flex-1 overflow-auto whitespace-pre p-3 font-mono text-xs leading-5"><Show when={target()} keyed fallback={<TextGroups text={props.text} />}>{selection => <>
        <TextGroups text={props.text.slice(0, selection.from)} /><mark>{props.text.slice(selection.from, selection.to) || ' '}</mark><TextGroups text={props.text.slice(selection.to).replace(/^\r?\n|^\r/, '')} />
      </>}</Show></pre>
  </div>;
}
