#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertPlatformFilteredLicensesResolvable,
  collectJavaScriptLockInventory,
  packageCoordinate,
  resolvePackageLicense,
} from './javascript_lock_inventory.mjs';
import { collectEnvironmentPlatformIconAssets } from './environment_platform_icon_integrity.mjs';
import { collectFlowerSourceIconAssets, collectFlowerProviderIconAssets, collectFlowerComputerIconAssets } from './flower_icon_integrity.mjs';
import { verifyBundledIconIntegrity } from './terminal_agent_icon_integrity.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const outputPath = path.join(repoRoot, 'THIRD_PARTY_NOTICES.md');
const checkOnly = process.argv.includes('--check');
const terminalAgentIconManifestPath = path.join(repoRoot, 'assets/terminal_agent_icons.json');
const terminalAgentIconRoot = path.join(repoRoot, 'internal/envapp/ui_src/public/agent-cli-icons');
const containerServiceIconManifestPath = path.join(repoRoot, 'assets/container_service_icons.json');
const containerServiceIconRoot = path.join(repoRoot, 'internal/envapp/ui_src/public/container-service-icons');
const envAppRequire = createRequire(path.join(repoRoot, 'internal/envapp/ui_src/package.json'));
const { load: parseYAML } = envAppRequire('js-yaml');
const expectedTerminalAgentIconIdentities = [
  'codex', 'claude', 'opencode', 'kimi', 'gemini', 'qwen', 'copilot', 'cline',
  'pi', 'roo', 'vibe', 'cursor', 'junie', 'kiro', 'openhands', 'trae', 'kilo',
];
const floetermThemePackageRoot = path.join(
  repoRoot,
  'internal/envapp/ui_src/node_modules/@floegence/floeterm-terminal-web',
);
const floetermThemeArtifactContract = {
  packageVersion: '0.30.0',
  files: {
    'THEME_PROVENANCE.json': '2b6b2d07297ace181564890b79e2c488e67f4747512b8adad08b4bd3ea8dfc06',
    'THEME_QUALITY_EVIDENCE.json': 'e9fdd068550001f555f1bb52ca475b68bc56a12c00da25f9ec28fe03dbdb9005',
    'THIRD_PARTY_THEME_NOTICES.md': '8e4e3c5e72cd42271cacc3cb33e9ead2283778ffdcdfbbae042927aa98689d36',
    'third_party_licenses/solarized-MIT.txt': '87623a10d8677d19b0894c61f5defd80281495a2740cb8c289891261fddda30f',
    'third_party_licenses/tokyonight-Apache-2.0.txt': 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
  },
};

const npmLicenseOverrides = new Map([
  ['@floegence/floeterm-terminal-web', { license: 'MIT', note: 'Built-in theme attribution and license texts are reproduced below from the verified 0.30.0 package.' }],
  ['@floegence/redevplugin-ui', { license: 'MIT', note: 'License inherited from floegence/redevplugin root LICENSE.' }],
  ['khroma', { license: 'MIT', note: 'The published README declares MIT copyright for the package authors.' }],
]);

