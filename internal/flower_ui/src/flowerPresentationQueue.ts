import { FLOE_HOT_INTERACTION_ATTR } from '@floegence/floe-webapp-core';
import { batch } from 'solid-js';
import type { FlowerLiveStreamEnvelope } from './contracts/flowerSurfaceContracts';
import { createFlowerLiveFrameQueue } from './flowerLiveFrameQueue';
import { cancelTranscriptAnimationFrame, requestTranscriptAnimationFrame } from './flowerTranscriptViewport';

export function createFlowerPresentationQueue(
  transport: { connectionEpoch: () => number; fail: (error: unknown, epoch: number) => void },
  apply: (frame: FlowerLiveStreamEnvelope, epoch: number) => void,
) {
  const frames = createFlowerLiveFrameQueue({
    batch, apply,
    onError: transport.fail,
    connectionEpoch: transport.connectionEpoch,
    requestFrame: requestTranscriptAnimationFrame,
    cancelFrame: cancelTranscriptAnimationFrame,
    interaction: { root: document.documentElement, attribute: FLOE_HOT_INTERACTION_ATTR },
  });
  return {
    receive(frame: FlowerLiveStreamEnvelope, epoch: number, barrier = false) {
      frames.push(frame, epoch);
      return barrier || frame.kind === 'ready' ? frames.waitUntilIdle() : frames.waitForCapacity();
    },
    boundary: frames.boundary,
    dispose: frames.dispose,
  };
}
