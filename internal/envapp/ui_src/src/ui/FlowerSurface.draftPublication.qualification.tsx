import { expect, it } from 'vitest';
import { commands } from 'vitest/browser';

it('keeps replies, tools, inspected details and waiting-thread navigation stable over HTTP and SSE', async () => {
  type Metrics = { publicationFrames: number; editedFrames: number; drift: number }
    | { liveFrames: number; switchFrames: number; drift: number }
    | { automaticFrames: number; drift: number; travel: number }
    | { foldedFrames: number; detailFrames: number; drift: number; reads: number };
  const browser = commands as unknown as { qualifyDraft(): Promise<Metrics> };
  const result = await browser.qualifyDraft();
  console.info(JSON.stringify(result));
  if ('automaticFrames' in result) {
    expect(result.automaticFrames).toBeGreaterThan(2);
    expect(result.travel).toBeGreaterThan(0);
    expect(result.drift).toBeLessThanOrEqual(1);
    return;
  }
  if ('switchFrames' in result) {
    expect(result.liveFrames).toBeGreaterThan(0);
    expect(result.switchFrames).toBe(96);
    expect(result.drift).toBeLessThanOrEqual(1);
    return;
  }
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
