package ai

import (
	"errors"
	"unicode"
)

func hasVisibleFlowerText(text string) bool {
	for _, character := range text {
		if character != '\u2800' && !unicode.IsSpace(character) && !unicode.In(character, unicode.Cc, unicode.Cf, unicode.Other_Default_Ignorable_Code_Point, unicode.Variation_Selector) {
			return true
		}
	}
	return false
}

func validateAuthoredContent(text string, hasResources bool) error {
	if !hasResources && !hasVisibleFlowerText(text) {
		return errors.New("enter visible text or add an attachment or reference")
	}
	return nil
}

func (input RunInput) validateAuthoredContent() error {
	return validateAuthoredContent(input.Text, len(input.Attachments) > 0 || hasExplicitFlowerContext(input.ContextAction) || input.StructuredResponse != nil)
}

func hasExplicitFlowerContext(action *ContextActionEnvelope) bool {
	if action != nil {
		for _, item := range action.Context {
			if action.Source.Surface != contextActionSurfaceComposer || item.Kind != contextActionKindText {
				return true
			}
		}
	}
	return false
}
