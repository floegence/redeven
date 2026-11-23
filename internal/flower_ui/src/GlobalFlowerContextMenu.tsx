import { onCleanup, type JSX } from 'solid-js';
import { createFlowerAskScopes, FlowerAskScopes, type FlowerAskOwner } from './FlowerAskScope';
import { ContextMenuActions, type ContextMenuRequest, type ContextMenuEditingLabels } from '@floegence/floe-webapp-core/ui';
import { FlowerContextMenuIcon } from './icons/FlowerSoftAuraIcon';

export function GlobalFlowerContextMenu(props: {
  enabled?: boolean;
  disabled?: boolean;
  label: string;
  editingLabels: ContextMenuEditingLabels;
  onError: (error: unknown) => void;
  prepare: (request: ContextMenuRequest) => () => void;
  pageOwner?: (target: HTMLElement) => FlowerAskOwner | undefined;
  children: JSX.Element;
}) {
  const scopes = createFlowerAskScopes();
  onCleanup(() => scopes.dispose());
  return <FlowerAskScopes.Provider value={scopes}><ContextMenuActions enabled={props.enabled} label={props.label} zIndex={5100} portalScope="viewport"
    editing={{ labels: props.editingLabels, onError: props.onError }}
    actions={request => {
      const owner = scopes.captureTarget(request.target)?.value ?? props.pageOwner?.(request.target);
      return [{ id: 'assistant.ask.flower', label: props.label, disabled: props.disabled || owner?.disabled,
        icon: () => <FlowerContextMenuIcon />, onSelect: owner ? owner.prepare(request) : props.prepare(request) }];
    }}>
    {props.children}
  </ContextMenuActions></FlowerAskScopes.Provider>;
}
