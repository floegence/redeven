import { expect, it } from 'vitest';
import { commands } from 'vitest/browser';

it('keeps replies, tool previews and inspected details visible through publication over HTTP and SSE', async () => {
  type Metrics = { publicationFrames: number; editedFrames: number; drift: number }
    | { foldedFrames: number; detailFrames: number; drift: number; reads: number };
  const browser = commands as unknown as { qualifyDraft(): Promise<Metrics> };
  const result = await browser.qualifyDraft();
  console.info(JSON.stringify(result));
  if ('foldedFrames' in result) {
    expect(result.foldedFrames).toBeGreaterThan(1);
    expect(result.detailFrames).toBeGreaterThanOrEqual(20);
    expect(result.drift).toBeLessThanOrEqual(1);
    expect(result.reads).toBeGreaterThan(0);
    return;
  }
  expect(result.publicationFrames).toBeGreaterThan(1);
  expect(result.editedFrames).toBeGreaterThanOrEqual(18);
  expect(result.drift).toBeLessThanOrEqual(1);
});
