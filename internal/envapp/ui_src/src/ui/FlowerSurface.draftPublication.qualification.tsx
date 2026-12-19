import { expect, it } from 'vitest';
import { commands } from 'vitest/browser';

it('keeps the sent and edited replies visible through publication over HTTP and SSE', async () => {
  const browser = commands as unknown as { qualifyDraft(): Promise<{ publicationFrames: number; editedFrames: number; drift: number }> };
  const result = await browser.qualifyDraft();
  console.info(JSON.stringify(result));
  expect(result.publicationFrames).toBeGreaterThan(1);
  expect(result.editedFrames).toBeGreaterThanOrEqual(18);
  expect(result.drift).toBeLessThanOrEqual(1);
});
