package ai

import (
	"strings"
	"testing"
)

func TestDocumentWritingReply(t *testing.T) {
	for _, tc := range []struct {
		raw, text string
		ask       bool
	}{
		{`["answer","Here is a summary."]`, "Here is a summary.", true},
		{`["edit","# Revised\n\nBody"]`, "# Revised\n\nBody", false},
	} {
		text, ask, err := ParseWritingReply(tc.raw)
		if err != nil || text != tc.text || ask != tc.ask {
			t.Fatalf("%s -> %q %t %v", tc.raw, text, ask, err)
		}
	}
	for _, raw := range []string{`plain text`, `["replace","yes"]`, `["answer"," "]`, `["edit","x","y"]`, `["edit",false]`, `["edit","\u0000"]`, `["answer","yes"][]`} {
		if _, _, err := ParseWritingReply(raw); err == nil {
			t.Fatalf("accepted %q", raw)
		}
	}
	turn := DocumentTurn{Auto: true, Request: "Explain"}
	if !turn.Valid() {
		t.Fatal("automatic text reply rejected")
	}
	turn.Ask = true
	if turn.Valid() {
		t.Fatal("conflicting intent accepted")
	}
}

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
