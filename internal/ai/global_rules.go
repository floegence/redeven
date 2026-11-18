package ai

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/session"
)

const maxGlobalRulesBytes = 16 * 1024

var ErrGlobalRulesConflict = errors.New("global rules changed; reload the current version before saving")

type GlobalRulesDocument struct {
	Text     string `json:"text"`
	Revision string `json:"revision"`
}

func globalRulesDocument(text string) GlobalRulesDocument {
	return GlobalRulesDocument{Text: text, Revision: fmt.Sprintf("%x", sha256.Sum256([]byte(text)))}
}

func globalRulesDirectory(stateDir string, meta *session.Meta) (string, error) {
	scope := conversationPreferenceScope(meta)
	if stateDir == "" || scope.NamespacePublicID == "" || scope.EndpointID == "" || scope.UserPublicID == "" {
		return "", errors.New("personal rule scope unavailable")
	}
	identity, err := json.Marshal(scope)
	if err != nil {
		return "", err
	}
	return filepath.Join(stateDir, "flower-rules", fmt.Sprintf("%x", sha256.Sum256(identity))), nil
}

func validateGlobalRules(text string) error {
	if !utf8.ValidString(text) || strings.IndexByte(text, 0) >= 0 || len(text) > maxGlobalRulesBytes {
		return fmt.Errorf("global rules must be UTF-8 text within %d bytes", maxGlobalRulesBytes)
	}
	return nil
}

func openRuleDirectory(directory string, create bool) (*os.Root, error) {
	parent := filepath.Dir(directory)
	root, err := os.OpenRoot(filepath.Dir(parent))
	if err != nil {
		return nil, err
	}
	for _, name := range []string{filepath.Base(parent), filepath.Base(directory)} {
		if create {
			if err := root.Mkdir(name, 0700); err != nil && !errors.Is(err, os.ErrExist) {
				root.Close()
				return nil, err
			}
		}
		info, err := root.Lstat(name)
		if err != nil {
			root.Close()
			return nil, err
		}
		if !info.IsDir() {
			root.Close()
			return nil, errors.New("invalid personal rule directory")
		}
		child, err := root.OpenRoot(name)
		root.Close()
		if err != nil {
			return nil, err
		}
		opened, err := child.Stat(".")
		if err != nil || !os.SameFile(info, opened) {
			child.Close()
			return nil, errors.New("personal rule directory changed")
		}
		root = child
	}
	return root, nil
}

func readGlobalRules(directory string) (GlobalRulesDocument, error) {
	root, err := openRuleDirectory(directory, false)
	if errors.Is(err, os.ErrNotExist) {
		return globalRulesDocument(""), nil
	}
	if err != nil {
		return GlobalRulesDocument{}, err
	}
	defer root.Close()
	return readRuleDocument(root)
}

func readRuleDocument(root *os.Root) (GlobalRulesDocument, error) {
	info, err := root.Lstat("AGENTS.md")
	if errors.Is(err, os.ErrNotExist) {
		return globalRulesDocument(""), nil
	}
	if err != nil {
		return GlobalRulesDocument{}, err
	}
	if !info.Mode().IsRegular() {
		return GlobalRulesDocument{}, errors.New("invalid personal rule file")
	}
	file, err := root.Open("AGENTS.md")
	if err != nil {
		return GlobalRulesDocument{}, err
	}
	defer file.Close()
	opened, err := file.Stat()
	if err != nil || !os.SameFile(info, opened) {
		return GlobalRulesDocument{}, errors.New("personal rule file changed")
	}
	body, err := io.ReadAll(io.LimitReader(file, maxGlobalRulesBytes+1))
	if err != nil {
		return GlobalRulesDocument{}, err
	}
	text := string(body)
	if err := validateGlobalRules(text); err != nil {
		return GlobalRulesDocument{}, err
	}
	return globalRulesDocument(text), nil
}

func (s *Service) GlobalRules(meta *session.Meta) (GlobalRulesDocument, error) {
	if err := requireRead(meta); err != nil {
		return GlobalRulesDocument{}, err
	}
	dir, err := globalRulesDirectory(s.stateDir, meta)
	if err != nil {
		return GlobalRulesDocument{}, err
	}
	return readGlobalRules(dir)
}

func (s *Service) SaveGlobalRules(meta *session.Meta, revision, text string) (GlobalRulesDocument, error) {
	if err := requireRWX(meta); err != nil {
		return GlobalRulesDocument{}, err
	}
	if err := validateGlobalRules(text); err != nil {
		return GlobalRulesDocument{}, err
	}
	dir, err := globalRulesDirectory(s.stateDir, meta)
	if err != nil {
		return GlobalRulesDocument{}, err
	}
	s.globalRulesMu.Lock()
	defer s.globalRulesMu.Unlock()
	root, err := openRuleDirectory(dir, text != "")
	if errors.Is(err, os.ErrNotExist) && text == "" {
		empty := globalRulesDocument("")
		if revision != empty.Revision {
			return GlobalRulesDocument{}, ErrGlobalRulesConflict
		}
		return empty, nil
	}
	if err != nil {
		return GlobalRulesDocument{}, err
	}
	defer root.Close()
	current, err := readRuleDocument(root)
	if err != nil {
		return GlobalRulesDocument{}, err
	}
	if revision != current.Revision {
		return GlobalRulesDocument{}, ErrGlobalRulesConflict
	}
	if current.Text == text {
		return current, nil
	}
	if text == "" {
		return globalRulesDocument(text), root.Remove("AGENTS.md")
	}
	name := ".rules-" + rand.Text()
	file, err := root.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return GlobalRulesDocument{}, err
	}
	defer root.Remove(name)
	_, err = file.WriteString(text)
	if err == nil {
		err = file.Sync()
	}
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = root.Rename(name, "AGENTS.md")
	}
	return globalRulesDocument(text), err
}
