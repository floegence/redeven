package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"hash"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
)

const turnRuleKind = "flower_rule_documents"

const projectRuleBudget = 48 << 10
const ruleContextRequired = "rule_context_required"
const removedRule = "removed"

type ruleDocument struct {
	Source string `json:"source"`
	Scope  string `json:"scope"`
	Status string `json:"status"`
	Body   string `json:"body,omitempty"`
	SameAs string `json:"same_as,omitempty"`
}

func (r *run) projectDocuments(ctx context.Context, discovery promptRepoRuleDiscovery, budget int) []ruleDocument {
	var docs []ruleDocument
	scope, err := r.fileScope(ctx)
	seen := map[struct{ directory, digest string }]string{}
	limit := budget
	for _, source := range discovery.Files {
		doc := ruleDocument{Source: filepath.Join(source.CanonicalDir, filepath.Base(source.Path)), Scope: source.CanonicalDir, Status: "unreadable"}
		if source.ReadError == "" && err == nil {
			file, openErr := scope.Registry.OpenRead(source.Path)
			if openErr == nil {
				visible := ""
				readLimit := limit
				if r.ruleScope != nil {
					visible = r.ruleScope.known(doc.Source)
					if visible != "" {
						readLimit = max(limit, projectRuleBudget)
					}
				}
				content, readErr := io.ReadAll(io.LimitReader(file, int64(readLimit)+1))
				_ = file.Close()
				switch {
				case readErr != nil:
				case visible != "" && len(content) <= readLimit && ruleDigest(content) == visible:
					continue
				case len(content) > limit:
					doc.Status = "read from line 1"
				case utf8.Valid(content) && !slices.Contains(content, byte(0)):
					doc.Status = "complete"
					key := struct{ directory, digest string }{doc.Scope, ruleDigest(content)}
					if prior, ok := seen[key]; ok {
						doc.SameAs = prior
					} else if len(content) > budget {
						doc.Status = "read from line 1"
					} else {
						doc.Body = string(content)
						seen[key] = doc.Source
						budget -= len(content)
					}
				}
			}
		}
		docs = append(docs, doc)
	}
	return docs
}

func ruleDigest(body []byte) string { return fmt.Sprintf("%x", sha256.Sum256(body)) }

func (r *run) attachTurnRules(ctx context.Context, input *flruntime.TurnInput) error {
	permission := r.currentPermissionType()
	resolved, err := r.resolveWorkSnapshot(ctx)
	if err != nil {
		return err
	}
	workspace := collectPromptWorkspaceContext(ctx, r, permission, resolved.role != nil)
	snapshot, err := r.modelContextFromWorkspace(ctx, permission, time.Now, workspace, resolved)
	if err != nil {
		return err
	}
	input.ModelContextSnapshot = snapshot
	if r.pluginFlower != nil || r.isolatedAutomation || developmentRequest(r.sessionMeta) != "" {
		return nil
	}
	var docs []ruleDocument
	if directory, err := globalRulesDirectory(r.stateDir, r.sessionMeta); err == nil {
		global, err := readGlobalRules(directory)
		if err != nil {
			return err
		}
		if global.Text != "" {
			docs = append(docs, ruleDocument{Source: "AGENTS.md", Scope: "personal", Status: "complete", Body: global.Text})
		}
	}
	docs = append(docs, r.projectDocuments(ctx, workspace.RepoRules, projectRuleBudget)...)
	input.Context = append(input.Context, flruntime.MessageContextItem{Kind: turnRuleKind, Title: "Current turn rules", Text: "This list replaces earlier turn rules. Only the listed scopes apply."})
	base, err := json.Marshal(input.Context)
	if err != nil {
		return err
	}
	available := 256*1024 - len(base)
	deferred := map[string]bool{}
	for _, doc := range docs {
		item := ruleContextItem(doc)
		encoded, _ := json.Marshal(item)
		if doc.Scope != "personal" && doc.Status == "complete" && (len(encoded)+1 > available || deferred[doc.SameAs]) {
			doc.Status, doc.Body, doc.SameAs = "read from line 1", "", ""
			deferred[doc.Source] = true
			item = ruleContextItem(doc)
			encoded, _ = json.Marshal(item)
		}
		available -= len(encoded) + 1
		input.Context = append(input.Context, item)
	}
	return ctx.Err()
}

