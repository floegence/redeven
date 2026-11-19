import type { FlowerTurnLauncherIntent } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { attachAskFlowerContextAction } from '../contextActions/askFlower';
import { createClientId } from '../utils/clientId';

export const themeFilename = (name: string, suffix: string) => `${Array.from(name.replace(/[^\p{L}\p{N}_-]+/gu, '-')).slice(0, 64).join('')}${suffix}`;

export type ThemeDesignRequest = FlowerTurnLauncherIntent & { themeKind: 'appearance' | 'terminal' };

export function themeExchangeIntent(theme: {name:string}, suffix: string, prompt: string, title: string, guide: string, surface: ThemeDesignRequest['themeKind']): ThemeDesignRequest {
  const id = createClientId();
  const command = `"$REDEVEN_CLI_PATH" theme ${surface === 'terminal' ? 'terminal ' : ''}import "design${suffix}" --request ${id}`;
  const delivery = `## Import into the requesting Redeven client\nIf the user requests import, run \`${command}\` in the same directory as the validated design. On queued_for_client_import, finish the turn; the originating client validates and installs this one theme when it observes completion. Report submission, not confirmed installation. Leave the request output in thread scratch. No file_present, Downloads copy, UI automation or preference-store access is needed. If the user only requests advice or a file, do not submit an import.`;
  return attachAskFlowerContextAction({ id, themeKind:surface, source_surface: 'flower_composer' as const, initial_prompt: prompt,
    pending_attachments: [new File([JSON.stringify(theme, null, 2) + '\n'], themeFilename(theme.name, suffix), {type:'text/plain'})],
    context_items: [{kind: 'text_snapshot', title, content: `${delivery}\n\n${guide}`}],
  }, surface);
}
