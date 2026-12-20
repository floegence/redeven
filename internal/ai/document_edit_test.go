package ai

import (
	"strings"
	"testing"
)

func TestDocumentTurnBounds(t *testing.T) {
	turn := DocumentTurn{Request: "Revise", Passage: "Original", History: []DocumentExchange{{Request: "Question", Reply: "Answer", Ask: true}}}
	if !turn.Valid() {
		t.Fatal("valid question and follow-up rejected")
	}
	for _, mutate := range []func(*DocumentTurn){
		func(v *DocumentTurn) { v.Request = " " }, func(v *DocumentTurn) { v.Request = strings.Repeat("x", 4097) },
		func(v *DocumentTurn) { v.Passage = strings.Repeat("x", 65537) },
		func(v *DocumentTurn) { v.History = []DocumentExchange{{Request: "Incomplete"}} },
		func(v *DocumentTurn) {
			v.History = []DocumentExchange{{Request: "Q", Reply: strings.Repeat("x", 65537)}}
		},
		func(v *DocumentTurn) {
			h := DocumentExchange{Request: "Q", Reply: strings.Repeat("x", 49152)}
			v.History = []DocumentExchange{h, h}
		},
		func(v *DocumentTurn) {
			for range 6 {
				v.History = append(v.History, v.History[0])
			}
		},
	} {
		v := turn
		mutate(&v)
		if v.Valid() {
			t.Error("invalid turn accepted")
		}
	}
}
