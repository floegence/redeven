package ai

import (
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

	flruntime "github.com/floegence/floret/v7/runtime"
)

const turnRuleKind = "flower_rule_documents"

type ruleDocument struct {
	Source string `json:"source"`
	Scope  string `json:"scope"`
	Status string `json:"status"`
	Body   string `json:"body,omitempty"`
	SameAs string `json:"same_as,omitempty"`
}

func (r *run) projectDocuments(discovery promptRepoRuleDiscovery, budget int) []ruleDocument {
	var docs []ruleDocument
	scope, err := r.runPathScope()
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
						readLimit = max(limit, 48<<10)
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
	workspace := collectPromptWorkspaceContext(ctx, r, permission)
	snapshot, err := r.modelContextFromWorkspace(ctx, permission, time.Now, workspace)
	if err != nil {
		return err
	}
	input.ModelContextSnapshot = snapshot
	if r.pluginFlower != nil || r.isolatedAutomation {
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
	docs = append(docs, r.projectDocuments(workspace.RepoRules, 48<<10)...)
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
	mu      sync.Mutex
	visible map[string]string
	pending map[string]string
	pages   map[string]ruleReadProgress
}

func newActiveRuleScope(items []flruntime.MessageContextItem) *activeRuleScope {
	state := &activeRuleScope{visible: map[string]string{}, pending: map[string]string{}, pages: map[string]ruleReadProgress{}}
	for _, item := range items {
		if doc, ok := parseRuleContextItem(item); ok && doc.Status == "complete" && filepath.IsAbs(doc.Source) {
			state.remember(doc, state.visible)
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

func (state *activeRuleScope) advance() {
	if state == nil {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	for path, digest := range state.pending {
		state.visible[path] = digest
	}
	clear(state.pending)
}

func (state *activeRuleScope) known(path string) string {
	state.mu.Lock()
	defer state.mu.Unlock()
	return state.visible[path]
}

func (state *activeRuleScope) observe(docs []ruleDocument, page *FileReadResult) {
	if state == nil {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	for _, doc := range docs {
		if doc.Status == "complete" {
			state.remember(doc, state.pending)
		}
	}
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
		state.pending[page.rulePath] = fmt.Sprintf("%x", progress.digest.Sum(nil))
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
	if r.ruleScope == nil {
		return nil, nil
	}
	discovery, err := r.targetRuleDiscovery(ctx, dir)
	if err != nil {
		return nil, err
	}
	return r.projectDocuments(discovery, 2400), nil
}

func (r *run) checkWriteRules(ctx context.Context, dir string) error {
	if r.ruleScope == nil {
		return nil
	}
	discovery, err := r.targetRuleDiscovery(ctx, dir)
	if err != nil {
		return err
	}
	scope, err := r.runPathScope()
	if err != nil {
		return err
	}
	for _, source := range discovery.Files {
		if source.ReadError != "" {
			return fmt.Errorf("rule source %q is unavailable; no changes made", source.Path)
		}
		file, err := scope.Registry.OpenRead(source.Path)
		if err != nil {
			return err
		}
		digest := sha256.New()
		size, err := io.Copy(digest, io.LimitReader(file, maxFileReadScanBytes+1))
		_ = file.Close()
		if err != nil {
			return err
		}
		seen := r.ruleScope.known(filepath.Join(source.CanonicalDir, filepath.Base(source.Path)))
		if size > maxFileReadScanBytes {
			return fmt.Errorf("no changes made: rule source %q exceeds the %d-byte file_read scan limit", source.Path, maxFileReadScanBytes)
		}
		if seen != fmt.Sprintf("%x", digest.Sum(nil)) {
			return fmt.Errorf("no changes made: read the complete current rule source %q with file_read, then reconsider the edit", source.Path)
		}
	}
	return ctx.Err()
}
