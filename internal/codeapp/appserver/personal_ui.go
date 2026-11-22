package appserver

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/storagecontract"
)

const personalUIPath = "/_redeven_proxy/api/personal-ui"

var browserAppearanceID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

type personalUIEntry struct {
	Revision int64           `json:"revision"`
	Value    json.RawMessage `json:"value"`
}

func (g *Server) handlePersonalUI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	perm := requiredPermissionRead
	if r.Method == http.MethodPut {
		perm = requiredPermissionWrite
	} else if r.Method != http.MethodGet {
		w.WriteHeader(405)
		return
	}
	meta, ok := g.requirePermission(w, r, perm)
	if !ok {
		return
	}
	identity := []string{meta.NamespacePublicID, meta.EndpointID, meta.UserPublicID}
	for _, part := range identity {
		if strings.TrimSpace(part) == "" {
			http.Error(w, "missing authenticated identity", 403)
			return
		}
	}
	key, _ := json.Marshal(identity)
	root := storagecontract.LocationPath(g.stateDir, "personal-ui")
	path := filepath.Join(root, fmt.Sprintf("%x.json", sha256.Sum256(key)))
	client := ""
	if r.URL.Path != personalUIPath {
		client = strings.TrimPrefix(r.URL.Path, personalUIPath+"/client/")
		if client == "desktop" {
			route, local := localUIRouteFromRequest(r)
			if !local || !route.privateWindowTransport {
				http.Error(w, "private Desktop bridge required", 403)
				return
			}
		}
		if client != "desktop" && client != "environment" && !browserAppearanceID.MatchString(client) {
			http.NotFound(w, r)
			return
		}
	}
	var patch struct {
		Section  string          `json:"section"`
		Revision *int64          `json:"revision"`
		Value    json.RawMessage `json:"value"`
	}
	if r.Method == http.MethodPut {
		if decodeStrictJSON(http.MaxBytesReader(w, r.Body, 15<<20), &patch) != nil || patch.Revision == nil || *patch.Revision < 0 || len(patch.Value) == 0 || patch.Value[0] != '{' {
			http.Error(w, "invalid personal UI update", 400)
			return
		}
		if client == "desktop" && patch.Section != "shell" {
			http.Error(w, "expected shell appearance", 400)
			return
		}
		switch patch.Section {
		case "activity", "workbench":
			var bar struct {
				Hidden []string `json:"hidden"`
				Order  []string `json:"order"`
				Pins   []string `json:"pins"`
			}
			if decodeStrictJSON(bytes.NewReader(patch.Value), &bar) != nil || !validBarIDs(bar.Hidden, false) || !validBarIDs(bar.Order, false) || !validBarIDs(bar.Pins, true) {
				http.Error(w, "invalid navigation placement", 400)
				return
			}
		case "shell", "terminal":
			if client == "environment" && patch.Section == "shell" {
				http.Error(w, "shell appearance is client-owned", 400)
				return
			}
			if g.themeCommandRuntime == nil {
				http.Error(w, "theme validator unavailable", 503)
				return
			}
			node, command, err := g.themeCommandRuntime(g.stateDir)
			if err != nil {
				http.Error(w, "theme validator unavailable", 503)
				return
			}
			ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
			defer cancel()
			child := exec.CommandContext(ctx, node, command, "validate-library", patch.Section)
			child.Stdin = bytes.NewReader(patch.Value)
			if err := child.Run(); err != nil {
				http.Error(w, "could not validate theme library", 422)
				return
			}
		default:
			http.Error(w, "unknown preference section", 400)
			return
		}
	}
	g.personalUIMu.Lock()
	defer g.personalUIMu.Unlock()
	state, err := readPersonalUI(path)
	if err != nil {
		http.Error(w, "personal UI settings unavailable", 500)
		return
	}
	stored := state
	if client != "" && client != "environment" {
		clientKey, _ := json.Marshal(append(identity, client))
		clientPath := filepath.Join(root, fmt.Sprintf("%x.json", sha256.Sum256(clientKey)))
		appearance, err := readPersonalUI(clientPath)
		if err != nil {
			http.Error(w, "client appearance unavailable", 500)
			return
		}
		stored = make(map[string]personalUIEntry, len(state))
		for section, entry := range state {
			stored[section] = entry
		}
		if entry, ok := appearance["shell"]; ok {
			state["shell"] = entry
		} else if legacy, ok := state["shell"]; ok {
			state["shell"] = personalUIEntry{0, legacy.Value}
		}
		if patch.Section == "shell" {
			path, stored = clientPath, appearance
		}
	}
	var raw []byte
	if r.Method == http.MethodPut {
		if state[patch.Section].Revision != *patch.Revision {
			http.Error(w, "personal UI settings changed", 409)
			return
		}
		state[patch.Section] = personalUIEntry{*patch.Revision + 1, patch.Value}
		stored[patch.Section] = state[patch.Section]
		raw, err = json.Marshal(stored)
		if err == nil {
			err = savePersonalUI(root, path, raw)
		}
		if err != nil {
			http.Error(w, "personal UI settings not saved", 500)
			return
		}
	}
	if client == "environment" {
		delete(state, "shell")
	}
	if client == "desktop" {
		for section := range state {
			if section != "shell" {
				delete(state, section)
			}
		}
	}
	raw, _ = json.Marshal(state)
	etag := fmt.Sprintf(`"%x"`, sha256.Sum256(raw))
	w.Header().Set("ETag", etag)
	if r.Method == http.MethodGet && r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(304)
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: state})
}

func readPersonalUI(path string) (map[string]personalUIEntry, error) {
	state := map[string]personalUIEntry{}
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return state, nil
	}
	if err == nil {
		err = json.Unmarshal(raw, &state)
	}
	if state == nil && err == nil {
		err = errors.New("invalid personal UI state")
	}
	return state, err
}

func validBarIDs(ids []string, pins bool) bool {
	if ids == nil || len(ids) > 1024 {
		return false
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if id == "" || len(id) > 512 || strings.TrimSpace(id) != id || seen[id] || (pins && !strings.HasPrefix(id, "instance:")) {
			return false
		}
		seen[id] = true
	}
	return true
}

func savePersonalUI(root, path string, raw []byte) error {
	if err := os.MkdirAll(root, 0700); err != nil {
		return err
	}
	file, err := os.CreateTemp(root, ".settings-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err = file.Write(raw); err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(file.Name(), path)
}
