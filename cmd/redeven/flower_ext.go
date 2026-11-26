package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const flowerExtHelp = `Usage: redeven flower ext <query|change> --origin <Env App URL> --target <environment ID> [--session-file <path>]
Use the stable Local Environment public ID for a Local UI entry (not env_local), or the admitted endpoint ID for a remote entry.
Read one JSON action from stdin. Print the versioned JSON response. Use HTTPS or explicit HTTP loopback.
query: list (kind: plugin|skill|mcp), status (operation_id), skill_read (name).
change: prepare, commit, catalog_fetch, plugin_set_enabled, mcp_save, mcp_check, skill_create, skill_edit, skill_import.
Examples (stdin): {"action":"list","kind":"skill"}; {"action":"prepare","request_id":"my-install-1","directory":"/absolute/plugin"}.
For a protected entry supply an explicitly provisioned private JSON file {"origin":"https://...","cookie":"name=value"}.
No browser credential discovery, target fallback, redirects, or automatic write retries. On an unknown result, query before retrying.
`

func (c *cli) flowerExtCmd(args []string) int {
	if len(args) == 0 || isHelpToken(args[0]) || len(args) > 0 && args[0] == "ext" && (len(args) == 1 || isHelpToken(args[1])) {
		writeText(c.stdout, flowerExtHelp)
		return 0
	}
	if len(args) < 2 || args[0] != "ext" || (args[1] != "query" && args[1] != "change") {
		writeText(c.stderr, flowerExtHelp)
		return 2
	}
	fs := newCLIFlagSet("flower ext " + args[1])
	origin := fs.String("origin", "", "Exact Env App origin")
	target := fs.String("target", "", "Expected endpoint ID")
	file := fs.String("session-file", "", "Origin-bound session credential file")
	if e := parseCommandFlags(fs, args[2:]); e != nil || fs.NArg() != 0 {
		writeText(c.stderr, flowerExtHelp)
		return 2
	}
	u, e := url.Parse(*origin)
	if e != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" && u.Path != "/" || (*target) == "" || (u.Scheme != "https" && !(u.Scheme == "http" && (net.ParseIP(u.Hostname()).IsLoopback() || u.Hostname() == "localhost"))) {
		writeText(c.stderr, "An exact HTTPS or loopback origin and target are required.\n")
		return 2
	}
	base := u.Scheme + "://" + u.Host
	b, e := io.ReadAll(io.LimitReader(c.stdin, (96<<10)+1))
	var input struct {
		Action string `json:"action"`
	}
	if e != nil || len(b) > 96<<10 || json.Unmarshal(b, &input) != nil || input.Action == "" {
		writeText(c.stderr, "Invalid extension request JSON.\n")
		return 2
	}
	req, e := http.NewRequest(http.MethodPost, base+"/_redeven_proxy/api/ai/extensions/"+args[1], bytes.NewReader(b))
	if e != nil {
		return 2
	}
	req.Header.Set("Origin", base)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Redeven-Extension-Target", *target)
	if *file != "" {
		f, e := os.Open(*file)
		if e != nil {
			writeText(c.stderr, "Cannot open session file.\n")
			return 2
		}
		defer f.Close()
		st, e := f.Stat()
		var session struct{ Origin, Cookie string }
		if e != nil || !st.Mode().IsRegular() || st.Mode().Perm()&0077 != 0 || st.Size() > 16384 || json.NewDecoder(io.LimitReader(f, 16384)).Decode(&session) != nil || session.Origin != base || session.Cookie == "" || strings.ContainsAny(session.Cookie, "\r\n") {
			writeText(c.stderr, "Expected an origin-bound private session file.\n")
			return 2
		}
		req.Header.Set("Cookie", session.Cookie)
	}
	client := &http.Client{Timeout: 90 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, e := client.Do(req)
	if e != nil {
		writeText(c.stderr, "No confirmed response; query the original operation before retrying.\n")
		return 1
	}
	defer resp.Body.Close()
	raw, e := io.ReadAll(io.LimitReader(resp.Body, (4<<20)+1))
	var result struct {
		OK   bool
		Data struct{ Target, Schema, Action string }
	}
	if e != nil || len(raw) > 4<<20 || json.Unmarshal(raw, &result) != nil {
		fmt.Fprintf(c.stderr, "No valid extension receipt (HTTP %d); check access and query before retrying.\n", resp.StatusCode)
		return 1
	}
	if !result.OK || resp.StatusCode != 200 {
		fmt.Fprintf(c.stderr, "No confirmed extension receipt (HTTP %d); check the original target before retrying.\n", resp.StatusCode)
		return 1
	}
	if result.Data.Target != *target || result.Data.Schema != "flower.extensions.v1" || result.Data.Action != input.Action {
		writeText(c.stderr, "Unexpected extension receipt; check the original target.\n")
		return 1
	}
	fmt.Fprintln(c.stdout, string(raw))
	return 0
}
