import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const FLOE_WEBAPP_DEPENDENCIES = [
  '@floegence/floe-webapp-boot',
  '@floegence/floe-webapp-core',
  '@floegence/floe-webapp-protocol',
] as const;

const FLOE_WEBAPP_RELEASE_SET = {
  '@floegence/floe-webapp-boot': '0.110.2',
  '@floegence/floe-webapp-core': '0.110.2',
  '@floegence/floe-webapp-protocol': '0.110.2',
} as const;

const PUBLISHED_NPM_DEPENDENCIES = [...FLOE_WEBAPP_DEPENDENCIES, '@floegence/floeterm-terminal-web'] as const;

const LOCAL_REFERENCE_PREFIXES = ['file:', 'link:', 'workspace:', 'portal:'] as const;

type PackageJson = {
  version?: string;
  dependencies?: Record<string, string>;
};

type PackageLockJson = {
  packages?: Record<string, { version?: string; resolved?: string }>;
};

function resolvePackageRoot(): string {
  const here = fileURLToPath(import.meta.url);
  return path.resolve(path.dirname(here), '..');
}

function readText(relPath: string): string {
  return fs.readFileSync(path.join(resolvePackageRoot(), relPath), 'utf8');
}

function readInstalledFloetermDeclaration(relPath: string): string {
  return fs.readFileSync(
    path.join(resolvePackageRoot(), 'node_modules/@floegence/floeterm-terminal-web', relPath),
    'utf8',
  );
}

function readInstalledFloeWebappCoreDeclaration(relPath: string): string {
  return fs.readFileSync(
    path.join(resolvePackageRoot(), 'node_modules/@floegence/floe-webapp-core', relPath),
    'utf8',
  );
}

function readJson<T>(relPath: string): T {
  return JSON.parse(readText(relPath)) as T;
}

function readDependencySpecifiers(): Record<string, string> {
  return readJson<PackageJson>('package.json').dependencies ?? {};
}

function getDependencySpecifier(
  dependencies: Record<string, string>,
  dependencyName: (typeof PUBLISHED_NPM_DEPENDENCIES)[number],
): string {
  const specifier = dependencies[dependencyName];
  if (!specifier) {
    throw new Error(`${dependencyName} must stay declared in package.json`);
  }
  return specifier;
}

