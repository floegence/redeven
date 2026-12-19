import type { JsonValue } from '@floegence/flowersec-core';
export type TerminalView = { id: string; name: string; home?: string; layout: JsonValue; revision: number; createdAtMs: number; updatedAtMs: number };
export type TerminalViewSnapshot = { projectId?: string; revision: number; views: TerminalView[] };
export type TerminalViewPutRequest = { projectId?: string; id: string; name: string; home?: string; layout: JsonValue; baseRevision: number };
export type TerminalViewDeleteRequest = { projectId?: string; id: string; baseRevision: number };

export type TerminalViewsUpdateRequest = { projectId?: string; changes: Array<Omit<TerminalViewPutRequest, 'projectId'> | { id: string; baseRevision: number; delete: true }> };
