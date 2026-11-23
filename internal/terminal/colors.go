package terminal

import (
	"strconv"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
)

func parseTerminalColor(value string) (uint32, bool) {
	if len(value) != 7 || value[0] != '#' {
		return 0, false
	}
	n, err := strconv.ParseUint(value[1:], 16, 24)
	return uint32(n), err == nil
}

func streamDefaultColors(metadata map[string]any) *termgo.DefaultColors {
	fg, _ := metadata["terminal_foreground"].(string)
	bg, _ := metadata["terminal_background"].(string)
	foreground, validFG := parseTerminalColor(fg)
	background, validBG := parseTerminalColor(bg)
	if !validFG || !validBG {
		return nil
	}
	return &termgo.DefaultColors{Foreground: foreground, Background: background}
}

func (m *Manager) UpdateTerminalColors(meta *session.Meta, id, connection string, generation, epoch uint64, foreground, background string) error {
	if _, err := m.authorizeSessionInteraction(meta, id); err != nil {
		return err
	}
	sess, ok := m.term.GetSession(id)
	if !ok {
		return ErrSessionNotFound
	}
	fg, validFG := parseTerminalColor(foreground)
	bg, validBG := parseTerminalColor(background)
	if !validFG || !validBG {
		return &sessionrpc.Error{Code: 400, Message: "invalid terminal colors"}
	}
	if !sess.SetControllerDefaultColors(connection, generation, epoch, termgo.DefaultColors{Foreground: fg, Background: bg}) {
		return &sessionrpc.Error{Code: 409, Message: "terminal controller changed"}
	}
	return nil
}
