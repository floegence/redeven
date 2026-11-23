import { onCleanup } from 'solid-js';
import { DESKTOP_WINDOW_CHROME_NO_DRAG_ATTR } from '../../../../../../desktop/src/shared/windowChromeContract';

const claims = new WeakMap<Element, number>();

export function retainTitlebarPointerInput(element: Element) {
  claims.set(element, (claims.get(element) ?? 0) + 1);
  element.setAttribute(DESKTOP_WINDOW_CHROME_NO_DRAG_ATTR, 'true');
  onCleanup(() => {
    const remaining = claims.get(element)! - 1;
    if (remaining) claims.set(element, remaining);
    else {
      claims.delete(element);
      element.removeAttribute(DESKTOP_WINDOW_CHROME_NO_DRAG_ATTR);
    }
  });
}
