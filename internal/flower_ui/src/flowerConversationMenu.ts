import type { Accessor } from 'solid-js';
import type { FlowerConversationParts } from './FlowerSurface';

// A host may mix its own commands into the menu. Resolve the current action at
// selection time and return focus/popover ownership to the actual trigger.
export function createFlowerConversationMenu(parts: Accessor<FlowerConversationParts | undefined>) {
  let anchor: HTMLElement | undefined;
  const actions = () => parts()?.actions() ?? [];
  return {
    bind(element: HTMLElement) { anchor = element; },
    items: () => actions().map(({id, label, icon, disabled}) => ({id: `flower:${id}`, label, icon, disabled})),
    select(id: string) {
      if (!id.startsWith('flower:')) return false;
      const source = anchor?.closest<HTMLElement>('button, [role="button"]');
      const action = actions().find(action => `flower:${action.id}` === id);
      if (source?.isConnected && action && !action.disabled) action.run(source);
      return true;
    },
  };
}
