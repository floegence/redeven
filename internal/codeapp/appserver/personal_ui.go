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
	"strings"
	"time"

	"github.com/floegence/redeven/internal/storagecontract"
)

const personalUIPath = "/_redeven_proxy/api/personal-ui"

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
	var patch struct {
		Section  string          `json:"section"`
		Revision *int64          `json:"revision"`
		Value    json.RawMessage `json:"value"`
	}
	if r.Method == http.MethodPut {
		if decodeNotesJSON(http.MaxBytesReader(w, r.Body, 15<<20), &patch) != nil || patch.Revision == nil || *patch.Revision < 0 || len(patch.Value) == 0 || patch.Value[0] != '{' {
			http.Error(w, "invalid personal UI update", 400)
			return
		}
		switch patch.Section {
		case "activity", "workbench":
			var bar struct {
				Hidden []string `json:"hidden"`
				Order  []string `json:"order"`
				Pins   []string `json:"pins"`
			}
			if decodeNotesJSON(bytes.NewReader(patch.Value), &bar) != nil || !validBarIDs(bar.Hidden, false) || !validBarIDs(bar.Order, false) || !validBarIDs(bar.Pins, true) {
				http.Error(w, "invalid navigation placement", 400)
				return
			}
		case "shell", "terminal":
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
	state := map[string]personalUIEntry{}
	raw, err := os.ReadFile(path)
	if err == nil {
		if json.Unmarshal(raw, &state) != nil || state == nil {
			http.Error(w, "unreadable personal UI settings", 500)
			return
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		http.Error(w, "personal UI settings unavailable", 500)
		return
	}
	if r.Method == http.MethodPut {
		if state[patch.Section].Revision != *patch.Revision {
			http.Error(w, "personal UI settings changed", 409)
			return
		}
		state[patch.Section] = personalUIEntry{*patch.Revision + 1, patch.Value}
		raw, err = json.Marshal(state)
		if err == nil {
			err = savePersonalUI(root, path, raw)
		}
		if err != nil {
			http.Error(w, "personal UI settings not saved", 500)
			return
		}
	}
	etag := fmt.Sprintf(`"%x"`, sha256.Sum256(raw))
	w.Header().Set("ETag", etag)
	if r.Method == http.MethodGet && r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(304)
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: state})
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
