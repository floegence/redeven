import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const uiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)));

describe('Env App Flower ownership', () => {
  it('keeps one retained EnvAIPage and lets Workbench provide only a host', () => {
    const shell = fs.readFileSync(path.join(uiRoot, 'EnvAppShell.tsx'), 'utf8');
    const widgets = fs.readFileSync(path.join(uiRoot, 'workbench', 'redevenWorkbenchWidgets.tsx'), 'utf8');

    const creation = shell.slice(shell.indexOf('const renderPluginCreation'), shell.indexOf('const [pluginWidgetCounts'));
    const island = shell.slice(shell.indexOf('const renderIslandConversation'), shell.indexOf('const renderFlowerProduct'));
    const product = shell.slice(shell.indexOf('const renderFlowerProduct'), shell.indexOf('const renderActivityFlowerAnchor'));
    expect(shell.match(/<EnvAIPage\b/g)).toHaveLength(3);
    for (const owner of [creation, island, product]) expect(owner.match(/<EnvAIPage\b/g)).toHaveLength(1);
    expect(creation).toContain('embeddedConversation={options.embeddedConversation}');
    expect(island).toContain('islandOverlay');
    expect(island).toContain('companionPresenceOwner={false}');
    expect(product).toContain('id="redeven-activity-flower-product"');
    expect(shell).not.toContain('hidden={pluginCreationOpen()} inert={pluginCreationOpen()}');
    expect(shell).toContain('data-app-creation-content-host="activity"');
    expect(shell).toContain('data-app-creation-content-host="workbench"');
    expect(shell.match(/\{renderFlowerProduct\(\)\}/g)).toHaveLength(1);
    expect(shell.indexOf('{renderFlowerProduct()}')).toBeGreaterThan(shell.indexOf('{standalone ? renderStandalone() : renderMainShell()}'));
    expect(shell).toContain("flowerProductPlacement() === 'workbench'");
    expect(shell).toContain('setFlowerWorkbenchHost,');
    expect(widgets).not.toContain("import('../pages/EnvAIPage')");
    expect(widgets).not.toContain('<EnvAIPage');
    expect(widgets).toContain('data-flower-workbench-host');
    expect(widgets).toContain('env.setFlowerWorkbenchHost?.(target, true)');
  });
});
