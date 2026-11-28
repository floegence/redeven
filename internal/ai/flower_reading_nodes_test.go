package ai

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
)

func TestFlowerNodeDetailsPublicProjection(t *testing.T) {
	const id = "upl_abcdefghijklmnopqrstuvwx"
	ref, err := immutableFloretUploadResourceRef(id, strings.Repeat("a", 64))
	if err != nil {
		t.Fatal(err)
	}
	details := flruntime.ThreadReadingMessageDetails{
		Attachments: []flruntime.MessageAttachment{{ResourceRef: ref, Name: "example", MIMEType: "text/plain"}},
		References:  []flruntime.MessageReference{{Kind: flruntime.MessageReferenceFile, ResourceRef: "private-file-reference", Text: "private-file-text", Label: "example"}},
		Context:     []flruntime.MessageContextItem{ruleContextItem(ruleDocument{Source: "/example/AGENTS.md", Scope: "/example", Status: "complete", Body: "private-rule-body"})},
	}
	source := flruntime.ThreadReadingPage{ThreadID: "thread", Generation: 1, Nodes: []flruntime.ThreadReadingNode{{Key: flruntime.ThreadReadingKey{Kind: flruntime.ThreadReadingItem, ID: "question"}, Revision: 1, TurnID: "turn", Item: &flruntime.ThreadReadingMessage{Kind: flruntime.ThreadItemUser, Text: "question", CanonicalOrdinal: 17, ThreadReadingMessageDetails: details}}}}
	page := projectFlowerNodePage(source)
	if page.Nodes[0].Item.Attachments[0].URL != flowerAttachmentURL(id, "thread", "turn", "") {
		t.Fatalf("reading page lost the authorized turn attachment URL: %+v", page.Nodes[0].Item.Attachments[0])
	}
	for _, projected := range []any{page, projectFlowerNodeDetails(details, source.ThreadID, source.Nodes[0].TurnID)} {
		raw, err := json.Marshal(projected)
		if err != nil {
			t.Fatal(err)
		}
		for _, forbidden := range []string{ref, "private-file-reference", "private-file-text", "private-rule-body", `"ordinal":`} {
			if strings.Contains(string(raw), forbidden) {
				t.Fatalf("leaked field %q", forbidden)
			}
		}
		if !strings.Contains(string(raw), id) || !strings.Contains(string(raw), "AGENTS.md") {
			t.Fatal("lost public attachment or rule reference")
		}
	}
	if page.Nodes[0].Item.CanonicalOrdinal != 17 || source.Nodes[0].Item.References[0].Text != "private-file-text" {
		t.Fatal("incorrect position or mutated canonical item")
	}
}

type nodeDetailsProbe struct {
	flruntime.ThreadReadingPageReader
	value flruntime.ThreadReadingMessageDetails
	input flruntime.ThreadReadingDetailsInput
	err   error
}

func (probe *nodeDetailsProbe) ReadMessageDetails(_ context.Context, scope threadquery.Scope, input flruntime.ThreadReadingDetailsInput) (flruntime.ThreadReadingMessageDetails, error) {
	if input != probe.input || scope.Authority != "viewer" {
		return flruntime.ThreadReadingMessageDetails{}, threadquery.ErrInvalidQuery
	}
	return probe.value, probe.err
}

func TestDeferredFlowerNodeAttachmentRequiresMatchingOwner(t *testing.T) {
	const id = "upl_abcdefghijklmnopqrstuvwx"
	ref, err := immutableFloretUploadResourceRef(id, strings.Repeat("a", 64))
	if err != nil {
		t.Fatal(err)
	}
	input := flruntime.ThreadReadingDetailsInput{ThreadID: "thread", Parent: flruntime.ThreadReadingKey{Kind: flruntime.ThreadReadingProcess, ID: "process"}, ItemID: "item", Revision: 17, Generation: 3, SHA256: strings.Repeat("1", 64)}
	scope := threadquery.Scope{Authority: "viewer"}
	probe := &nodeDetailsProbe{input: input, value: flruntime.ThreadReadingMessageDetails{TurnID: "turn", Attachments: []flruntime.MessageAttachment{{ResourceRef: ref, Name: "example"}}}}
	got, err := readFlowerNodeDetails(t.Context(), probe, scope, input)
	if err != nil || len(got.Attachments) != 1 || got.Attachments[0].URL != flowerAttachmentURL(id, "thread", "turn", "") {
		t.Fatal(got, err)
	}
	probe.err = threadquery.ErrCursorInvalid
	got, err = readFlowerNodeDetails(t.Context(), probe, scope, input)
	if !errors.Is(err, probe.err) || len(got.Attachments) != 0 {
		t.Fatal("accepted stale details", got, err)
	}
	probe.err, probe.value.TurnID = nil, ""
	got, err = readFlowerNodeDetails(t.Context(), probe, scope, input)
	if !errors.Is(err, threadquery.ErrRecordUnavailable) || len(got.Attachments) != 0 {
		t.Fatal("accepted ownerless details", got, err)
	}
}
