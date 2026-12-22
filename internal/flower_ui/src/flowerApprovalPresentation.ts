import type { FlowerSettingsCopy } from './copy';
import { builtinSkills } from './extensions/skillsMessages';
import type { ExtensionI18n } from './extensions/context';
import type { FlowerToolActivityCopy } from './toolActivityCopy';
import type { FlowerApprovalAction, FlowerSafeTarget } from './contracts/flowerSurfaceContracts';

export type FlowerApprovalPresentationCopy = Readonly<{
  title: string;
  editFile: string;
  runCommand: string;
  accessNetwork: string;
  toolActivity: Pick<FlowerToolActivityCopy, 'skill' | 'canvasEdit' | 'parentFileCopy' | 'docsCreate' | 'sheetsCreate' | 'docsPropose' | 'sharedTerminalCreate' | 'sharedTerminalSend' | 'commandInput' | 'commandStop'>;
  extensions: ExtensionI18n;
  workspace?: Pick<FlowerSettingsCopy, 'workspaceRead' | 'workspaceWrite' | 'workspaceConnect' | 'workspaceOnce' | 'workspaceHost' | 'workspaceHostAction' | 'reviewUnavailable' | 'reviewImpact' | 'reviewUncertain' | 'reviewConfirmation' | 'reviewScope'>;
  outsideWorkspaceRisk: string;
  writesFilesRisk: string;
  executeRequestedAction: string;
  workingDirectory: (target: string) => string;
}>;

export type FlowerApprovalPresentation = Readonly<{
  title: string;
  operationLabel: string;
  operationKind: 'file' | 'terminal' | 'network' | 'other';
  risk?: string;
  review?: string;
  access?: Readonly<{
    host: boolean;
    explanation: string;
    approve?: string;
    grants: readonly { kind: string; label: string; value: string }[];
  }>;
  targets: readonly string[];
  command?: string;
  details: readonly string[];
  description?: string;
}>;

const fileMutationTools = new Set(['file_write', 'file_apply_patch']);
const commandTools = new Set(['command_run', 'command_write_stdin', 'command_terminate', 'shared_terminal_send_input', 'shared_terminal_create']);
const networkTools = new Set(['web_fetch', 'web_search_pages']);

function targetsOfKind(targets: readonly FlowerSafeTarget[], ...kinds: readonly string[]): readonly FlowerSafeTarget[] {
  const accepted = new Set(kinds);
  return targets.filter((target) => accepted.has(target.kind) && target.label.trim());
}

function safeSummaryLabel(action: FlowerApprovalAction): string {
  const label = action.summary.label.trim();
  if (!label || label === action.tool_name.trim() || /^(?:[a-z][a-z0-9_-]*\.)+[a-z][a-z0-9_-]*$/i.test(label)) return '';
  return label;
}

