package appserver

import (
	"errors"
	"net/url"
	"strconv"
	"strings"
	"unicode"

	"github.com/floegence/redeven/internal/ai"
)

func parseSidePageQuery(raw string) (int, string, error) {
	invalid := errors.New("invalid side conversation page query")
	q, err := url.ParseQuery(raw)
	if err != nil {
		return 0, "", invalid
	}
	var limit int
	var cursor string
	for key, values := range q {
		if len(values) != 1 {
			return 0, "", invalid
		}
		value := values[0]
		switch key {
		case "limit":
			limit, err = strconv.Atoi(value)
			if err != nil || limit < 1 || limit > 100 || strconv.Itoa(limit) != value {
				return 0, "", invalid
			}
		case "cursor":
			if value == "" || len(value) > 256 || strings.ContainsAny(value, "/\\") || strings.IndexFunc(value, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) >= 0 {
				return 0, "", invalid
			}
			cursor = value
		default:
			return 0, "", invalid
		}
	}
	return limit, cursor, nil
}

type sideFirstTurnAck struct {
	ClientRequestID string `json:"client_request_id"`
	Kind            string `json:"kind"`
	TurnID          string `json:"turn_id,omitempty"`
	RunID           string `json:"run_id,omitempty"`
}

type sideTurnAdmission struct {
	ParentID     string           `json:"parent_id"`
	ChildID      string           `json:"child_id"`
	FirstTurnAck sideFirstTurnAck `json:"first_turn_ack"`
}

// Presentation and queue state are separate parent-authorized reads, never
// part of an admission receipt (including when replayed after a restart).
func sideTurnReceipt(parent string, ack ai.SendUserTurnResponse) sideTurnAdmission {
	return sideTurnAdmission{ParentID: parent, ChildID: ack.ThreadID, FirstTurnAck: sideFirstTurnAck{ClientRequestID: ack.ClientRequestID, Kind: ack.Kind, TurnID: ack.TurnID, RunID: ack.RunID}}
}
