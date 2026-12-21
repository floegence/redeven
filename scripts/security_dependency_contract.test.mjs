import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseNpmPackageLock } from './javascript_lock_inventory.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = name => readFileSync(path.join(root, name), 'utf8');
// Quick CI runs before dependency installation. Inspect every resolved copy,
// including nested npm packages and the pnpm v9 package table before snapshots.
for (const folder of ['desktop', 'internal/envapp/ui_src', 'internal/codeapp/ui_src']) {
  const npm = parseNpmPackageLock(JSON.parse(read(folder + '/package-lock.json')));
  const table = read(folder + '/pnpm-lock.yaml').match(/^packages:\s*$([\s\S]*?)^snapshots:/mu);
  assert.ok(table, folder + ': expected a pnpm v9 package table');
  const pnpm = [...table[1].matchAll(/^  ['"]?(vite|semver)@([^:'"\s]+)['"]?:/gmu)]
    .map(([, name, version]) => ({ name, version }));
  for (const [manager, packages] of Object.entries({ npm, pnpm })) {
    for (const name of ['vite', 'semver']) test(folder + ': ' + manager + ' retains patched ' + name, () => {
      const versions = new Set(packages.filter(pkg => pkg.name === name).map(pkg => pkg.version));
      assert.ok(versions.size > 0, 'missing ' + name + ' lock entries');
      for (const version of versions) {
        assert.match(version, /^\d+\.\d+\.\d+$/u);
        const [major, minor, patch] = version.split('.').map(Number);
        if (name === 'vite') {
          // GHSA-p4f5-76q4-ffq7. All three builds use the 8.3 release line or newer.
          assert.ok(major > 8 || (major === 8 && (minor > 3 || (minor === 3 && patch >= 7))), 'vite@' + version);
        } else {
          // GHSA-rfgr-cjwv-66j6 has separate backports for older build tools.
          const floor = { 5: [7, 3], 6: [3, 2], 7: [8, 6] }[major];
          assert.ok(major > 7 || (floor && (minor > floor[0] || (minor === floor[0] && patch >= floor[1]))), 'semver@' + version);
        }
      }
    });
  }
}

const patched = version => {
  const [major, minor, patch] = version.split('.').map(Number);
  return major > 1 || (major === 1 && (minor > 6 || (minor === 6 && patch >= 11)));
};
for (const folder of ['desktop', 'internal/envapp/ui_src']) test(folder + ': both lock formats retain patched serialization', () => {
  const manifest = JSON.parse(read(folder + '/package.json'));
  assert.equal(manifest.overrides.seroval, '^1.6.11');
  assert.equal(manifest.pnpm.overrides.seroval, manifest.overrides.seroval);
  const npm = JSON.parse(read(folder + '/package-lock.json'));
  const versions = Object.entries(npm.packages).filter(([key]) => key.endsWith('node_modules/seroval')).map(([, value]) => value.version);
  const pnpm = [...read(folder + '/pnpm-lock.yaml').matchAll(/^  seroval@(\d+\.\d+\.\d+):/gmu)].map(match => match[1]);
  assert.ok(versions.length > 0 && pnpm.length > 0);
  for (const version of [...versions, ...pnpm]) assert.ok(patched(version), 'vulnerable Seroval ' + version);
});

test('Desktop rebuild and updater resolve the same tar 8-compatible node-gyp in both locks', () => {
  const { packages } = JSON.parse(read('desktop/package-lock.json'));
  const direct = packages['node_modules/node-gyp'];
  assert.match(direct.dependencies.tar, /^\^8\./u);
  const npm = Object.entries(packages).filter(([key]) => key.endsWith('node_modules/node-gyp')).map(([, value]) => value.version);
  const pnpm = [...read('desktop/pnpm-lock.yaml').matchAll(/^  node-gyp@(\d+\.\d+\.\d+):/gmu)].map(match => match[1]);
  for (const versions of [npm, pnpm]) assert.deepEqual([...new Set(versions)], [direct.version]);
});

test('Go JOSE dependency retains the RSA JWK and panic fixes', () => {
  const match = read('go.mod').match(/^\s*github\.com\/go-jose\/go-jose\/v4 v4\.(\d+)\.(\d+)/mu);
  assert.ok(match && (Number(match[1]) > 1 || (Number(match[1]) === 1 && Number(match[2]) >= 6)));
});

test('Desktop test configs remain explicit ESM and warning overrides stay absent', () => {
  for (const config of ['desktop/vitest.config.mts', 'desktop/vitest.client.config.mts']) assert.match(read(config), /import .*vitest\/config/u);
  assert.doesNotMatch(read('desktop/package.json'), /VITE_CONFIG_NATIVE_IGNORE_WARNING/u);
});
