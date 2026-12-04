import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./sshReleaseTrust', async (importOriginal) => ({
  ...await importOriginal<typeof import('./sshReleaseTrust')>(),
  verifyDesktopSSHReleaseManifestSignature: vi.fn(),
}));

import {
  prepareDesktopRuntimeUploadAsset,
  pruneDesktopRuntimePackageCache,
  runtimeProcessHelperArchiveFromRuntimePackage,
  runtimePackageCacheRoot,
  runtimeReleaseFetchPolicy,
} from './runtimePackageCache';
import {
  buildDesktopSSHReleaseSourceCacheKey,
  resolveDesktopSSHRemotePlatform,
  type DesktopSSHRemotePlatform,
} from './sshReleaseAssets';
import { DesktopOperationFailureError } from './desktopOperationFailure';

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function releaseSums(entries: ReadonlyMap<string, Buffer>): string {
  return [...entries.entries()]
    .map(([name, data]) => `${sha256(data)}  ${name}`)
    .join('\n');
}

function fetchURLCounts(fetchMock: ReturnType<typeof vi.fn>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const call of fetchMock.mock.calls) {
    const url = String(call[0]);
    counts.set(url, (counts.get(url) ?? 0) + 1);
  }
  return counts;
}

function archiveFetchCount(fetchMock: ReturnType<typeof vi.fn>, packageName: string): number {
  return [...fetchURLCounts(fetchMock).entries()]
    .filter(([url]) => url.endsWith(`/${packageName}`))
    .reduce((total, [, count]) => total + count, 0);
}

function tarGzipEntryNames(archive: Buffer): readonly string[] {
  const data = gunzipSync(archive);
  const names: string[] = [];
  for (let offset = 0; offset + 512 <= data.length;) {
    const header = data.subarray(offset, offset + 512);
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/u, '');
    if (name === '') {
      break;
    }
    names.push(name);
    const sizeText = header.subarray(124, 136).toString('ascii').replace(/\0.*$/u, '').trim();
    const size = Number.parseInt(sizeText || '0', 8);
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return names;
}

async function mkCacheRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-package-cache-'));
  return runtimePackageCacheRoot(root);
}