const npmCoordinateLicenseOverrides = new Map([
  ['elkjs@0.12.0', { license: 'EPL-2.0 OR GPL-3.0-or-later', note: 'Redeven selects EPL-2.0 for the unmodified ELK layout engine; the verified license and exact source reference are reproduced below.' }],
  ['libavoid-js@0.5.0-beta.5', { license: 'LGPL-2.1-or-later', note: 'Reviewed as an unmodified, independently replaceable WASM library; exact artifacts, corresponding source, and license are verified below.' }],
  ...['android-arm64', 'darwin-arm64', 'darwin-x64', 'linux-arm-gnueabihf', 'linux-arm64-gnu', 'linux-arm64-musl', 'linux-riscv64-gnu', 'linux-x64-gnu', 'linux-x64-musl', 'win32-arm64-msvc', 'win32-x64-msvc'].map(platform => [
    `@napi-rs/canvas-${platform}@1.0.9`,
    { license: 'MIT', note: 'License audited from the exact registry package manifest.' },
  ]),
  ['@napi-rs/canvas@1.0.9', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['cytoscape@3.34.3', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['dayjs@1.11.23', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['es-module-lexer@2.3.2', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['expect-type@1.4.0', { license: 'Apache-2.0', note: 'License verified from the exact registry package manifest.' }],
  ['obug@2.2.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['picomatch@4.0.7', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['std-env@4.2.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['tinyexec@1.3.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@xmldom/xmldom@0.9.12', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-android-arm64@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-darwin-arm64@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-darwin-x64@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-freebsd-x64@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-arm-gnueabihf@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-arm64-gnu@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-arm64-musl@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-x64-gnu@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-x64-musl@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-wasm32-wasi@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-win32-arm64-msvc@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-win32-x64-msvc@4.3.1', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@floegence/redeven-service-templates@0.8.2', { license: 'MIT', note: 'Floegence first-party SDK; the catalog module license policy below also covers this SDK from the same v0.8.2 source release. The SDK manifest omits its license field.' }],
  ['brace-expansion@5.0.9', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['http-cache-semantics@4.2.0', { license: 'BSD-2-Clause', note: 'License verified from the exact registry package manifest.' }],
  ['source-map-js@1.2.1', { license: 'BSD-3-Clause', note: 'License verified from the exact registry package manifest.' }],
  ['undici@7.29.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
	['@noble/hashes@2.2.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['react@19.2.8', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['glob@14.0.7', { license: 'BlueOak-1.0.0', note: 'License verified from the exact registry package manifest.' }],
  ['@babel/helper-plugin-utils@7.29.7', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@babel/plugin-syntax-jsx@7.29.7', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@humanfs/core@0.19.2', { license: 'Apache-2.0', note: 'License verified from the exact registry package manifest.' }],
  ['@humanfs/node@0.16.8', { license: 'Apache-2.0', note: 'License verified from the exact registry package manifest.' }],
  ['@iconify/utils@3.1.3', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@mermaid-js/parser@1.1.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@napi-rs/canvas@0.1.100', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@types/node@20.19.41', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@types/node@26.2.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/eslint-plugin@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/parser@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/project-service@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/scope-manager@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/tsconfig-utils@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/type-utils@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/types@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/typescript-estree@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/utils@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@typescript-eslint/visitor-keys@8.60.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@ungap/structured-clone@1.3.1', { license: 'ISC', note: 'License verified from the exact registry package manifest.' }],
  ['acorn@8.16.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['babel-plugin-jsx-dom-expressions@0.40.7', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['baseline-browser-mapping@2.10.32', { license: 'Apache-2.0', note: 'License verified from the exact registry package manifest.' }],
  ['caniuse-lite@1.0.30001793', { license: 'CC-BY-4.0', note: 'License verified from the exact registry package manifest.' }],
  ['cytoscape@3.33.4', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['dayjs@1.11.20', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['electron-to-chromium@1.5.361', { license: 'ISC', note: 'License verified from the exact registry package manifest.' }],
  ['es-toolkit@1.47.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['globals@17.6.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['mermaid@11.15.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['node-releases@2.0.46', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['oniguruma-parser@0.12.2', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['oniguruma-to-es@4.3.6', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['pdfjs-dist@5.7.284', { license: 'Apache-2.0', note: 'License verified from the exact registry package manifest.' }],
  ['playwright-core@1.60.0', { license: 'Apache-2.0', note: 'License verified from the exact registry package manifest.' }],
  ['playwright@1.60.0', { license: 'Apache-2.0', note: 'License verified from the exact registry package manifest.' }],
  ['seroval-plugins@1.5.4', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['seroval@1.5.4', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['seroval@1.6.8', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['solid-js@1.9.13', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['tailwind-merge@3.6.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['tailwindcss@4.3.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['tinyexec@1.2.2', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['tinyglobby@0.2.16', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['ts-api-utils@2.5.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['ws@8.21.2', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@asamuzakjp/css-color@5.1.11', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@asamuzakjp/dom-selector@7.1.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@csstools/css-calc@3.2.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@csstools/css-color-parser@4.1.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@csstools/css-syntax-patches-for-csstree@1.1.4', { license: 'MIT-0', note: 'License verified from the exact registry package manifest.' }],
  ['@electron/rebuild@4.0.4', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@exodus/bytes@1.15.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@tailwindcss/node@4.3.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@tailwindcss/oxide@4.3.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@tailwindcss/vite@4.3.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@types/node@24.12.4', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@xmldom/xmldom@0.9.10', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['core-util-is@1.0.2', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['enhanced-resolve@5.22.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['entities@8.0.0', { license: 'BSD-2-Clause', note: 'License verified from the exact registry package manifest.' }],
  ['jsdom@29.1.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['node-abi@4.31.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['parse5@8.0.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['plist@3.1.1', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['sax@1.6.0', { license: 'BlueOak-1.0.0', note: 'License verified from the exact registry package manifest.' }],
  ['semver@7.8.1', { license: 'ISC', note: 'License verified from the exact registry package manifest.' }],
  ['tldts-core@7.4.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['tldts@7.4.0', { license: 'MIT', note: 'License verified from the exact registry package manifest.' }],
  ['@asamuzakjp/generational-cache@1.0.1', { license: 'MIT', note: 'License verified from the pnpm-installed package manifest.' }],
  ['@humanfs/types@0.15.0', { license: 'Apache-2.0', note: 'License verified from the pnpm-installed package manifest.' }],
  ['@napi-rs/canvas-android-arm64@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-darwin-arm64@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-darwin-x64@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-linux-arm-gnueabihf@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-linux-arm64-gnu@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-linux-arm64-musl@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-linux-riscv64-gnu@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-linux-x64-gnu@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-linux-x64-musl@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-win32-arm64-msvc@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@napi-rs/canvas-win32-x64-msvc@0.1.100', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-android-arm64@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-darwin-arm64@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-darwin-x64@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-freebsd-x64@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-arm-gnueabihf@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-arm64-gnu@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-arm64-musl@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-x64-gnu@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-linux-x64-musl@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-wasm32-wasi@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-win32-arm64-msvc@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['@tailwindcss/oxide-win32-x64-msvc@4.3.0', { license: 'MIT', note: 'License audited from the exact registry package manifest.' }],
  ['lru-cache@11.5.0', { license: 'BlueOak-1.0.0', note: 'License verified from the pnpm-installed package manifest.' }],
]);

const goLicenseOverrides = new Map([
  ['github.com/floegence/floeterm/terminal-go', { license: 'MIT', note: 'Floegence first-party dependency.' }],
  ['github.com/floegence/flowersec/flowersec-go/v8', { license: 'MIT', note: 'Floegence first-party dependency.' }],
  ['github.com/floegence/redevplugin/v3', { license: 'MIT', note: 'Floegence first-party dependency.' }],
  ['github.com/floegence/redeven-service-templates', { license: 'MIT', note: 'Floegence first-party versioned Managed Service template catalog.' }],
  ['github.com/coder/websocket', { license: 'BSD-style', note: 'coder/websocket is distributed under a BSD-style license.' }],
]);

const goLicensePrefixFallbacks = [
  { prefix: 'cloud.google.com/go/', license: 'Apache-2.0', note: 'Google Cloud Go modules are distributed under Apache-2.0.' },
  { prefix: 'github.com/aws/', license: 'Apache-2.0', note: 'AWS SDK for Go modules are distributed under Apache-2.0.' },
  { prefix: 'github.com/Azure/', license: 'MIT', note: 'Azure SDK for Go modules are distributed under MIT.' },
  { prefix: 'github.com/AzureAD/', license: 'MIT', note: 'Microsoft authentication library for Go is distributed under MIT.' },
  { prefix: 'github.com/prometheus/', license: 'Apache-2.0', note: 'Prometheus Go modules are distributed under Apache-2.0.' },
  { prefix: 'go.opencensus.io', license: 'Apache-2.0', note: 'OpenCensus Go is distributed under Apache-2.0.' },
  { prefix: 'go.opentelemetry.io/', license: 'Apache-2.0', note: 'OpenTelemetry Go modules are distributed under Apache-2.0.' },
  { prefix: 'google.golang.org/api', license: 'BSD-style', note: 'Google API Go client is distributed under a BSD-style license.' },
  { prefix: 'google.golang.org/genproto', license: 'Apache-2.0', note: 'Google generated protocol modules are distributed under Apache-2.0.' },
  { prefix: 'google.golang.org/grpc', license: 'Apache-2.0', note: 'gRPC Go is distributed under Apache-2.0.' },
  { prefix: 'google.golang.org/protobuf', license: 'BSD-style', note: 'Protocol Buffers Go is distributed under a BSD-style license.' },
  { prefix: 'golang.org/x/', license: 'BSD-style', note: 'Go sub-repository modules are distributed under a BSD-style license.' },
  { prefix: 'github.com/golang/', license: 'BSD-style', note: 'Go project modules are distributed under a BSD-style license.' },
  { prefix: 'github.com/google/', license: 'Apache-2.0', note: 'Google-maintained Go module fallback; verify on dependency changes.' },
  { prefix: 'github.com/googleapis/', license: 'Apache-2.0', note: 'Google APIs module fallback; verify on dependency changes.' },
  { prefix: 'github.com/go-logr/', license: 'Apache-2.0', note: 'go-logr modules are distributed under Apache-2.0.' },
  { prefix: 'github.com/beorn7/', license: 'MIT', note: 'Fallback for beorn7 module license metadata.' },
  { prefix: 'github.com/cespare/xxhash', license: 'MIT', note: 'xxhash Go module is distributed under MIT.' },
  { prefix: 'github.com/felixge/httpsnoop', license: 'MIT', note: 'httpsnoop is distributed under MIT.' },
  { prefix: 'github.com/golang-jwt/jwt', license: 'MIT', note: 'golang-jwt is distributed under MIT.' },
  { prefix: 'github.com/klauspost/compress', license: 'Apache-2.0', note: 'klauspost/compress is distributed under Apache-2.0.' },
  { prefix: 'github.com/kylelemons/godebug', license: 'Apache-2.0', note: 'godebug is distributed under Apache-2.0.' },
  { prefix: 'github.com/munnerz/goautoneg', license: 'BSD-style', note: 'goautoneg is distributed under a BSD-style license.' },
  { prefix: 'github.com/pkg/browser', license: 'BSD-style', note: 'pkg/browser is distributed under a BSD-style license.' },
];

const javascriptLockSources = [
  { label: 'Desktop shell', packageLock: 'desktop/package-lock.json', pnpmLock: 'desktop/pnpm-lock.yaml' },
  { label: 'Env App UI', packageLock: 'internal/envapp/ui_src/package-lock.json', pnpmLock: 'internal/envapp/ui_src/pnpm-lock.yaml' },
  { label: 'Code App UI', packageLock: 'internal/codeapp/ui_src/package-lock.json' },
];

function readJSON(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function assertFloeNoticeDependency() {
  // Attribution includes URLs derived from installed Floe artifacts. An old
  // node_modules tree must not certify notices against newer staged locks.
  const packageRoot = path.join(repoRoot, 'internal/envapp/ui_src');
  const name = '@floegence/floe-webapp-core';
  const expected = readJSON(path.join(packageRoot, 'package.json')).dependencies?.[name];
  const lock = parseYAML(fs.readFileSync(path.join(packageRoot, 'pnpm-lock.yaml'), 'utf8'));
  const locked = lock.importers?.['.']?.dependencies?.[name];
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u.test(expected ?? '')
      || locked?.specifier !== expected || String(locked?.version ?? '').split('(')[0] !== expected) {
    throw new Error('Floe notice artifacts require matching manifest and lock versions; prepare the pinned Env App dependencies.');
  }
  const manifestPath = path.join(packageRoot, 'node_modules', name, 'package.json');
  const installed = fs.existsSync(manifestPath) ? readJSON(manifestPath) : undefined;
  if (installed?.name !== name || installed?.version !== expected) {
    throw new Error(`Floe notice artifacts require installed ${name}@${expected}; run pnpm install --frozen-lockfile in internal/envapp/ui_src.`);
  }
}

function recordInstalledPackageLicense(evidence, packageJSONPath) {
  if (!fs.existsSync(packageJSONPath)) return;
  const manifest = readJSON(packageJSONPath);
  const name = String(manifest.name ?? '').trim();
  const version = String(manifest.version ?? '').trim();
  const license = normalizeLicense(manifest.license);
  if (!name || !version || license === 'UNKNOWN') return;
  const coordinate = packageCoordinate(name, version);
  const licenses = evidence.get(coordinate) ?? new Set();
  licenses.add(license);
  evidence.set(coordinate, licenses);
}

function scanInstalledNodeModules(evidence, nodeModulesRoot) {
  if (!fs.existsSync(nodeModulesRoot)) return;
  for (const entry of fs.readdirSync(nodeModulesRoot, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const entryPath = path.join(nodeModulesRoot, entry.name);
    if (entry.name.startsWith('@')) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      for (const scopedEntry of fs.readdirSync(entryPath, { withFileTypes: true })) {
        if (!scopedEntry.isDirectory() && !scopedEntry.isSymbolicLink()) continue;
        recordInstalledPackageLicense(evidence, path.join(entryPath, scopedEntry.name, 'package.json'));
      }
      continue;
    }
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    recordInstalledPackageLicense(evidence, path.join(entryPath, 'package.json'));
  }
}

function collectInstalledJavaScriptLicenseEvidence() {
  const evidence = new Map();
  for (const source of javascriptLockSources.filter(({ pnpmLock }) => pnpmLock)) {
    const packageRoot = path.dirname(path.join(repoRoot, source.pnpmLock));
    const nodeModulesRoot = path.join(packageRoot, 'node_modules');
    const virtualStoreRoot = path.join(nodeModulesRoot, '.pnpm');
    scanInstalledNodeModules(evidence, nodeModulesRoot);
    if (!fs.existsSync(virtualStoreRoot)) continue;
    for (const storeEntry of fs.readdirSync(virtualStoreRoot, { withFileTypes: true })) {
      if (!storeEntry.isDirectory()) continue;
      scanInstalledNodeModules(evidence, path.join(virtualStoreRoot, storeEntry.name, 'node_modules'));
    }
  }
  return evidence;
}

function sha256File(filePath) {
  const descriptor = fs.openSync(filePath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile()) throw new Error(`artifact must be a regular file: ${filePath}`);
    return crypto.createHash('sha256').update(fs.readFileSync(descriptor)).digest('hex');
  } finally {
    fs.closeSync(descriptor);
  }
}

function readRegularFile(filePath, encoding = 'utf8') {
  const descriptor = fs.openSync(filePath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile()) throw new Error(`artifact must be a regular file: ${filePath}`);
    return fs.readFileSync(descriptor, encoding);
  } finally {
    fs.closeSync(descriptor);
  }
}

function collectFloetermThemeNotices() {
  const packageJSONPath = path.join(floetermThemePackageRoot, 'package.json');
  if (!fs.existsSync(packageJSONPath)) {
    throw new Error('installed @floegence/floeterm-terminal-web package is required to generate or verify notices');
  }
  const packageJSON = readJSON(packageJSONPath);
  if (packageJSON.version !== floetermThemeArtifactContract.packageVersion) {
    throw new Error(`floeterm theme notice contract requires ${floetermThemeArtifactContract.packageVersion}, found ${packageJSON.version ?? 'missing'}`);
  }
  for (const [relativePath, expectedHash] of Object.entries(floetermThemeArtifactContract.files)) {
    const artifactPath = path.join(floetermThemePackageRoot, relativePath);
    if (!fs.existsSync(artifactPath)) throw new Error(`floeterm theme notice artifact is missing: ${relativePath}`);
    const actualHash = sha256File(artifactPath);
    if (actualHash !== expectedHash) {
      throw new Error(`floeterm theme notice artifact hash mismatch for ${relativePath}: expected ${expectedHash}, got ${actualHash}`);
    }
  }
  return {
    version: packageJSON.version,
    artifactHashes: Object.values(floetermThemeArtifactContract.files),
    noticeText: fs.readFileSync(path.join(floetermThemePackageRoot, 'THIRD_PARTY_THEME_NOTICES.md'), 'utf8').trim(),
    solarizedLicenseText: fs.readFileSync(path.join(floetermThemePackageRoot, 'third_party_licenses/solarized-MIT.txt'), 'utf8').trim(),
    tokyoNightLicenseText: fs.readFileSync(path.join(floetermThemePackageRoot, 'third_party_licenses/tokyonight-Apache-2.0.txt'), 'utf8').trim(),
  };
}

function collectTerminalAgentIconAssets() {
  const manifest = readJSON(terminalAgentIconManifestPath);
  if (manifest.schema_version !== 2) throw new Error('terminal agent icon manifest schema_version must be 2');
  const approvedSources = new Map([
    ['thesvg', {
      repository: 'https://github.com/GLINCKER/thesvg',
      licenseFile: 'assets/licenses/thesvg-MIT.txt',
    }],
    ['pi', {
      repository: 'https://github.com/earendil-works/pi-website',
      licenseFile: 'assets/licenses/pi-website-MIT.txt',
    }],
  ]);
  const sourceEntries = Object.entries(manifest.sources ?? {});
  if (JSON.stringify(sourceEntries.map(([key]) => key)) !== JSON.stringify([...approvedSources.keys()])) {
    throw new Error('terminal agent icon sources must exactly match the approved source registry');
  }
  const sources = new Map(sourceEntries.map(([key, source]) => {
    const approved = approvedSources.get(key);
    if (!approved || source?.repository !== approved.repository) {
      throw new Error(`terminal agent icon source is not approved: ${key}`);
    }
    if (!/^[0-9a-f]{40}$/u.test(String(source.revision ?? ''))) {
      throw new Error(`terminal agent icon source revision must be a pinned Git commit: ${key}`);
    }
    if (source.license !== 'MIT') throw new Error(`terminal agent icon source license must be MIT: ${key}`);
    if (source.license_file !== approved.licenseFile) {
      throw new Error(`terminal agent icon source license path is not approved: ${key}`);
    }
    const licensePath = path.resolve(repoRoot, source.license_file);
    if (!licensePath.startsWith(`${repoRoot}${path.sep}`) || !fs.statSync(licensePath).isFile()) {
      throw new Error(`terminal agent icon license file is missing or outside the repository: ${key}`);
    }
    const label = String(source.label ?? '').trim();
    if (!label) throw new Error(`terminal agent icon source label is missing: ${key}`);
    return [key, { ...source, label, licensePath }];
  }));
  const defaultSourceKey = String(manifest.default_source ?? '');
  if (!sources.has(defaultSourceKey)) throw new Error('terminal agent icon default source is invalid');

  const assets = Array.isArray(manifest.assets) ? manifest.assets : [];
  const identities = assets.map((asset) => String(asset?.identity ?? ''));
  if (JSON.stringify(identities) !== JSON.stringify(expectedTerminalAgentIconIdentities)) {
    throw new Error(`terminal agent icon identities must exactly match the approved registry: ${expectedTerminalAgentIconIdentities.join(', ')}`);
  }

  const seenFiles = new Set();
  const rows = assets.map((asset) => {
    const sourceKey = String(asset.source ?? defaultSourceKey);
    const source = sources.get(sourceKey);
    if (!source) throw new Error(`terminal agent icon references an unknown source: ${sourceKey}`);
    const file = String(asset.file ?? '');
    const sourcePath = String(asset.source_path ?? '');
    if (!/^[a-z-]+\.svg$/u.test(file)) {
      throw new Error(`terminal agent icon filename is invalid or duplicated: ${file}`);
    }
    if (!/^[a-z0-9._-]+(?:\/[a-z0-9._-]+)*\.svg$/u.test(sourcePath)
      || sourcePath.split('/').some(segment => segment === '.' || segment === '..')) {
      throw new Error(`terminal agent icon source path is invalid: ${sourcePath}`);
    }
    if (asset.render !== 'image' && asset.render !== 'mask') {
      throw new Error(`terminal agent icon render mode is invalid: ${asset.render}`);
    }
    const bundledFiles = [{
      file,
      sourcePath,
      sha256: asset.sha256,
      upstreamSha256: asset.upstream_sha256,
      modified: asset.modified,
    }];
    const hasLightVariant = asset.light_file != null
      || asset.light_source_path != null
      || asset.light_sha256 != null
      || asset.light_upstream_sha256 != null
      || asset.light_modified != null;
    const hasDarkVariant = asset.dark_file != null
      || asset.dark_source_path != null
      || asset.dark_sha256 != null
      || asset.dark_upstream_sha256 != null
      || asset.dark_modified != null;
    if (hasLightVariant !== hasDarkVariant) {
      throw new Error(`terminal agent icon theme variants must be supplied as a light/dark pair: ${file}`);
    }
    if (hasLightVariant) {
      bundledFiles.push(
        {
          file: String(asset.light_file),
          sourcePath: String(asset.light_source_path),
          sha256: asset.light_sha256,
          upstreamSha256: asset.light_upstream_sha256,
          modified: asset.light_modified,
        },
        {
          file: String(asset.dark_file),
          sourcePath: String(asset.dark_source_path),
          sha256: asset.dark_sha256,
          upstreamSha256: asset.dark_upstream_sha256,
          modified: asset.dark_modified,
        },
      );
    }
    for (const variant of bundledFiles) {
      if (!/^[a-z-]+\.svg$/u.test(variant.file) || seenFiles.has(variant.file)) {
        throw new Error(`terminal agent icon variant filename is invalid or duplicated: ${variant.file}`);
      }
      if (!/^[a-z0-9._-]+(?:\/[a-z0-9._-]+)*\.svg$/u.test(variant.sourcePath)
        || variant.sourcePath.split('/').some(segment => segment === '.' || segment === '..')) {
        throw new Error(`terminal agent icon variant source path is invalid: ${variant.sourcePath}`);
      }
      const bundledPath = path.join(terminalAgentIconRoot, variant.file);
      if (!fs.existsSync(bundledPath)) throw new Error(`terminal agent icon is missing: ${variant.file}`);
      verifyBundledIconIntegrity({
        filePath: bundledPath,
        bundledSha256: variant.sha256,
        upstreamSha256: variant.upstreamSha256,
        modified: variant.modified,
      });
      seenFiles.add(variant.file);
    }
    return {
      label: String(asset.label ?? ''),
      license: source.license,
      source: bundledFiles.map((variant) => {
        const variantName = path.basename(variant.sourcePath, '.svg');
        const url = `${source.repository}/blob/${source.revision}/${variant.sourcePath}`;
        return `[${variantName}](${url})`;
      }).join('<br>'),
      file: bundledFiles.map((variant) => `\`internal/envapp/ui_src/public/agent-cli-icons/${variant.file}\``).join('<br>'),
      modified: asset.modified === false ? 'No' : 'Trailing newline only',
    };
  });

  const bundledFiles = fs.readdirSync(terminalAgentIconRoot).filter((file) => file.endsWith('.svg')).sort();
  const declaredFiles = [...seenFiles].sort();
  if (JSON.stringify(bundledFiles) !== JSON.stringify(declaredFiles)) {
    throw new Error('bundled terminal agent SVG files must exactly match the audited manifest');
  }

  return {
    rows,
    licenseNotices: [...sources.values()].map(source => ({
      label: source.label,
      license: source.license,
      text: readRegularFile(source.licensePath, 'utf8').trim(),
    })),
  };
}

function renderTerminalShellIconNotices() {
  const upstream = 'https://github.com/GLINCKER/thesvg/blob/8731f4b62fea303b022e4aa0125783aeb42c3ea5';
  const root = 'internal/envapp/ui_src/src/ui/widgets/shell-icons';
  const assets = [
    ['Bash', 'bash.svg', 'gnu-bash/mono', 'MIT', 'edee96774ff71b672c429c28eb092ab13373677157c86abe7edb0dd699e07986'],
    ['Zsh', 'zsh.svg', 'zsh/mono', 'CC0-1.0', 'c0c836eafe90c77964d8db37297332ac2c38e54c85fa873169e5f3ddb1ff2241'],
    ['Nushell', 'nu.svg', 'nushell/mono', 'CC0-1.0', 'b5d43e8a91511ee735f753d3a3d217c3d4c59ec545259a9bf32cc38f231474b9'],
    ['PowerShell', 'pwsh.svg', 'powershell/default', 'MIT', 'f72bc9843ff04005045b659f1ce960d03ddf7707fe02cb5d3dee373914a6d750'],
  ];
  if (JSON.stringify(fs.readdirSync(path.join(repoRoot, root)).sort()) !== JSON.stringify(assets.map(asset => asset[1]).sort())) {
    throw new Error('Bundled shell icons must exactly match the reviewed assets');
  }
  const rows = assets.map(([label, file, slug, license, upstreamHash]) => {
    verifyBundledIconIntegrity({filePath: path.join(repoRoot, root, file), bundledSha256: upstreamHash, upstreamSha256: upstreamHash, modified: false});
    return {label, license, file: `\`${root}/${file}\``, source: `[${slug}](${upstream}/public/icons/${slug}.svg)`, modified: 'No'};
  });
  const bashLicense = readRegularFile(path.join(repoRoot, 'assets/licenses/official-bash-logo-MIT.txt'), 'utf8').trim();
  return `The program selector uses these unmodified theSVG marks under their [per-icon licenses](${upstream}/src/data/icons.json). The theSVG MIT and CC0 texts are reproduced in this notice.\n\n${renderTerminalAgentIconTable(rows)}\n\n${renderTerminalAgentIconLicenses([{label: 'Official Bash Logo', license: 'MIT', text: bashLicense}])}`;
}

function collectContainerServiceIconAssets() {
  const manifest = readJSON(containerServiceIconManifestPath);
  if (manifest.schema_version !== 1) throw new Error('container service icon manifest schema_version must be 1');
  const source = manifest.source ?? {};
  if (source.repository !== 'https://github.com/glincker/thesvg'
    || !/^[0-9a-f]{40}$/u.test(String(source.revision ?? ''))
    || source.license !== 'MIT'
    || source.license_file !== 'assets/licenses/thesvg-MIT.txt') {
    throw new Error('container service icons must use the approved pinned theSVG source');
  }
  const licensePath = path.resolve(repoRoot, source.license_file);
  if (!licensePath.startsWith(`${repoRoot}${path.sep}`) || !fs.statSync(licensePath).isFile()) {
    throw new Error('container service icon license file is missing or outside the repository');
  }

  const assets = Array.isArray(manifest.assets) ? manifest.assets : [];
  if (JSON.stringify(assets.map((asset) => asset?.identity)) !== JSON.stringify(['docker', 'podman'])) {
    throw new Error('container service icons must exactly declare Docker and Podman');
  }
  const seenFiles = new Set();
  const rows = assets.map((asset) => {
    const variants = ['default', 'mono'].map((variant) => ({
      name: variant,
      file: String(asset[`${variant}_file`] ?? ''),
      sourcePath: String(asset[`${variant}_source_path`] ?? ''),
      sha256: asset[`${variant}_sha256`],
      upstreamSha256: asset[`${variant}_upstream_sha256`],
      modified: asset[`${variant}_modified`],
    }));
    for (const variant of variants) {
      if (!/^[a-z]+-(?:default|mono)\.svg$/u.test(variant.file) || seenFiles.has(variant.file)) {
        throw new Error(`container service icon filename is invalid or duplicated: ${variant.file}`);
      }
      if (!/^[a-z0-9._-]+(?:\/[a-z0-9._-]+)*\.svg$/u.test(variant.sourcePath)
        || variant.sourcePath.split('/').some((segment) => segment === '.' || segment === '..')) {
        throw new Error(`container service icon source path is invalid: ${variant.sourcePath}`);
      }
      const bundledPath = path.join(containerServiceIconRoot, variant.file);
      if (!fs.existsSync(bundledPath)) throw new Error(`container service icon is missing: ${variant.file}`);
      verifyBundledIconIntegrity({
        filePath: bundledPath,
        bundledSha256: variant.sha256,
        upstreamSha256: variant.upstreamSha256,
        modified: variant.modified,
      });
      seenFiles.add(variant.file);
    }
    return {
      label: String(asset.label ?? ''),
      license: source.license,
      source: variants.map((variant) => `[${variant.name}](${source.repository}/blob/${source.revision}/${variant.sourcePath})`).join('<br>'),
      file: variants.map((variant) => `\`internal/envapp/ui_src/public/container-service-icons/${variant.file}\``).join('<br>'),
      modified: variants.every((variant) => variant.modified === false) ? 'No' : 'Trailing newline only',
    };
  });
  const bundledFiles = fs.readdirSync(containerServiceIconRoot).filter((file) => file.endsWith('.svg')).sort();
  if (JSON.stringify(bundledFiles) !== JSON.stringify([...seenFiles].sort())) {
    throw new Error('bundled container service SVG files must exactly match the audited manifest');
  }
  return { rows, revision: source.revision };
}

function normalizeLicense(value) {
  const text = String(value ?? '').trim();
  if (!text) return 'UNKNOWN';
  return text.replace(/\s+/g, ' ');
}

function mergeEntry(map, entry) {
  const existing = map.get(entry.key);
  if (!existing) {
    map.set(entry.key, entry);
    return;
  }
  existing.scopes = Array.from(new Set([...existing.scopes, ...entry.scopes])).sort();
  existing.notes = Array.from(new Set([...existing.notes, ...entry.notes].filter(Boolean))).sort();
  if (existing.license === 'UNKNOWN' && entry.license !== 'UNKNOWN') {
    existing.license = entry.license;
  }
}

function collectJavaScriptEntries() {
  const entries = new Map();

  const inventory = collectJavaScriptLockInventory(javascriptLockSources.map((source) => ({
    label: source.label,
    packageLock: source.packageLock ? readJSON(path.join(repoRoot, source.packageLock)) : undefined,
    pnpmLock: source.pnpmLock
      ? parseYAML(fs.readFileSync(path.join(repoRoot, source.pnpmLock), 'utf8'))
      : undefined,
  })));
  assertPlatformFilteredLicensesResolvable(inventory, {
    packageOverrides: npmLicenseOverrides,
    coordinateOverrides: npmCoordinateLicenseOverrides,
  });
  const installedLicenseEvidence = collectInstalledJavaScriptLicenseEvidence();

  for (const pkg of inventory) {
    const coordinate = packageCoordinate(pkg.name, pkg.version);
    const resolution = resolvePackageLicense(
      {
        ...pkg,
        licenses: [...pkg.licenses, ...(installedLicenseEvidence.get(coordinate) ?? [])],
      },
      {
        packageOverrides: npmLicenseOverrides,
        coordinateOverrides: npmCoordinateLicenseOverrides,
      },
    );
    const license = normalizeLicense(resolution.license);
    const notes = [...resolution.notes];
    if (license.includes('GPL') && /\bMIT\b/.test(license)) {
      notes.push('Redeven uses this dual-licensed package under the MIT option.');
    }

    mergeEntry(entries, {
      key: `npm:${coordinate}`,
      ecosystem: 'npm',
      name: pkg.name,
      version: pkg.version,
      license,
      source: `https://www.npmjs.com/package/${encodeURIComponent(pkg.name)}/v/${encodeURIComponent(pkg.version)}`,
      scopes: pkg.scopes,
      notes,
    });
  }

  return Array.from(entries.values()).sort(compareEntries);
}

function splitGoModuleJSON(output) {
  const chunks = output.trim().split(/\n(?=\{)/u).filter(Boolean);
  return chunks.map((chunk) => JSON.parse(chunk));
}

function goModRequirements() {
  const env = { ...process.env, GOFLAGS: appendGoFlag(process.env.GOFLAGS, '-mod=readonly') };
  const output = execFileSync('go', ['mod', 'edit', '-json'], {
    cwd: repoRoot,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const goMod = JSON.parse(output);
  return (goMod.Require ?? []).map(({ Path: modulePath, Version: version }) => ({
    Path: modulePath,
    Version: version,
  }));
}

function downloadGoModules(requirements) {
  const env = { ...process.env, GOFLAGS: appendGoFlag(process.env.GOFLAGS, '-mod=readonly') };
  const coordinates = requirements.map(({ Path: modulePath, Version: version }) => `${modulePath}@${version}`);
  const output = execFileSync('go', ['mod', 'download', '-json', ...coordinates], {
    cwd: repoRoot,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return splitGoModuleJSON(output);
}

function appendGoFlag(current, next) {
  const value = String(current ?? '').trim();
  if (!value) return next;
  if (value.split(/\s+/u).includes(next)) return value;
  return `${value} ${next}`;
}

function findLicenseFiles(moduleDir) {
  if (!moduleDir || !fs.existsSync(moduleDir)) return [];
  const names = fs.readdirSync(moduleDir);
  return names
    .filter((name) => /^(LICENSE|LICENCE|COPYING)([.-].*)?$/iu.test(name))
    .map((name) => path.join(moduleDir, name))
    .filter((filePath) => fs.statSync(filePath).isFile())
    .sort();
}

function detectLicenseFromText(text) {
  const sample = text.slice(0, 20000);
  if (/Mozilla Public License,?\s*(?:version|Version)\s*2\.0|Mozilla Public License Version 2\.0/u.test(sample)) return 'MPL-2.0';
  if (/Apache License,?\s+Version 2\.0/u.test(sample)) return 'Apache-2.0';
  if (/MIT License/u.test(sample) || /Permission is hereby granted, free of charge/u.test(sample)) return 'MIT';
  if (/ISC License/u.test(sample) || /Permission to use, copy, modify, and\/or distribute this software/u.test(sample)) return 'ISC';
  if (/The Unlicense/u.test(sample)) return 'Unlicense';
  if (/Redistribution and use in source and binary forms/u.test(sample)) return 'BSD-style';
  if (/GNU AFFERO GENERAL PUBLIC LICENSE/u.test(sample)) return 'AGPL';
  if (/GNU LESSER GENERAL PUBLIC LICENSE/u.test(sample)) return 'LGPL';
  if (/GNU GENERAL PUBLIC LICENSE/u.test(sample)) return 'GPL';
  return 'UNKNOWN';
}

function detectGoLicense(moduleInfo) {
  const override = goLicenseOverrides.get(moduleInfo.Path);
  if (override) return override;

  const licenseFiles = findLicenseFiles(moduleInfo.Dir);
  if (licenseFiles.length === 0) {
    const fallback = goLicensePrefixFallbacks.find((entry) => moduleInfo.Path === entry.prefix || moduleInfo.Path.startsWith(entry.prefix));
    if (fallback) return { license: fallback.license, note: fallback.note };
    return { license: 'UNKNOWN', note: moduleInfo.Dir ? 'No top-level license file was found in the downloaded module.' : 'Module source was not downloaded before notice generation.' };
  }

  const detected = [];
  for (const filePath of licenseFiles) {
    detected.push(detectLicenseFromText(fs.readFileSync(filePath, 'utf8')));
  }
  const known = detected.find((license) => license !== 'UNKNOWN');
  return {
    license: known ?? 'UNKNOWN',
    note: licenseFiles.length > 1 ? `Detected from ${licenseFiles.map((filePath) => path.basename(filePath)).join(', ')}.` : `Detected from ${path.basename(licenseFiles[0])}.`,
  };
}

function collectGoEntries() {
  const entries = [];
  const requirements = goModRequirements();
  for (const moduleInfo of downloadGoModules(requirements)) {
    const version = String(moduleInfo.Version ?? '').trim();
    if (!moduleInfo.Path || !version) continue;

    const detected = detectGoLicense(moduleInfo);
    entries.push({
      key: `go:${moduleInfo.Path}@${version}`,
      ecosystem: 'go',
      name: moduleInfo.Path,
      version,
      license: normalizeLicense(detected.license),
      source: `https://pkg.go.dev/${moduleInfo.Path}@${version}`,
      scopes: ['Runtime'],
      notes: [detected.note].filter(Boolean),
    });
  }
  return entries.sort(compareEntries);
}

function compareEntries(a, b) {
  return `${a.ecosystem}:${a.name}@${a.version}`.localeCompare(`${b.ecosystem}:${b.name}@${b.version}`);
}

function escapeCell(value) {
  return String(value ?? '').replace(/\\/gu, '\\\\').replace(/\|/gu, '\\|').replace(/\n/gu, ' ');
}

function renderTable(entries) {
  const lines = [
    '| Component | Version | License | Used by | Source | Notes |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const entry of entries) {
    lines.push(`| ${escapeCell(entry.name)} | ${escapeCell(entry.version)} | ${escapeCell(entry.license)} | ${escapeCell(entry.scopes.join(', '))} | ${escapeCell(entry.source)} | ${escapeCell(entry.notes.join(' '))} |`);
  }
  return lines.join('\n');
}

function policyViolations(entries) {
  const violations = [];
  for (const entry of entries) {
    const license = entry.license;
    if (license === 'UNKNOWN' || license === 'MISSING') {
      violations.push(`${entry.name}@${entry.version}: missing or unknown license`);
      continue;
    }
    if (/(AGPL|SSPL|BUSL|Commons Clause|Elastic License|PolyForm)/iu.test(license)) {
      violations.push(`${entry.name}@${entry.version}: disallowed license ${license}`);
      continue;
    }
    const reviewedELKChoice = entry.name === 'elkjs' && entry.version === '0.12.0'
      && license === 'EPL-2.0 OR GPL-3.0-or-later';
    const reviewedLibavoid = entry.name === 'libavoid-js' && entry.version === '0.5.0-beta.5'
      && license === 'LGPL-2.1-or-later';
    if (/\bGPL\b|GPL-\d/iu.test(license) && !/\b(MIT|Apache-2\.0|MPL-2\.0|BSD|ISC)\b/iu.test(license) && !reviewedELKChoice && !reviewedLibavoid) {
      violations.push(`${entry.name}@${entry.version}: GPL-only style license ${license}`);
    }
    if (/\bLGPL\b|LGPL-\d/iu.test(license) && !reviewedLibavoid) {
      violations.push(`${entry.name}@${entry.version}: LGPL license requires explicit review (${license})`);
    }
  }
  return violations;
}

function renderTerminalAgentIconTable(rows) {
  const lines = [
    '| Brand asset | License | Pinned source | Bundled file | Modification |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    lines.push(`| ${row.label} | ${row.license} | ${row.source} | ${row.file} | ${row.modified} |`);
  }
  return lines.join('\n');
}

function renderTerminalAgentIconLicenses(notices) {
  return notices.map(notice => `### ${notice.label} ${notice.license} License

\`\`\`text
${notice.text}
\`\`\``).join('\n\n');
}

function renderSparkleNotices() {
  const updater = path.join(repoRoot, 'desktop/native/macos-updater');
  const manifest = fs.readFileSync(path.join(updater, 'Package.swift'), 'utf8');
  const lock = JSON.parse(fs.readFileSync(path.join(updater, 'Package.resolved'), 'utf8'));
  const sparkle = lock.pins.find(pin => pin.identity === 'sparkle');
  const version = sparkle?.state?.version;
  if (!version || sparkle.location !== 'https://github.com/sparkle-project/Sparkle'
    || !manifest.includes(`.package(url: "${sparkle.location}", exact: "${version}")`)) {
    throw new Error('Sparkle notices require matching manifest and lock versions.');
  }
  return `## Sparkle ${version}

Redeven Desktop includes Sparkle ${version} for signed macOS in-app updates. Sparkle
is distributed under the MIT License. The release package also retains the
upstream Sparkle third-party notices for its bundled bsdiff, sais-lite, and
Ed25519 components. Source: ${sparkle.location}/tree/${version}

Copyright (c) 2006-2013 Andy Matuschak.
Copyright (c) 2009-2013 Elgato Systems GmbH.
Copyright (c) 2011-2014 Kornel Lesinski.
Copyright (c) 2015-2017 Mayur Pawashe.
Copyright (c) 2014 C.W. Betts.
Copyright (c) 2014 Petroules Corporation.
Copyright (c) 2014 Big Nerd Ranch.

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
}

function renderTerminalFontLicenses() {
  return ['iosevka', 'jetbrains-mono', 'source-code-pro', 'ibm-plex-mono'].map((name) => {
    const root = path.join(repoRoot, 'internal/envapp/ui_src/node_modules/@fontsource', name);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const license = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').replace(/[ \t]+$/gm, '').trim();
    if (manifest.license !== 'OFL-1.1' || !/SIL OPEN FONT LICENSE/i.test(license)) {
      throw new Error(`Unexpected bundled terminal font license: ${name}`);
    }
    return `### @fontsource/${name}@${manifest.version}\n\n\`\`\`text\n${license}\n\`\`\``;
  }).join('\n\n');
}

function renderTokenizerNotice(relativePath, expectedDigest) {
  const requirement = goModRequirements().filter((item) => item.Path === 'github.com/floegence/floret/v7');
  const [moduleInfo] = downloadGoModules(requirement);
  const license = fs.readFileSync(path.join(moduleInfo.Dir, relativePath), 'utf8');
  const digest = crypto.createHash('sha256').update(license).digest('hex');
  if (digest !== expectedDigest) {
    throw new Error('Bundled tokenizer license changed; review the published source notice.');
  }
  return license.replace(/\r\n/gu, '\n').trim();
}

function renderLinuxRuntimeLicenses() {
  const files = [
    ['glibc-LGPL-2.1.txt', 'dc626520dcd53a22f727af3ee42c770e56c97a64fe3adb063799d8ab032fe551'],
    ['gcc-GPL-3.0.txt', '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903'],
    ['gcc-runtime-exception-3.1.txt', '28e85c5aa4af9b4f1dfe6b4817aa3eefb3eaaee7fd735045016f29ccf50276a1'],
  ];
  return files.map(([name, expected]) => {
    const bytes = fs.readFileSync(path.join(repoRoot, 'assets/licenses', name));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== expected) {
      throw new Error(`Linux runtime license changed: ${name}`);
    }
    return `### ${name}\n\n\`\`\`text\n${bytes.toString('utf8').trim()}\n\`\`\``;
  }).join('\n\n');
}

// Verify the exact engine-owned resource notices rather than treating the full
// PDF asset bundle as the engine's Apache license. The font exception is explicit.
function renderPdfResourceLicenses() {
  const coreManifest = fs.realpathSync(path.join(repoRoot, 'internal/envapp/ui_src/node_modules/@floegence/floe-webapp-core/package.json'));
  const pdfRequire = createRequire(coreManifest);
  const root = path.dirname(pdfRequire.resolve('pdfjs-dist/package.json'));
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  if (version !== '6.3.289') throw new Error('Review PDF resource licenses for the new engine version.');
  const files = [
    ['LICENSE', 'Apache-2.0', '0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594'],
    ['cmaps/LICENSE', 'Adobe CMap redistribution terms', 'aa92ab5a472974865a96fd4a4e9c13bb41bf6fe1b309cb6b8da48bc9e19839a2'],
    ['standard_fonts/LICENSE_FOXIT', 'BSD-style Foxit font terms', 'b578cdd2345840ada550bd12519533812320d5f1d21cf4c1c7e1b1b0a31c98b7'],
    ['standard_fonts/LICENSE_LIBERATION', 'GPL-2.0 with font exception', 'd2c4d5b3e115a519cb58eb691aa64538397e2611f9ebe801392cf9667997e7dc'],
    ['wasm/LICENSE_JBIG2', 'BSD-style PDFium terms', '9e66b7f1b934a28b37f3bc4dac97915de1674271e79a0a88182a18ed9731b4d1'],
    ['wasm/LICENSE_OPENJPEG', 'BSD-2-Clause', 'a6af136f3e15038a666b61f376612a07d9a4e48cb7c01adbf3e33b3f14ab49b6'],
    ['wasm/LICENSE_PDFJS_JBIG2', 'Apache-2.0', 'aad3cce09842e00e9e11ad5e8fef8cc02fbc3a3768fe2f007443b9cee37aaee5'],
    ['wasm/LICENSE_PDFJS_OPENJPEG', 'BSD-style terms', '717fc62da03292dbb4dd0c8280bd4ce7bb8550dcf31d772bc93455fb50313425'],
    ['wasm/LICENSE_PDFJS_QCMS', 'MIT', '508a77d2e7b51d98adeed32648ad124b7b30241a8e70b2e72c99f92d8e5874d1'],
    ['wasm/LICENSE_QCMS', 'MIT', '36d847ae882f6574ebc72f56a4f354e4f104fde4a584373496482e97d52d31bc'],
    ['iccs/LICENSE', 'CC0-1.0', '286e4fd7b447330b2c88e23890e3cd0a9d38cb398d4a59cb247f578ccbda3213'],
  ];
  return files.map(([name, license, digest]) => {
    const bytes = fs.readFileSync(path.join(root, name));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error(`PDF resource notice changed: ${name}`);
    return `### pdfjs-dist@${version}: ${name} (${license})\n\n\`\`\`text\n${bytes.toString('utf8').replace(/[ \t]+$/gm, '').trim()}\n\`\`\``;
  }).join('\n\n');
}

function renderELKNotices() {
  const coreManifest = fs.realpathSync(path.join(repoRoot, 'internal/envapp/ui_src/node_modules/@floegence/floe-webapp-core/package.json'));
  const root = path.dirname(createRequire(coreManifest).resolve('elkjs/package.json'));
  const metadata = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const license = fs.readFileSync(path.join(root, 'LICENSE.md'));
  if (metadata.name !== 'elkjs' || metadata.version !== '0.12.0'
    || metadata.license !== 'EPL-2.0 OR GPL-3.0-or-later'
    || crypto.createHash('sha256').update(license).digest('hex') !== '637e81f4a1b6b4079535c499fca05e238cf7605c1ff5b76d60d7da7ce96700c9') {
    throw new Error('Review the ELK source and EPL license selection for the new layout engine version.');
  }
  return `## ELK Graph Layout Engine

Tessiven consumes the unmodified \`elkjs@0.12.0\` layout engine through Floe.
Redeven selects the Eclipse Public License 2.0 (EPL-2.0) option from the package's
\`EPL-2.0 OR GPL-3.0-or-later\` license expression. This selection covers ELK,
not the separately maintained Redeven code. Copyright belongs to the ELK
contributors; the package author is Ulf Rüegg.

The corresponding source, build files, and upstream dependency declarations are
available at https://github.com/kieler/elkjs/tree/ff5771d7165445c42c408bb8a090c8035272218c
(release 0.12.0). The Java layout algorithms are maintained at
https://github.com/eclipse/elk. Redistributors must preserve this notice, the
EPL license, and access to the corresponding source, and make any modifications
to the covered ELK program available under its license. Redeven makes no changes
to the covered source.

\`\`\`text
${license.toString('utf8').trim()}
\`\`\``;
}

function renderSheetNotices() {
  const root = path.join(repoRoot, 'internal/envapp/ui_src/node_modules/@ironcalc/wasm');
  const files = {
    'LICENSE-MIT': '92d835ee649fdfc82e3a34f66e520e4e526a2a38dfcb14c7c8fbd520506e78df',
    'THIRD-PARTY-NOTICES.md': 'fd377cacea825c5db396da8af9494323e796408deca3c7d93e06b25445eb59e4',
    'wasm_bg.wasm': '04fa0f077d11782a30f5b6a47be91fb0e26a19f7efc403cbbc175a5cb85e9569',
  };
  for (const [file, expected] of Object.entries(files)) {
    if (crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') !== expected) throw new Error('Review the published IronCalc release and notices.');
  }
  return ['## Sheets calculation engine', '', 'Redeven Sheets uses @ironcalc/wasm 0.9.1 under MIT.', '',
    ...['LICENSE-MIT', 'THIRD-PARTY-NOTICES.md'].flatMap(file => ['### ' + file, '', '~~~~text', fs.readFileSync(path.join(root, file), 'utf8').trimEnd().replace(/[ \t]+$/gm, ''), '~~~~', ''])].join('\n');
}

function renderDelimitedPreviewNotices() {
  const roots = ['internal/envapp/ui_src', 'desktop'].map(directory => path.join(repoRoot, directory, 'node_modules/@silurus/ooxml'));
  const hashes = {
    LICENSE: 'c5ef721b35150df22732e27fd72224e61a87e0887fcd2505abe90c056ae053bb',
    'THIRD_PARTY_NOTICES.md': '6249ce711bb035df5a0c18eaffa4cb01e939c3c886a3397922f410172ce2ae52',
  };
  for (const root of roots) {
    if (JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version !== '0.89.7') throw new Error('Review the new delimited preview renderer release.');
    for (const [file, expected] of Object.entries(hashes)) {
      if (crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') !== expected) throw new Error('Delimited preview notice changed: ' + file);
    }
  }
  return ['## Delimited Text Preview Licenses', '',
    'CSV/TSV previews use the unmodified official @silurus/ooxml 0.89.7 XLSX entry. Redeven does not ship its optional math, map or legacy entries. The complete upstream notice is retained for provenance; it also describes optional components outside this build.', '',
    ...Object.keys(hashes).flatMap(file => ['### ' + file, '', '~~~~text', fs.readFileSync(path.join(roots[0], file), 'utf8').trim(), '~~~~', ''])].join('\n');
}

function renderPptxNotices() {
  const coreRoot = path.join(repoRoot, 'internal/envapp/ui_src/node_modules/@floegence/floe-webapp-core');
  const core = JSON.parse(fs.readFileSync(path.join(coreRoot, 'package.json'), 'utf8'));
  if (core.devDependencies?.['@aiden0z/pptx-renderer'] !== '1.3.0'
      || core.dependencies?.['@aiden0z/pptx-renderer'] !== undefined) throw new Error('Review the new presentation renderer distribution contract.');
  const hashes = {
    'LICENSE': 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
    'THIRD_PARTY_NOTICES.md': '4e49f2e111bff02e594594abbca7924076649d9cc8826d80e42fd7ed2f4fa11c',
    'bundled-dependencies.txt': 'f789852deea84eb1d80e7ed09d5ce1816aa84e57fb89e56f4ba4dbd29f5bb3a7',
    'ECMA-text-copyright-notice.txt': '9a08c202df693f91f1f3b1674a64f5989d6269d5d89f710bc65e0fb2757d8f1f',
    'mtx-decompressor-MPL-2.0.txt': '1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5',
    'mtx-decompressor-v1.4.2.tar.gz': 'e4edf429b1614a8f7366a55cffe58b35c58e784f0d4719d209cc3aa28ef3d970',
    'source-manifest.json': 'ab675181c17d4e09acdbcfb1eb2f1f9c3d3306751d43fae197e1456e82fe3524',
  };
  const root = path.join(coreRoot, 'dist/licenses/pptx');
  for (const [file, expected] of Object.entries(hashes)) {
    const bytes = fs.readFileSync(path.join(root, file));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('Presentation distribution artifact changed: ' + file);
  }
  return [
    '## Static PPTX Preview Licenses',
    '',
    'Floe supplies the standalone browser artifact of @aiden0z/pptx-renderer 1.3.0 under Apache-2.0. Its embedded mtx-decompressor 1.4.2 remains MPL-2.0; that license applies to the covered files and does not replace Redeven\'s license. The renderer is used without source changes. System fonts are not redistributed.',
    '',
    'The exact unmodified MPL source and original notices are included under dist/licenses/pptx/ in the published Floe package:',
    'https://registry.npmjs.org/@floegence/floe-webapp-core/-/floe-webapp-core-' + core.version + '.tgz',
    'Corresponding source: https://github.com/ChristopherVR/mtx-decompressor/archive/refs/tags/v1.4.2.tar.gz',
    'Source archive SHA-256: ' + hashes['mtx-decompressor-v1.4.2.tar.gz'],
    '',
    'ECMA-derived preset geometry retains its original notice and provenance. JSZip is used under its MIT option. All notices below describe the embedded browser versions, which can differ from separately resolved npm dependencies. Preserve these notices and source access when redistributing.',
    '',
    ...['LICENSE', 'THIRD_PARTY_NOTICES.md', 'mtx-decompressor-MPL-2.0.txt', 'ECMA-text-copyright-notice.txt', 'source-manifest.json', 'bundled-dependencies.txt'].flatMap(file => [
      '### ' + file, '', '~~~~text', fs.readFileSync(path.join(root, file), 'utf8').trim(), '~~~~', '',
    ]),
  ].join('\n');
}

function renderLibavoidNotices() {
  const coreRoot = fs.realpathSync(path.join(repoRoot, 'internal/envapp/ui_src/node_modules/@floegence/floe-webapp-core'));
  const core = JSON.parse(fs.readFileSync(path.join(coreRoot, 'package.json'), 'utf8'));
  if (core.dependencies?.['libavoid-js'] !== '0.5.0-beta.5') throw new Error('Review the new graph routing library version and distribution contract.');
  const files = {
    'dist/libavoid.wasm': '65deb7172894049eb554cf6e02c520274ac117a1992d3d16a3f346c09ceb41e5',
    'dist/licenses/libavoid.txt': '6da7ddf40cfea6f568961825b14478e879875f6ad033fad57889ae5bd52103f4',
    'dist/licenses/libavoid-sources.tar.gz': 'ddf37dd4dad24cb8e7899537ec3ec048b72bcc909bf89efef4e38e6df14b4bf8',
  };
  for (const [file, expected] of Object.entries(files)) {
    const bytes = fs.readFileSync(path.join(coreRoot, file));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error(`Graph routing distribution artifact changed: ${file}`);
  }
  const license = fs.readFileSync(path.join(coreRoot, 'dist/licenses/libavoid.txt'), 'utf8');
  return `## libavoid Orthogonal Router

Floe supplies \`libavoid-js@0.5.0-beta.5\` under LGPL-2.1-or-later. The unmodified
libavoid WASM is loaded as a separate asset and may be replaced with an
API-compatible build. Redeven permits modification and reverse engineering
for debugging modifications to this covered library. This license covers
libavoid and its JavaScript bindings; Redeven remains separately licensed.
Copyright belongs to Monash University and the other libavoid contributors;
libavoid-js is maintained by Vladyslav Hnatiuk.

Corresponding source, build scripts, and license are included at
\`dist/licenses/libavoid-sources.tar.gz\` in the exact published Floe package:
https://registry.npmjs.org/@floegence/floe-webapp-core/-/floe-webapp-core-${core.version}.tgz
The source revisions are
https://github.com/Aksem/libavoid-js/tree/5062a42fbd82fff562afeebcbb7b1ed45eed8e75
and https://github.com/Aksem/adaptagrams/tree/0ab3467b4ed3523bb3e404a0dd7da7647d9eb13d.
Extract the source archive, enter \`libavoid-js\`, run
\`python3 tools/generate.py\` with Docker available, then \`npm install\` and
\`npm run build\`. Preserve this notice, the license, independent replacement,
and access to the corresponding source when redistributing the library.

\`\`\`text
${license.trim()}
\`\`\``;
}

function renderBrowserMediaNotices() {
  const root = path.join(repoRoot, 'internal/envapp/ui_src/node_modules/@floegence/floebrowser');
  const metadata = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const licenses = fs.readFileSync(path.join(root, 'dist/THIRD_PARTY_LICENSES.txt'));
  if (metadata.name !== '@floegence/floebrowser' || metadata.version !== '0.1.28'
    || crypto.createHash('sha256').update(licenses).digest('hex') !== 'b793fb71136d2505c518d3dcfb9b0cafb613698516b0c53e3ba312bba706f08b') {
    throw new Error('FloeBrowser bundled license contract changed; review the published SDK and native collector notices.');
  }
  const distributedNotices = licenses.toString('utf8').replace(/\r\n/gu, '\n')
    .split('\n\n').filter(paragraph => !paragraph.startsWith('The development-only Flowersec transport qualification ')).join('\n\n');
  return `## FloeBrowser Projection and Media Collector

Redeven bundles the published \`@floegence/floebrowser@0.1.28\` SDK and its native element-media collector. The following notices and license texts cover its distributed components. The complete verified \`dist/THIRD_PARTY_LICENSES.txt\`, including the upstream development-tool inventory, is retained in the computer-helper resource bundle.

\`\`\`\`text
${distributedNotices.split('\n').map(line => line.trimEnd()).join('\n').trim()}
\`\`\`\``;
}

function renderNotices(goEntries, npmEntries, terminalAgentIcons, containerServiceIcons, environmentPlatformIcons, floetermThemeNotices, flowerSourceIcons, flowerProviderIcons, flowerComputerIcons) {
  return `# Third-Party Notices

Generated by \`scripts/generate_third_party_notices.mjs\`.

Redeven itself is licensed under the MIT License; see \`LICENSE\`.

This inventory is intentionally broad: it includes Go modules used by the runtime and JavaScript packages used to build the embedded Env App, Code App, and Desktop shell. Some JavaScript packages are build-time only, but keeping them in one auditable notice file avoids accidental omission when build output changes.

## Prepared Linux Application Components

Host application preparation downloads the component catalog published by
\`github.com/floegence/floe-native-apps\`; these support tools are not copied into
Redeven source. The selected package retains its own original archives, pinned
hashes, source manifests and licenses, including libweston, Xwayland, portal
services and native input adapters. Redeven consumes its published cursor client
source and shared input/pointer assets through their released APIs. Original
component identities and attribution remain upstream-owned.

## Xpra HTML5 Test Fixtures

The compressed original HTML5 v21 files in \`internal/hostapps/testdata/original-client\` come from https://github.com/Xpra-org/xpra-html5/tree/v21/html5. They retain their original copyright notices and are licensed under MPL-2.0; the complete license is retained alongside the fixtures. These original files validate the released SDK preparation contract in tests and are not bundled into the production viewer. Synthetic ancillary fixture resources contain no third-party implementation.

## Linux C Runtime Libraries

Linux Runtime and Gateway binaries statically link GNU libc (LGPL-2.1-or-later)
and GCC runtime libraries, including libgcc and libstdc++ (GPL-3.0-or-later WITH
GCC-exception-3.1). These specific system libraries are reviewed separately from
the package license guard. Their licenses do not change Redeven's MIT license.
Modification and reverse engineering for debugging modifications to the LGPL
library are permitted. The same GitHub release supplies
\`redeven_relink_linux_<arch>.tar.gz\` with the exact GNU libc source package,
downstream patches, component copyright notices, all linked-work objects and
native archives, build identity, and instructions to relink with a modified
library. Redistributors must preserve this equivalent source/relink access with
the binary. Source: https://sourceware.org/glibc/ and https://gcc.gnu.org/.

${renderLinuxRuntimeLicenses()}

## Bundled Container Service Brand Assets

The Docker and Podman marks identify the corresponding local container service. They are redistributed from pinned theSVG revision \`${containerServiceIcons.revision}\` under MIT. Product names and marks remain the property of their respective owners. The full theSVG MIT license is reproduced in the bundled Agent CLI brand asset section below.

${renderTerminalAgentIconTable(containerServiceIcons.rows)}

## Bundled Redi Computer Icons

Redi bundles five unchanged theSVG marks for browser and platform identities in Browser and desktop settings. The assets are pinned to revision ${flowerComputerIcons.revision}; [upstream metadata](${flowerComputerIcons.metadataURL}) declares their MIT or CC0-1.0 licenses. The Apple mark uses a theme-aware alpha mask; other marks retain their upstream colors. Brand marks identify their respective products and imply no endorsement. License texts appear in the Redi Source Icons section below.

${renderTerminalAgentIconTable(flowerComputerIcons.rows)}

## Bundled Redi Provider Icons

Redi uses 11 unchanged theSVG assets from revision ${flowerProviderIcons.revision} for its provider settings and model selectors in both Desktop and Env App. The pinned [icon metadata](${flowerProviderIcons.metadataURL}) declares MIT or CC0-1.0 per asset. Monochrome marks use a theme-aware alpha mask; color marks retain the upstream colors. Both Kimi connection types share the Kimi mark. OpenAI-compatible connections use the OpenAI mark to identify the API protocol, not to claim that the endpoint is operated by OpenAI. Brand names and marks remain the property of their respective owners and imply no endorsement. The MIT and CC0-1.0 license texts are reproduced in the Redi Source Icons section below.

${renderTerminalAgentIconTable(flowerProviderIcons.rows)}

## Bundled Redi Source Icons

Redi identifies common source websites with ${flowerSourceIcons.rows.length} marks bundled unchanged from theSVG revision ${flowerSourceIcons.revision}. The pinned [icon metadata](${flowerSourceIcons.metadataURL}) declares each asset's MIT or CC0-1.0 license. Monochrome assets use a theme-aware alpha mask; color assets retain their original colors. Website names and marks remain the property of their respective owners and imply no endorsement. Fetched favicons are disposable Runtime presentation resources and are not redistributed in this bundle.

${renderTerminalAgentIconTable(flowerSourceIcons.rows)}

${renderTerminalAgentIconLicenses(flowerSourceIcons.licenseNotices)}

## Bundled Environment platform icons

The Apple, Linux, Linux distribution and Windows marks identify the operating system of the Runtime shown in a Desktop Environment card. When the system is unknown, the Virtual Machine asset from the Azure collection supplies a default device illustration; it does not identify an OS, virtualization technology or cloud provider. Assets are bundled unchanged from theSVG revision \`${environmentPlatformIcons.revision}\` and display their original colors. Apple uses the upstream black and white variants for light and dark themes respectively. The pinned [upstream icon metadata](${environmentPlatformIcons.metadataURL}) declares CC0-1.0 for Apple, Linux and most distribution marks and MIT for Windows and Virtual Machine. Debian, Gentoo and Rocky Linux retain their respective CC-BY-SA-3.0, CC-BY-SA-2.5 and CC-BY-SA-4.0 terms. Their original brand sources are linked per asset, and the unmodified SVGs remain available at the pinned source paths. Debian artwork belongs to Software in the Public Interest; Gentoo artwork belongs to its respective creators and the Gentoo Foundation; Rocky Linux artwork belongs to the Rocky Enterprise Software Foundation. Fedora is declared Custom and retains the official Fedora Trademark Guidelines below. Fedora and the Fedora logo are trademarks of Red Hat, Inc. The marks identify actual Runtime systems and imply no endorsement. Product names and trademarks remain the property of their respective owners; copyright licenses do not grant trademark rights or imply endorsement.

${renderTerminalAgentIconTable(environmentPlatformIcons.rows)}

${renderTerminalAgentIconLicenses(environmentPlatformIcons.licenseNotices)}

## Managed Host Runtime

Redeven downloads the following generic Host runtime only after an authorized user deploys an npm-based managed service. Service-template packages, images, brand assets, and their notices are owned by the versioned \`github.com/floegence/redeven-service-templates\` dependency.

| Component | Default reviewed release | License | Source | Distribution note |
| --- | --- | --- | --- | --- |
| Node.js | 24.22.3 | MIT | https://github.com/nodejs/node | Official platform runtime downloaded on demand by host deployment using the URL, byte size, and SHA-256 pinned in the Redeven release. The distribution retains its bundled license and dependency notices. |

## Bundled Model Catalog

Redeven derives its offline Agent model metadata from [models.dev](https://github.com/anomalyco/models.dev), under MIT. The compact source snapshot and reviewed provider corrections live in \`scripts/model-catalog/\`; the generated catalog is bundled in the Runtime and Redi UI. The snapshot records the SHA-256 of the upstream API response used for the update.

${fs.readFileSync(path.join(repoRoot, 'scripts/model-catalog/models-dev.LICENSE'), 'utf8').trim()}

## Bundled DeepSeek V4 Tokenizer

Published Floret includes the offline DeepSeek V4 tokenizer vocabulary from the official API tokenizer archive, under MIT. Its source tokenizer.json SHA-256 is 89085f12ef79460ac5f66d1119325ddfc694b4ab209d80bbd81d35f081dc9614. Notice generation reads and verifies the license from the exact published Go module.

${renderTokenizerNotice('internal/deepseektokenizer/LICENSE', 'f2c6c602815669d292889e5be8c802f2ed950653b77999b1584e8e6aed25d040')}

## Bundled OpenAI Text Vocabularies

Published Floret includes the official cl100k_base and o200k_base vocabularies from OpenAI tiktoken, with pinned source SHA-256 checksums and offline reference fixtures. Notice generation verifies their license from the exact published module.

${renderTokenizerNotice('internal/openaitokenizer/LICENSE', '418cb499b436128d653d79941333a5437b7be2ea9213dcc2f04d15d5d2c51d86')}

## Go Modules

${renderTable(goEntries)}

## JavaScript Packages

${renderTable(npmEntries)}

## Bundled Agent CLI Brand Assets

The following icons are redistributed from pinned upstream revisions. Product names and marks remain the property of their respective owners. These assets are used only to identify the corresponding Agent CLI process in the terminal session list.

${renderTerminalAgentIconTable(terminalAgentIcons.rows)}

${renderTerminalAgentIconLicenses(terminalAgentIcons.licenseNotices)}

## Bundled Shell Marks

${renderTerminalShellIconNotices()}

${renderSparkleNotices()}

## Floeterm Built-in Theme Notices

Redeven embeds the built-in terminal theme catalog from \`@floegence/floeterm-terminal-web@${floetermThemeNotices.version}\`. The following attribution and license texts are reproduced in Redeven's distributed root notice from the installed registry package. Notice generation verifies the upstream provenance, quality evidence, notice, and license artifacts against these fixed SHA-256 values before emitting this section:

${floetermThemeNotices.artifactHashes.map((hash) => `- \`${hash}\``).join('\n')}

${floetermThemeNotices.noticeText}

### Solarized MIT License

\`\`\`text
${floetermThemeNotices.solarizedLicenseText}
\`\`\`

### Tokyo Night Apache-2.0 License

\`\`\`text
${floetermThemeNotices.tokyoNightLicenseText}
\`\`\`

## Bundled Terminal Font Licenses

The Env App bundles JetBrains Mono, Iosevka, Source Code Pro, and IBM Plex Mono font files. System font candidates are loaded from the client device and are not redistributed by Redeven.

${renderTerminalFontLicenses()}

## Bundled PDF Resource Licenses

The lazy PDF surface consumes PDF.js 6.3.289 from the published Floe Webapp dependency. Its worker, CMaps, unmodified standard fonts, WASM codecs, and ICC profiles are served locally. The original resource notices are retained next to the assets and reproduced below. Liberation font redistribution uses the explicit font exception in its notice; it is not a GPL-only application dependency. Synthetic CJK test PDFs contain a Noto Sans SC subset under the adjacent fixture OFL notice and are not included in the production UI.

${renderPdfResourceLicenses()}

## Desktop Runtime Notices

Redeven Desktop packages Electron and Chromium runtime components. Desktop release artifacts include Electron's \`LICENSE\` and \`LICENSES.chromium.html\` files under \`licenses/electron/\` in addition to this notice file.

## Optional Browser Distribution

Redi's headless Chromium browser is installed separately, only after user confirmation. It is not included in the standard Redeven Runtime or Desktop computer-helper bundle. Redeven downloads an official Playwright Chromium or Chrome for Testing archive (or accepts the identical local archive) at the platform-specific version, URL, size and SHA-256 in \`internal/browserinstall/catalog.json\`. The original distribution and its license resources remain intact in the user's Runtime state directory. Chromium is available under the BSD-style license and the licenses of its included third-party components; see https://chromium.googlesource.com/chromium/src/+/main/LICENSE and the distribution's own notices.

${renderBrowserMediaNotices()}

${renderELKNotices()}

${renderLibavoidNotices()}

${renderPptxNotices()}

${renderSheetNotices()}

${renderDelimitedPreviewNotices()}

## License Policy Guard

The generator fails on missing licenses and on licenses that are not acceptable for Redeven's public binary and desktop distribution without explicit review, including AGPL, GPL-only, LGPL, SSPL, BUSL, Commons Clause, Elastic License, and PolyForm-style licenses.
`;
}

assertFloeNoticeDependency();
const goEntries = collectGoEntries();
const npmEntries = collectJavaScriptEntries();
const terminalAgentIcons = collectTerminalAgentIconAssets();
const containerServiceIcons = collectContainerServiceIconAssets();
const environmentPlatformIcons = collectEnvironmentPlatformIconAssets(repoRoot);
const flowerSourceIcons = collectFlowerSourceIconAssets(repoRoot);
const flowerProviderIcons = collectFlowerProviderIconAssets(repoRoot);
const flowerComputerIcons = collectFlowerComputerIconAssets(repoRoot);
const floetermThemeNotices = collectFloetermThemeNotices();
const allEntries = [...goEntries, ...npmEntries];
const violations = policyViolations(allEntries);
if (violations.length > 0) {
  console.error('Third-party license policy violations:');
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

const nextContent = renderNotices(goEntries, npmEntries, terminalAgentIcons, containerServiceIcons, environmentPlatformIcons, floetermThemeNotices, flowerSourceIcons, flowerProviderIcons, flowerComputerIcons);
if (checkOnly) {
  const current = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : '';
  if (current !== nextContent) {
    console.error('THIRD_PARTY_NOTICES.md is stale. Run: node scripts/generate_third_party_notices.mjs');
    process.exit(1);
  }
  console.log('Third-party notices are up to date.');
} else {
  fs.writeFileSync(outputPath, nextContent);
  console.log(`Wrote ${path.relative(repoRoot, outputPath)}`);
}
