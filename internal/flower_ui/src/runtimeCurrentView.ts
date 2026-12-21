import { isFlowerTurnKind } from './contracts/flowerTurnKind.generated';
import { mapFlowerActivitySummary } from './flowerLiveMapper';
import { validateParentEventPage } from './parentEventPage';
import { flowerCurrentToolCallPreviews, flowerToolCallPreviewItemID } from './toolCallPreview';
import { mapFlowerCompactionProgress, mapFlowerProviderRequestProgress, mapFlowerProviderTransportProgress } from './providerRequestProgress';
import { sampleFlowerTurnClock } from './flowerTurnClock';
import { mapFlowerCitationSources } from './chat/markdown/flowerCitations';
import { mapFlowerGoal, mapFlowerGoalChange, mapFlowerCancellation } from './flowerLiveMapper';
import type {
  FlowerActivityApprovalState,
  FlowerActivityItem,
  FlowerActivityTimelineBlock,
  FlowerChatMessage,
  FlowerRuntimeCurrentItem,
  FlowerRuntimeCurrentView,
  FlowerRuntimeInteraction,
  FlowerRunProgress,
  FlowerRunProgressPhase,
  FlowerThreadSnapshot,
} from './contracts/flowerSurfaceContracts';
import { mapFlowerActivityItem } from './flowerLiveMapper';
import { flowerAttachmentDisplayKind, safeFlowerAttachmentURL } from './attachments/flowerAttachmentPresentation';
import { inputResponseBlockFromInteraction, inputResponseVisibleText } from './inputResponse';
import { readPresentationValue, retainEqualValue, retainThreadPresentation } from './presentationIdentity';
import { retainThreadFileActivityTargets } from './fileActivityTargets';
import { retainThinkingTiming, runtimeThinkingTiming } from './thinkingTiming';

type ResolvedApprovalState = Exclude<FlowerActivityApprovalState, 'requested'>;

function trim(value: unknown): string {
  return String(value ?? '').trim();
}

type RuntimeExecutionIdentity = Readonly<{ turnID: string; runID: string }>;
type PresentationItem = Omit<FlowerRuntimeCurrentItem, 'ordinal'>;
type MessageOwner = Pick<FlowerThreadSnapshot, 'thread_id' | 'updated_at_ms'>;
type MessageControls = Pick<FlowerRuntimeCurrentView, 'interactions' | 'tool_call_previews'>;

function runtimeInteractionIdentity(interaction: FlowerRuntimeInteraction): RuntimeExecutionIdentity {
  const interactionID = trim(interaction.id);
  const turnID = trim(interaction.turn_id);
  const runID = trim(interaction.run_id);
  if (!interactionID || !turnID || !runID) {
    throw new Error('Redi contract error: current interaction requires exact id, turn_id, and run_id.');
  }
  return { turnID, runID };
}

function runtimeItemIdentity(item: PresentationItem, origin: 'live' | 'reading'): RuntimeExecutionIdentity {
  const itemID = trim(item.id);
  const turnID = trim(item.turn_id);
  const runID = trim(item.run_id);
  const threadOwned = item.kind === 'goal' || origin === 'reading' && (item.kind === 'user' || item.kind === 'assistant');
  if (!itemID || Boolean(turnID) !== Boolean(runID) || !turnID && !threadOwned) {
    throw new Error('Redi contract error: current item requires exact id, turn_id, and run_id.');
  }
  if (item.interaction) {
    const interaction = runtimeInteractionIdentity(item.interaction);
    if (interaction.turnID !== turnID || interaction.runID !== runID) {
      throw new Error('Redi contract error: current item and interaction execution identity differ.');
    }
  }
  return { turnID, runID };
}

function runtimeRunProgressPhase(value: unknown): FlowerRunProgressPhase {
  switch (trim(value)) {
    case 'preparing':
    case 'waiting_response':
    case 'streaming':
    case 'retrying':
    case 'finalizing':
    case 'awaiting_confirmation':
    case 'tool_execution':
      return trim(value) as FlowerRunProgressPhase;
    default:
      throw new Error(`Redi contract error: unsupported run progress phase ${trim(value) || '<empty>'}.`);
  }
}

function runtimeRunProgress(current: FlowerRuntimeCurrentView, previous?: FlowerRunProgress | null): FlowerRunProgress | null {
  if (!current.run_progress) return null;
  const runID = trim(current.run_id);
  const turnID = trim(current.turn_id);
  if (!runID || !turnID) {
    throw new Error('Redi contract error: run progress requires exact run_id and turn_id.');
  }
  const retry = current.run_progress.retry;
  return { run_id: runID, turn_id: turnID, phase: runtimeRunProgressPhase(current.run_progress.phase), ...(current.run_progress.transport ? { transport: mapFlowerProviderTransportProgress(current.run_progress.transport) } : {}), ...(retry ? { retry } : {}),
    ...(current.run_progress.compaction ? { compaction: mapFlowerCompactionProgress(current.run_progress.compaction, current.sampled_at_ms, previous?.compaction), sampled_at_ms: Number(current.sampled_at_ms) } : {}),
    ...(current.run_progress.request ? { request: mapFlowerProviderRequestProgress(current.run_progress.request, current.sampled_at_ms, previous?.request), sampled_at_ms: current.sampled_at_ms } : {}),
  };
}

