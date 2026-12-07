package ai

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"testing"

	"github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/observation"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
)

type wireBudgetPageReader struct {
	flruntime.ThreadService
	flruntime.ThreadReadingPageReader
	reads int
}

func (reader *wireBudgetPageReader) ReadPage(ctx context.Context, scope threadquery.Scope, input flruntime.ThreadReadingPageInput) (flruntime.ThreadReadingPage, error) {
	reader.reads++
	page, err := reader.ThreadReadingPageReader.ReadPage(ctx, scope, input)
	if err != nil {
		return page, err
	}
	page.Nodes = nil
	for index := range input.Limit {
		page.Nodes = append(page.Nodes, flruntime.ThreadReadingNode{Key: flruntime.ThreadReadingKey{Kind: flruntime.ThreadReadingItem, ID: strconv.Itoa(index)}, Revision: 1, Item: &flruntime.ThreadReadingMessage{Text: strings.Repeat("<", 4096)}})
	}
	return page, nil
}

func TestFlowerNodeWireBudgetSeeksOnce(t *testing.T) {
	fixture := newParentEventForkFixture(t)
	reader := &wireBudgetPageReader{ThreadService: fixture.canonical, ThreadReadingPageReader: fixture.canonical.(flruntime.ThreadReadingPageReader)}
	fixture.service.threadRuntime = reader
	for _, direction := range []flruntime.ThreadWindowDirection{flruntime.ThreadWindowBefore, flruntime.ThreadWindowAfter} {
		reader.reads = 0
		page, err := fixture.service.GetFlowerNodePage(t.Context(), testSendTurnMeta(), fixture.source, FlowerNodePageInput{Direction: direction, Limit: 40})
		if err != nil {
			t.Fatal(err)
		}
		if reader.reads != 1 || len(page.Nodes) != 2 || page.Next == nil || page.Next.Scope == "" {
			t.Fatalf("reads=%d nodes=%d cursor=%+v", reader.reads, len(page.Nodes), page.Next)
		}
		edge := page.Nodes[1].Key
		if direction == flruntime.ThreadWindowBefore {
			edge = page.Nodes[0].Key
		}
		raw, err := json.Marshal(page)
		if err != nil || len(raw) > 64<<10 || edge != page.Next.Anchor {
			t.Fatalf("wire bytes=%d cursor=%+v error=%v", len(raw), page.Next, err)
		}
	}
}

func TestFlowerNodeWirePreservesCompactionPressure(t *testing.T) {
	facts := flruntime.ThreadReadingCompactionFacts{
		Phase: "complete", Status: "compacted", Trigger: "pre_request", Reason: "threshold",
		TokensBefore: 149959, TokensAfterEstimate: 33754,
		ProviderInput: &observation.CompactionProviderInput{Tokens: 287800, Scope: "provider_execution"},
		Pressure:      &config.ContextPressure{ProjectedInputTokens: 290948, ThresholdTokens: 290430},
		AfterPressure: &config.ContextPressure{ProjectedInputTokens: 48408},
	}
	page := projectFlowerNodePage(flruntime.ThreadReadingPage{Nodes: []flruntime.ThreadReadingNode{{Compaction: &facts}}})
	raw, err := json.Marshal(page.Nodes[0].Compaction)
	if err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{`"trigger":"pre_request"`, `"reason":"threshold"`, `"pressure":{"projected_input_tokens":290948,"threshold_tokens":290430}`, `"after_pressure":{"projected_input_tokens":48408}`, `"provider_input":{"tokens":287800,"scope":"provider_execution"}`} {
		if !strings.Contains(string(raw), field) {
			t.Errorf("missing %s in %s", field, raw)
		}
	}
}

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

func TestFlowerNodeProjectsSequenceHeadingWithoutOpeningMembers(t *testing.T) {
	preview := &flruntime.ThreadReadingToolPreview{ItemID: "tool-2", StartedAtUnixMS: 10, ThreadReadingTool: flruntime.ThreadReadingTool{Name: "inspect", Description: "Inspect output", Status: "running"}}
	result := projectFlowerNodePage(flruntime.ThreadReadingPage{Nodes: []flruntime.ThreadReadingNode{{SequencePreviews: []flruntime.ThreadReadingToolPreview{*preview, {ItemID: "tool-3"}}}, {ToolCount: 28}}})
	if len(result.Nodes) != 2 || len(result.Nodes[0].SequencePreviews) != 2 || result.Nodes[0].SequencePreviews[0].Description != preview.Description || result.Nodes[0].Item != nil || result.Nodes[1].SequencePreviews != nil {
		t.Fatalf("unexpected sequence headings: %+v", result.Nodes)
	}
}

func TestFlowerNodeWirePreservesSearchHeadings(t *testing.T) {
	sources := 6
	tool := flruntime.ThreadReadingTool{Name: "web_search", Operation: "search", WebSearch: &flruntime.ThreadReadingWebSearch{Query: "desktop frameworks", QueryCount: 2, SourceCount: &sources}}
	page := projectFlowerNodePage(flruntime.ThreadReadingPage{ThreadID: "thread-search", Nodes: []flruntime.ThreadReadingNode{
		{Tool: &tool}, {SequencePreviews: []flruntime.ThreadReadingToolPreview{{ThreadReadingTool: tool, ItemID: "search"}}},
	}})
	wire, err := json.Marshal(page)
	if err != nil || strings.Count(string(wire), `"web_search":{"query":"desktop frameworks","query_count":2,"source_count":6}`) != 2 {
		t.Fatalf("search row and sequence preview: %s (%v)", wire, err)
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
