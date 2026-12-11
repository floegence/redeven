import type {
  PluginConfirmationDecision,
  PluginConfirmationHandler,
  PluginConfirmationIntent,
} from '@floegence/redevplugin-ui';
import { Match, Show, Suspense, Switch, lazy, createEffect, createSignal, onCleanup, type Accessor, type JSX } from 'solid-js';

const AppConfirmationDialogEntry = lazy(() => import('./AppConfirmationDialog').then(module => ({ default: module.AppConfirmationDialogEntry })));
const AppFlowerConfigurationDialog = lazy(() => import('./AppFlowerConfiguration').then(module => ({ default: module.AppFlowerConfigurationDialog })));
const AppFlowerApprovalDialog = lazy(() => import('./AppFlowerApproval').then(module => ({ default: module.AppFlowerApprovalDialog })));
const AppFlowerSelection = lazy(() => import('./AppFlowerSelection'));

const CONFIRMATION_ENTRY_REARM_DELAY_MS = 750;

export type AppConfirmationOwner = Readonly<{
  appID: string;
  displayName?: string;
  appInstanceID: string;
  surfaceID: string;
  canConfirm: () => boolean;
}>;

export type ConfirmationQueueEntry = {
  id: number;
  owner: AppConfirmationOwner;
  intent: PluginConfirmationIntent;
  resolve: (decision: PluginConfirmationDecision) => void;
  removeAbortListener: () => void;
  settled: boolean;
};

export type AppConfirmationQueue = Readonly<{
  active: Accessor<ConfirmationQueueEntry | undefined>;
  pendingCount?: Accessor<number>;
  createHandler: (owner: AppConfirmationOwner) => PluginConfirmationHandler;
  approveActive: (expectedEntryID: number) => void;
  rejectActive: (expectedEntryID: number) => void;
  dismissActive: (expectedEntryID: number) => void;
  cancelOwner: (owner: object) => void;
  cancelAll: () => void;
}>;

export function createAppConfirmationQueue(): AppConfirmationQueue {
  const [entries, setEntries] = createSignal<readonly ConfirmationQueueEntry[]>([]);
  let nextID = 0;

  const resolveEntry = (entry: ConfirmationQueueEntry, confirmed: boolean, dismissed = false) => {
    if (entry.settled) return;
    entry.settled = true;
    entry.removeAbortListener();
    entry.resolve(dismissed ? { confirmed: false, dismissed: true } : { confirmed });
  };

  const settleActive = (expectedEntryID: number, confirmed: boolean, dismissed = false) => {
    let settled: ConfirmationQueueEntry | undefined;
    setEntries((current) => {
      if (current[0]?.id !== expectedEntryID) return current;
      [settled] = current;
      return current.slice(1);
    });
    if (settled) {
      const activeOwner = settled.owner.canConfirm() && !settled.intent.signal.aborted;
      resolveEntry(settled, confirmed && activeOwner, dismissed && activeOwner);
    }
  };

  const cancelMatching = (matches: (entry: ConfirmationQueueEntry) => boolean) => {
    const cancelled: ConfirmationQueueEntry[] = [];
    setEntries((current) => current.filter((entry) => {
      if (!matches(entry)) return true;
      cancelled.push(entry);
      return false;
    }));
    for (const entry of cancelled) resolveEntry(entry, false);
  };

  return Object.freeze({
    active: () => entries()[0],
    pendingCount: () => entries().length,
    createHandler(owner) {
      return (intent) => {
        if (intent.signal.aborted || !owner.canConfirm()) return { confirmed: false };
        return new Promise<PluginConfirmationDecision>((resolve) => {
          const abort = () => {
            let aborted: ConfirmationQueueEntry | undefined;
            setEntries((current) => current.filter((entry) => {
              if (entry.id !== nextEntry.id) return true;
              aborted = entry;
              return false;
            }));
            if (aborted) resolveEntry(aborted, false);
          };
          const nextEntry: ConfirmationQueueEntry = {
            id: ++nextID,
            owner,
            intent: cloneConfirmationIntent(intent),
            resolve,
            removeAbortListener: () => intent.signal.removeEventListener('abort', abort),
            settled: false,
          };
          intent.signal.addEventListener('abort', abort, { once: true });
          setEntries((current) => [...current, nextEntry]);
        });
      };
    },
    approveActive: (expectedEntryID) => settleActive(expectedEntryID, true),
    rejectActive: (expectedEntryID) => settleActive(expectedEntryID, false),
    dismissActive: (expectedEntryID) => settleActive(expectedEntryID, false, true),
    cancelOwner: (owner) => cancelMatching((entry) => entry.owner === owner),
    cancelAll: () => cancelMatching(() => true),
  });
}

export function AppConfirmationDialog(props: {
  queue: AppConfirmationQueue;
}): JSX.Element {
  const [blockedApprovalEntryID, setBlockedApprovalEntryID] = createSignal<number>();
  const [presentedEntryID, setPresentedEntryID] = createSignal<number>();
  let previousVisibleEntryID: number | undefined;

  createEffect(() => {
    const activeEntryID = props.queue.active()?.id;
    if (activeEntryID === undefined) {
      setBlockedApprovalEntryID(undefined);
      if (previousVisibleEntryID === undefined) return;

      const timer = window.setTimeout(() => {
        if (props.queue.active() === undefined) previousVisibleEntryID = undefined;
      }, CONFIRMATION_ENTRY_REARM_DELAY_MS);
      onCleanup(() => window.clearTimeout(timer));
      return;
    }
    if (presentedEntryID() !== activeEntryID || activeEntryID === previousVisibleEntryID) return;

    const replacesVisibleEntry = previousVisibleEntryID !== undefined;
    previousVisibleEntryID = activeEntryID;
    setBlockedApprovalEntryID(replacesVisibleEntry ? activeEntryID : undefined);
    if (!replacesVisibleEntry) return;

    // IMPORTANT: replacement approval stays inert so repeated input cannot confirm an unseen entry.
    const timer = window.setTimeout(() => {
      if (props.queue.active()?.id === activeEntryID) setBlockedApprovalEntryID(undefined);
    }, CONFIRMATION_ENTRY_REARM_DELAY_MS);
    onCleanup(() => window.clearTimeout(timer));
  });

  return (
    <Show keyed when={props.queue.active()}>
      {(entry) => {
        const dialog = { entry, queue: props.queue, onPresented: () => setPresentedEntryID(entry.id), approvalArmed: () => presentedEntryID() === entry.id && blockedApprovalEntryID() !== entry.id };
        return <Suspense><Switch fallback={<AppConfirmationDialogEntry {...dialog} />}>
          <Match when={entry.intent.method === 'agent.conversation.configure'}><AppFlowerConfigurationDialog {...dialog} /></Match>
          <Match when={entry.intent.method === 'agent.conversation.approve'}><AppFlowerApprovalDialog {...dialog} /></Match>
          <Match when={entry.intent.method === 'agent.conversation.pick'}><AppFlowerSelection {...dialog} /></Match>
        </Switch></Suspense>;
      }}
    </Show>
  );
}

function cloneConfirmationIntent(intent: PluginConfirmationIntent): PluginConfirmationIntent {
  const { signal, ...json } = intent;
  return {
    ...JSON.parse(JSON.stringify(json)) as Omit<PluginConfirmationIntent, 'signal'>,
    signal,
  };
}