func ruleContextItem(doc ruleDocument) flruntime.MessageContextItem {
	body := doc.Body
	doc.Body = ""
	header, _ := json.Marshal(doc)
	return flruntime.MessageContextItem{Kind: turnRuleKind, Title: "Rule document", Text: string(header) + "\n" + body}
}

func parseRuleContextItem(item flruntime.MessageContextItem) (ruleDocument, bool) {
	var doc ruleDocument
	header, body, ok := strings.Cut(item.Text, "\n")
	if !ok || item.Kind != turnRuleKind || json.Unmarshal([]byte(header), &doc) != nil || doc.Source == "" {
		return doc, false
	}
	doc.Body = body
	return doc, true
}

type ruleReadProgress struct {
	next   int
	digest hash.Hash
}

func publicTurnRuleSources(items []flruntime.MessageContextItem) ([]flruntime.MessageContextItem, []ruleDocument) {
	var docs []ruleDocument
	var facts []flruntime.MessageContextItem
	for _, item := range items {
		if item.Kind != turnRuleKind {
			facts = append(facts, item)
			continue
		}
		if doc, ok := parseRuleContextItem(item); ok {
			doc.Body = ""
			docs = append(docs, doc)
		}
	}
	return facts, docs
}

type activeRuleScope struct {
	mu           sync.Mutex
	initial      map[string]ruleDocument // Digests of admitted records, never rule bodies.
	explicit     map[string]string
	pages        map[string]ruleReadProgress
	issued       map[string]ruleDeliveryReceipt
	requestRules map[string]string
	manualOnly   bool
	batchBytes   int
	batchSources map[string]string
	missed       map[string]string
}

func newActiveRuleScope(items []flruntime.MessageContextItem) *activeRuleScope {
	state := &activeRuleScope{initial: map[string]ruleDocument{}, explicit: map[string]string{}, pages: map[string]ruleReadProgress{}, issued: map[string]ruleDeliveryReceipt{}}
	state.manualOnly = os.Getenv("REDEVEN_FLOWER_RULE_DELIVERY") == "explicit"
	state.batchSources, state.missed = map[string]string{}, map[string]string{}
	for _, item := range items {
		if doc, ok := parseRuleContextItem(item); ok && doc.Status == "complete" && filepath.IsAbs(doc.Source) {
			encoded, _ := json.Marshal(item)
			doc.Body = ruleDigest([]byte(doc.Body))
			state.initial[ruleDigest(encoded)] = doc
		}
	}
	return state
}

func (state *activeRuleScope) remember(doc ruleDocument, target map[string]string) {
	if doc.SameAs != "" {
		target[doc.Source] = target[doc.SameAs]
	} else {
		target[doc.Source] = ruleDigest([]byte(doc.Body))
	}
}

func (state *activeRuleScope) known(path string) string {
	state.mu.Lock()
	defer state.mu.Unlock()
	if digest := state.requestRules[path]; digest != "" {
		return digest
	}
	return state.explicit[path]
}

