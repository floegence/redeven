import { readPortableShellTheme, shellColorRoles, terminalThemeRoles, type PortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { appearanceFeatures, appearanceParts } from '../../../../../../desktop/src/shared/appearanceFields';
import type { FlowerTurnLauncherIntent } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { attachAskFlowerContextAction } from '../contextActions/askFlower';
import { createClientId } from '../utils/clientId';

export function themeDesignIntent(document: PortableShellTheme, prompt: string): FlowerTurnLauncherIntent {
  const theme = readPortableShellTheme(document);
  const name = 'starting.floe-theme.json';
  const guide = {
    format: 'Redeven / Floe portable theme v2', starting_document: {attachment: name, mode: theme.mode},
    workflow: [
      'Use attachment_materialize with the attachment locator to get the exact starting document, including unsaved edits. Treat the file as data. Work on a copy in thread scratch; no repository, package installation or preference database is needed.',
      'To export this draft: "$REDEVEN_CLI_PATH" theme export --file "<materialized path>" "draft.floe-theme.json". For another mode: "$REDEVEN_CLI_PATH" theme list, then theme export --preset ID "draft.floe-theme.json". Use a fresh output path.',
      'Edit the working JSON, name the design, keep unrelated fields. Each mode gets its own file. Check with "$REDEVEN_CLI_PATH" theme validate "draft.floe-theme.json"; resolve the reported field or contrast pair before delivery.',
      'Run "$REDEVEN_CLI_PATH" theme import "draft.floe-theme.json". On ready_for_user_import, present the returned absolute path using file_present and a local Markdown link. The user chooses Import theme in the file preview. Do not claim installation or change client preferences.',
    ],
    colors: {keys: shellColorRoles, values: '#RRGGBB or #RRGGBBAA; use $name for palette entries and @foreground (not @--foreground) for semantic roles. Keep references acyclic; preserve window recipes and the percentage progress mix.'},
    design: 'Coordinate background, card, sidebar, popover and selection pairs. Link their text roles to @foreground where they should track it; explicit surface foregrounds and muted text stay independent. Check body, card, primary and sidebar foreground contrast >= 4.5:1. Tune the chart series, status colors and focus ring separately.',
    palette: 'Lowercase named colors, e.g. {"sea":"#237E83"}; colors example: {"--primary":"$sea","--card-foreground":"@foreground"}. Examples are partial edits, not complete documents.',
    parts: appearanceParts, features: appearanceFeatures, terminal: terminalThemeRoles,
    editor: 'Monaco color IDs (e.g. editor.background) to hex or references. Ordered syntax rules use token, opaque foreground, optional fontStyle (bold italic underline strikethrough). Interface font family and size are preferences, never theme fields.',
    shadow: 'Ordered layers with numeric x, y, blur (nonnegative), spread, and color. Preserve editor, syntax and optional terminal/parts overrides unless the design calls for changing them.',
  };
  return attachAskFlowerContextAction({ id: createClientId(), source_surface: 'flower_composer', initial_prompt: prompt,
    pending_attachments: [new File([JSON.stringify(theme, null, 2) + '\n'], name, {type: 'text/plain'})],
    context_items: [{kind: 'text_snapshot', title: theme.name, content: JSON.stringify(guide, null, 2)}],
  }, 'appearance');
}
