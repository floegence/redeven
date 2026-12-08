import { createContext, type Accessor, type JSX } from 'solid-js';
import type { createActivityFieldReader } from './activityFieldReader';
import type { FlowerActivityItem, FlowerActivityTimelineBlock } from './contracts/flowerSurfaceContracts';
import type { ReadingNode } from './flowerReadingDocument';
import type { FlowerScrollTailController } from './flowerScrollTail';

export type PrivateActivityRow = {
  threadID: string;
  messageID: Accessor<string>;
  timeline: Accessor<FlowerActivityTimelineBlock>;
  item: Accessor<FlowerActivityItem>;
  node?: Accessor<ReadingNode>;
  reader: ReturnType<typeof createActivityFieldReader>;
  confirmed: Accessor<boolean>;
  connection: Accessor<number>;
  scroll: FlowerScrollTailController;
  renderImage: (src: string, name: string, messageID: string) => JSX.Element;
};

export const PrivateActivityScope = createContext<PrivateActivityRow>();