// Reserve the shared model-result budget only after permission checks. Parallel
// results may describe the same source; only one carries its bytes.
func (state *activeRuleScope) budgetDelivery(docs []ruleDocument) {
	if state == nil {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	for i := range docs {
		d := &docs[i]
		if d.Status != "complete" {
			continue
		}
		digest := ruleDigest([]byte(d.Body))
		if d.SameAs != "" {
			if state.batchSources[d.SameAs] == "" {
				d.Status, d.SameAs = "read from line 1", ""
			} else {
				state.batchSources[d.Source] = state.batchSources[d.SameAs]
			}
			continue
		}
		switch {
		case state.manualOnly || state.missed[d.Source] == digest || len(d.Body) > projectRuleBudget-state.batchBytes:
			d.Status, d.Body = "read from line 1", ""
		case state.batchSources[d.Source] == digest:
			d.Status, d.Body = "in another result in this batch", ""
		default:
			state.batchSources[d.Source] = digest
			state.batchBytes += len(d.Body)
		}
	}
}

// Only a tool result issued by this run and present intact in the deciding
// request establishes delivery. Pending explicit pages last at most one decision.
type ruleDeliveryReceipt struct {
	textDigest string
	sources    map[string]string
	pages      []*FileReadResult
	confirmed  bool
}

func (state *activeRuleScope) issuedDelivery(callID string, text []byte, docs []ruleDocument, pages []*FileReadResult) {
	if state == nil || callID == "" {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	sources := map[string]string{}
	for _, doc := range docs {
		if doc.Status == "complete" {
			state.remember(doc, sources)
		} else if doc.Status == removedRule {
			sources[doc.Source] = removedRule
		}
	}
	if len(sources) != 0 || len(pages) != 0 {
		state.issued[callID] = ruleDeliveryReceipt{textDigest: ruleDigest(text), sources: sources, pages: pages}
	}
}

func (state *activeRuleScope) decidingRequest(messages []flprovider.Message) {
	if state == nil {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	state.requestRules = map[string]string{}
	state.batchBytes = 0
	clear(state.batchSources)
	if len(state.issued) == 0 && len(state.initial) == 0 {
		return
	}
	retained := map[string]ruleDeliveryReceipt{}
	for _, m := range messages {
		if m.Role == flprovider.RoleUser && len(state.initial) > 0 {
			// Match only the exact host-issued record, not paths in user text or
			// a compaction summary. Unknown renderings fall back to tool delivery.
			for line := range strings.SplitSeq(m.Text, "\n") {
				if !strings.HasPrefix(line, `{"kind":"flower_rule_documents"`) {
					continue
				}
				if doc, ok := state.initial[ruleDigest([]byte(line))]; ok {
					if doc.SameAs != "" {
						state.requestRules[doc.Source] = state.requestRules[doc.SameAs]
					} else {
						state.requestRules[doc.Source] = doc.Body
					}
				}
			}
		}
		if m.Role != flprovider.RoleTool || m.ToolResult == nil {
			continue
		}
		v := m.ToolResult
		if receipt, ok := state.issued[v.CallID]; ok && ruleDigest([]byte(v.Text)) == receipt.textDigest {
			for _, page := range receipt.pages {
				state.observePage(page)
			}
			receipt.pages = nil
			receipt.confirmed = true
			if len(receipt.sources) > 0 {
				retained[v.CallID] = receipt
			}
			for path, digest := range receipt.sources {
				state.requestRules[path] = digest
			}
		}
	}
	for id, receipt := range state.issued {
		if _, ok := retained[id]; !ok && !receipt.confirmed {
			for path, digest := range receipt.sources {
				state.missed[path] = digest
			}
		}
	}
	state.issued = retained
}

func (state *activeRuleScope) observePage(page *FileReadResult) {
	if page == nil || page.rulePath == "" {
		return
	}
	progress := state.pages[page.rulePath]
	if page.LineOffset == 1 {
		progress = ruleReadProgress{1, sha256.New()}
	}
	if progress.next != page.LineOffset || progress.digest == nil {
		return
	}
	_, _ = io.WriteString(progress.digest, page.Content)
	if page.EOF {
		state.explicit[page.rulePath] = fmt.Sprintf("%x", progress.digest.Sum(nil))
		delete(state.pages, page.rulePath)
	} else {
		progress.next = page.NextOffset
		state.pages[page.rulePath] = progress
	}
}

func (r *run) targetRuleDiscovery(ctx context.Context, dir string) (promptRepoRuleDiscovery, error) {
	if r.isolatedAutomation {
		return promptRepoRuleDiscovery{}, nil
	}
	for {
		_, err := os.Stat(dir)
		if err == nil {
			break
		}
		if !errors.Is(err, os.ErrNotExist) || filepath.Dir(dir) == dir {
			return promptRepoRuleDiscovery{}, err
		}
		dir = filepath.Dir(dir)
	}
	return r.collectPromptRepoRuleFiles(ctx, dir)
}

func (r *run) nearbyRuleDocuments(ctx context.Context, dir string) ([]ruleDocument, error) {
	return r.ruleDocumentsForRead(ctx, dir, 2400)
}

func (r *run) ruleDocumentsForRead(ctx context.Context, dir string, budget int) ([]ruleDocument, error) {
	if r.ruleScope == nil {
		return nil, nil
	}
	discovery, err := r.targetRuleDiscovery(ctx, dir)
	if err != nil {
		return nil, err
	}
	return r.projectDocuments(ctx, discovery, budget), nil
}

func (r *run) checkWriteRules(ctx context.Context, dir string) error {
	return r.checkRuleDirectories(ctx, []string{dir}, nil)
}

type ruleDeferral struct{ docs []ruleDocument }

func (d *ruleDeferral) Error() string {
	return "Project rules require a new editing decision; no files changed."
}

func rejectMixedRuleEdit(source, dir string, targets []string) error {
	if !slices.Contains(targets, source) {
		return nil
	}
	for _, target := range targets {
		if target != source && !slices.Contains(promptRepoRuleCandidateNames, filepath.Base(target)) && taskPathWithin(target, dir) {
			return errors.New("submit the project rule change separately from edits within its scope; no files changed")
		}
	}
	return nil
}

func (r *run) checkRuleDirectories(ctx context.Context, dirs, targets []string) error {
	if r.ruleScope == nil {
		return nil
	}
	var sources []promptRepoRuleFile
	for _, target := range targets {
		if slices.Contains(promptRepoRuleCandidateNames, filepath.Base(target)) {
			if err := rejectMixedRuleEdit(target, filepath.Dir(target), targets); err != nil {
				return err
			}
		}
	}
	seenPaths := map[string]bool{}
	var searched []string
	for _, dir := range dirs {
		discovery, err := r.targetRuleDiscovery(ctx, dir)
		if err != nil {
			return err
		}
		searched = append(searched, discovery.Directories...)
		for _, s := range discovery.Files {
			key := filepath.Join(s.CanonicalDir, filepath.Base(s.Path))
			if !seenPaths[key] {
				seenPaths[key] = true
				sources = append(sources, s)
			}
		}
	}
	scope, err := r.fileScope(ctx)
	if err != nil {
		return err
	}
	deferred := &ruleDeferral{}
	for _, directory := range searched {
		for _, name := range promptRepoRuleCandidateNames {
			path := filepath.Join(directory, name)
			if !seenPaths[path] {
				if prior := r.ruleScope.known(path); prior != "" && prior != removedRule {
					deferred.docs = append(deferred.docs, ruleDocument{Scope: directory, Source: path, Status: removedRule})
				}
				seenPaths[path] = true
			}
		}
	}
	remaining := projectRuleBudget
	equivalent := map[[2]string]string{}
	for _, source := range sources {
		if source.ReadError != "" {
			return fmt.Errorf("rule source %q is unavailable; no changes made", source.Path)
		}
		file, err := scope.Registry.OpenRead(source.Path)
		if err != nil {
			return err
		}
		if err := rejectMixedRuleEdit(file.Name(), source.CanonicalDir, targets); err != nil {
			_ = file.Close()
			return err
		}
		digest := sha256.New()
		// Keep at most the delivery budget while hashing the whole current source.
		var body bytes.Buffer
		n, err := io.Copy(io.MultiWriter(digest, &body), io.LimitReader(file, int64(remaining)+1))
		size := n
		if err == nil && n > int64(remaining) {
			var rest int64
			rest, err = io.Copy(digest, io.LimitReader(file, int64(maxFileReadScanBytes)+1-n))
			size += rest
		}
		_ = file.Close()
		if err != nil {
			return err
		}
		seen := r.ruleScope.known(filepath.Join(source.CanonicalDir, filepath.Base(source.Path)))
		if size > maxFileReadScanBytes {
			return fmt.Errorf("no changes made: rule source %q exceeds the %d-byte file_read scan limit", source.Path, maxFileReadScanBytes)
		}
		version := fmt.Sprintf("%x", digest.Sum(nil))
		if seen == version {
			continue
		}
		doc := ruleDocument{Scope: source.CanonicalDir, Source: filepath.Join(source.CanonicalDir, filepath.Base(source.Path)), Status: "read from line 1"}
		key := [2]string{source.CanonicalDir, version}
		if prior := equivalent[key]; prior != "" {
			doc.Status, doc.SameAs = "complete", prior
		} else if size <= int64(remaining) {
			if !utf8.Valid(body.Bytes()) || bytes.IndexByte(body.Bytes(), 0) >= 0 {
				return fmt.Errorf("rule source %q is not UTF-8 text; no changes made", source.Path)
			}
			doc.Status, doc.Body = "complete", body.String()
			equivalent[key] = doc.Source
			remaining -= int(size)
		}
		deferred.docs = append(deferred.docs, doc)
	}
	if len(deferred.docs) > 0 {
		return deferred
	}
	return ctx.Err()
}
