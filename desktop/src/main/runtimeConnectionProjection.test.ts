import { describe, expect, it } from 'vitest';
import { buildDesktopWelcomeSnapshot } from './desktopWelcomeState';
import { mixedEnvironmentFixture } from '../testSupport/mixedEnvironmentFixture';
import { runtimeConnectionFixture } from '../testSupport/runtimeConnectionFixture';
import { buildEnvironmentLibraryDisplayGroups } from '../welcome/environmentLibraryProjection';
import { buildEnvironmentLibrarySummaryModel, environmentLibraryCount, filterEnvironmentLibraryDisplayGroups, GATEWAY_ENVIRONMENT_LIBRARY_FILTER, PROVIDER_ENVIRONMENT_LIBRARY_FILTER } from '../welcome/viewModel';

describe('Runtime connection ownership from raw snapshot inputs', () => {
  it('keeps the saved Local and Cloud card together before the first Runtime report without granting control', () => {
    const { inputs, snapshot } = mixedEnvironmentFixture({ syncState: 'provider_unreachable', savedLocalLink: true });
    const cloud = inputs.controlPlanes[0].environments[0];
    const groups = buildEnvironmentLibraryDisplayGroups(snapshot.environments);
    for (const localRuntimeHealth of [undefined, { local: {
      status: 'offline' as const, source: 'local_runtime_probe' as const, freshness: 'checking' as const, checked_at_unix_ms: 0,
    } }]) {
      const starting = buildDesktopWelcomeSnapshot({ ...inputs, localRuntimeHealth, managedRuntimePresenceByTargetID: {} });
      const initial = buildEnvironmentLibraryDisplayGroups(starting.environments);
      expect(initial.map(group => group.attachment_ids)).toEqual(groups.map(group => group.attachment_ids));
      const pair = initial.find(group => group.id === inputs.preferences.local_environment.id)!;
      expect(pair.provider_entry?.env_public_id).toBe(cloud.env_public_id);
      expect(pair.provider_entry?.cloud_linked_runtime_summary).toBeUndefined();
      expect(pair.primary_entry.runtime_connection_target).toMatchObject({
        runtime_running: false, can_connect_cloud: false, can_disconnect_cloud: false,
      });
      expect(pair.primary_entry.provider_environment_candidates?.find(candidate =>
        candidate.env_public_id === cloud.env_public_id)?.occupancy.state).toBe('occupied_by_provider_online_runtime');
    }
  });

  it('lets an observed unlink or another Runtime supersede the saved Local association', () => {
    const { snapshot } = mixedEnvironmentFixture({ savedLocalLink: true, linkState: 'unbound' });
    expect(buildEnvironmentLibraryDisplayGroups(snapshot.environments)).toHaveLength(9);

    const { inputs } = mixedEnvironmentFixture({ savedLocalLink: true, linkKind: 'ssh_environment' });
    const sshOnly = Object.fromEntries(Object.entries(inputs.managedRuntimePresenceByTargetID)
      .filter(([, presence]) => presence.kind === 'ssh_environment'));
    const observed = buildDesktopWelcomeSnapshot({ ...inputs, managedRuntimePresenceByTargetID: sshOnly });
    const groups = buildEnvironmentLibraryDisplayGroups(observed.environments);
    expect(groups.find(group => group.provider_entry)?.primary_entry.kind).toBe('ssh_environment');
    expect(groups).toHaveLength(8);
  });

  it.each(['cloud_origin', 'cloud_id', 'env_public_id'] as const)('never pairs a saved Local binding with a different %s', field => {
    const { inputs } = mixedEnvironmentFixture({ savedLocalLink: true });
    const local = inputs.preferences.local_environment;
    const binding = { ...local.current_cloud_binding!, [field]: field === 'cloud_origin' ? 'https://other.example.invalid' : 'different' };
    const preferences = { ...inputs.preferences, local_environment: { ...local, current_cloud_binding: binding } };
    const snapshot = buildDesktopWelcomeSnapshot({ ...inputs, preferences, managedRuntimePresenceByTargetID: {} });
    expect(buildEnvironmentLibraryDisplayGroups(snapshot.environments)).toHaveLength(9);
  });

  it.each(['local_environment', 'ssh_environment', 'wsl_environment'] as const)(
    'keeps %s Cloud identity when the directory reports another access point', kind => {
      const { inputs } = runtimeConnectionFixture({ kind });
      const snapshot = buildDesktopWelcomeSnapshot({ ...inputs, controlPlanes: inputs.controlPlanes.map(source => ({
        ...source, environments: source.environments.map(environment => ({ ...environment,
          access_point_origin: 'https://new-region.example.invalid', status: 'offline' as const,
        })),
      })) });
      const runtime = snapshot.environments.find(entry => entry.kind === kind && entry.runtime_service?.gateway_memberships?.length)!;
      const group = buildEnvironmentLibraryDisplayGroups(snapshot.environments).find(group => group.id === runtime.id)!;
      expect(group.provider_entry?.env_public_id).toBe('env_0_0');
      expect(runtime.provider_environment_candidates?.find(candidate => candidate.env_public_id === 'env_0_0')?.access_point_origin).toBe('https://new-region.example.invalid');
      expect(runtime.runtime_connection_target?.access_point_origin).toBe('https://team.example.invalid');
      expect(runtime.provider_environment_candidates?.find(candidate => candidate.env_public_id === 'env_0_0')?.occupancy.state).toBe('linked_here');
      expect(group.gateway_entries).toHaveLength(2);
      expect(buildEnvironmentLibraryDisplayGroups(snapshot.environments)).toHaveLength(8);
    },
  );

  it.each(['cloud_origin', 'cloud_id', 'env_public_id'] as const)('keeps a different %s independent despite equal labels and routes', field => {
    const { inputs } = runtimeConnectionFixture();
    const presences = Object.fromEntries(Object.entries(inputs.managedRuntimePresenceByTargetID).map(([id, presence]) => [id, {
      ...presence, runtime_service: { ...presence.runtime_service!, bindings: { ...presence.runtime_service!.bindings!,
        cloud_link: { ...presence.runtime_service!.bindings!.cloud_link, [field]: field === 'cloud_origin' ? 'https://another-cloud.example.invalid' : 'another-identity' },
      } },
    }]));
    const groups = buildEnvironmentLibraryDisplayGroups(buildDesktopWelcomeSnapshot({ ...inputs, managedRuntimePresenceByTargetID: presences }).environments);
    expect(groups.find(group => group.primary_entry.runtime_service?.gateway_memberships?.length)?.provider_entry).toBeUndefined();
    expect(groups).toHaveLength(9);
  });

  it.each(['local_environment', 'ssh_environment', 'wsl_environment'] as const)(
    'keeps %s, offline Cloud and both Gateway connections in one group with restricted Cloud management', kind => {
      const { inputs } = runtimeConnectionFixture({ kind, cloudManagement: false });
      const snapshot = buildDesktopWelcomeSnapshot({ ...inputs, controlPlanes: inputs.controlPlanes.map(source => ({
        ...source, environments: source.environments.map(environment => ({ ...environment, status: 'offline' as const })),
      })) });
      const groups = buildEnvironmentLibraryDisplayGroups(snapshot.environments);
      const runtime = groups.find(group => group.primary_entry.kind === kind && group.primary_entry.runtime_service?.gateway_memberships?.length)!;
      expect(runtime.provider_entry?.env_public_id).toBe('env_0_0');
      expect(runtime.gateway_entries).toHaveLength(2);
      expect(runtime.attachment_ids).toHaveLength(4);
      expect(runtime.primary_entry.runtime_connection_target?.can_disconnect_cloud).toBe(false);
      expect(groups).toHaveLength(8);
      expect(environmentLibraryCount(groups, '', GATEWAY_ENVIRONMENT_LIBRARY_FILTER)).toBe(1);
      expect(filterEnvironmentLibraryDisplayGroups(groups, 'Office', PROVIDER_ENVIRONMENT_LIBRARY_FILTER)).toContain(runtime);
    },
  );

  it.each([true, false])('preserves catalog identity and group ownership with an open Gateway window (available=%s)', gatewayAvailable => {
    const { snapshot } = runtimeConnectionFixture({ gatewayWindow: true, gatewayAvailable });
    const ids = snapshot.environments.map(entry => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = buildEnvironmentLibraryDisplayGroups(snapshot.environments);
    const runtime = groups.find(group => group.primary_entry.runtime_service?.gateway_memberships?.length)!;
    expect(runtime.gateway_entries).toHaveLength(2);
    expect(runtime.gateway_entries?.[0]).toMatchObject({ is_open: true, gateway_member: { runtime_public_id: 'runtime_fixture' } });
    expect(runtime.gateway_entries?.every(entry => entry.access_group_id === runtime.id)).toBe(true);
    expect(groups).toHaveLength(8);
    expect(snapshot.open_windows).toHaveLength(1);
    expect(buildEnvironmentLibrarySummaryModel(snapshot, groups).window_count).toBe(1);
  });

  it('does not group another Runtime even when its labels and addresses match', () => {
    const { inputs } = runtimeConnectionFixture();
    const snapshot = buildDesktopWelcomeSnapshot({ ...inputs, gatewaySources: inputs.gatewaySources.map(source => ({
      ...source, environments: source.environments.map(member => ({ ...member, runtime_public_id: 'another-runtime' })),
    })) });
    expect(buildEnvironmentLibraryDisplayGroups(snapshot.environments)).toHaveLength(10);
  });

  it.each(['local_environment', 'ssh_environment', 'wsl_environment'] as const)(
    'preserves %s ownership during a health check without live presence', kind => {
      const { inputs, snapshot } = runtimeConnectionFixture({ kind, cloudManagement: false });
      const runtime = snapshot.environments.find(entry => entry.kind === kind && entry.runtime_service?.gateway_memberships?.length)!;
      const health = { ...runtime.runtime_health, runtime_service: runtime.runtime_service, freshness: 'checking' as const };
      const checking = buildDesktopWelcomeSnapshot({ ...inputs, managedRuntimePresenceByTargetID: {},
        localRuntimeHealth: kind === 'local_environment' ? { [runtime.id]: health } : {},
        savedRuntimeTargetHealth: kind !== 'local_environment' ? { [runtime.id]: health } : {},
      });
      const group = buildEnvironmentLibraryDisplayGroups(checking.environments).find(group => group.id === runtime.id)!;
      expect(group.provider_entry?.env_public_id).toBe('env_0_0');
      expect(group.gateway_entries).toHaveLength(2);
      expect(group.primary_entry.runtime_health.freshness).toBe('checking');
    },
  );

  it('retains the Gateway perspective and filter before Desktop is authorized for its directory', () => {
    const { inputs } = runtimeConnectionFixture();
    const snapshot = buildDesktopWelcomeSnapshot({ ...inputs, gatewaySources: [] });
    const groups = buildEnvironmentLibraryDisplayGroups(snapshot.environments);
    const group = groups.find(group => group.gateway_tab_id)!;
    expect(group.gateway_entries).toBeUndefined();
    expect(group.provider_entry).toBeDefined();
    expect(environmentLibraryCount(groups, '', GATEWAY_ENVIRONMENT_LIBRARY_FILTER)).toBe(1);
    expect(groups).toHaveLength(8);
  });
});
