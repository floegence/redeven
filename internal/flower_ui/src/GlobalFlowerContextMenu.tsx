import { createContext, onCleanup, useContext, type JSX } from 'solid-js';
import { createFlowerAskScopes, FlowerAskScopes, type FlowerAskOwner } from './FlowerAskScope';
import { ContextMenuActions, type ContextMenuRequest, type ContextMenuEditingLabels } from '@floegence/floe-webapp-core/ui';
import { FlowerContextMenuIcon } from './icons/FlowerSoftAuraIcon';

type TranscriptContext = Extract<import('./contextActionWire').ContextActionContextItem, { kind: 'text_snapshot' | 'thread_reference' }>;
type SelectionLauncher = (request: { context: readonly TranscriptContext[]; title: string; x: number; y: number }) => void;
const TranscriptLauncher = createContext<() => SelectionLauncher | undefined>();
export const useTranscriptLauncher = () => useContext(TranscriptLauncher);
const EditingLabels = createContext<() => ContextMenuEditingLabels>();
export const useTranscriptEditingLabels = () => useContext(EditingLabels);

export function GlobalFlowerContextMenu(props: {
  enabled?: boolean;
  pageAskEnabled?: boolean;
  disabled?: boolean;
  label: string;
  editingLabels: ContextMenuEditingLabels;
  onError: (error: unknown) => void;
  prepare: (request: ContextMenuRequest) => () => void;
  pageOwner?: (target: HTMLElement) => FlowerAskOwner | undefined;
  askSelection?: SelectionLauncher;
  children: JSX.Element;
}) {
  const scopes = createFlowerAskScopes();
  onCleanup(() => scopes.dispose());
  return <FlowerAskScopes.Provider value={scopes}><ContextMenuActions enabled={props.enabled} label={props.label} zIndex={5100} portalScope="viewport"
    editing={{ labels: props.editingLabels, onError: props.onError }}
    actions={request => {
      const conversations = '[data-flower-presentation], [data-flower-private-transcript], [data-flower-floating-layer], .flower-island';
      if (props.pageAskEnabled === false || request.target.closest(conversations)) return [];
      if (request.selection) {
        const doc = request.target.ownerDocument, selection = doc.getSelection();
        if (selection && Array.from(doc.querySelectorAll(conversations)).some(panel =>
          Array.from({length:selection.rangeCount}, (_, i) => selection.getRangeAt(i)).some(range => range.intersectsNode(panel)))) return [];
      }
      const owner = scopes.captureTarget(request.target)?.value ?? props.pageOwner?.(request.target);
      return [{ id: 'assistant.ask.flower', label: props.label, disabled: props.disabled || owner?.disabled,
        icon: () => <FlowerContextMenuIcon />, onSelect: owner ? owner.prepare(request) : props.prepare(request) }];
    }}>
    <EditingLabels.Provider value={() => props.editingLabels}>
      <TranscriptLauncher.Provider value={() => props.enabled === false || props.disabled ? undefined : props.askSelection}>{props.children}</TranscriptLauncher.Provider>
    </EditingLabels.Provider>
  </ContextMenuActions></FlowerAskScopes.Provider>;
}
