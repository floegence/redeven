package ai

import (
	"bufio"
	"encoding/json"
	"errors"
)

// Bound JSONL before decoding. Helpers may carry pixels, but never unbounded
// output or an exception containing the process environment.
func readComputerLine(reader *bufio.Reader, limit int) ([]byte, error) {
	var body []byte
	for {
		part, err := reader.ReadSlice('\n')
		if len(body)+len(part) > limit {
			return nil, errors.New("computer helper response exceeds its limit")
		}
		body = append(body, part...)
		if err == nil {
			return body, nil
		}
		if !errors.Is(err, bufio.ErrBufferFull) {
			return nil, err
		}
	}
}

// Pointer records precede the ordinary response on the same ordered carrier.
// They cannot settle the command. Ignore unusable telemetry and retain the
// existing independent size and provenance checks on the final result.
func readComputerPointers(reader *bufio.Reader, id, target string, observe func(computerPointer)) error {
	const prefix = `{"pointer":`
	for {
		head, err := reader.Peek(len(prefix))
		if err != nil || string(head) != prefix {
			return nil
		}
		line, err := readComputerLine(reader, 4096)
		if err != nil {
			return err
		}
		var record struct {
			ID      string          `json:"id"`
			Target  string          `json:"target_id"`
			Pointer computerPointer `json:"pointer"`
		}
		// A missing or null coordinate must not look like a hit at the origin.
		record.Pointer.X, record.Pointer.Y = -1, -1
		if json.Unmarshal(line, &record) != nil || record.ID != id || record.Target != target {
			continue
		}
		if record.Pointer.Kind == "hide" {
			record.Pointer.X, record.Pointer.Y = 0, 0
		}
		if record.Pointer.valid() {
			observe(record.Pointer)
		}
	}
}

type computerPointer struct {
	ViewportKey string  `json:"viewport_key"`
	Kind        string  `json:"kind"`
	X           float64 `json:"x"`
	Y           float64 `json:"y"`
	Button      string  `json:"button,omitempty"`
	Count       int     `json:"count,omitempty"`
	DX          int     `json:"dx,omitempty"`
	DY          int     `json:"dy,omitempty"`
}

func (p computerPointer) valid() bool {
	switch p.Kind {
	case "move", "drag", "press", "release", "scroll", "hide":
	default:
		return false
	}
	switch p.Button {
	case "", "none", "left", "right", "middle":
	default:
		return false
	}
	return len(p.ViewportKey) == 36 && p.X >= 0 && p.X < 1 && p.Y >= 0 && p.Y < 1 && p.DX >= -1 && p.DX <= 1 && p.DY >= -1 && p.DY <= 1 && p.Count >= 0 && p.Count <= 3
}
