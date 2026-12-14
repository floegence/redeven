import compareSemVer from 'semver/functions/compare.js';
import validSemVer from 'semver/functions/valid.js';
import type {
  ExternalAppInspection,
  AppInventoryItem,
  AppPackageIdentity,
  AppUpdateCandidate,
  AppUpdateIntent,
} from './appTypes';

export function createAppUpdateIntent(item: AppInventoryItem): AppUpdateIntent {
  if (!item.appInstanceID || item.managementRevision === undefined) {
    throw new Error('Installed app identity is required to review an update');
  }
  return Object.freeze({
    inventoryKey: item.inventoryKey,
    appID: item.appID,
    appInstanceID: item.appInstanceID,
    expectedManagementRevision: item.managementRevision,
  });
}

export function createExternalUpdateCandidate(
  item: AppInventoryItem,
  inspection: ExternalAppInspection,
): AppUpdateCandidate {
  const target = packageIdentity(
    inspection.inspected_hashes.package_sha256,
    inspection.inspected_hashes.manifest_sha256,
    inspection.inspected_hashes.entries_sha256,
  );
  return Object.freeze({
    intent: createAppUpdateIntent(item),
    displayName: item.displayName,
    publisher: item.publisher,
    installedVersion: item.version ?? '',
    targetVersion: inspection.version,
    kind: classifyUpdate(item.version, inspection.version, item.installedPackage, target),
    target,
    reviewEvidence: Object.freeze({ kind: 'external_inspection' as const, inspection }),
  });
}

export function samePackageIdentity(a: AppPackageIdentity, b: AppPackageIdentity): boolean {
  return a.packageHash === b.packageHash
    && a.manifestHash === b.manifestHash
    && a.entriesHash === b.entriesHash;
}

export function candidateMatchesInventory(candidate: AppUpdateCandidate, item: AppInventoryItem | undefined): boolean {
  return Boolean(item
    && item.inventoryKey === candidate.intent.inventoryKey
    && item.appID === candidate.intent.appID
    && item.appInstanceID === candidate.intent.appInstanceID
    && item.managementRevision === candidate.intent.expectedManagementRevision);
}

export function candidateTargetIsCurrent(candidate: AppUpdateCandidate, item: AppInventoryItem | undefined): boolean {
  if (!candidateMatchesInventory(candidate, item)) return false;
  return Date.parse(candidate.reviewEvidence.inspection.expires_at) > Date.now();
}

function classifyUpdate(
  installedVersion: string | undefined,
  targetVersion: string,
  installed: AppPackageIdentity | undefined,
  target: AppPackageIdentity,
): AppUpdateCandidate['kind'] {
  if (installed && samePackageIdentity(installed, target)) return 'noop';
  if (!installedVersion || validSemVer(installedVersion) !== installedVersion || validSemVer(targetVersion) !== targetVersion) return 'blocked';
  const comparison = compareSemVer(installedVersion, targetVersion);
  if (comparison > 0) return 'blocked';
  if (comparison < 0) return 'version_update';
  return 'blocked';
}

function packageIdentity(packageHash: string, manifestHash: string, entriesHash: string): AppPackageIdentity {
  return Object.freeze({ packageHash, manifestHash, entriesHash });
}
