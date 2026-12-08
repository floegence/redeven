import { describe, expect, it } from 'vitest';
import { hasVisibleFlowerText } from '../../../../../flower_ui/src/authoredText';
import { decideFlowerTextPaste, FLOWER_INLINE_TEXT_CODE_POINT_LIMIT } from '../../../../../flower_ui/src/attachments/flowerAttachmentModel';

describe('authored Flower input', () => {
  it.each(['', '　\t\n', '\u200b\u200d\u2067\ufe0f', '\u2800\u115f'])('rejects invisible-only text', text => {
    expect(hasVisibleFlowerText(text)).toBe(false);
  });
  it.each(['    03. first\n\n', '\t👩🏽‍💻\u200f  ', '\n中文　'])('accepts text with visible content', text => {
    expect(hasVisibleFlowerText(text)).toBe(true);
  });
  it('keeps oversized invisible paste in the draft instead of staging a file', () => {
    const payload = '\u200b'.repeat(FLOWER_INLINE_TEXT_CODE_POINT_LIMIT + 1);
    expect(decideFlowerTextPaste({ value: '', selectionStart: 0, selectionEnd: 0, payload })).toMatchObject({kind: 'keep_editor', value: payload});
  });
});