function approvalTarget(value: unknown): { kind: string; label: string } | null {
  const encoded = trim(value);
  if (!encoded) return null;
  const separator = encoded.indexOf(':');
  if (separator <= 0) return { kind: 'resource', label: encoded };
  const kind = trim(encoded.slice(0, separator));
  const label = trim(encoded.slice(separator + 1));
  if (!kind || !label) return { kind: 'resource', label: encoded };
  return { kind, label };
}

function messageStatus(item: PresentationItem): FlowerChatMessage['status'] {
  return item.live ? 'streaming' : 'complete';
}

function itemCreatedAt(item: Pick<PresentationItem, 'created_at'>, fallback: number): number {
  const parsed = Date.parse(String(item.created_at ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function itemReferences(item: PresentationItem): FlowerChatMessage['references'] {
  const references = (item.references ?? []).filter(reference => trim(reference.reference_id) && trim(reference.label));
  return references.length > 0 ? references : undefined;
}

function attachmentBlocks(attachments: readonly Readonly<{
  name: string;
  mime_type?: string;
  size_bytes?: number;
  url?: string;
}>[] | undefined): NonNullable<FlowerChatMessage['blocks']> {
  const blocks: Array<NonNullable<FlowerChatMessage['blocks']>[number]> = [];
  for (const attachment of attachments ?? []) {
    const name = trim(attachment.name);
    const mimeType = trim(attachment.mime_type);
    const size = Number(attachment.size_bytes);
    if (!name || !mimeType || !Number.isFinite(size) || size < 0) continue;
    const url = safeFlowerAttachmentURL(attachment.url);
    if (flowerAttachmentDisplayKind(mimeType) === 'image' && url) {
      blocks.push({ type: 'image', src: url, alt: name });
      continue;
    }
    blocks.push({
      type: 'file' as const,
      name,
      size: Math.floor(size),
      mimeType,
      ...(url ? { url } : {}),
    });
  }
  return blocks;
}

function itemAttachmentBlocks(item: PresentationItem): NonNullable<FlowerChatMessage['blocks']> {
  return attachmentBlocks(item.attachments);
}

function activityItem(raw: Readonly<Record<string, unknown>>): FlowerActivityItem {
  const mapped = mapFlowerActivityItem(raw);
  if (!mapped) {
    throw new Error('Redi contract error: typed current tool item requires an activity item identity.');
  }
  return mapped;
}

function resolvedApprovalState(interaction: FlowerRuntimeInteraction): ResolvedApprovalState | undefined {
  const outcome = trim(interaction.resolution?.outcome).toLowerCase();
  if (outcome === 'cancelled' || outcome === 'canceled') return 'canceled';
  if (outcome === 'timed_out') return 'timed_out';
  if (outcome === 'rejected') return 'rejected';
  if (outcome === 'approved') return 'approved';
  const approved = interaction.resolution?.approved ?? interaction.approved;
  if (approved === true) return 'approved';
  if (approved === false) return 'rejected';
  return undefined;
}

function mergeResolvedApproval(activity: FlowerActivityItem, interaction: FlowerRuntimeInteraction): FlowerActivityItem {
  const approvalState = resolvedApprovalState(interaction);
  if (!approvalState) return activity;
  const attentionReasons = activity.attention_reasons?.filter((reason) => reason !== 'approval' && reason !== 'waiting');
  const base = {
    ...activity,
    approval_state: approvalState,
    ...(attentionReasons?.length ? { attention_reasons: attentionReasons } : { attention_reasons: undefined }),
  };
  switch (approvalState) {
    case 'approved':
      return {
        ...base,
        status: activity.status === 'waiting' ? 'pending' : activity.status,
        severity: activity.status === 'waiting' ? 'normal' : activity.severity,
        needs_attention: activity.status === 'waiting' ? false : activity.needs_attention,
        requires_approval: true,
      };
    case 'rejected':
      return { ...base, status: 'declined', severity: 'quiet', needs_attention: false, requires_approval: false };
    case 'canceled':
      return { ...base, status: 'canceled', severity: 'warning', needs_attention: false, requires_approval: true };
    case 'timed_out':
      return { ...base, status: 'error', severity: 'blocking', needs_attention: true, requires_approval: true };
  }
}

function activityBlock(base: MessageOwner, view: MessageControls, item: PresentationItem, identity: RuntimeExecutionIdentity): FlowerActivityTimelineBlock {
  let activity: FlowerActivityItem = { ...activityItem(item.activity ?? {}), item_id: item.id, ...(item.activity_bodies?.length ? { body_pending: true } : {}) };
  if (item.activity_summary) {
    const field_summary = mapFlowerActivitySummary(item.activity_summary);
    if (item.activity?.presentation || item.activity_bodies?.length) throw new Error('Redi contract error: summary and complete activity overlap.');
    const payload: Record<string, unknown> = {};
    for (const field of field_summary.fields) if (field.path.startsWith('/payload/') && field.kind === 'scalar') {
      payload[field.path.slice('/payload/'.length)] = field.value;
    }
    for (const [path, value] of Object.entries(field_summary.values ?? {})) if (/^\/payload\/[^/]+$/u.test(path)) payload[path.slice('/payload/'.length)] = value;
    activity = { ...activity, label: field_summary.label, description: field_summary.description,
      renderer: field_summary.renderer, ...(Object.keys(payload).length ? { payload } : {}),
      ...(field_summary.values?.['/chips'] ? { chips: field_summary.values['/chips'] as FlowerActivityItem['chips'] } : {}),
      ...(field_summary.values?.['/target_refs'] ? { target_refs: field_summary.values['/target_refs'] as FlowerActivityItem['target_refs'] } : {}), field_summary };
  }
  const toolCallID = trim(item.activity?.tool_id);
  const resolvedApproval = toolCallID ? (view.interactions ?? []).find((interaction) => (
    interaction.kind === 'approval'
    && interaction.resolved
    && trim(interaction.turn_id) === identity.turnID
    && trim(interaction.run_id) === identity.runID
    && (trim(interaction.tool_call_id) || trim(interaction.approval?.tool_call_id)) === toolCallID
  )) : undefined;
  if (resolvedApproval) activity = mergeResolvedApproval(activity, resolvedApproval);
  const preview = (view.tool_call_previews ?? []).find(call => call.thread_id === base.thread_id
    && call.turn_id === identity.turnID && call.run_id === identity.runID && call.call_id === toolCallID);
  if (preview?.preview && ['pending', 'running', 'waiting'].includes(activity.status)) {
    activity = { ...activity, argument_preview: preview.preview };
  }
  return {
    type: 'activity-timeline',
    schema_version: 1,
    thread_id: base.thread_id,
    turn_id: identity.turnID,
    run_id: identity.runID,
    summary: {
      status: activity.status,
      severity: activity.severity,
      needs_attention: activity.needs_attention,
      total_items: 1,
      counts: { [activity.status]: 1 },
    },
    items: [activity],
  };
}

export function runtimeMessages(base: FlowerThreadSnapshot, view: FlowerRuntimeCurrentView): readonly FlowerChatMessage[] {
  const previews = flowerCurrentToolCallPreviews(view);
  return projectFlowerMessageItems(base, view.items ?? [], 'live', { interactions: view.interactions, tool_call_previews: previews });
}

export function projectFlowerMessageItems(base: MessageOwner, items: readonly PresentationItem[], origin: 'live' | 'reading', view: MessageControls = {}): readonly FlowerChatMessage[] {
  const previews = view.tool_call_previews ?? [];
  const matchedCalls = new Set<string>();
  const messages: FlowerChatMessage[] = [];
  const seenItemIDs = new Set<string>();
  for (const item of items) {
    const identity = runtimeItemIdentity(item, origin);
    const itemID = trim(item.id);
    if (!itemID || seenItemIDs.has(itemID)) continue;
    seenItemIDs.add(itemID);
    if (item.canonical_ordinal !== undefined && (!Number.isSafeInteger(item.canonical_ordinal) || item.canonical_ordinal < 1)) throw new Error("Redi contract error: invalid canonical item position.");
    const createdAtMs = itemCreatedAt(item, base.updated_at_ms);
    const references = itemReferences(item);
    const attachmentBlocks = itemAttachmentBlocks(item);
    if (item.kind === 'goal') {
      const goal = mapFlowerGoalChange(item.goal);
      messages.push({ id: itemID, thread_id: base.thread_id, ...(identity.turnID ? { turn_id: identity.turnID, run_id: identity.runID } : {}), role: 'system', content: '', status: 'complete', created_at_ms: createdAtMs, canonical_ordinal: item.canonical_ordinal, goal });
      continue;
    }
    if (item.kind === 'interaction') {
      const interaction = item.interaction;
      if (!interaction?.resolved) continue;
      if (interaction.kind === 'input') {
        const block = inputResponseBlockFromInteraction(interaction);
        if (!block) continue;
        messages.push({
          id: itemID, thread_id: base.thread_id, turn_id: identity.turnID, run_id: identity.runID, role: 'user',
          content: inputResponseVisibleText(block), status: 'complete', created_at_ms: createdAtMs, canonical_ordinal: item.canonical_ordinal,
          blocks: [block],
          ...(references ? { references } : {}),
        });
        continue;
      }
      continue;
    }
    if (item.kind === 'tool') {
      matchedCalls.add(JSON.stringify([identity.turnID, identity.runID, trim(item.activity?.tool_id)]));
      messages.push({
        id: itemID, thread_id: base.thread_id, turn_id: identity.turnID, run_id: identity.runID, role: 'assistant',
        content: '', status: 'complete', created_at_ms: createdAtMs, canonical_ordinal: item.canonical_ordinal,
        blocks: [activityBlock(base, view, item, identity)],
        ...(item.live ? { live: true } : {}),
        ...(references ? { references } : {}),
      });
      continue;
    }
    if (item.kind === 'thinking') {
      messages.push({
        id: itemID, thread_id: base.thread_id, turn_id: identity.turnID, run_id: identity.runID, role: 'assistant',
        content: '', status: messageStatus(item), created_at_ms: createdAtMs, canonical_ordinal: item.canonical_ordinal,
        blocks: [{ type: 'thinking', content: String(item.text ?? '') }],
        thinking_timing: runtimeThinkingTiming(item),
        ...(item.thinking_detail_bytes ? { thinking_detail_bytes: item.thinking_detail_bytes } : {}),
        ...(item.live ? { live: true } : {}),
        ...(references ? { references } : {}),
      });
      continue;
    }
    messages.push({
      id: itemID, thread_id: base.thread_id, ...(identity.turnID ? { turn_id: identity.turnID, run_id: identity.runID } : {}),
      role: item.kind === 'user' || item.kind === 'steering' ? 'user' : 'assistant',
      ...(item.rule_sources?.length ? { rule_sources: item.rule_sources } : {}),
      ...(item.steering ? { steering: item.steering } : {}), content: String(item.text ?? ''),
      ...(item.kind === 'assistant' && item.sources?.length ? { sources: mapFlowerCitationSources(item.sources) } : {}),
      status: messageStatus(item), created_at_ms: createdAtMs, canonical_ordinal: item.canonical_ordinal,
      ...(attachmentBlocks.length > 0 ? { blocks: attachmentBlocks } : {}),
      ...(item.live ? { live: true, active_cursor: item.kind === 'assistant' } : {}),
      ...(references ? { references } : {}),
    });
  }
  for (const call of previews) {
    if (matchedCalls.has(JSON.stringify([call.turn_id, call.run_id, call.call_id]))) continue;
    messages.push({
      id: flowerToolCallPreviewItemID(call), thread_id: call.thread_id, turn_id: call.turn_id, run_id: call.run_id,
      role: 'assistant', content: '', status: 'streaming', created_at_ms: base.updated_at_ms,
      blocks: [{ type: 'tool-call-preview', call }],
    });
  }
  const byID = new Map(items.map(item => [item.id, item]));
  return messages.map(message => {
    const item = byID.get(message.id);
    const pending = item?.body ? { kind: 'text' as const, bytes: item.body.bytes }
      : item?.activity_bodies?.length ? { kind: 'activity' as const, bytes: item.activity_bodies.reduce((size, part) => size + part.bytes, 0) } : undefined;
    return pending ? { ...message, body_pending: pending } : message;
  });
}

function runtimeApprovalActions(
  base: FlowerThreadSnapshot,
  view: FlowerRuntimeCurrentView,
): NonNullable<FlowerThreadSnapshot['approval_actions']> {
  const pending = (view.interactions ?? []).filter((interaction) => (
    interaction.kind === 'approval' && !interaction.resolved && interaction.approval
  ));
  return pending.map((interaction, index) => {
    const identity = runtimeInteractionIdentity(interaction);
    const approval = interaction.approval!;
    return {
      action_id: trim(interaction.id),
      origin: 'main_tool' as const,
      run_id: identity.runID,
      turn_id: identity.turnID,
      tool_id: trim(interaction.tool_call_id) || trim(approval.tool_call_id),
      tool_name: trim(approval.tool_name),
      state: 'requested' as const,
      status: 'pending' as const,
      surface_role: 'primary_action' as const,
      requested_at_ms: base.updated_at_ms,
      can_approve: true,
      queue_order: index + 1,
      batch_index: index + 1,
      batch_size: pending.length,
      summary: {
        label: trim(approval.label) || trim(approval.tool_name),
        ...(trim(approval.description) ? { description: trim(approval.description) } : {}),
        ...(trim(approval.command) ? { command: approval.command } : {}),
        ...(trim(approval.risk) ? { risk: trim(approval.risk) } : {}),
        ...(approval.effects?.length ? { effects: [...approval.effects] } : {}),
        ...(approval.targets?.length ? {
          targets: approval.targets.map(approvalTarget).filter((target) => target !== null),
        } : {}),
      },
    };
  });
}

function runtimeInputRequest(
  view: FlowerRuntimeCurrentView,
): FlowerThreadSnapshot['input_request'] {
  const pending = (view.interactions ?? []).filter((candidate) => candidate.kind === 'input' && !candidate.resolved);
  if (pending.length === 0) return undefined;
  const interaction = pending[0];
  if (pending.length !== 1 || !interaction.input) {
    throw new Error('Redi contract error: current requires one complete pending input interaction.');
  }
  const input = interaction.input;
  const identity = runtimeInteractionIdentity(interaction);
  const rawQuestions: unknown = input.questions;
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw new Error('Redi contract error: typed current input interaction requires at least one question.');
  }
  const questions = rawQuestions as NonNullable<FlowerRuntimeInteraction['input']>['questions'];
  const questionIDs = new Set<string>();
  for (const question of questions) {
    if (
      !question || typeof question.id !== 'string' || typeof question.prompt !== 'string'
      || !trim(question.id) || !trim(question.prompt) || questionIDs.has(trim(question.id))
      || !['select', 'write', 'select_or_write'].includes(question.kind)
    ) {
      throw new Error('Redi contract error: typed current input question requires unique id, prompt, and kind.');
    }
    questionIDs.add(trim(question.id));
  }
  return {
    prompt_id: trim(interaction.id),
    message_id: identity.turnID,
    tool_id: trim(interaction.id),
    ...(trim(interaction.tool_call_id) ? { tool_call_id: trim(interaction.tool_call_id) } : {}),
    tool_name: trim(view.items?.find((item) => item.turn_id === interaction.turn_id && item.run_id === interaction.run_id && item.activity?.tool_id === interaction.tool_call_id)?.activity?.tool_name) || 'user_ask',
    ...(input.reason_code ? { reason_code: input.reason_code } : {}),
    ...(input.required_from_user ? { required_from_user: [...input.required_from_user] } : {}),
    ...(input.evidence_refs ? { evidence_refs: [...input.evidence_refs] } : {}),
    ...(interaction.browser_settings ? { browser_settings: interaction.browser_settings } : {}),
    ...(interaction.computer_assistance ? { computer_assistance: interaction.computer_assistance } : {}),
    questions: questions.map((question) => {
      const choices = question.choices?.length ? question.choices.map((choice) => ({
        choice_id: trim(choice.choice_id) || trim(choice.value),
        value: choice.value,
        label: choice.label,
        ...(trim(choice.description) ? { description: trim(choice.description) } : {}),
        kind: 'select' as const,
      })) : (question.options ?? []).map((option) => ({ choice_id: trim(option), value: trim(option), label: trim(option), kind: 'select' as const }));
      const choiceIDs = new Set<string>();
      for (const choice of choices) {
        if (!choice.choice_id || typeof choice.label !== 'string' || typeof choice.value !== 'string' || !trim(choice.label) || !trim(choice.value) || choiceIDs.has(choice.choice_id)) {
          throw new Error('Redi contract error: input choices require unique identity, label, and value.');
        }
        choiceIDs.add(choice.choice_id);
      }
      if ((question.kind === 'write') !== (choices.length === 0)) {
        throw new Error('Redi contract error: input choices do not match the declared response mode.');
      }
      return {
        id: trim(question.id),
        header: trim(question.header),
        question: trim(question.prompt),
        is_secret: question.secret === true,
        response_mode: question.kind as 'select' | 'write' | 'select_or_write',
        ...(question.choices_exhaustive !== undefined ? { choices_exhaustive: question.choices_exhaustive } : {}),
        ...(trim(question.write_label) ? { write_label: trim(question.write_label) } : {}),
        ...(trim(question.write_placeholder) ? { write_placeholder: trim(question.write_placeholder) } : {}),
        choices,
      };
    }),
    public_summary: trim(input.summary),
    contains_secret: questions.some((question) => question.secret === true),
  };
}

type FlowerRuntimeContext = Pick<FlowerThreadSnapshot, 'model_context' | 'context_usage' | 'context_compactions' | 'timeline_decorations'>;

export function applyFlowerRuntimeContext<T extends Pick<FlowerThreadSnapshot, 'thread_id' | 'messages'> & Partial<FlowerThreadSnapshot>>(
  base: T, context: FlowerRuntimeContext,
): T {
  if (context.model_context === undefined && context.context_usage === undefined && context.context_compactions === undefined && context.timeline_decorations === undefined) return base;
  context = { ...context,
    ...(context.model_context !== undefined ? { model_context: retainEqualValue(base.model_context, context.model_context) } : {}),
    ...(context.context_usage !== undefined ? { context_usage: retainEqualValue(base.context_usage, context.context_usage) } : {}),
    ...(context.context_compactions !== undefined ? { context_compactions: retainEqualValue(base.context_compactions, context.context_compactions) } : {}),
    ...(context.timeline_decorations !== undefined ? { timeline_decorations: retainEqualValue(base.timeline_decorations, context.timeline_decorations) } : {}),
  };
  if ((context.model_context === undefined || context.model_context === base.model_context) && (context.context_usage === undefined || context.context_usage === base.context_usage) && (context.context_compactions === undefined || context.context_compactions === base.context_compactions) && (context.timeline_decorations === undefined || context.timeline_decorations === base.timeline_decorations)) return base;
  return {
    ...base,
    ...(context.model_context !== undefined ? { model_context: context.model_context } : {}),
    ...(context.context_usage !== undefined ? { context_usage: context.context_usage } : {}),
    ...(context.context_compactions !== undefined ? { context_compactions: context.context_compactions } : {}),
    ...(context.timeline_decorations !== undefined ? { timeline_decorations: context.timeline_decorations } : {}),
  };
}

export function applyFlowerRuntimeCurrentView(
  base: FlowerThreadSnapshot,
  current: FlowerRuntimeCurrentView,
  context: FlowerRuntimeContext = {},
): FlowerThreadSnapshot {
  const projected = projectFlowerRuntimeComponents(base, current, context);
  const previousThinking = new Map(readPresentationValue(base.messages).filter(message => message.thinking_timing).map(message => [message.id, message]));
  const messages = runtimeMessages(base, current).map(message => retainThinkingTiming(message, previousThinking.get(message.id)));
  return retainThreadPresentation(base, retainThreadFileActivityTargets(base, {
    ...projected, history_window: current.window, messages, turns: validateFlowerRuntimeTurns(current),
  }));
}

export function projectFlowerRuntimeComponents(
  base: FlowerThreadSnapshot,
  current: FlowerRuntimeCurrentView,
  context: FlowerRuntimeContext = {},
  changed?: Readonly<{ interactions?: unknown; queue?: unknown; goal?: unknown; parent_events?: unknown; restored_inputs?: unknown }>,
): FlowerThreadSnapshot {
  if (current.turn_kind !== undefined && !isFlowerTurnKind(current.turn_kind)) throw new FlowerTurnPresentationError('kind', 'unsupported_value');
  const threadID = trim(current.thread_id);
  if (!threadID || threadID !== base.thread_id) {
    throw new Error('Redi contract error: current thread_id does not match the selected thread.');
  }
  const interactionsChanged = !changed || Boolean(changed.interactions);
  if (interactionsChanged) for (const interaction of current.interactions ?? []) runtimeInteractionIdentity(interaction);
  const pending = interactionsChanged ? (current.interactions ?? []).filter((interaction) => !interaction.resolved) : [];
  const approvalCount = current.window?.reading_generation ? current.attention?.approval_count ?? 0 : interactionsChanged ? pending.filter((interaction) => interaction.kind === 'approval').length : base.approval_pending_count ?? 0;
  const hasInput = interactionsChanged ? pending.some((interaction) => interaction.kind === 'input') : Boolean(base.input_request);
  const runtimeError = trim(current.error);
  const status: FlowerThreadSnapshot['status'] = hasInput || (Boolean(current.pause_count) && !approvalCount)
    ? 'waiting_user'
    : approvalCount > 0
      ? 'waiting_approval'
      : runtimeError
        ? 'failed'
        : current.activity === 'active'
          ? 'running'
          : current.last_outcome === 'failed' || current.last_outcome === 'interrupted'
            ? 'failed'
            : current.last_outcome === 'cancelled'
              ? 'canceled'
              : current.last_outcome === 'completed'
                ? 'success'
                : 'idle';
  const approvalActions = interactionsChanged ? runtimeApprovalActions(base, current) : base.approval_actions;
  const inputRequest = interactionsChanged ? runtimeInputRequest(current) : base.input_request;
  const queuedTurns = changed && !changed.queue ? base.queued_turns ?? [] : (current.queue ?? []).map((queued) => ({
    queue_id: trim(queued.id),
    request_key: trim(queued.request_key),
    input_fingerprint: trim(queued.input_fingerprint) || undefined,
    references: queued.input?.references,
    prompt: String(queued.input?.text ?? ''),
    created_at_ms: itemCreatedAt({ created_at: queued.created_at } as FlowerRuntimeCurrentItem, base.updated_at_ms),
    ...(queued.input?.attachments?.length ? {
      attachments: queued.input.attachments.map((attachment, index) => ({
        attachment_id: trim(attachment.attachment_id) || `queued:${trim(queued.id)}:${index}`,
        name: trim(attachment.name),
        mime_type: trim(attachment.mime_type),
        size_bytes: Math.max(0, Math.floor(Number(attachment.size_bytes) || 0)),
        ...(attachment.text_stats ? { text_stats: attachment.text_stats } : {}),
        ...(safeFlowerAttachmentURL(attachment.url) ? { url: safeFlowerAttachmentURL(attachment.url)! } : {}),
      })).filter((attachment) => attachment.name && attachment.mime_type),
    } : {}),
  }));
  const activeRunID = status === 'running' || status === 'waiting_approval' || status === 'waiting_user'
    ? trim(current.run_id)
    : '';
  if ((status === 'running' || status === 'waiting_approval' || status === 'waiting_user') && !activeRunID) {
    throw new Error('Redi contract error: an active thread current requires run_id.');
  }
  if (status === 'running' && !current.run_progress) {
    throw new Error('Redi contract error: a running thread current requires run_progress.');
  }
  const projected: FlowerThreadSnapshot = {
    ...base,
    goal: changed && !changed.goal ? base.goal : current.goal === undefined ? undefined : mapFlowerGoal(current.goal),
    updated_at_ms: base.updated_at_ms,
    status,
    turn_clock: sampleFlowerTurnClock(trim(current.turn_id), current.sampled_at_ms, base.turn_clock),
    active_run_id: activeRunID || undefined,
    computer_view: activeRunID && trim(current.turn_id) && trim(current.computer_view?.target_id)
      ? retainEqualValue(base.computer_view, current.computer_view) : undefined,
    current_execution: retainEqualValue(base.current_execution, trim(current.turn_id) && trim(current.run_id)
      ? { turn_id: trim(current.turn_id), run_id: trim(current.run_id), status, ...(current.turn_kind ? { turn_kind: current.turn_kind } : {}), ...(current.can_resume === true ? { can_resume: true } : {}), ...(typeof current.can_retry === 'boolean' ? { can_retry: current.can_retry } : {}) }
      : undefined),
    run_progress: retainEqualValue(base.run_progress, runtimeRunProgress(current, base.run_progress)),
    cancellation: retainEqualValue(base.cancellation, mapFlowerCancellation(current.cancellation, threadID, trim(current.run_id), trim(current.turn_id))),
    approval_pending: approvalCount > 0,
    approval_pending_count: approvalCount,
    approval_actions: approvalActions,
    input_request: inputRequest,
    queued_turn_count: current.window?.queued_count ?? queuedTurns.length,
    queued_turns: queuedTurns,
    restored_inputs: changed && !changed.restored_inputs ? base.restored_inputs : current.restored_inputs ?? [],
    parent_events: changed && !changed.parent_events ? base.parent_events : current.parent_events === undefined ? undefined : validateParentEventPage(current.parent_events, threadID),
    messages: base.messages,
    turns: base.turns,
    error: retainEqualValue(base.error, trim(current.error)
      ? { code: trim(current.run_error_code) || 'floret_turn_failed', message: trim(current.error), ...(trim(current.run_error_detail) ? { detail: trim(current.run_error_detail) } : {}) }
      : undefined),
  };
  return applyFlowerRuntimeContext(projected, context);
}

/** Contract failures retain only structural identities and counts, never content. */
export class FlowerTurnPresentationError extends Error {
  readonly code = 'flower_turn_presentation_error';
  constructor(readonly field: 'turn' | 'kind' | 'final_item_ids' | 'intermediate_item_ids',
    readonly reason: 'invalid' | 'unsupported_value' | 'missing_item' | 'duplicate_item' | 'wrong_kind' | 'empty_content' | 'execution_mismatch' | 'out_of_order',
    readonly reference?: Readonly<{ threadID: string; turnID: string; runID: string; itemID?: string; viewVersion: number; observedCount: number }>) {
    super('Redi contract error: invalid canonical turn presentation.');
    this.name = 'FlowerTurnPresentationError';
    if (reference) {
      const id = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9:_-]{1,160}$/.test(value) ? value : '';
      this.reference = Object.freeze({ threadID: id(reference.threadID), turnID: id(reference.turnID), runID: id(reference.runID),
        itemID: id(reference.itemID) || undefined, viewVersion: reference.viewVersion, observedCount: reference.observedCount });
    }
  }
}

const confirmedText = new WeakSet<FlowerRuntimeCurrentItem>();
function hasCanonicalText(item: FlowerRuntimeCurrentItem): boolean {
  if (confirmedText.has(item)) return true;
  if (trim(item.text)) { confirmedText.add(item); return true; }
  const body = item.body;
  // Floret validates full content. A bounded UTF-8 prefix can be whitespace
  // while an unread suffix contains the canonical intermediate/final answer.
  return Boolean(body && body.field === 'content' && body.source_id === item.id && !body.entry_id
    && (!body.run_id || body.run_id === item.run_id)
    && Number.isSafeInteger(body.bytes) && Number.isSafeInteger(body.preview_bytes)
    && body.preview_bytes >= 0 && body.bytes > body.preview_bytes
    && new TextEncoder().encode(item.text ?? '').length === body.preview_bytes);
}

export function validateFlowerRuntimeTurns(current: FlowerRuntimeCurrentView) {
  const duplicateItems = new Set<string>();
  const items = new Map<string, FlowerRuntimeCurrentItem>();
  for (const item of current.items ?? []) {
    if (items.has(item.id)) duplicateItems.add(item.id);
    items.set(item.id, item);
  }
  return validateIndexedFlowerRuntimeTurns(current, items, duplicateItems);
}

export function validateIndexedFlowerRuntimeTurns(current: FlowerRuntimeCurrentView,
  items: Pick<ReadonlyMap<string, FlowerRuntimeCurrentItem>, 'get' | 'size'>, duplicateItems?: ReadonlySet<string>) {
  const seen = new Set<string>();
  return (current.turns ?? []).map((turn) => {
    const failure = (field: FlowerTurnPresentationError['field'] = 'turn', reason: FlowerTurnPresentationError['reason'] = 'invalid', itemID?: string) => {
      throw new FlowerTurnPresentationError(field, reason, { threadID: current.thread_id, turnID: turn.turn_id, runID: turn.run_id, itemID, viewVersion: current.view_version, observedCount: items.size });
    };
    if (!trim(turn.turn_id) || !trim(turn.run_id) || seen.has(turn.turn_id)) failure();
    seen.add(turn.turn_id);
    const start = Date.parse(turn.started_at);
    const end = turn.ended_at === undefined ? undefined : Date.parse(turn.ended_at);
    if (!Number.isFinite(start) || end !== undefined && (!Number.isFinite(end) || end < start)) failure();
    if (turn.kind !== undefined && !isFlowerTurnKind(turn.kind)) failure('kind', 'unsupported_value');
    if (turn.outcome !== undefined && !['completed', 'failed', 'cancelled', 'interrupted'].includes(turn.outcome)) failure();
    if (turn.has_failure !== undefined && (typeof turn.has_failure !== 'boolean' || turn.has_failure && !['failed', 'interrupted'].includes(turn.outcome ?? ''))) failure();
    if ((turn.outcome === undefined) !== (end === undefined)) failure();
    if (![turn.elapsed_ms, turn.waiting_ms, turn.work_duration_ms].every((value) => Number.isSafeInteger(value) && value >= 0)
      || turn.waiting_ms + turn.work_duration_ms !== turn.elapsed_ms) failure();
    if (end !== undefined && Math.abs(end - start - turn.elapsed_ms) > 1) failure();
    if (end === undefined && turn.elapsed_ms !== 0) failure();
    if (!Array.isArray(turn.final_item_ids) || typeof turn.final_boundary_complete !== 'boolean') failure();
    if (!turn.final_boundary_complete && turn.final_item_ids.length || turn.final_boundary_complete && turn.outcome !== 'completed') failure();
    const refs = new Set<string>();
    let ordinal = 0;
    for (const id of turn.final_item_ids) {
      const item = items.get(id);
      if (!trim(id) || !item) failure('final_item_ids', 'missing_item', id);
      if (refs.has(id) || duplicateItems?.has(id)) failure('final_item_ids', 'duplicate_item', id);
      if (item!.kind !== 'assistant' || item!.live) failure('final_item_ids', 'wrong_kind', id);
      if (!hasCanonicalText(item!)) failure('final_item_ids', 'empty_content', id);
      if (item!.turn_id !== turn.turn_id || item!.run_id !== turn.run_id) failure('final_item_ids', 'execution_mismatch', id);
      if (item!.ordinal < ordinal) failure('final_item_ids', 'out_of_order', id);
      refs.add(id); ordinal = item!.ordinal;
    }
    if (turn.intermediate_item_ids !== undefined && !Array.isArray(turn.intermediate_item_ids)) failure();
    const intermediates = new Set<string>();
    let intermediateOrdinal = 0;
    for (const id of turn.intermediate_item_ids ?? []) {
      const item = items.get(id);
      if (!trim(id) || !item) failure('intermediate_item_ids', 'missing_item', id);
      if (intermediates.has(id) || refs.has(id) || duplicateItems?.has(id)) failure('intermediate_item_ids', 'duplicate_item', id);
      if (item!.kind !== 'assistant') failure('intermediate_item_ids', 'wrong_kind', id);
      if (!hasCanonicalText(item!)) failure('intermediate_item_ids', 'empty_content', id);
      if (item!.turn_id !== turn.turn_id || !trim(item!.run_id)) failure('intermediate_item_ids', 'execution_mismatch', id);
      if (item!.ordinal < intermediateOrdinal) failure('intermediate_item_ids', 'out_of_order', id);
      intermediates.add(id); intermediateOrdinal = item!.ordinal;
    }
    return { ...turn, final_item_ids: [...turn.final_item_ids], ...(turn.intermediate_item_ids ? { intermediate_item_ids: [...turn.intermediate_item_ids] } : {}) };
  });
}
