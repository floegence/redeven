package terminal

import "testing"

func TestTerminalStreamMetadataColorsAreOptional(t *testing.T) {
	for _, values := range []map[string]any{nil, {"terminal_background": "#ffffff"}, {"terminal_background": false, "terminal_foreground": "#000000"}, {"terminal_foreground": "#ffffff", "terminal_background": "#12345g"}} {
		if colors := streamDefaultColors(values); colors != nil {
			t.Fatalf("invalid colors accepted: %+v", colors)
		}
	}
	colors := streamDefaultColors(map[string]any{"terminal_foreground": "#000000", "terminal_background": "#Fa02C1"})
	if colors == nil || colors.Foreground != 0 || colors.Background != 0xfa02c1 {
		t.Fatalf("unexpected colors %+v", colors)
	}
}
