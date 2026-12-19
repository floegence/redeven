export const OPEN_DOCUMENT_CHANNEL = 'redeven-desktop:open-document';

export type DocumentTarget = Readonly<{ id: string; proposalID?: string }>;
export type DocumentDestination = Readonly<{ target: DocumentTarget; startedAt: number }>;

// A launcher may only select an existing Docs entity. Never relay a URL or editor contents.
export function documentDestination(value: unknown): DocumentDestination | undefined {
  const { target, startedAt } = (value ?? {}) as Partial<DocumentDestination>;
  if (!target || !startedAt || !Number.isSafeInteger(startedAt) || startedAt < 1) return;
  const id = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(v);
  if (!id(target.id) || (target.proposalID !== undefined && !id(target.proposalID))) return;
  return { target: { id: target.id, ...(target.proposalID ? { proposalID: target.proposalID } : {}) }, startedAt };
}
