import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import base from './vitest.browser.config.ts';

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['src/ui/widgets/TerminalViewList.browser.test.tsx'],
    browser: {
      ...base.test?.browser,
      provider: playwright(),
      instances: [
        { browser: 'chromium' },
        { browser: 'webkit' },
        { browser: 'webkit', name: 'webkit-touch', provider: playwright({ contextOptions: { hasTouch: true, isMobile: true } }) },
      ],
    },
  },
});
