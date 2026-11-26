package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func TestFlowerExtensionCLIReceiptAndRedirectBoundary(t *testing.T) {
	var redirected atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { redirected.Add(1) }))
	defer other.Close()
	for _, mode := range []string{"ok", "redirect", "target", "html", "error", "action", "private"} {
		t.Run(mode, func(t *testing.T) {
			var hits atomic.Int32
			s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				hits.Add(1)
				if r.Header.Get("Cookie") != "test=sample" || r.Header.Get("X-Redeven-Extension-Target") != "expected" {
					t.Error("missing bound request")
				}
				switch mode {
				case "redirect":
					http.Redirect(w, r, other.URL, 307)
				case "target":
					fmt.Fprint(w, `{"ok":true,"data":{"schema":"flower.extensions.v1","target":"elsewhere","action":"list"}}`)
				case "action":
					fmt.Fprint(w, `{"ok":true,"data":{"schema":"flower.extensions.v1","target":"expected","action":"commit"}}`)
				case "error":
					http.Error(w, `{"error":"PRIVATE_DIAGNOSTIC"}`, 400)
				case "html":
					fmt.Fprint(w, "<html>unlock</html>")
				default:
					fmt.Fprint(w, `{"ok":true,"data":{"schema":"flower.extensions.v1","target":"expected","action":"list"}}`)
				}
			}))
			defer s.Close()
			file := filepath.Join(t.TempDir(), "session.json")
			if e := os.WriteFile(file, []byte(fmt.Sprintf(`{"origin":%q,"cookie":"test=sample"}`, s.URL)), 0600); e != nil {
				t.Fatal(e)
			}
			if mode == "private" {
				if e := os.Chmod(file, 0644); e != nil {
					t.Fatal(e)
				}
			}
			code, out, errout := runCLITestWithStdin(t, `{"action":"list","kind":"mcp"}`, "flower", "ext", "query", "--origin", s.URL, "--target", "expected", "--session-file", file)
			if (code == 0) != (mode == "ok") || strings.Contains(out+errout, "PRIVATE_DIAGNOSTIC") || strings.Contains(out+errout, "test=sample") || redirected.Load() != 0 || (mode == "private") != (hits.Load() == 0) {
				t.Fatal(code, out, errout)
			}
		})
	}
}
