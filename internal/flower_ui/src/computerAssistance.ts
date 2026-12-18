import type { FlowerActivityItem, FlowerInputRequest } from './contracts/flowerSurfaceContracts';
import type { FlowerComputerCopy } from './computerUseCopy';

// Only a tool-owned action can replace the normal question controls. Floret
// submits the value, while the choice ID identifies a row in the composer.
export function computerContinuation(request?: FlowerInputRequest | null) {
  const assistance = request?.computer_assistance;
  const action = assistance?.continuation;
  if (!request || !action || !assistance?.tool_call_id || assistance.tool_call_id !== request.tool_call_id
    || request.evidence_refs?.length || request.questions.length !== 1 || !action.value) return;
  if (assistance.kind !== 'connection' && !(assistance.target_id && isComputerSafetyAssistanceKind(assistance.kind))) return;
  const question = request.questions.find(q => q.id === action.question_id);
  if (!question || question.is_secret || question.response_mode !== 'select') return;
  if (question.choices?.length !== 1) return;
  const choice = question.choices.find(option => option.value === action.value);
  if (choice) return { question, choice };
}

export type ComputerAssistanceObservation = Readonly<{ kind: string; origin?: string; app?: string; foreground?: boolean }>;

export function isComputerSafetyAssistanceKind(value: unknown): value is string {
  return typeof value === 'string' && ['access', 'target', 'captcha', 'verification', 'login', 'private_input', 'inspection', 'untrusted_content', 'paused'].includes(value);
}

// Derive presentation from canonical tool facts. There is no separate waiting
// state: the current InputRequired interaction still owns continuation.
export function computerAssistance(item: FlowerActivityItem | undefined, copy: FlowerComputerCopy, observed?: ComputerAssistanceObservation, fullAccess = false) {
  const refs = item?.target_refs ?? [];
  const requested = observed ? { origin: observed.origin, app: observed.app, foreground: observed.foreground } : {
    origin: refs.find(ref => ref.kind === 'computer_origin')?.resource_ref,
    app: refs.find(ref => ref.kind === 'computer_app')?.resource_ref,
    foreground: refs.some(ref => ref.kind === 'computer_foreground'),
  };
  const reason = observed?.kind ?? item?.chips?.find(chip => chip.kind === 'computer_assistance')?.value;
  const reasonKind = reason === 'target' ? 'target' : requested.origin || requested.app || requested.foreground ? 'access' : reason ?? 'inspection';
  const kind = reasonKind === 'access' && fullAccess ? 'authorized' : reasonKind;
  const messages: Record<string, readonly [string, string]> = {
    connection: [copy.connectionTitle, copy.connectionHint],
    installation: [copy.browserInstallTitle, copy.browserInstallHint],
    desktop_setup: [copy.desktopInstallTitle, copy.desktopMissingHint],
    authorized: [copy.fullAccessTitle, copy.authorizedHint],
    access: [requested.origin ? copy.siteTitle : copy.accessTitle, copy.accessHint],
    target: [copy.targetTitle, copy.targetHint],
    captcha: [copy.captchaTitle, copy.captchaHint],
    verification: [copy.verificationTitle, copy.verificationHint],
    login: [copy.loginTitle, copy.loginHint],
    private_input: [copy.privateTitle, copy.privateHint],
    inspection: [copy.inspectionTitle, copy.inspectionHint],
    untrusted_content: [copy.untrustedTitle, copy.untrustedHint],
    paused: [copy.pausedTitle, copy.pausedHint],
  };
  const [title, instruction] = messages[kind] ?? messages.inspection;
  return { kind, title, instruction, requested };
}
