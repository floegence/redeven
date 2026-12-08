package ai

import "testing"

func TestAuthoredTurnText(t *testing.T) {
	for _, text := range []string{"    03. first\n\n", "\t👩🏽‍💻\u200f  ", "\n中文　"} {
		input, _, err := simpleTypedTurnInput(RunInput{Text: text})
		if err != nil || input.Text != text {
			t.Errorf("ordinary input %q became %q (%v)", text, input.Text, err)
		}
		if got := floretUserInputText(RunInput{Text: text}); got != text {
			t.Errorf("resource input %q became %q", text, got)
		}
	}
	if _, _, err := simpleTypedTurnInput(RunInput{Text: "　\t\n\u200b\u200d\u2067\ufe0f"}); err == nil {
		t.Fatal("accepted an invisible-only message")
	}
}
