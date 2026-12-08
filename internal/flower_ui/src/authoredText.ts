const visibleCharacter = /[^\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;

export function hasVisibleFlowerText(text: string): boolean {
  return visibleCharacter.test(text);
}
