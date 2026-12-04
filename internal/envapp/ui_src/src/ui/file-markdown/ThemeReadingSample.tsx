import { createEffect } from 'solid-js';
import DOMPurify from 'dompurify';
import type { RedevenLocale } from '../../../../../../desktop/src/shared/i18n/localeMeta';
import { filePreviewLabels } from '../../../../../settings_ui/src/themeStudioLocale';
import { parseMarkdown } from './markedConfig';
import './FileMarkdown.css';

export default function ThemeReadingSample(props: { locale: RedevenLocale }) {
  let body!: HTMLDivElement;
  createEffect(() => {
    const fragment = DOMPurify.sanitize(parseMarkdown(filePreviewLabels[props.locale][3]), { RETURN_DOM_FRAGMENT: true, FORBID_ATTR: ['id', 'href'] });
    if (fragment) body.replaceChildren(fragment);
    else body.replaceChildren();
  });
  return <article class="redeven-reading-surface"><div ref={body} class="file-markdown-body" /></article>;
}
