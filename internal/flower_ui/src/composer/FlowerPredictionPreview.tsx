import { onCleanup, onMount } from 'solid-js';

// Keep the native editor authoritative. Measure only while a suggestion is visible.
export function FlowerPredictionPreview(props: {
  id: string;
  text: string;
  hint: string;
  editor: HTMLTextAreaElement;
  accept: () => void;
}) {
  let button!: HTMLButtonElement;
  let insertion!: HTMLSpanElement;
  onMount(() => {
    const editor = props.editor;
    if (!editor?.value) return;
    const draft = editor.value;
    // Mid-text insertions must never cover the text after the caret. Also use
    // the separate row when wrapping, scrolling or bidi makes placement unsafe.
    const separate = () => {
      button.classList.add('flower-prediction-row');
      button.style.removeProperty('inset-inline-start');
      button.style.removeProperty('inset-block-start');
    };
    if (editor.selectionStart !== draft.length || /[\u0590-\u08ff]/u.test(draft)) return separate();
    const mirror = document.createElement('div');
    mirror.className = 'flower-prediction-measure';
    mirror.setAttribute('aria-hidden', 'true');
    const end = document.createElement('span');
    end.textContent = '\u200b';
    mirror.append(draft, end);
    button.before(mirror);
    const measure = () => {
      const css = getComputedStyle(editor);
      if (css.direction !== 'ltr') return separate();
      Object.assign(mirror.style, {
        width: editor.clientWidth + 'px', font: css.font, lineHeight: css.lineHeight, padding: css.padding,
        letterSpacing: css.letterSpacing, wordSpacing: css.wordSpacing, tabSize: css.tabSize,
        whiteSpace: css.whiteSpace, overflowWrap: css.overflowWrap, wordBreak: css.wordBreak,
      });
      const line = parseFloat(css.lineHeight);
      const left = end.offsetLeft - editor.scrollLeft;
      const top = end.offsetTop - editor.scrollTop - (line - end.offsetHeight) / 2;
      if (top < -1 || top + line > editor.clientHeight + 1 || left < 0 || editor.clientWidth - left < 128) return separate();
      button.classList.remove('flower-prediction-row');
      button.style.insetInlineStart = editor.offsetLeft + left + 'px';
      button.style.insetBlockStart = editor.offsetTop + Math.max(0, top) + 'px';
      if (button.scrollWidth > button.clientWidth || insertion.scrollWidth > insertion.clientWidth) separate();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(editor);
    editor.addEventListener('scroll', measure);
    measure();
    onCleanup(() => {
      observer.disconnect();
      editor.removeEventListener('scroll', measure);
      mirror.remove();
    });
  });
  return (
    <button ref={button} type="button" class="flower-composer-prediction" id={props.id} tabindex={-1}
      title={props.text} aria-keyshortcuts="Tab" onMouseDown={event => event.preventDefault()} onClick={props.accept}>
      <span ref={insertion} class="truncate" dir="auto">{props.text}</span>
      <kbd aria-hidden="true">Tab</kbd>
      <span class="sr-only">{props.hint}</span>
    </button>
  );
}
