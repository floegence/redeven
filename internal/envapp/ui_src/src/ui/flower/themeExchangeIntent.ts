import type { FlowerTurnLauncherIntent } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { attachAskFlowerContextAction } from '../contextActions/askFlower';
import { createClientId } from '../utils/clientId';

export const themeFilename = (name: string, suffix: string) => `${Array.from(name.replace(/[^\p{L}\p{N}_-]+/gu, '-')).slice(0, 64).join('')}${suffix}`;

export function themeExchangeIntent(theme: {name:string}, suffix: string, prompt: string, title: string, guide: string, surface: 'appearance' | 'terminal'): FlowerTurnLauncherIntent {
  return attachAskFlowerContextAction({ id: createClientId(), source_surface: 'flower_composer', initial_prompt: prompt,
    pending_attachments: [new File([JSON.stringify(theme, null, 2) + '\n'], themeFilename(theme.name, suffix), {type:'text/plain'})],
    context_items: [{kind: 'text_snapshot', title, content: guide}],
  }, surface);
}