export function presentFlowerApproval(
  action: FlowerApprovalAction,
  copy: FlowerApprovalPresentationCopy,
): FlowerApprovalPresentation {
  const toolName = action.tool_name.trim();
  const targets = action.summary.targets ?? [];
  const fileTargets = targetsOfKind(targets, 'file');
  const networkTargets = targetsOfKind(targets, 'web_url', 'web_query');
  const workingDirectories = targetsOfKind(targets, 'working_directory');
  const commandTarget = targetsOfKind(targets, 'command')[0]?.label;
  const command = action.summary.command?.trim() ? action.summary.command : commandTarget || '';
  let operationLabel = copy.executeRequestedAction;
  let displayTargets: readonly string[] = [];

  const operationKind = fileMutationTools.has(toolName) || fileTargets.length > 0 ? 'file'
    : commandTools.has(toolName) ? 'terminal'
      : networkTools.has(toolName) ? 'network' : 'other';
  if (operationKind === 'file') {
    operationLabel = fileMutationTools.has(toolName) ? copy.editFile : copy.executeRequestedAction;
    displayTargets = fileTargets.map((target) => target.label);
  } else if (operationKind === 'terminal') {
    operationLabel = copy.runCommand;
    displayTargets = targetsOfKind(targets, 'terminal_session', 'terminal_process').map(target => target.label);
  } else if (operationKind === 'network') {
    operationLabel = copy.accessNetwork;
    displayTargets = networkTargets.map((target) => target.label);
  }
  const access = copy.workspace;
  const grants = targetsOfKind(targets, 'workspace_read', 'workspace_write', 'workspace_connect');
  const host = targetsOfKind(targets, 'host_execution').length > 0;
  const reason = targetsOfKind(targets, 'review_reason')[0]?.label;
  const review = reason && access ? ({
    unavailable: access.reviewUnavailable, impact: access.reviewImpact,
    scope: grants.length ? access.reviewScope : access.reviewConfirmation,
    confirmation: access.reviewConfirmation,
  } as Record<string, string>)[reason] ?? access.reviewUncertain : '';
  const accessRisk = host ? access?.workspaceHost : grants.length ? access?.workspaceOnce : review;
  const risk = accessRisk || action.summary.risk?.trim() || [
    action.summary.flags?.includes('open_world') ? copy.outsideWorkspaceRisk : '',
    operationKind === 'file' && action.summary.effects?.includes('write') ? copy.writesFilesRisk : '',
  ].filter(Boolean).join(' ');
  const description = action.summary.description?.trim() || '';
  const reasons = targetsOfKind(targets, 'access_reason').map(target => target.label);
  const label = safeSummaryLabel(action);
  if (toolName === 'shared_terminal_create') {
    operationLabel = copy.toolActivity.sharedTerminalCreate;
  } else if (toolName === 'shared_terminal_send_input') {
    operationLabel = copy.toolActivity.sharedTerminalSend;
  } else if (toolName === 'command_write_stdin') {
    operationLabel = copy.toolActivity.commandInput;
  } else if (toolName === 'command_terminate') {
    operationLabel = copy.toolActivity.commandStop;
  } else if (toolName === 'parent_file_copy') {
    operationLabel = copy.toolActivity.parentFileCopy;
  } else if (toolName === 'sheets_create' || toolName === 'docs_create' || toolName === 'docs_propose') {
    const operation = toolName === 'sheets_create' ? copy.toolActivity.sheetsCreate : toolName === 'docs_create' ? copy.toolActivity.docsCreate : copy.toolActivity.docsPropose;
    operationLabel = [operation, targetsOfKind(targets, 'document')[0]?.label || label].filter(Boolean).join(' · ');
  } else if (toolName === 'skill_use') {
    const name = targetsOfKind(targets, 'skill')[0]?.label.trim() || label;
    const key = builtinSkills.get(name);
    const title = key ? copy.extensions.t('skillsSettings.' + key) : name;
    operationLabel = [copy.toolActivity.skill, title].filter(Boolean).join(' · ');
  } else {
    if (toolName === 'automation_edit_definition') operationLabel = copy.toolActivity.canvasEdit;
    operationLabel = (label !== command.trim() ? label : '') || description || operationLabel;
  }

  return {
    ...(review ? { review } : {}),
    title: copy.title,
    operationLabel,
    operationKind,
    ...(risk ? { risk } : {}),
    ...(access && (host || grants.length || review) ? { access: {
      host,
      explanation: [...new Set([
        risk, review, description !== operationLabel ? description : '', ...reasons,
        ...workingDirectories.map(target => copy.workingDirectory(target.label)),
      ].filter(Boolean))].join('\n'),
      approve: host ? access.workspaceHostAction : undefined,
      grants: grants.map(target => ({
        kind: target.kind,
        label: target.kind === 'workspace_connect' ? access.workspaceConnect : target.kind === 'workspace_write' ? access.workspaceWrite : access.workspaceRead,
        value: target.label,
      })),
    } } : {}),
    targets: displayTargets,
    ...(command ? { command } : {}),
    details: accessRisk ? [] : [...workingDirectories.map(target => copy.workingDirectory(target.label)), ...reasons],
    ...(!accessRisk && description && description !== operationLabel ? { description } : {}),
  };
}
