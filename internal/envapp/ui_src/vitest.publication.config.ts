import { defineConfig } from 'vitest/config';
import { qualifyDraftPublication } from '../../../scripts/qualify_flower_draft_publication.mjs';
import base from './vitest.browser.config.ts';

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['src/ui/FlowerSurface.draftPublication.qualification.tsx'],
    testTimeout: 45000,
    browser: {
      ...base.test?.browser,
      commands: {
        async qualifyDraft({ page }) {
          const fixture = process.env.REDEVEN_DRAFT_FIXTURE;
          if (!fixture) throw new Error('Missing publication server fixture');
          const target = await page.context().newPage();
          try {
            return await qualifyDraftPublication(target, JSON.parse(fixture));
          } finally {
            await target.close();
          }
        },
      },
    },
  },
});
