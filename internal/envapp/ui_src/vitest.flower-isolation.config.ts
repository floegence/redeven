import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(viteConfig, defineConfig({ test: {
  include: ['src/ui/FlowerSurface.historyIsolation.qualification.tsx'], environment: 'jsdom',
} }));
