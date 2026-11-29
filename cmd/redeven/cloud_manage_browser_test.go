package main

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// Opt-in browser qualification uses the production owner page and HTTP/socket
// boundary. State responses deliberately exercise approval and transport faults.
func TestCloudManagementBrowserRecoveryExits(t *testing.T) {
	if os.Getenv("REDEVEN_CLOUD_MANAGE_BROWSER") != "1" {
		t.Skip("set REDEVEN_CLOUD_MANAGE_BROWSER=1 for browser qualification")
	}
	module, err := filepath.Abs("../../internal/envapp/ui_src/node_modules/playwright/index.mjs")
	if err != nil {
		t.Fatal(err)
	}
	t.Chdir(t.TempDir())
	socket := "owner.sock"
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	id := ""
	state := "awaiting_confirmation"
	var unbound atomic.Bool
	owner := &http.Server{ReadHeaderTimeout: time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/v2/cloud-link" {
			if unbound.Load() {
				_, _ = io.WriteString(w,
					`{"ok":true,"data":{"binding":{"state":"unbound","route_revision":0},"runtime_service":{"gateway_memberships":[{"gateway_name":"Independent Gateway","attachment_id":"offline","phase":"joined"}]}}}`)
				return
			}

			_, _ = io.WriteString(w, `{"ok":true,"data":{"binding":{"cloud_origin":"https://cloud.example","env_public_id":"env_studio","access_point_origin":"https://region.example","local_environment_public_id":"local_studio","cloud":{"association_revision":1,"enabled":true,"approval_state":"revoked","reason_code":"AUTHORIZATION_REVOKED","connection_state":"retrying","route":{"kind":"gateway","attachment_id":"missing"},"route_revision":3,"next_attempt_at_unix_ms":2000000000000}},"runtime_service":{"gateway_memberships":[]}}}`)
			return
		}
		if r.URL.Path == "/v2/cloud/route/preflight" {
			var req struct {
				ID               string `json:"operation_id"`
				ExpectedRevision int64  `json:"expected_route_revision"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			id = req.ID
			if unbound.Load() && req.ExpectedRevision != 0 {
				http.Error(w, "wrong initial revision", 400)
				return
			}
		}
		if r.URL.Path == "/v2/cloud/route/commit" {
			state = "committed"
			http.Error(w, "lost response", http.StatusServiceUnavailable)
			return
		}
		if strings.Contains(r.URL.Path, "/operations/") || r.URL.Path == "/v2/cloud/route/preflight" {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "data": map[string]any{"operation_id": id, "state": state}})
			return
		}
		_, _ = io.WriteString(w, `{"ok":true,"data":{}}`)
	})}
	go func() { _ = owner.Serve(listener) }()
	defer owner.Close()
	server := httptest.NewUnstartedServer(nil)
	origin := "http://" + server.Listener.Addr().String()
	server.Config.Handler = cloudManagementHandler(socket, origin, "browser-owner-token")
	server.Start()
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, "node", "--input-type=module")
	command.Env = append(os.Environ(), "CLOUD_MANAGE_URL="+origin+"/#browser-owner-token", "CLOUD_MANAGE_PLAYWRIGHT="+module)
	command.Stdin = strings.NewReader(`
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.CLOUD_MANAGE_PLAYWRIGHT);
const browser=await chromium.launch({headless:true});
try {
 const page=await browser.newPage();
 await page.goto(process.env.CLOUD_MANAGE_URL);
 await page.getByText(/Approval: revoked/).waitFor();
 assert.equal(new URL(page.url()).hash,'');
 assert.equal(await page.getByRole('link',{name:'Manage approval'}).getAttribute('href'),'https://cloud.example/environments/env_studio/access');
 assert.equal(await page.getByRole('button',{name:'Retry connection'}).isEnabled(),true);
 assert.equal(await page.getByRole('button',{name:'Disconnect Cloud'}).isEnabled(),true);
 assert.match(await page.locator('#next').innerText(),/Next attempt/);
 await page.locator('#route').selectOption('direct');await page.getByRole('button',{name:'Verify route',exact:true}).click();
 await page.getByRole('button',{name:'Confirm reconnection',exact:true}).waitFor();
 await page.waitForFunction(()=>!document.querySelector('#confirm').disabled);
 const original=await page.locator('#operation').inputValue();assert.match(original,/^[A-Za-z0-9_-]{43}$/);
 page.on('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Confirm reconnection',exact:true}).click();
 await page.getByRole('status').getByText(/Request could not be confirmed/).waitFor();
 assert.equal(await page.locator('#operation').inputValue(),original);
 await page.getByRole('button',{name:'Query result'}).click();
 await page.getByRole('status').getByText(/committed/).waitFor();
 await page.getByRole('button',{name:'Cancel pending change'}).click();
 assert.match(await page.getByRole('status').innerText(),/committed/);
 await page.getByRole('button',{name:'Review current route'}).click();
 await page.waitForFunction(()=>!document.querySelector('#verify').disabled);
 await page.getByRole('button',{name:'Refresh',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('#retry').disabled);
 assert.equal(await page.getByRole('button',{name:'Retry connection'}).isEnabled(),true);
 console.log('PASS owner browser: revoked approval, missing Gateway, original operation, unknown commit, committed cancellation, review and exit');
} finally {await browser.close();}
`)
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("browser qualification: %v\n%s", err, output)
	} else {
		t.Log(string(output))
	}
	unbound.Store(true)
	command = exec.CommandContext(ctx, "node", "--input-type=module")
	command.Env = append(os.Environ(), "CLOUD_MANAGE_URL="+origin+"/#browser-owner-token", "CLOUD_MANAGE_PLAYWRIGHT="+module)
	command.Stdin = strings.NewReader(`
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.CLOUD_MANAGE_PLAYWRIGHT);
const browser=await chromium.launch({headless:true});
try {
 const page=await browser.newPage();await page.goto(process.env.CLOUD_MANAGE_URL);
 await page.getByText('This Runtime is not enrolled. Use a Cloud setup ticket.').waitFor();
 assert.equal(await page.getByRole('link',{name:'Manage approval'}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Retry connection'}).isEnabled(),false);
 assert.equal(await page.getByRole('button',{name:'Verify route',exact:true}).isEnabled(),true);
 await page.locator('#route').selectOption('offline');
 await page.getByRole('button',{name:'Verify route',exact:true}).click();
 await page.getByRole('status').getByText(/Operation /).waitFor();
 assert.match(await page.locator('#operation').inputValue(),/^[A-Za-z0-9_-]{43}$/);
 console.log('PASS unbound Runtime can prepare a Gateway route before initial Cloud enrollment');
} finally {await browser.close();}
`)
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("unbound route browser: %v\n%s", err, output)
	} else {
		t.Log(string(output))
	}

}
