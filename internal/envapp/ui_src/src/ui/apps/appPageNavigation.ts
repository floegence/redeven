import { readUIStorageJSON, writeUIStorageJSON } from '../services/uiStorage';

export type AppPageDestination = { kind: 'center' } | { kind: 'creation'; draftID: string };
type PluginPageRecord = { version: 1; destination: AppPageDestination; active: boolean };

/** Location only: draft content and authorization remain with their existing owners. */
export function createAppPageNavigation(scope: string) {
  const key = `${scope}-plugins`;
  const value = readUIStorageJSON<Partial<PluginPageRecord> | null>(key, null);
  const destination = value?.destination;
  let record: PluginPageRecord = value?.version === 1 && typeof value.active === 'boolean'
    && (destination?.kind === 'center' || (destination?.kind === 'creation'
      && typeof destination.draftID === 'string' && destination.draftID.trim() !== '' && destination.draftID.length <= 512))
    ? { version: 1, destination: destination.kind === 'center' ? { kind: 'center' } : { kind: 'creation', draftID: destination.draftID }, active: value.active }
    : { version: 1, destination: { kind: 'center' }, active: false };
  return {
    read: () => record,
    visit(destination: AppPageDestination) {
      record = { version: 1, destination, active: true };
      writeUIStorageJSON(key, record);
    },
    leave() {
      if (!record.active) return;
      record = { ...record, active: false };
      writeUIStorageJSON(key, record);
    },
  };
}