function installFetchMock(archives: ReadonlyMap<string, Buffer>): ReturnType<typeof vi.fn> {
  const sumsText = releaseSums(archives);
  const fetchMock = vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith('/SHA256SUMS')) {
      return new Response(sumsText, { status: 200 });
    }
    if (url.endsWith('/SHA256SUMS.sig')) {
      return new Response('test-signature', { status: 200 });
    }
    if (url.endsWith('/SHA256SUMS.pem')) {
      return new Response('test-certificate', { status: 200 });
    }
    const name = path.basename(new URL(url).pathname);
    const archive = archives.get(name);
    if (archive) {
      return new Response(new Uint8Array(archive), { status: 200 });
    }
    return new Response('missing', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function preparePackage(args: Readonly<{
  cacheRoot: string;
  platform: DesktopSSHRemotePlatform;
  releaseBaseURL?: string;
  packageKind?: 'runtime' | 'gateway';
  sourceRuntimeRoot?: string;
  onDownloadProgress?: Parameters<typeof prepareDesktopRuntimeUploadAsset>[0]['onDownloadProgress'];
}>): Promise<Awaited<ReturnType<typeof prepareDesktopRuntimeUploadAsset>>> {
  return prepareDesktopRuntimeUploadAsset({
    runtimeReleaseTag: 'v1.2.3',
    releaseBaseURL: args.releaseBaseURL ?? 'https://mirror.example.invalid/releases',
    assetCacheRoot: args.cacheRoot,
    packageKind: args.packageKind,
    sourceRuntimeRoot: args.sourceRuntimeRoot,
    onDownloadProgress: args.onDownloadProgress,
    platform: args.platform,
    fetchPolicy: runtimeReleaseFetchPolicy(45_000),
  });
}

async function createSourceRuntimeFixture(): Promise<Readonly<{
  root: string;
  cacheRoot: string;
  buildLogPath: string;
  originalDistPath: string;
  originalBundlePath: string;
  originalDesktopReleasePath: string;
}>> {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-source-runtime-fixture-'));
  const root = path.join(tempRoot, 'redeven');
  const buildLogPath = path.join(tempRoot, 'build-assets.log');
  const originalDistPath = path.join(root, 'internal', 'envapp', 'ui', 'dist', 'env', 'index.html');
  const originalBundlePath = path.join(root, 'desktop', '.bundle', 'linux-arm64', 'redeven');
  const originalDesktopReleasePath = path.join(
    root,
    'desktop',
    'release',
    'mac-arm64',
    'Redeven Desktop.app',
    'Contents',
    'Resources',
    'app.asar',
  );

  await Promise.all([
    fs.mkdir(path.join(root, 'scripts'), { recursive: true }),
    fs.mkdir(path.join(root, 'cmd', 'redeven'), { recursive: true }),
    fs.mkdir(path.join(root, 'cmd', 'redeven-gateway'), { recursive: true }),
    fs.mkdir(path.dirname(originalDistPath), { recursive: true }),
    fs.mkdir(path.dirname(originalBundlePath), { recursive: true }),
    fs.mkdir(path.dirname(originalDesktopReleasePath), { recursive: true }),
  ]);
  await fs.writeFile(originalDistPath, 'original checkout dist');
  await fs.writeFile(originalBundlePath, 'original bundled runtime');
  await fs.writeFile(originalDesktopReleasePath, 'original desktop release package');
  await fs.writeFile(path.join(root, 'go.mod'), [
    'module example.invalid/redeven-source-runtime-fixture',
    '',
    'go 1.24.0',
    '',
    'require github.com/floegence/redevplugin/v3 v3.0.31',
    '',
  ].join('\n'));
  await fs.writeFile(path.join(root, 'cmd', 'redeven', 'main.go'), [
    'package main',
    '',
    'func main() {}',
    '',
  ].join('\n'));
  await fs.writeFile(path.join(root, 'cmd', 'redeven-gateway', 'main.go'), [
    'package main',
    '',
    'func main() {}',
    '',
  ].join('\n'));
  await fs.writeFile(path.join(root, 'scripts', 'build_assets.sh'), [
    '#!/usr/bin/env sh',
    'set -eu',
    `printf 'assets:%s\\n' "$PWD" >> ${JSON.stringify(buildLogPath)}`,
    `if [ -e "$PWD/internal/envapp/ui/dist/env/index.html" ]; then printf 'copied:envapp-dist\\n' >> ${JSON.stringify(buildLogPath)}; fi`,
    `if [ -e "$PWD/desktop/.bundle/linux-arm64/redeven" ]; then printf 'copied:desktop-bundle\\n' >> ${JSON.stringify(buildLogPath)}; fi`,
    `if [ -e "$PWD/desktop/release/mac-arm64/Redeven Desktop.app/Contents/Resources/app.asar" ]; then printf 'copied:desktop-release\\n' >> ${JSON.stringify(buildLogPath)}; fi`,
  ].join('\n'), { mode: 0o755 });
  await fs.writeFile(path.join(root, 'scripts', 'build_runtime_binary.sh'), [
    '#!/usr/bin/env sh',
    'set -eu',
    'goos=',
    'goarch=',
    'output=',
    'command_path=',
    'check_only=0',
    'while [ "$#" -gt 0 ]; do',
    '  case "$1" in',
    '    --check-only) check_only=1; shift; continue ;;',
    '    --goos) goos="$2" ;;',
    '    --goarch) goarch="$2" ;;',
    '    --output) output="$2" ;;',
    '    --command) command_path="$2" ;;',
    '  esac',
    '  shift 2',
    'done',
    '[ "$check_only" -eq 0 ] || exit 0',
    'GOWORK=off GOOS="$goos" GOARCH="$goarch" CGO_ENABLED=0 go build -o "$output" "$command_path"',
  ].join('\n'), { mode: 0o755 });
  await fs.writeFile(path.join(root, 'scripts', 'redevplugin_build_toolchain.json'), JSON.stringify({
    rust: '1.98.0', zig: '0.16.0', build_inputs: ['redevplugin_build_toolchain.json', 'prepare_redevplugin_build_toolchain.mjs'],
  }));
  await fs.writeFile(path.join(root, 'scripts', 'prepare_redevplugin_build_toolchain.mjs'), "console.log('{}');\n");
  await fs.writeFile(path.join(root, 'scripts', 'stage_redevplugin_release_artifacts.sh'), [
    '#!/usr/bin/env sh',
    'set -eu',
    'dest_dir=',
    'runtime_out=',
    'while [ "$#" -gt 0 ]; do',
    '  case "$1" in',
    '    --dest-dir) dest_dir="$2" ;;',
    '    --runtime-out) runtime_out="$2" ;;',
    '  esac',
    '  shift 2',
    'done',
    'mkdir -p "$dest_dir" "$(dirname "$runtime_out")"',
    'printf plugin-runtime > "$runtime_out"',
    'chmod 755 "$runtime_out"',
    'for name in .redevplugin-release-artifacts-verified.json REDEVPLUGIN_THIRD_PARTY_NOTICES.md REDEVPLUGIN_RUNTIME.spdx.json redevplugin-runtime.provenance.json redevplugin-runtime.sig redevplugin-runtime.pem; do',
    '  printf evidence > "$(dirname "$runtime_out")/$name"',
    'done',
  ].join('\n'), { mode: 0o755 });

  await fs.writeFile(path.join(root, 'scripts', 'stage_computer_archive.mjs'), [
    "import { writeFileSync } from 'node:fs';",
    "writeFileSync(process.argv[2], 'verified-target-computer-resources:' + process.argv.slice(3).join(' '));",
  ].join('\n'));

  const manifest = {
    platform_version: '3.0.31',
    plugin_api: 1,
    internal_wire: 1,
    artifacts: [
      { name: 'contract:plugin/api.json', sha256: '1'.repeat(64) },
      { name: 'crate:redevplugin-runtime', sha256: '2'.repeat(64) },
      { name: 'crate:redevplugin-worker-sdk', sha256: '3'.repeat(64) },
      { name: 'go:github.com/floegence/redevplugin/v3', sha256: '4'.repeat(64) },
      { name: 'npm:@floegence/redevplugin-contracts', sha256: '5'.repeat(64) },
      { name: 'npm:@floegence/redevplugin-ui', sha256: '6'.repeat(64) },
    ],
  };
  await fs.mkdir(path.join(runtimePackageCacheRoot(tempRoot), 'redevplugin-manifests', 'v3.0.31'), { recursive: true });
  await fs.writeFile(
    path.join(runtimePackageCacheRoot(tempRoot), 'redevplugin-manifests', 'v3.0.31', 'platform-release-manifest.json'),
    `${JSON.stringify(manifest)}\n`,
  );

  return {
    root,
    cacheRoot: runtimePackageCacheRoot(tempRoot),
    buildLogPath,
    originalDistPath,
    originalBundlePath,
    originalDesktopReleasePath,
  };
}

describe('runtimePackageCache', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('deduplicates concurrent release downloads for the same Desktop release and platform', async () => {
    const cacheRoot = await mkCacheRoot();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    const archive = Buffer.from('linux-amd64-runtime');
    const fetchMock = installFetchMock(new Map([[platform.release_package_name, archive]]));
    try {
      const observers = [vi.fn(), vi.fn(), vi.fn()];
      const results = await Promise.all([
        preparePackage({ cacheRoot, platform, onDownloadProgress: observers[0] }),
        preparePackage({ cacheRoot, platform, onDownloadProgress: observers[1] }),
        preparePackage({ cacheRoot, platform, onDownloadProgress: observers[2] }),
      ]);

      expect(results.map((result) => result.archiveData.toString('utf8'))).toEqual([
        'linux-amd64-runtime',
        'linux-amd64-runtime',
        'linux-amd64-runtime',
      ]);
      expect(archiveFetchCount(fetchMock, platform.release_package_name)).toBe(1);
      expect(results.every((result) => result.source === 'release_cache')).toBe(true);
      for (const observer of observers) {
        expect(observer).toHaveBeenLastCalledWith(expect.objectContaining({ transfer_kind: 'download', completed_bytes: archive.byteLength }));
      }

      fetchMock.mockClear();
      const cached = await preparePackage({ cacheRoot, platform });
      expect(cached.cacheEntry?.from_cache).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      await fs.rm(path.dirname(cacheRoot), { recursive: true, force: true });
    }
  });

  it('keeps platform archives separate while sharing the verified manifest bundle', async () => {
    const cacheRoot = await mkCacheRoot();
    const amd64 = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    const arm64 = resolveDesktopSSHRemotePlatform('linux', 'aarch64');
    const fetchMock = installFetchMock(new Map([
      [amd64.release_package_name, Buffer.from('linux-amd64-runtime')],
      [arm64.release_package_name, Buffer.from('linux-arm64-runtime')],
    ]));
    try {
      const [amd64Asset, arm64Asset] = await Promise.all([
        preparePackage({ cacheRoot, platform: amd64 }),
        preparePackage({ cacheRoot, platform: arm64 }),
      ]);

      expect(amd64Asset.cacheEntry?.archive_path).toContain('/linux_amd64/');
      expect(arm64Asset.cacheEntry?.archive_path).toContain('/linux_arm64/');
      expect(archiveFetchCount(fetchMock, amd64.release_package_name)).toBe(1);
      expect(archiveFetchCount(fetchMock, arm64.release_package_name)).toBe(1);
      expect([...fetchURLCounts(fetchMock).keys()].filter((url) => url.endsWith('/SHA256SUMS'))).toHaveLength(1);
    } finally {
      await fs.rm(path.dirname(cacheRoot), { recursive: true, force: true });
    }
  });

  it('keeps runtime and Gateway release archives separate for the same platform', async () => {
    const cacheRoot = await mkCacheRoot();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    const gatewayPackageName = 'redeven-gateway_linux_amd64.tar.gz';
    const fetchMock = installFetchMock(new Map([
      [platform.release_package_name, Buffer.from('linux-amd64-runtime')],
      [gatewayPackageName, Buffer.from('linux-amd64-gateway')],
    ]));
    try {
      const [runtimeAsset, gatewayAsset] = await Promise.all([
        preparePackage({ cacheRoot, platform }),
        preparePackage({ cacheRoot, platform, packageKind: 'gateway' }),
      ]);

      expect(runtimeAsset.archiveData.toString('utf8')).toBe('linux-amd64-runtime');
      expect(gatewayAsset.archiveData.toString('utf8')).toBe('linux-amd64-gateway');
      expect(runtimeAsset.cacheEntry?.key.package_kind).toBe('runtime');
      expect(gatewayAsset.cacheEntry?.key.package_kind).toBe('gateway');
      expect(runtimeAsset.cacheEntry?.key.package_name).toBe(platform.release_package_name);
      expect(gatewayAsset.cacheEntry?.key.package_name).toBe(gatewayPackageName);
      expect(runtimeAsset.cacheEntry?.archive_path).not.toBe(gatewayAsset.cacheEntry?.archive_path);
      expect(archiveFetchCount(fetchMock, platform.release_package_name)).toBe(1);
      expect(archiveFetchCount(fetchMock, gatewayPackageName)).toBe(1);
    } finally {
      await fs.rm(path.dirname(cacheRoot), { recursive: true, force: true });
    }
  });

  it('partitions package caches by release source', async () => {
    const cacheRoot = await mkCacheRoot();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    const fetchMock = installFetchMock(new Map([[platform.release_package_name, Buffer.from('linux-amd64-runtime')]]));
    try {
      const first = await preparePackage({
        cacheRoot,
        platform,
        releaseBaseURL: 'https://mirror-a.example.invalid/releases',
      });
      const second = await preparePackage({
        cacheRoot,
        platform,
        releaseBaseURL: 'https://mirror-b.example.invalid/releases',
      });

      expect(first.cacheEntry?.key.source_cache_key).toBe(buildDesktopSSHReleaseSourceCacheKey('https://mirror-a.example.invalid/releases'));
      expect(second.cacheEntry?.key.source_cache_key).toBe(buildDesktopSSHReleaseSourceCacheKey('https://mirror-b.example.invalid/releases'));
      expect(first.cacheEntry?.archive_path).not.toBe(second.cacheEntry?.archive_path);
      expect(archiveFetchCount(fetchMock, platform.release_package_name)).toBe(2);
    } finally {
      await fs.rm(path.dirname(cacheRoot), { recursive: true, force: true });
    }
  });

  it('redownloads a cached archive when checksum verification fails', async () => {
    const cacheRoot = await mkCacheRoot();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    const archive = Buffer.from('linux-amd64-runtime');
    const fetchMock = installFetchMock(new Map([[platform.release_package_name, archive]]));
    try {
      const first = await preparePackage({ cacheRoot, platform });
      expect(first.cacheEntry?.archive_path).toBeTruthy();
      await fs.writeFile(first.cacheEntry!.archive_path, 'corrupted');

      fetchMock.mockClear();
      const repaired = await preparePackage({ cacheRoot, platform });

      expect(repaired.archiveData).toEqual(archive);
      expect(repaired.cacheEntry?.from_cache).toBe(false);
      expect(archiveFetchCount(fetchMock, platform.release_package_name)).toBe(1);
    } finally {
      await fs.rm(path.dirname(cacheRoot), { recursive: true, force: true });
    }
  });

  it('builds a source runtime package once per Desktop process and reuses it for the same platform', async () => {
    const fixture = await createSourceRuntimeFixture();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    try {
      const first = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        sourceRuntimeRoot: fixture.root,
      });
      const cached = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        sourceRuntimeRoot: fixture.root,
      });

      expect(first.source).toBe('source_build');
      expect(cached.source).toBe('source_build_cache');
      expect(cached.archiveData).toEqual(first.archiveData);
      expect(tarGzipEntryNames(first.archiveData)).toContain('computer.zip');
      const sourceCacheEntries = await fs.readdir(path.join(fixture.cacheRoot, 'source-build-cache'), { withFileTypes: true });
      expect(sourceCacheEntries.filter((entry) => entry.isDirectory())).toHaveLength(1);
      const metadata = JSON.parse(await fs.readFile(
        path.join(fixture.cacheRoot, 'source-build-cache', sourceCacheEntries[0].name, 'metadata.json'),
        'utf8',
      )) as Record<string, string>;
      expect(metadata.source_commit).toBe('unknown');
      expect(metadata.redevplugin_release_tag).toBe('v3.0.31');
      expect(metadata.build_toolchain_identity).toMatch(/^[a-f0-9]{64}$/u);
      expect(metadata.archive_sha256).toMatch(/^[a-f0-9]{64}$/u);
      const buildLog = await fs.readFile(fixture.buildLogPath, 'utf8');
      expect(buildLog).toMatch(/^assets:/u);
      expect(buildLog).not.toContain(fixture.root);
      expect(buildLog).not.toContain('copied:envapp-dist');
      expect(buildLog).not.toContain('copied:desktop-bundle');
      expect(buildLog).not.toContain('copied:desktop-release');
      await expect(fs.readFile(fixture.originalDistPath, 'utf8')).resolves.toBe('original checkout dist');
      await expect(fs.readFile(fixture.originalBundlePath, 'utf8')).resolves.toBe('original bundled runtime');
      await expect(fs.readFile(fixture.originalDesktopReleasePath, 'utf8')).resolves.toBe('original desktop release package');
    } finally {
      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
    }
  }, 15_000);

  it('rebuilds an old source cache that omitted browser connection resources', async () => {
    const fixture = await createSourceRuntimeFixture();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    try {
      const first = await preparePackage({ cacheRoot: fixture.cacheRoot, platform, sourceRuntimeRoot: fixture.root });
      const entries = await fs.readdir(path.join(fixture.cacheRoot, 'source-build-cache'));
      const directory = path.join(fixture.cacheRoot, 'source-build-cache', entries[0]);
      const tar = gunzipSync(first.archiveData);
      const retained: Buffer[] = [];
      for (let offset = 0; offset + 512 <= tar.length;) {
        const header = tar.subarray(offset, offset + 512);
        const name = header.subarray(0, 100).toString().replace(/\0.*$/u, '');
        if (!name) break;
        const size = Number.parseInt(header.subarray(124, 136).toString().replace(/\0.*$/u, '').trim(), 8);
        const end = offset + 512 + Math.ceil(size / 512) * 512;
        if (name !== 'computer.zip') retained.push(tar.subarray(offset, end));
        offset = end;
      }
      const incomplete = gzipSync(Buffer.concat([...retained, Buffer.alloc(1024)]));
      const metadataPath = path.join(directory, 'metadata.json');
      const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
      metadata.archive_sha256 = sha256(incomplete);
      await fs.writeFile(path.join(directory, 'runtime-package.tar.gz'), incomplete);
      await fs.writeFile(metadataPath, JSON.stringify(metadata));
      const repaired = await preparePackage({ cacheRoot: fixture.cacheRoot, platform, sourceRuntimeRoot: fixture.root });
      expect(repaired.source).toBe('source_build');
      expect(tarGzipEntryNames(repaired.archiveData)).toContain('computer.zip');
    } finally { await fs.rm(path.dirname(fixture.root), { recursive: true, force: true }); }
  }, 15_000);

  it('classifies a forbidden ReDevPlugin manifest before any source build', async () => {
    const fixture = await createSourceRuntimeFixture();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    await fs.rm(path.join(fixture.cacheRoot, 'redevplugin-manifests'), { recursive: true, force: true });
    const fetchMock = vi.fn(async () => new Response('forbidden', {
      status: 403,
      headers: { 'x-github-request-id': 'plugin-request-403' },
    }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const error = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        sourceRuntimeRoot: fixture.root,
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(DesktopOperationFailureError);
      expect((error as DesktopOperationFailureError).presentation.code).toBe('redevplugin_release_asset_forbidden');
      expect((error as DesktopOperationFailureError).presentation.diagnostics?.[0]?.text).toContain('plugin-request-403');
      await expect(fs.access(fixture.buildLogPath)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
    }
  });

  it('reuses a verified source package when the manifest source is temporarily forbidden', async () => {
    const fixture = await createSourceRuntimeFixture();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    try {
      const first = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        sourceRuntimeRoot: fixture.root,
      });
      expect(first.source).toBe('source_build');
      await fs.rm(path.join(fixture.cacheRoot, 'redevplugin-manifests'), { recursive: true, force: true });

      const fetchMock = vi.fn(async () => new Response('forbidden', {
        status: 403,
        headers: { 'x-github-request-id': 'plugin-request-cache-fallback' },
      }));
      vi.stubGlobal('fetch', fetchMock);
      const cached = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        sourceRuntimeRoot: fixture.root,
      });

      expect(cached.source).toBe('source_build_cache');
      expect(cached.archiveData).toEqual(first.archiveData);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect((await fs.readFile(fixture.buildLogPath, 'utf8')).match(/^assets:/gmu)).toHaveLength(1);
    } finally {
      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
    }
  });

  it('does not reuse a source package after the Desktop source commit changes', async () => {
    const fixture = await createSourceRuntimeFixture();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    try {
      vi.stubEnv('REDEVEN_DESKTOP_BUNDLE_COMMIT', 'commit-a');
      const first = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        sourceRuntimeRoot: fixture.root,
      });
      vi.stubEnv('REDEVEN_DESKTOP_BUNDLE_COMMIT', 'commit-b');
      const second = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        sourceRuntimeRoot: fixture.root,
      });

      expect(first.source).toBe('source_build');
      expect(second.source).toBe('source_build');
      expect((await fs.readFile(fixture.buildLogPath, 'utf8')).match(/^assets:/gmu)).toHaveLength(2);
    } finally {
      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
    }
  }, 15_000);

  it('extracts the process helper from the verified Runtime archive', async () => {
    const fixture = await createSourceRuntimeFixture();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    try {
      const runtime = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        sourceRuntimeRoot: fixture.root,
        platform,
      });
      const helper = runtimeProcessHelperArchiveFromRuntimePackage(runtime.archiveData);

      expect(tarGzipEntryNames(helper)).toEqual(['redeven']);
      expect((await fs.readFile(fixture.buildLogPath, 'utf8')).match(/^assets:/gmu)).toHaveLength(1);
    } finally {
      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
    }
  }, 15_000);

  it('deduplicates concurrent source runtime builds for the same platform', async () => {
    const fixture = await createSourceRuntimeFixture();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    try {
      const results = await Promise.all([
        preparePackage({
          cacheRoot: fixture.cacheRoot,
          platform,
          sourceRuntimeRoot: fixture.root,
        }),
        preparePackage({
          cacheRoot: fixture.cacheRoot,
          platform,
          sourceRuntimeRoot: fixture.root,
        }),
        preparePackage({
          cacheRoot: fixture.cacheRoot,
          platform,
          sourceRuntimeRoot: fixture.root,
        }),
      ]);

      expect(results.map((result) => result.source)).toEqual([
        'source_build',
        'source_build',
        'source_build',
      ]);
      expect(results[1].archiveData).toEqual(results[0].archiveData);
      expect(results[2].archiveData).toEqual(results[0].archiveData);
      const buildLog = await fs.readFile(fixture.buildLogPath, 'utf8');
      expect(buildLog.trim().split('\n')).toHaveLength(1);
      expect(buildLog).not.toContain(fixture.root);
    } finally {
      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
    }
  }, 15_000);

  it('keeps source runtime packages separate by target platform', async () => {
    const fixture = await createSourceRuntimeFixture();
    const linux = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    const darwin = resolveDesktopSSHRemotePlatform('darwin', 'arm64');
    try {
      const [linuxAsset, darwinAsset] = await Promise.all([
        preparePackage({
          cacheRoot: fixture.cacheRoot,
          platform: linux,
          sourceRuntimeRoot: fixture.root,
        }),
        preparePackage({
          cacheRoot: fixture.cacheRoot,
          platform: darwin,
          sourceRuntimeRoot: fixture.root,
        }),
      ]);

      expect(linuxAsset.source).toBe('source_build');
      expect(darwinAsset.source).toBe('source_build');
      expect(darwinAsset.archiveData).not.toEqual(linuxAsset.archiveData);
      expect(tarGzipEntryNames(darwinAsset.archiveData)).toContain('redevplugin-runtime');
      const buildLog = await fs.readFile(fixture.buildLogPath, 'utf8');
      expect(buildLog.trim().split('\n')).toHaveLength(2);
      expect(buildLog).not.toContain(fixture.root);
    } finally {
      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
    }
  }, 15_000);

  it('builds Gateway source packages from cmd/redeven-gateway and keeps them separate from runtime packages', async () => {
    const fixture = await createSourceRuntimeFixture();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    try {
      const [runtimeAsset, gatewayAsset] = await Promise.all([
        preparePackage({
          cacheRoot: fixture.cacheRoot,
          platform,
          sourceRuntimeRoot: fixture.root,
        }),
        preparePackage({
          cacheRoot: fixture.cacheRoot,
          platform,
          packageKind: 'gateway',
          sourceRuntimeRoot: fixture.root,
        }),
      ]);

      expect(runtimeAsset.source).toBe('source_build');
      expect(gatewayAsset.source).toBe('source_build');
      expect(runtimeAsset.archiveData).not.toEqual(gatewayAsset.archiveData);
      expect(tarGzipEntryNames(runtimeAsset.archiveData)).toEqual([
        'redeven',
        'redevplugin-runtime',
        '.redevplugin-release-artifacts-verified.json',
        'REDEVPLUGIN_THIRD_PARTY_NOTICES.md',
        'REDEVPLUGIN_RUNTIME.spdx.json',
        'redevplugin-runtime.provenance.json',
        'redevplugin-runtime.sig',
        'redevplugin-runtime.pem',
        'computer.zip',
      ]);
      expect(tarGzipEntryNames(gatewayAsset.archiveData)).toEqual(['redeven-gateway']);
      const buildLog = await fs.readFile(fixture.buildLogPath, 'utf8');
      expect(buildLog.trim().split('\n')).toHaveLength(1);

      const cachedGateway = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        packageKind: 'gateway',
        sourceRuntimeRoot: fixture.root,
      });
      expect(cachedGateway.source).toBe('source_build_cache');
      expect(cachedGateway.archiveData).toEqual(gatewayAsset.archiveData);
    } finally {
      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
    }
  }, 15_000);

  it('checks the cross compiler before copying source or building assets', async () => {
    const fixture = await createSourceRuntimeFixture();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    await fs.writeFile(path.join(fixture.root, 'scripts', 'build_runtime_binary.sh'), [
      '#!/usr/bin/env sh',
      'echo "GNU C and C++ compilers are required for linux/amd64" >&2',
      'exit 1',
    ].join('\n'), { mode: 0o755 });
    try {
      const error = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        sourceRuntimeRoot: fixture.root,
      }).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(DesktopOperationFailureError);
      expect((error as DesktopOperationFailureError).presentation.diagnostics?.[0]?.text).toContain(
        'GNU C and C++ compilers are required for linux/amd64',
      );
      await expect(fs.access(fixture.buildLogPath)).rejects.toMatchObject({
        code: 'ENOENT',
      });
    } finally {
      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
    }
  });

  it.each([
    ['[redevplugin-toolchain:unavailable] target C compiler unavailable', 'runtime_toolchain_unavailable'],
    ['[redevplugin-toolchain:download_failed] pinned toolchain download failed', 'runtime_toolchain_download_failed'],
    ['[redevplugin-stage:build_failed] source compilation failed', 'runtime_source_compile_failed'],
    ['[redevplugin-stage:validation_failed] invalid ELF', 'runtime_artifact_invalid'],
  ])('classifies %s before building or touching a target', async (message, code) => {
    const fixture = await createSourceRuntimeFixture();
    try {
      await fs.writeFile(path.join(fixture.root, 'scripts', 'prepare_redevplugin_build_toolchain.mjs'),
        `console.error(${JSON.stringify(message)}); process.exitCode = 1;`);
      const error = await preparePackage({ cacheRoot: fixture.cacheRoot, sourceRuntimeRoot: fixture.root,
        platform: resolveDesktopSSHRemotePlatform('linux', 'x86_64') }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(DesktopOperationFailureError);
      expect((error as DesktopOperationFailureError).presentation.code).toBe(code);
      expect((error as DesktopOperationFailureError).presentation.summary_key).toBeTruthy();
      await expect(fs.access(fixture.buildLogPath)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await fs.readFile(fixture.originalDistPath, 'utf8')).toBe('original checkout dist');
    } finally { await fs.rm(path.dirname(fixture.root), { recursive: true, force: true }); }
  });

  it('invalidates cached packages when build wrappers change without a source commit', async () => {
    const fixture = await createSourceRuntimeFixture();
    try {
      const args = { cacheRoot: fixture.cacheRoot, sourceRuntimeRoot: fixture.root,
        platform: resolveDesktopSSHRemotePlatform('linux', 'x86_64') };
      expect((await preparePackage(args)).source).toBe('source_build');
      await fs.appendFile(path.join(fixture.root, 'scripts', 'prepare_redevplugin_build_toolchain.mjs'), '// changed toolchain\n');
      expect((await preparePackage(args)).source).toBe('source_build');
      expect((await preparePackage(args)).source).toBe('source_build_cache');
    } finally { await fs.rm(path.dirname(fixture.root), { recursive: true, force: true }); }
  }, 15_000);

  it('cancels the build process group and waits for descendants before returning', async () => {
    const fixture = await createSourceRuntimeFixture();
    const controller = new AbortController();
    const marker = path.join(path.dirname(fixture.root), 'descendant.json');
    try {
      await fs.writeFile(path.join(fixture.root, 'scripts', 'prepare_redevplugin_build_toolchain.mjs'), [
        "import { spawn } from 'node:child_process';",
        "import { writeFileSync } from 'node:fs';",
        // A descendant that ignores TERM must still be killed before cancellation settles.
        `const child = spawn(process.execPath, ['-e', 'process.on("SIGTERM",()=>{});setInterval(()=>{},1000)'], { stdio: 'inherit' });`,
        `writeFileSync(${JSON.stringify(marker)}, JSON.stringify({parent:process.pid,child:child.pid}));`,
        'setInterval(()=>{},1000);',
      ].join('\n'));
      const pending = prepareDesktopRuntimeUploadAsset({ runtimeReleaseTag: 'v1.2.3',
        releaseBaseURL: 'https://mirror.example.invalid/releases', assetCacheRoot: fixture.cacheRoot,
        sourceRuntimeRoot: fixture.root, platform: resolveDesktopSSHRemotePlatform('linux', 'x86_64'),
        fetchPolicy: runtimeReleaseFetchPolicy(45_000), signal: controller.signal });
      const observed = pending.catch((error: unknown) => error);
      await vi.waitFor(async () => expect(await fs.readFile(marker, 'utf8')).toContain('child'), { timeout: 5_000 });
      const pids = JSON.parse(await fs.readFile(marker, 'utf8')) as { parent: number; child: number };
      controller.abort();
      expect(await observed).toMatchObject({ name: 'AbortError' });
      await vi.waitFor(() => {
        for (const pid of [pids.parent, pids.child]) expect(() => process.kill(pid, 0)).toThrow();
      }, { timeout: 5_000 });
      await expect(fs.access(fixture.buildLogPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { controller.abort(); await fs.rm(path.dirname(fixture.root), { recursive: true, force: true }); }
  }, 15_000);

  it('does not copy unrelated worktrees or native build caches into Gateway source builds', async () => {
    const fixture = await createSourceRuntimeFixture();
    try {
      for (const relative of ['.claude/worktrees/other-task', 'desktop/native/computer-host/.build']) {
        const directory = path.join(fixture.root, relative);
        await fs.mkdir(directory, { recursive: true });
        await fs.writeFile(path.join(directory, 'unrelated-marker'), 'not a source input');
      }
      const builder = path.join(fixture.root, 'scripts/build_runtime_binary.sh');
      const script = await fs.readFile(builder, 'utf8');
      await fs.writeFile(builder, script.replace('GOWORK=off GOOS=', [
        'test ! -e .claude/worktrees/other-task/unrelated-marker',
        'test ! -e desktop/native/computer-host/.build/unrelated-marker',
        'GOWORK=off GOOS=',
      ].join('\n')), { mode: 0o755 });
      const asset = await preparePackage({ cacheRoot: fixture.cacheRoot, platform: resolveDesktopSSHRemotePlatform('linux', 'x86_64'),
        packageKind: 'gateway', sourceRuntimeRoot: fixture.root });
      expect(asset.source).toBe('source_build');
    } finally { await fs.rm(path.dirname(fixture.root), { recursive: true, force: true }); }
  });

  it('prepares Gateway packages independently of unavailable Runtime frontend builds', async () => {
    const fixture = await createSourceRuntimeFixture();
    try {
      await fs.writeFile(path.join(fixture.root, 'scripts', 'build_assets.sh'), '#!/bin/sh\necho "Runtime frontend is unavailable" >&2\nexit 23\n', { mode: 0o755 });
      const asset = await preparePackage({ cacheRoot: fixture.cacheRoot, platform: resolveDesktopSSHRemotePlatform('linux', 'x86_64'),
        packageKind: 'gateway', sourceRuntimeRoot: fixture.root });
      expect(asset.source).toBe('source_build');
      expect(tarGzipEntryNames(asset.archiveData)).toEqual(['redeven-gateway']);
      await expect(fs.access(fixture.buildLogPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await fs.rm(path.dirname(fixture.root), { recursive: true, force: true }); }
  });

	  it('keeps source runtime build failures concise with raw output in diagnostics', async () => {
	    const fixture = await createSourceRuntimeFixture();
	    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    await fs.writeFile(path.join(fixture.root, 'cmd', 'redeven', 'main.go'), [
      'package main',
      '',
      'func main() {',
      '',
    ].join('\n'));
    try {
      const error = await preparePackage({
        cacheRoot: fixture.cacheRoot,
        platform,
        sourceRuntimeRoot: fixture.root,
      }).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(DesktopOperationFailureError);
      expect((error as DesktopOperationFailureError).presentation.summary).toBe(
        'Desktop could not prepare the linux/amd64 Redeven runtime package.',
      );
      expect((error as DesktopOperationFailureError).runtime_lifecycle_step_id).toBe('preparing_runtime_package');
      expect((error as DesktopOperationFailureError).presentation.diagnostics?.[0]?.text).toContain('build_runtime_binary.sh failed');
      expect((error as DesktopOperationFailureError).presentation.diagnostics?.[0]?.text).toContain('syntax error');
    } finally {
	      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
	    }
	  }, 15_000);

	  it('reports Gateway source package failures with Gateway-specific failure codes', async () => {
	    const fixture = await createSourceRuntimeFixture();
	    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
	    await fs.writeFile(path.join(fixture.root, 'cmd', 'redeven-gateway', 'main.go'), [
	      'package main',
	      '',
	      'func main() {',
	      '',
	    ].join('\n'));
	    try {
	      const error = await preparePackage({
	        cacheRoot: fixture.cacheRoot,
	        platform,
	        packageKind: 'gateway',
	        sourceRuntimeRoot: fixture.root,
	      }).catch((caught: unknown) => caught);

	      expect(error).toBeInstanceOf(DesktopOperationFailureError);
	      expect((error as DesktopOperationFailureError).presentation.code).toBe('gateway_package_prepare_failed');
	      expect((error as DesktopOperationFailureError).presentation.summary).toBe(
	        'Desktop could not prepare the linux/amd64 Redeven Gateway package.',
	      );
	      expect((error as DesktopOperationFailureError).runtime_lifecycle_step_id).toBeUndefined();
	      expect((error as DesktopOperationFailureError).presentation.diagnostics?.[0]?.channel).toBe('gateway_package_build');
	    } finally {
	      await fs.rm(path.dirname(fixture.root), { recursive: true, force: true });
	    }
	  }, 15_000);

	  it('prunes old release tags and temporary files', async () => {
    const userDataRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-package-prune-'));
    const cacheRoot = runtimePackageCacheRoot(userDataRoot);
    const sourceRoot = path.join(cacheRoot, buildDesktopSSHReleaseSourceCacheKey('https://mirror.example.invalid/releases'));
    const currentArchive = path.join(sourceRoot, 'v1.2.3', 'linux_amd64', 'redeven_linux_amd64.tar.gz');
    const oldArchive = path.join(sourceRoot, 'v1.2.2', 'linux_amd64', 'redeven_linux_amd64.tar.gz');
    const tempArchive = path.join(sourceRoot, 'v1.2.3', 'linux_amd64', '.redeven_linux_amd64.tar.gz.1234.abcdef.tmp');
    try {
      await fs.mkdir(path.dirname(currentArchive), { recursive: true });
      await fs.mkdir(path.dirname(oldArchive), { recursive: true });
      await Promise.all([
        fs.writeFile(currentArchive, 'current'),
        fs.writeFile(oldArchive, 'old'),
        fs.writeFile(tempArchive, 'tmp'),
      ]);

      await pruneDesktopRuntimePackageCache({
        cacheRoot,
        activeReleaseTag: 'v1.2.3',
      });

      await expect(fs.readFile(currentArchive, 'utf8')).resolves.toBe('current');
      await expect(fs.stat(oldArchive)).rejects.toMatchObject({
        code: 'ENOENT',
      });
      await expect(fs.stat(tempArchive)).rejects.toMatchObject({
        code: 'ENOENT',
      });
    } finally {
      await fs.rm(userDataRoot, { recursive: true, force: true });
    }
  });

  it('can leave temporary files alone while pruning stale release tags during package preparation', async () => {
    const userDataRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-package-prune-'));
    const cacheRoot = runtimePackageCacheRoot(userDataRoot);
    const sourceRoot = path.join(cacheRoot, buildDesktopSSHReleaseSourceCacheKey('https://mirror.example.invalid/releases'));
    const oldArchive = path.join(sourceRoot, 'v1.2.2', 'linux_amd64', 'redeven_linux_amd64.tar.gz');
    const activeTempArchive = path.join(sourceRoot, 'v1.2.3', 'linux_amd64', '.redeven_linux_amd64.tar.gz.1234.abcdef.tmp');
    try {
      await fs.mkdir(path.dirname(oldArchive), { recursive: true });
      await fs.mkdir(path.dirname(activeTempArchive), { recursive: true });
      await Promise.all([
        fs.writeFile(oldArchive, 'old'),
        fs.writeFile(activeTempArchive, 'tmp'),
      ]);

      await pruneDesktopRuntimePackageCache({
        cacheRoot,
        activeReleaseTag: 'v1.2.3',
        includeTemporaryEntries: false,
      });

      await expect(fs.stat(oldArchive)).rejects.toMatchObject({
        code: 'ENOENT',
      });
      await expect(fs.readFile(activeTempArchive, 'utf8')).resolves.toBe('tmp');
    } finally {
      await fs.rm(userDataRoot, { recursive: true, force: true });
    }
  });

  it.each([true, false])('preserves other cache owners during release pruning (temporary cleanup: %s)', async (includeTemporaryEntries) => {
    const cacheRoot = await mkCacheRoot();
    const ownedFiles = [
      'build-toolchains/.zig-download-active/archive.tar.xz',
      'build-toolchains/.zig-extract-active/zig',
      'build-toolchains/.probe-active/probe.o',
      'build-toolchains/zig-pinned/zig',
      'build-toolchains/wrappers-pinned/cc',
      'build-cache/runtime-target/release/redevplugin-runtime',
      'source-build-cache/package/runtime-package.tar.gz',
      'redevplugin-manifests/v3.15.0/platform-release-manifest.json',
      'another-cache/active-build/input',
    ];
    try {
      for (const relative of ownedFiles) {
        const file = path.join(cacheRoot, relative);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, relative);
      }

      await pruneDesktopRuntimePackageCache({ cacheRoot, activeReleaseTag: 'v1.2.3', includeTemporaryEntries });

      for (const relative of ownedFiles) {
        await expect(fs.readFile(path.join(cacheRoot, relative), 'utf8')).resolves.toBe(relative);
      }
    } finally {
      await fs.rm(path.dirname(cacheRoot), { recursive: true, force: true });
    }
  });

  it('keeps an open toolchain download readable when another package request prunes the cache', async () => {
    const cacheRoot = await mkCacheRoot();
    const platform = resolveDesktopSSHRemotePlatform('linux', 'x86_64');
    const archive = Buffer.from('linux-amd64-runtime');
    installFetchMock(new Map([[platform.release_package_name, archive]]));
    const download = path.join(cacheRoot, 'build-toolchains', '.zig-download-active', 'archive.tar.xz');
    await fs.mkdir(path.dirname(download), { recursive: true });
    const handle = await fs.open(download, 'wx+');
    try {
      await handle.write('first download chunk');
      const result = await preparePackage({ cacheRoot, platform });
      expect(result.archiveData).toEqual(archive);
      await handle.write('final download chunk');
      const [openFile, namedFile] = await Promise.all([handle.stat(), fs.stat(download)]);
      expect([namedFile.dev, namedFile.ino]).toEqual([openFile.dev, openFile.ino]);
      const contents = Buffer.alloc(openFile.size);
      const { bytesRead } = await handle.read(contents, 0, contents.length, 0);
      expect(contents.toString('utf8', 0, bytesRead)).toBe('first download chunkfinal download chunk');
    } finally {
      await handle.close().catch(() => undefined);
      await fs.rm(path.dirname(cacheRoot), { recursive: true, force: true });
    }
  });
});
