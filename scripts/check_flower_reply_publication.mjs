import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const publication = 'TestServerFlowerDraftPublicationInBrowser';
const foldedTools = 'TestServerFlowerFoldedToolsInBrowser';
const automaticFold = 'TestServerFlowerAutoFoldInBrowser';
const waitingThread = 'TestServerFlowerWaitingThreadInBrowser';

export function assertPublicationPassed(output, testName = publication) {
  assert.ok(output.split('\n').some(line => line.startsWith('--- PASS: ' + testName + ' ')), 'Missing or skipped live publication browser test');
}

if (import.meta.main) {
  const dist = mkdtempSync(path.join(tmpdir(), 'redi-publication-'));
  try {
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'vite.plugin-flower.config.ts'], {
      cwd: path.join(root, 'internal/envapp/ui_src'), stdio: 'inherit',
    });
    execFileSync(process.execPath, ['scripts/qualify_flower_cpu.mjs', '--build', '--dist=' + dist], { cwd: root, stdio: 'inherit' });
    for (const [schedule, testName] of [['delayed', publication], ['intermediate', publication], ['folded-tools', foldedTools],
      ['automatic-fold', automaticFold], ['waiting-thread', waitingThread]]) {
      const output = execFileSync('go', ['test', '-v', './internal/codeapp/appserver', '-run', '^' + testName + '$', '-count=1'], {
        cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
        env: { ...process.env, GOWORK: 'off', REDEVEN_DRAFT_PUBLICATION_DIST: dist, REDEVEN_DRAFT_PUBLICATION_RUNNER: 'vitest',
          REDEVEN_DRAFT_PUBLICATION_SCHEDULE: schedule },
      });
      process.stdout.write(output);
      assertPublicationPassed(output, testName);
    }
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
}
