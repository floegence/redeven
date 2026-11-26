package ai

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"

	"github.com/floegence/redeven/internal/ai/agentplugins"
)

// Use the same bounded pinned public archive reader as Agent Plugins, not the
// settings-only importer's credential or git fallback paths. The manager owns
// the destination, conflict check and persisted source record for both clients.
func (m *skillManager) importPinned(ctx context.Context, client *http.Client, source agentplugins.Source) (SkillGitHubImportResult, error) {
	var empty SkillGitHubImportResult
	tmp, e := os.MkdirTemp("", "redeven-pinned-skill-*")
	if e != nil {
		return empty, e
	}
	defer os.RemoveAll(tmp)
	dir := filepath.Join(tmp, "skill")
	resolved, e := agentplugins.Fetch(ctx, client, source, dir)
	if e != nil {
		return empty, e
	}
	if resolved.Commit != source.Commit {
		return empty, errors.New("source_commit_mismatch")
	}
	meta, _, e := parseSkillFile(filepath.Join(dir, "SKILL.md"), "user")
	if e != nil || meta.Name != filepath.Base(source.Path) || !skillNameRE.MatchString(meta.Name) {
		return empty, errors.New("invalid_skill_identity")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if e = ctx.Err(); e != nil {
		return empty, e
	}
	root, e := m.scopeRootLocked("user")
	if e != nil {
		return empty, e
	}
	target := filepath.Join(root, meta.Name)
	return m.installResolvedSkillsLocked([]SkillGitHubResolvedSkill{{Name: meta.Name, Scope: "user", Repo: source.Repository, Ref: source.Ref, RepoPath: source.Path, TargetDir: target, TargetSkillPath: filepath.Join(target, "SKILL.md")}}, map[string]string{source.Path: dir}, "zip", resolved.Commit, false)
}

// Only managed manual skills have editable bodies. Preserve the existing
// frontmatter, identity and supporting files, and never follow a skill symlink.
func (m *skillManager) manualBody(name, expected, body string, edit bool) (map[string]any, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !skillNameRE.MatchString(name) {
		return nil, errors.New("invalid_skill_name")
	}
	rootPath, e := m.scopeRootLocked("user")
	if e != nil {
		return nil, e
	}
	file := filepath.Join(rootPath, name, "SKILL.md")
	if m.sources[file].SourceType != SkillSourceTypeLocalManual {
		return nil, errors.New("not_a_managed_manual_skill")
	}
	root, e := os.OpenRoot(rootPath)
	if e != nil {
		return nil, e
	}
	defer root.Close()
	st, e := root.Lstat(name)
	if e != nil || !st.IsDir() {
		return nil, errors.New("invalid_skill_directory")
	}
	dir, e := root.OpenRoot(name)
	if e != nil {
		return nil, e
	}
	defer dir.Close()
	st, e = dir.Lstat("SKILL.md")
	if e != nil || !st.Mode().IsRegular() {
		return nil, errors.New("invalid_skill_file")
	}
	f, e := dir.Open("SKILL.md")
	if e != nil {
		return nil, e
	}
	defer f.Close()
	opened, e := f.Stat()
	if e != nil || !os.SameFile(opened, st) {
		return nil, errors.New("skill_content_changed")
	}
	p, e := io.ReadAll(io.LimitReader(f, (96<<10)+1))
	if e != nil || len(p) > 96<<10 {
		return nil, errors.New("skill_file_unavailable")
	}
	meta, text, e := parseSkillContent(file, "user", string(p))
	if e != nil || meta.Name != name {
		return nil, errors.New("invalid_skill_identity")
	}
	hash := sha256.Sum256(p)
	digest := hex.EncodeToString(hash[:])
	if edit {
		if digest != expected {
			return nil, errors.New("skill_content_changed")
		}
		// Keep original frontmatter bytes (including CRLF and YAML block indentation).
		lines := bytes.SplitAfter(p, []byte("\n"))
		end := 0
		found := false
		for index, line := range lines {
			end += len(line)
			if index > 0 && bytes.Equal(bytes.TrimSpace(line), []byte("---")) {
				found = true
				break
			}
		}
		if !found {
			return nil, errors.New("invalid_skill_frontmatter")
		}
		p = append(p[:end:end], []byte("\n"+body+"\n")...)
		if len(p) > 96<<10 {
			return nil, errors.New("skill_file_too_large")
		}
		tmp := ".edit-" + rand.Text()
		w, e := dir.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return nil, e
		}
		defer dir.Remove(tmp)
		_, e = w.Write(p)
		ce := w.Close()
		if e != nil || ce != nil {
			return nil, errors.New("skill_write_failed")
		}
		current, e := dir.Lstat("SKILL.md")
		if e != nil || !os.SameFile(current, opened) || current.Size() != opened.Size() || !current.ModTime().Equal(opened.ModTime()) {
			return nil, errors.New("skill_content_changed")
		}
		if e = dir.Rename(tmp, "SKILL.md"); e != nil {
			return nil, e
		}
		hash = sha256.Sum256(p)
		digest = hex.EncodeToString(hash[:])
		if e = m.discoverLocked(context.Background()); e != nil {
			return nil, e
		}
		text = body
	}
	return map[string]any{"name": name, "body": text, "digest": digest}, nil
}