function extractVersionSpecifier(specifier: string): string {
  const match = specifier.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
  if (!match) {
    throw new Error(`Cannot extract release version from specifier: ${specifier}`);
  }
  return match[0];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function expectedTarballUrl(packageName: string, version: string): string {
  const tarballName = packageName.split('/')[1];
  if (
    packageName === '@floegence/floeterm-terminal-web'
    && /^\d+\.\d+\.\d+-rc\.\d+$/.test(version)
  ) {
    return `http://127.0.0.1:4873/${packageName}/-/${tarballName}-${version}.tgz`;
  }
  return `https://registry.npmjs.org/${packageName}/-/${tarballName}-${version}.tgz`;
}

describe('published npm dependency policy', () => {
  it('consumes the original published Pele engine through the shared diagram API', () => {
    const dependencies = readDependencySpecifiers();
    expect(dependencies.pele).toBe('1.13.0');
    expect(dependencies.mermaid).toBeUndefined();
    expect(readInstalledFloeWebappCoreDeclaration('dist/diagrams.d.ts')).toContain('renderDiagram');
    expect(readText('src/ui/file-markdown/mermaidPlugin.tsx')).toContain("@floegence/floe-webapp-core/diagrams");
    for (const lock of ['package-lock.json', 'pnpm-lock.yaml']) {
      expect(readText(lock)).not.toMatch(/mermaid(?:@|":)/);
    }
  });

  it('keeps generic Chat UI upstream instead of restoring a local fork', () => {
    expect(fs.existsSync(path.join(resolvePackageRoot(), 'src/ui/chat'))).toBe(false);
    expect(readText('src/ui/flower-feature.css')).not.toContain("@import './chat/chat.css'");
  });

  it('keeps floe-webapp boot, core, and protocol on the released compatible package set', () => {
    const dependencies = readDependencySpecifiers();

    for (const dependencyName of FLOE_WEBAPP_DEPENDENCIES) {
      expect(
        extractVersionSpecifier(getDependencySpecifier(dependencies, dependencyName)),
        `${dependencyName} must use the released compatible package set`,
      ).toBe(FLOE_WEBAPP_RELEASE_SET[dependencyName]);
    }
  });

  it('keeps published UI dependencies on released semver ranges instead of local references', () => {
    const dependencies = readDependencySpecifiers();

    for (const dependencyName of PUBLISHED_NPM_DEPENDENCIES) {
      const specifier = getDependencySpecifier(dependencies, dependencyName);

      expect(
        LOCAL_REFERENCE_PREFIXES.some((prefix) => specifier.startsWith(prefix)),
        `${dependencyName} must not point to a local checkout`,
      ).toBe(false);
      expect(specifier, `${dependencyName} must stay on a released semver range`).toMatch(/^[~^]?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/);
    }
  });

  it('keeps package-lock pinned to npm tarballs, with loopback allowed only for exact Floeterm RCs', () => {
    const dependencies = readDependencySpecifiers();
    const packageLock = readJson<PackageLockJson>('package-lock.json');

    for (const dependencyName of PUBLISHED_NPM_DEPENDENCIES) {
      const specifier = getDependencySpecifier(dependencies, dependencyName);
      const expectedVersion = extractVersionSpecifier(specifier);
      const packageEntry = packageLock.packages?.[`node_modules/${dependencyName}`];

      expect(packageEntry?.version, `${dependencyName} package-lock version must match package.json`).toBe(expectedVersion);
      expect(packageEntry?.resolved, `${dependencyName} package-lock entry must resolve from its approved registry`).toBe(
        expectedTarballUrl(dependencyName, expectedVersion),
      );
    }
  });

  it('requires stable Floeterm releases to resolve from the public npm registry', () => {
    const version = extractVersionSpecifier(getDependencySpecifier(
      readDependencySpecifiers(),
      '@floegence/floeterm-terminal-web',
    ));

    expect(version).toBe('0.33.0');
    expect(expectedTarballUrl('@floegence/floeterm-terminal-web', version)).toBe(
      'https://registry.npmjs.org/@floegence/floeterm-terminal-web/-/floeterm-terminal-web-0.33.0.tgz',
    );

    const previousReleaseMarkers = new Map([
      ['package.json', '"@floegence/floeterm-terminal-web": "0.18.1"'],
      ['package-lock.json', 'floeterm-terminal-web-0.18.1.tgz'],
      ['pnpm-lock.yaml', "'@floegence/floeterm-terminal-web@0.18.1':"],
    ]);
    for (const [file, marker] of previousReleaseMarkers) {
      expect(readText(file), `${file} must not retain the previous Floeterm release`).not.toContain(marker);
    }
  });

  it('keeps the installed Floeterm release on the semantic runtime contract', () => {
    const packageManifest = readJson<PackageJson>(
      'node_modules/@floegence/floeterm-terminal-web/package.json',
    );

    expect(packageManifest.version).toBe('0.33.0');
    expect(readInstalledFloetermDeclaration('dist/semantic/presentation.d.ts'))
      .toMatch(/faint\?: boolean/);
    expect(readInstalledFloetermDeclaration('dist/semantic/presentation.d.ts'))
      .toMatch(/windowRows\?: number/);
    expect(readInstalledFloetermDeclaration('dist/semantic/presentation.d.ts'))
      .toMatch(/window\?: boolean/);
    expect(readInstalledFloetermDeclaration('dist/semantic/RendererSurface.d.ts'))
      .toMatch(/constructor\(canvas: HTMLCanvasElement, onError\?:[^\n]+onRender\?/);
  });

  it('consumes the published adaptive split arrangement contract', () => {
    const model = readInstalledFloeWebappCoreDeclaration('dist/components/layout/splitWorkspaceModel.d.ts');
    expect(model).toContain('export declare function createSplitWorkspaceArrangements');
    expect(model).toContain('export declare function constrainSplitWorkspace');
    expect(readInstalledFloetermDeclaration('dist/live/size.d.ts')).toContain('clampTerminalSize');
  });

  it('consumes retained document presentation from the published UI owner', () => {
    expect(readInstalledFloeWebappCoreDeclaration('dist/components/ui/RetainedPanel.d.ts'))
      .toContain('RetainedPanel');
    const frame = readInstalledFloeWebappCoreDeclaration('dist/components/html-preview/SandboxedHtmlFrame.d.ts');
    expect(frame).toContain('renderPending?');
    expect(frame).toContain('active?');
    expect(frame).toContain('onPresentationStateChange?');
  });

  it('consumes logical edge alignment from the published anchored layer owner', () => {
    expect(readInstalledFloeWebappCoreDeclaration('dist/components/ui/SurfaceAnchoredLayer.d.ts'))
      .toContain("align?: 'start' | 'center' | 'end'");
  });

  it('consumes header accessories and top-anchored geometry from the published shell', () => {
    for (const owner of ['Shell', 'DisplayModePageShell']) {
      expect(readInstalledFloeWebappCoreDeclaration(`dist/components/layout/${owner}.d.ts`)).toContain('topBarAccessory?');
    }
    expect(readInstalledFloeWebappCoreDeclaration('dist/components/layout/BottomBarCompanion.d.ts'))
      .toContain("anchorEdge?: 'top' | 'bottom'");
  });

  it('consumes viewport menu placement from the published interaction owner', () => {
    expect(readInstalledFloeWebappCoreDeclaration('dist/components/ui/ContextMenuActions.d.ts'))
      .toContain("portalScope?: 'surface' | 'viewport'");
  });

  it('consumes the published shared file-browser status bar contract', () => {
    const packageManifest = readJson<PackageJson>(
      'node_modules/@floegence/floe-webapp-core/package.json',
    );

    expect(packageManifest.version).toBe(FLOE_WEBAPP_RELEASE_SET['@floegence/floe-webapp-core']);
    expect(readInstalledFloeWebappCoreDeclaration('dist/components/file-browser/index.d.ts'))
      .toMatch(/export \{ FileBrowserStatusBar, type FileBrowserStatusBarProps \}/);
    expect(readInstalledFloeWebappCoreDeclaration('dist/components/file-browser/FileBrowserStatusBar.d.ts'))
      .toMatch(/export declare function FileBrowserStatusBar/);
  });

  it('keeps pnpm-lock aligned to declared published UI releases without local link entries', () => {
    const dependencies = readDependencySpecifiers();
    const pnpmLock = readText('pnpm-lock.yaml');

    for (const dependencyName of PUBLISHED_NPM_DEPENDENCIES) {
      const specifier = getDependencySpecifier(dependencies, dependencyName);
      const expectedVersion = extractVersionSpecifier(specifier);

      expect(
        pnpmLock,
        `${dependencyName} importer specifier must match package.json`,
      ).toMatch(
        new RegExp(
          `'${escapeRegExp(dependencyName)}':\\n\\s+specifier: ${escapeRegExp(specifier)}\\n\\s+version: ${escapeRegExp(expectedVersion)}(?:\\([^\\n]+\\))?`,
        ),
      );
      expect(
        pnpmLock,
        `${dependencyName} must keep a published snapshot entry in pnpm-lock`,
      ).toMatch(new RegExp(`'${escapeRegExp(dependencyName)}@${escapeRegExp(expectedVersion)}(?:\\([^\\n]+\\))?':`));
      expect(
        pnpmLock,
        `${dependencyName} must not resolve from a local path in pnpm-lock`,
      ).not.toMatch(new RegExp(`${escapeRegExp(dependencyName)}@[^\\n]*(?:file:|link:|workspace:|portal:)`));
    }
  });
});
