import { retainEqualValue } from '../presentationIdentity';
import type { FlowerComposerDraftReference, FlowerComposerDraftSession } from './createFlowerComposerDraftCoordinator';

/** Transfer only the submitted revision to its delivery owner. Later edits belong to the editor. */
export function consumeFlowerComposerInput(session: FlowerComposerDraftSession, submitted: {
  text?: string; revision?: number; references?: readonly FlowerComposerDraftReference[];
}) {
  const snapshot = session.snapshot();
  const consumeText = snapshot.text_revision === submitted.revision && snapshot.value.text === submitted.text;
  return {
    text: consumeText ? '' : snapshot.value.text,
    terminal_reference_state: consumeText ? undefined : snapshot.value.terminal_reference_state,
    omit_embedded_context: consumeText ? undefined : snapshot.value.omit_embedded_context,
    references: snapshot.value.references.filter(ref => !submitted.references?.some(sent =>
      sent.local_id === ref.local_id && retainEqualValue(sent, ref) === sent)),
  };
}
