package appserver

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/session"
)

func newFSFileTestServer(t *testing.T, home string, meta session.Meta, policy *config.PermissionPolicy, coordinators ...gitruntime.FilesystemMutationCoordinator) (*Server, string) {
	t.Helper()

	cfgPath := writeTestConfig(t)
	if policy != nil {
		cfg, err := config.Load(cfgPath)
		if err != nil {
			t.Fatalf("config.Load: %v", err)
		}
		cfg.AgentHomeDir = home
		cfg.PermissionPolicy = policy
		if err := config.Save(cfgPath, cfg); err != nil {
			t.Fatalf("config.Save: %v", err)
		}
	}

	scope, err := newFSFileTestScope(home)
	if err != nil {
		t.Fatalf("newFSFileTestScope: %v", err)
	}

	var coordinator gitruntime.FilesystemMutationCoordinator
	if len(coordinators) > 0 {
		coordinator = coordinators[0]
	}
	channelID := "ch_fs_file_test"
	srv, err := New(Options{
		Backend:                       &stubBackend{},
		DistFS:                        fstest.MapFS{"env/index.html": {Data: []byte("<html>env</html>")}},
		ConfigPath:                    cfgPath,
		AgentHomeDir:                  home,
		FilesystemScope:               scope,
		FilesystemMutationCoordinator: coordinator,
		ResolveSessionMeta:            resolveMetaForTest(channelID, meta),
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	return srv, envOriginWithChannel(channelID)
}

func newFSFileTestScope(home string) (*filesystemscope.Registry, error) {
	return filesystemscope.NewRegistry(&config.Config{
		AgentHomeDir: home,
		FilesystemScope: &config.FilesystemScope{
			SchemaVersion: config.FilesystemScopeSchemaVersionV1,
			DefaultRootID: "home",
			Roots: []config.FilesystemRootPolicy{
				{
					ID:    "home",
					Label: "Home",
					Path:  home,
					Kind:  config.FilesystemRootHome,
					Permissions: config.FilesystemPermissionSet{
						Read:  true,
						Write: true,
					},
					System: true,
				},
			},
		},
	})
}

func fsFileResourcePath(path string) string {
	return localAPIFileEndpointPath + "?path=" + url.QueryEscape(path)
}

func performFSFileRequest(srv *Server, method string, target string, origin string, rangeHeader string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, fsFileResourcePath(target), nil)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	rr := httptest.NewRecorder()
	srv.serveHTTP(rr, req)
	return rr
}

func performFSAPIRequest(srv *Server, method string, target string, origin string, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	rr := httptest.NewRecorder()
	srv.serveHTTP(rr, req)
	return rr
}

func decodeFSAPIEnvelope(t *testing.T, rr *httptest.ResponseRecorder) struct {
	OK    bool            `json:"ok"`
	Error string          `json:"error"`
	Data  json.RawMessage `json:"data"`
} {
	t.Helper()
	var out struct {
		OK    bool            `json:"ok"`
		Error string          `json:"error"`
		Data  json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &out); err != nil {
		t.Fatalf("json.Unmarshal response: %v body=%s", err, rr.Body.String())
	}
	return out
}

func TestServerFSFileResourceServesRangeAndHead(t *testing.T) {
	t.Parallel()

	home := t.TempDir()
	mediaPath := filepath.Join(home, "clip.mp4")
	if err := os.WriteFile(mediaPath, []byte("0123456789abcdef"), 0o600); err != nil {
		t.Fatalf("os.WriteFile: %v", err)
	}

	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)

	getResp := performFSFileRequest(srv, http.MethodGet, mediaPath, origin, "")
	if getResp.Code != http.StatusOK {
		t.Fatalf("GET status = %d, want %d body=%s", getResp.Code, http.StatusOK, getResp.Body.String())
	}
	if ct := getResp.Header().Get("Content-Type"); !strings.HasPrefix(ct, "video/mp4") {
		t.Fatalf("Content-Type = %q, want video/mp4", ct)
	}
	if cache := getResp.Header().Get("Cache-Control"); cache != "private, no-store" {
		t.Fatalf("Cache-Control = %q, want private, no-store", cache)
	}
	if cors := getResp.Header().Get("Access-Control-Allow-Origin"); cors != "" {
		t.Fatalf("Access-Control-Allow-Origin = %q, want empty", cors)
	}
	if body := getResp.Body.String(); body != "0123456789abcdef" {
		t.Fatalf("GET body = %q", body)
	}

	headResp := performFSFileRequest(srv, http.MethodHead, mediaPath, origin, "")
	if headResp.Code != http.StatusOK {
		t.Fatalf("HEAD status = %d, want %d body=%s", headResp.Code, http.StatusOK, headResp.Body.String())
	}
	if headResp.Body.Len() != 0 {
		t.Fatalf("HEAD body length = %d, want 0", headResp.Body.Len())
	}
	if got := headResp.Header().Get("Content-Length"); got != "16" {
		t.Fatalf("HEAD Content-Length = %q, want 16", got)
	}

	rangeResp := performFSFileRequest(srv, http.MethodGet, mediaPath, origin, "bytes=2-5")
	if rangeResp.Code != http.StatusPartialContent {
		t.Fatalf("Range status = %d, want %d body=%s", rangeResp.Code, http.StatusPartialContent, rangeResp.Body.String())
	}
	if got := rangeResp.Header().Get("Content-Range"); got != "bytes 2-5/16" {
		t.Fatalf("Content-Range = %q, want bytes 2-5/16", got)
	}
	if got := rangeResp.Header().Get("Accept-Ranges"); got != "bytes" {
		t.Fatalf("Accept-Ranges = %q, want bytes", got)
	}
	if body := rangeResp.Body.String(); body != "2345" {
		t.Fatalf("Range body = %q, want 2345", body)
	}

	invalidRangeResp := performFSFileRequest(srv, http.MethodGet, mediaPath, origin, "bytes=99-120")
	if invalidRangeResp.Code != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("invalid Range status = %d, want %d", invalidRangeResp.Code, http.StatusRequestedRangeNotSatisfiable)
	}
}

func TestServerFSAPIServesPathContextAndDirectoryList(t *testing.T) {
	t.Parallel()

	home := t.TempDir()
	homeReal, err := filepath.EvalSymlinks(home)
	if err != nil {
		t.Fatalf("EvalSymlinks(home): %v", err)
	}
	project := filepath.Join(home, "project")
	hidden := filepath.Join(home, ".hidden")
	filePath := filepath.Join(home, "notes.txt")
	if err := os.Mkdir(project, 0o755); err != nil {
		t.Fatalf("os.Mkdir(project): %v", err)
	}
	if err := os.Mkdir(hidden, 0o755); err != nil {
		t.Fatalf("os.Mkdir(hidden): %v", err)
	}
	if err := os.WriteFile(filePath, []byte("note"), 0o600); err != nil {
		t.Fatalf("os.WriteFile: %v", err)
	}

	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)

	ctxResp := performFSAPIRequest(srv, http.MethodGet, localAPIFSPathContextEndpointPath, origin, "")
	if ctxResp.Code != http.StatusOK {
		t.Fatalf("path context status = %d, want %d body=%s", ctxResp.Code, http.StatusOK, ctxResp.Body.String())
	}
	ctxEnvelope := decodeFSAPIEnvelope(t, ctxResp)
	if !ctxEnvelope.OK {
		t.Fatalf("path context ok=false error=%q", ctxEnvelope.Error)
	}
	var pathContext struct {
		AgentHomePathAbs string `json:"agent_home_path_abs"`
		HomePathAbs      string `json:"home_path_abs"`
		Roots            []struct {
			Path string `json:"path"`
		} `json:"roots"`
	}
	if err := json.Unmarshal(ctxEnvelope.Data, &pathContext); err != nil {
		t.Fatalf("json.Unmarshal path context: %v", err)
	}
	if pathContext.AgentHomePathAbs != homeReal || pathContext.HomePathAbs != homeReal {
		t.Fatalf("path context home = (%q, %q), want %q", pathContext.AgentHomePathAbs, pathContext.HomePathAbs, homeReal)
	}
	if len(pathContext.Roots) != 1 || pathContext.Roots[0].Path != homeReal {
		t.Fatalf("path context roots = %#v, want home root", pathContext.Roots)
	}

	listResp := performFSAPIRequest(srv, http.MethodPost, localAPIFSListEndpointPath, origin, fmt.Sprintf(`{"path":%q}`, home))
	if listResp.Code != http.StatusOK {
		t.Fatalf("list status = %d, want %d body=%s", listResp.Code, http.StatusOK, listResp.Body.String())
	}
	listEnvelope := decodeFSAPIEnvelope(t, listResp)
	if !listEnvelope.OK {
		t.Fatalf("list ok=false error=%q", listEnvelope.Error)
	}
	var list struct {
		Entries []struct {
			Name        string `json:"name"`
			Path        string `json:"path"`
			IsDirectory bool   `json:"is_directory"`
		} `json:"entries"`
	}
	if err := json.Unmarshal(listEnvelope.Data, &list); err != nil {
		t.Fatalf("json.Unmarshal list: %v", err)
	}
	names := map[string]bool{}
	for _, entry := range list.Entries {
		names[entry.Name] = true
		if entry.Name == "project" && (!entry.IsDirectory || entry.Path != project) {
			t.Fatalf("project entry = %#v, want directory at %q", entry, project)
		}
	}
	if !names["project"] || !names["notes.txt"] {
		t.Fatalf("list names = %#v, want project and notes.txt", names)
	}
	if names[".hidden"] {
		t.Fatalf("hidden entry returned with show_hidden=false")
	}

	hiddenResp := performFSAPIRequest(srv, http.MethodPost, localAPIFSListEndpointPath, origin, fmt.Sprintf(`{"path":%q,"show_hidden":true}`, home))
	if hiddenResp.Code != http.StatusOK {
		t.Fatalf("hidden list status = %d, want %d body=%s", hiddenResp.Code, http.StatusOK, hiddenResp.Body.String())
	}
	hiddenEnvelope := decodeFSAPIEnvelope(t, hiddenResp)
	var hiddenList struct {
		Entries []struct {
			Name string `json:"name"`
		} `json:"entries"`
	}
	if err := json.Unmarshal(hiddenEnvelope.Data, &hiddenList); err != nil {
		t.Fatalf("json.Unmarshal hidden list: %v", err)
	}
	foundHidden := false
	for _, entry := range hiddenList.Entries {
		if entry.Name == ".hidden" {
			foundHidden = true
			break
		}
	}
	if !foundHidden {
		t.Fatalf("show_hidden=true list did not include .hidden: %#v", hiddenList.Entries)
	}
}

func TestServerFSAPIListRejectsInvalidPathsAndMissingPermission(t *testing.T) {
	t.Parallel()

	home := t.TempDir()
	filePath := filepath.Join(home, "notes.txt")
	if err := os.WriteFile(filePath, []byte("note"), 0o600); err != nil {
		t.Fatalf("os.WriteFile: %v", err)
	}
	missingPath := filepath.Join(home, "missing")
	outsidePath := filepath.Join(t.TempDir(), "outside")
	if err := os.Mkdir(outsidePath, 0o755); err != nil {
		t.Fatalf("os.Mkdir(outside): %v", err)
	}

	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)
	for _, tc := range []struct {
		name       string
		path       string
		wantStatus int
		wantError  string
	}{
		{name: "missing", path: missingPath, wantStatus: http.StatusNotFound, wantError: "not found"},
		{name: "not directory", path: filePath, wantStatus: http.StatusBadRequest, wantError: "path is not a directory"},
		{name: "outside scope", path: outsidePath, wantStatus: http.StatusForbidden, wantError: "path outside filesystem scope"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			resp := performFSAPIRequest(srv, http.MethodPost, localAPIFSListEndpointPath, origin, fmt.Sprintf(`{"path":%q}`, tc.path))
			if resp.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d body=%s", resp.Code, tc.wantStatus, resp.Body.String())
			}
			envelope := decodeFSAPIEnvelope(t, resp)
			if envelope.OK || envelope.Error != tc.wantError {
				t.Fatalf("envelope = %#v, want ok=false error=%q", envelope, tc.wantError)
			}
		})
	}

	noReadSrv, noReadOrigin := newFSFileTestServer(t, home, session.Meta{CanRead: false}, nil)
	resp := performFSAPIRequest(noReadSrv, http.MethodGet, localAPIFSPathContextEndpointPath, noReadOrigin, "")
	if resp.Code != http.StatusForbidden {
		t.Fatalf("no read path context status = %d, want %d body=%s", resp.Code, http.StatusForbidden, resp.Body.String())
	}
	resp = performFSAPIRequest(noReadSrv, http.MethodPost, localAPIFSListEndpointPath, noReadOrigin, fmt.Sprintf(`{"path":%q}`, home))
	if resp.Code != http.StatusForbidden {
		t.Fatalf("no read list status = %d, want %d body=%s", resp.Code, http.StatusForbidden, resp.Body.String())
	}
}

func TestServerFSFileResourceAllowsLargeMediaRange(t *testing.T) {
	t.Parallel()

	home := t.TempDir()
	mediaPath := filepath.Join(home, "large.webm")
	f, err := os.Create(mediaPath)
	if err != nil {
		t.Fatalf("os.Create: %v", err)
	}
	if _, err := f.Seek(64<<20, io.SeekStart); err != nil {
		t.Fatalf("Seek: %v", err)
	}
	if _, err := f.Write([]byte("abcdef")); err != nil {
		t.Fatalf("Write: %v", err)
	}
	if err := f.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}

	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)
	resp := performFSFileRequest(srv, http.MethodGet, mediaPath, origin, "bytes=0-3")
	if resp.Code != http.StatusPartialContent {
		t.Fatalf("status = %d, want %d body=%s", resp.Code, http.StatusPartialContent, resp.Body.String())
	}
	if got := resp.Header().Get("Content-Range"); got != fmt.Sprintf("bytes 0-3/%d", (64<<20)+6) {
		t.Fatalf("Content-Range = %q", got)
	}
}

func TestServerFSFileResourceRejectsUnauthorizedOriginsAndPermissions(t *testing.T) {
	t.Parallel()

	home := t.TempDir()
	filePath := filepath.Join(home, "clip.mp4")
	if err := os.WriteFile(filePath, []byte("media"), 0o600); err != nil {
		t.Fatalf("os.WriteFile: %v", err)
	}

	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)

	codespaceResp := performFSFileRequest(srv, http.MethodGet, filePath, strings.Replace(origin, "env-", "cs-", 1), "")
	if codespaceResp.Code != http.StatusNotFound {
		t.Fatalf("codespace status = %d, want %d", codespaceResp.Code, http.StatusNotFound)
	}

	unknownResp := performFSFileRequest(srv, http.MethodGet, filePath, "https://example.com", "")
	if unknownResp.Code != http.StatusNotFound {
		t.Fatalf("unknown origin status = %d, want %d", unknownResp.Code, http.StatusNotFound)
	}

	gwNoRead, noReadOrigin := newFSFileTestServer(t, home, session.Meta{CanRead: false}, nil)
	noReadResp := performFSFileRequest(gwNoRead, http.MethodGet, filePath, noReadOrigin, "")
	if noReadResp.Code != http.StatusForbidden {
		t.Fatalf("no-read status = %d, want %d", noReadResp.Code, http.StatusForbidden)
	}

	noOriginReq := httptest.NewRequest(http.MethodGet, fsFileResourcePath(filePath), nil)
	noOriginReq.Host = "env-123.example.com"
	noOriginResp := httptest.NewRecorder()
	srv.serveHTTP(noOriginResp, noOriginReq)
	if noOriginResp.Code != http.StatusBadRequest {
		t.Fatalf("missing channel label status = %d, want %d", noOriginResp.Code, http.StatusBadRequest)
	}
}

func TestServerFSFileResourceRejectsScopeAndUnsupportedTypes(t *testing.T) {
	t.Parallel()

	home := t.TempDir()
	outside := t.TempDir()
	pdfPath := filepath.Join(home, "doc.pdf")
	dirPath := filepath.Join(home, "folder")
	outsidePath := filepath.Join(outside, "clip.mp4")
	unsupportedPath := filepath.Join(home, "archive.bin")
	htmlPath := filepath.Join(home, "page.html")
	jsPath := filepath.Join(home, "script.js")
	svgPath := filepath.Join(home, "vector.svg")

	if err := os.WriteFile(pdfPath, []byte("%PDF"), 0o600); err != nil {
		t.Fatalf("write pdf: %v", err)
	}
	if err := os.Mkdir(dirPath, 0o700); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(outsidePath, []byte("media"), 0o600); err != nil {
		t.Fatalf("write outside: %v", err)
	}
	if err := os.WriteFile(unsupportedPath, []byte{0, 1, 2}, 0o600); err != nil {
		t.Fatalf("write unsupported: %v", err)
	}
	if err := os.WriteFile(htmlPath, []byte("<script>fetch('/_redeven_proxy/api/settings')</script>"), 0o600); err != nil {
		t.Fatalf("write html: %v", err)
	}
	if err := os.WriteFile(jsPath, []byte("fetch('/_redeven_proxy/api/settings')"), 0o600); err != nil {
		t.Fatalf("write js: %v", err)
	}
	if err := os.WriteFile(svgPath, []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script /></svg>`), 0o600); err != nil {
		t.Fatalf("write svg: %v", err)
	}

	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)

	outsideResp := performFSFileRequest(srv, http.MethodGet, outsidePath, origin, "")
	if outsideResp.Code != http.StatusForbidden {
		t.Fatalf("outside status = %d, want %d", outsideResp.Code, http.StatusForbidden)
	}
	linkPath := filepath.Join(home, "escape.mp4")
	if err := os.Symlink(outsidePath, linkPath); err != nil {
		t.Fatal(err)
	}
	relative, err := filepath.Rel(home, outsidePath)
	if err != nil {
		t.Fatal(err)
	}
	for _, target := range []string{linkPath, home + string(os.PathSeparator) + relative} {
		response := performFSFileRequest(srv, http.MethodGet, target, origin, "")
		if response.Code != http.StatusForbidden {
			t.Fatalf("scope escape %q status = %d, want %d", target, response.Code, http.StatusForbidden)
		}
	}

	dirResp := performFSFileRequest(srv, http.MethodGet, dirPath, origin, "")
	if dirResp.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("dir status = %d, want %d", dirResp.Code, http.StatusUnsupportedMediaType)
	}

	unsupportedResp := performFSFileRequest(srv, http.MethodGet, unsupportedPath, origin, "")
	if unsupportedResp.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("unsupported status = %d, want %d", unsupportedResp.Code, http.StatusUnsupportedMediaType)
	}
	for _, activePath := range []string{htmlPath, jsPath, svgPath} {
		activeResp := performFSFileRequest(srv, http.MethodGet, activePath, origin, "")
		if activeResp.Code != http.StatusUnsupportedMediaType {
			t.Fatalf("active content %s status = %d, want %d", filepath.Base(activePath), activeResp.Code, http.StatusUnsupportedMediaType)
		}
	}

	pdfResp := performFSFileRequest(srv, http.MethodGet, pdfPath, origin, "")
	if pdfResp.Code != http.StatusOK {
		t.Fatalf("pdf status = %d, want %d body=%s", pdfResp.Code, http.StatusOK, pdfResp.Body.String())
	}
	if ct := pdfResp.Header().Get("Content-Type"); ct != "application/pdf" {
		t.Fatalf("pdf Content-Type = %q, want application/pdf", ct)
	}
}

func TestServerFSFileResourceHonorsLocalUIReadCap(t *testing.T) {
	t.Parallel()

	home := t.TempDir()
	filePath := filepath.Join(home, "clip.mp4")
	if err := os.WriteFile(filePath, []byte("media"), 0o600); err != nil {
		t.Fatalf("os.WriteFile: %v", err)
	}

	noRead := config.PermissionSet{Read: false, Write: false, Execute: false}
	policy := &config.PermissionPolicy{SchemaVersion: 1, LocalMax: &noRead}
	srv, _ := newFSFileTestServer(t, home, session.Meta{CanRead: true}, policy)

	req := WithLocalUIEnvRoute(httptest.NewRequest(http.MethodGet, fsFileResourcePath(filePath), bytes.NewReader(nil)))
	resp := httptest.NewRecorder()
	srv.serveHTTP(resp, req)
	if resp.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want %d body=%s", resp.Code, http.StatusForbidden, resp.Body.String())
	}
}

func TestServerFSFileContentTypeFallbacks(t *testing.T) {
	t.Parallel()

	cases := map[string]string{
		"clip.mp4":   "video/mp4",
		"clip.m4v":   "video/x-m4v",
		"clip.webm":  "video/webm",
		"clip.mov":   "video/quicktime",
		"clip.mkv":   "video/x-matroska",
		"song.mp3":   "audio/mpeg",
		"song.m4a":   "audio/mp4",
		"song.aac":   "audio/aac",
		"song.wav":   "audio/wav",
		"song.ogg":   "audio/ogg",
		"song.opus":  "audio/ogg",
		"song.flac":  "audio/flac",
		"image.webp": "image/webp",
	}
	for name, want := range cases {
		if got := fsFileContentType(name); got != want {
			t.Fatalf("fsFileContentType(%q) = %q, want %q", name, got, want)
		}
	}
}

func TestFSFileSourceCitationPreview(t *testing.T) {
	home := t.TempDir()
	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)
	for _, sample := range []struct {
		name   string
		data   string
		status int
	}{
		{"component.tsx", "export const view = <section>你好</section>\n", 200},
		{"source.ts", "export const answer = 42", 200},
		{"report:42", "literal name", 200},
		{"binary.bin", "\x00binary", 415},
		{"invalid.go", "\xff", 415},
		{"large.txt", strings.Repeat("x", 2<<20+1), 413},
	} {
		t.Run(sample.name, func(t *testing.T) {
			file := filepath.Join(home, sample.name)
			if err := os.WriteFile(file, []byte(sample.data), 0600); err != nil {
				t.Fatal(err)
			}
			response := performFSAPIRequest(srv, http.MethodGet, fsFileResourcePath(file)+"&preview=1", origin, "")
			if response.Code != sample.status {
				t.Fatalf("status %d, want %d", response.Code, sample.status)
			}
			if response.Code == 200 && (response.Body.String() != sample.data || response.Header().Get("Content-Type") != "text/plain; charset=utf-8" || response.Header().Get("X-Content-Type-Options") != "nosniff") {
				t.Fatal("expected exact inert text")
			}
		})
	}
}

func TestFSFileTransportStreamPreview(t *testing.T) {
	home := t.TempDir()
	file := filepath.Join(home, "stream.ts")
	packets := bytes.Repeat(append([]byte{0x47}, make([]byte, 187)...), 3)
	if err := os.WriteFile(file, packets, 0600); err != nil {
		t.Fatal(err)
	}
	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)
	response := performFSAPIRequest(srv, http.MethodGet, fsFileResourcePath(file)+"&preview=1", origin, "")
	if response.Code != http.StatusOK || response.Header().Get("Content-Type") != "video/mp2t" || !bytes.Equal(packets, response.Body.Bytes()) {
		t.Fatalf("unexpected transport stream response: %d %s", response.Code, response.Header().Get("Content-Type"))
	}
}

func TestFSFileChatHTMLPreviewIsInertAndBounded(t *testing.T) {
	home := t.TempDir()
	file := filepath.Join(home, "report.html")
	content := []byte("<script>parent.compromised=true</script><h1>Report</h1>")
	if err := os.WriteFile(file, content, 0600); err != nil {
		t.Fatal(err)
	}
	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)
	rr := performFSAPIRequest(srv, http.MethodGet, fsFileResourcePath(file)+"&preview=1", origin, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("preview status = %d: %s", rr.Code, rr.Body)
	}
	if rr.Header().Get("Content-Type") != "text/plain; charset=utf-8" || rr.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("active HTML must never be served on the application origin: %v", rr.Header())
	}
	if !bytes.Equal(rr.Body.Bytes(), content) {
		t.Fatal("HTML source changed")
	}
	ordinary := performFSFileRequest(srv, http.MethodGet, file, origin, "")
	if ordinary.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("ordinary HTML response = %d", ordinary.Code)
	}
	for _, size := range []int{1_209_145, 2_097_152, 2_097_153, 20 << 20, (20 << 20) + 1} {
		if err := os.WriteFile(file, bytes.Repeat([]byte("x"), size), 0600); err != nil {
			t.Fatal(err)
		}
		got := performFSAPIRequest(srv, http.MethodGet, fsFileResourcePath(file)+"&preview=1", origin, "")
		if size <= 20<<20 {
			if got.Code != http.StatusOK || got.Body.Len() != size {
				t.Fatalf("%d-byte document: status=%d length=%d", size, got.Code, got.Body.Len())
			}
		} else {
			var result apiResp
			if got.Code != http.StatusRequestEntityTooLarge || json.Unmarshal(got.Body.Bytes(), &result) != nil || result.ErrorCode != "html_preview_too_large" {
				t.Fatalf("oversized preview: status=%d body=%s", got.Code, got.Body)
			}
		}
	}
	denied, deniedOrigin := newFSFileTestServer(t, home, session.Meta{}, nil)
	if got := performFSAPIRequest(denied, http.MethodGet, fsFileResourcePath(file)+"&preview=1", deniedOrigin, ""); got.Code != http.StatusForbidden {
		t.Fatalf("unauthorized preview = %d", got.Code)
	}
	outside := filepath.Join(t.TempDir(), "outside.html")
	if err := os.WriteFile(outside, content, 0600); err != nil {
		t.Fatal(err)
	}
	if got := performFSAPIRequest(srv, http.MethodGet, fsFileResourcePath(outside)+"&preview=1", origin, ""); got.Code != http.StatusForbidden {
		t.Fatalf("out of scope preview = %d", got.Code)
	}
}

func TestServerFSFileResourceRecoveryClassification(t *testing.T) {
	home := t.TempDir()
	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)
	target := filepath.Join(home, "gone.mp4")
	if got := performFSFileRequest(srv, http.MethodHead, target, origin, ""); got.Code != http.StatusNotFound {
		t.Fatalf("missing status=%d", got.Code)
	}
	if err := os.Mkdir(target, 0o700); err != nil {
		t.Fatal(err)
	}
	if got := performFSFileRequest(srv, http.MethodHead, target, origin, ""); got.Code != http.StatusConflict {
		t.Fatalf("changed type status=%d", got.Code)
	}
	if err := os.Remove(target); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(target, []byte("restored"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := performFSFileRequest(srv, http.MethodHead, target, origin, ""); got.Code != http.StatusOK {
		t.Fatalf("restored status=%d", got.Code)
	}
	denied, _ := newFSFileTestServer(t, home, session.Meta{CanRead: false}, nil)
	if got := performFSFileRequest(denied, http.MethodHead, target, origin, ""); got.Code != http.StatusForbidden {
		t.Fatalf("denied status=%d", got.Code)
	}
}

func TestServerFSFilePreviewServesOnlyBoundedStaticSVG(t *testing.T) {
	home := t.TempDir()
	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)
	diagram := `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1200 2030">
<title>Service diagram</title><metadata>Reference: https://example.org/docs</metadata>
<defs><style>text {font: 16px 'Open Sans', sans-serif; fill:#123456} .arrow, .line {stroke-width:2;marker-end:url(#end)}</style>
<marker id="end" orient="auto" markerWidth="4" markerHeight="4"><path d="M0 0L4 2 0 4Z"/></marker>
<g id="node"><rect width="30" height="30"/></g></defs><use xlink:href="#node"/>
<path class="arrow" d="M20 20H50"/><text x="30" y="40" style="font-size:25px">Router<tspan> A</tspan></text></svg>`
	if validFlowerIconSVG([]byte(diagram)) {
		t.Fatal("document preview must not expand the icon profile")
	}
	cases := []struct {
		name, source string
		want         int
	}{
		{"icon", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="a"><stop stop-color="#123456"/></linearGradient></defs><circle cx="16" cy="16" r="12" fill="url(#a)"/></svg>`, 200},
		{"diagram", diagram, 200},
		{"UTF-8 BOM", "\ufeff" + diagram, 200},
		{"missing SVG namespace", `<svg><text>Label</text></svg>`, 415},
		{"multiple documents", diagram + diagram, 415},
		{"external marker", `<svg xmlns="http://www.w3.org/2000/svg"><path marker-end="url(https://example.org/a)"/></svg>`, 415},
		{"entity", `<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>`, 415},
		{"limit", diagram + strings.Repeat(" ", (512<<10)-len(diagram)), 200},
		{"text", `<svg xmlns="http://www.w3.org/2000/svg"><style><![CDATA[.caption{fill:rgb(20,30,40)}]]></style><text class="caption">Label</text></svg>`, 200},
		{"malformed", `<svg xmlns="http://www.w3.org/2000/svg"><text>Label</svg>`, 415},
		{"foreign namespace", `<svg xmlns="http://www.w3.org/2000/svg"><text xmlns="urn:other"/></svg>`, 415},
		{"stylesheet import", `<svg xmlns="http://www.w3.org/2000/svg"><style>@import 'https://example.org/x.css';</style></svg>`, 415},
		{"external paint", `<svg xmlns="http://www.w3.org/2000/svg"><style>.node{fill:url(https://example.org/paint)}</style></svg>`, 415},
		{"external attribute", `<svg xmlns="http://www.w3.org/2000/svg"><path style="marker-end:url(https://example.org/a)"/></svg>`, 415},
		{"animation", `<svg xmlns="http://www.w3.org/2000/svg"><animate attributeName="x"/></svg>`, 415},
		{"processing instruction", `<?xml-stylesheet href="a.css"?><svg xmlns="http://www.w3.org/2000/svg"/>`, 415},
		{"inline event", `<svg xmlns="http://www.w3.org/2000/svg"><text onclick="alert(1)">Open</text></svg>`, 415},
		{"foreign style", `<svg xmlns="http://www.w3.org/2000/svg"><style><title>nested</title></style></svg>`, 415},
		{"script", `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`, 415},
		{"event", `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>`, 415},
		{"external", `<svg xmlns="http://www.w3.org/2000/svg"><use href="https://example.com/a.svg#x"/></svg>`, 415},
		{"base", `<svg xmlns="http://www.w3.org/2000/svg" xml:base="https://example.com/"><use href="#x"/></svg>`, 415},
		{"escaped URL", `<svg xmlns="http://www.w3.org/2000/svg"><path fill="u\72l(https://example.com/a)"/></svg>`, 415},
		{"foreign", `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>`, 415},
		{"large", `<svg xmlns="http://www.w3.org/2000/svg">` + strings.Repeat(" ", 512<<10) + `</svg>`, 413},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(home, tc.name+".svg")
			if err := os.WriteFile(path, []byte(tc.source), 0600); err != nil {
				t.Fatal(err)
			}
			req := httptest.NewRequest(http.MethodGet, fsFileResourcePath(path)+"&preview=1", nil)
			req.Header.Set("Origin", origin)
			rr := httptest.NewRecorder()
			srv.serveHTTP(rr, req)
			if rr.Code != tc.want {
				t.Fatalf("status=%d want=%d: %s", rr.Code, tc.want, rr.Body.String())
			}
			if tc.want != http.StatusOK {
				code := "svg_preview_unsupported"
				if tc.want == http.StatusRequestEntityTooLarge {
					code = "svg_preview_too_large"
				}
				var result apiResp
				if json.Unmarshal(rr.Body.Bytes(), &result) != nil || result.ErrorCode != code {
					t.Fatalf("expected %s, got %s", code, rr.Body)
				}
			} else {
				if rr.Header().Get("Content-Type") != "image/svg+xml" || rr.Header().Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(rr.Header().Get("Cache-Control"), "no-store") || !strings.Contains(rr.Header().Get("Content-Security-Policy"), "sandbox") || rr.Body.String() != tc.source {
					t.Fatalf("unsafe SVG response: %v", rr.Header())
				}
				if direct := performFSFileRequest(srv, http.MethodGet, path, origin, ""); direct.Code != 415 {
					t.Fatal("SVG admitted outside preview")
				}
			}
		})
	}
	outside := filepath.Join(t.TempDir(), "outside.svg")
	if err := os.WriteFile(outside, []byte(diagram), 0600); err != nil {
		t.Fatal(err)
	}
	if got := performFSAPIRequest(srv, http.MethodGet, fsFileResourcePath(outside)+"&preview=1", origin, ""); got.Code != http.StatusForbidden {
		t.Fatalf("out of scope SVG preview = %d", got.Code)
	}
	denied, deniedOrigin := newFSFileTestServer(t, home, session.Meta{}, nil)
	if got := performFSAPIRequest(denied, http.MethodGet, fsFileResourcePath(filepath.Join(home, "diagram.svg"))+"&preview=1", deniedOrigin, ""); got.Code != http.StatusForbidden {
		t.Fatalf("unauthorized SVG preview = %d", got.Code)
	}
}

func TestFSFilePreviewBudgetsAndPages(t *testing.T) {
	home := t.TempDir()
	srv, origin := newFSFileTestServer(t, home, session.Meta{CanRead: true}, nil)
	file := filepath.Join(home, "report.XHTML")
	get := func(query string) *httptest.ResponseRecorder {
		return performFSAPIRequest(srv, http.MethodGet, fsFileResourcePath(file)+"&preview=1"+query, origin, "")
	}
	write := func(data string) {
		if err := os.WriteFile(file, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(strings.Repeat("x", (2<<20)+1))
	if r := get("&inline=1"); r.Code != 413 || !strings.Contains(r.Body.String(), "html_preview_deferred") || r.Body.Len() > 512 {
		t.Fatalf("expected a small deferred response, got %d (%d)", r.Code, r.Body.Len())
	}
	if r := get(""); r.Code != 200 || r.Body.Len() != (2<<20)+1 || r.Header().Get("Content-Type") != "text/plain; charset=utf-8" {
		t.Fatal("explicit HTML should open in full as inert text")
	}
	if r := get("&text_offset=0"); r.Code != 415 {
		t.Fatal("HTML cannot be read as a text page")
	}
	file = filepath.Join(home, "large.log")
	content := strings.Repeat("x", (2<<20)-1) + "🌺last line"
	write(content)
	if r := get(""); r.Code != 413 || !strings.Contains(r.Body.String(), "text_preview_paged") {
		t.Fatal("expected page hint")
	}
	var joined string
	for _, offset := range []string{"0", "2097152"} {
		r := get("&text_offset=" + offset)
		var response struct {
			Data struct {
				Text string
				Size int64
			}
		}
		if r.Code != 200 || json.Unmarshal(r.Body.Bytes(), &response) != nil || response.Data.Size != int64(len(content)) || r.Header().Get("Cache-Control") != "private, no-store" {
			t.Fatalf("bad page at %s: %d", offset, r.Code)
		}
		joined += response.Data.Text
	}
	if joined != content {
		t.Fatal("UTF-8 text lost at page boundary")
	}
	for _, q := range []string{"-1", "1", "bad", "9007199254740992", "0&text_offset=1"} {
		if r := get("&text_offset=" + q); r.Code != 400 {
			t.Errorf("invalid offset %q accepted (%d)", q, r.Code)
		}
	}
	if r := get("&text_offset=3000000"); r.Code != 416 {
		t.Errorf("out of bounds: %d", r.Code)
	}
	write("\x00" + content)
	if r := get("&text_offset=2097152"); r.Code != 415 {
		t.Fatal("binary prefix accepted on a later page")
	}
	if r := get("&inline=1"); r.Code != 415 {
		t.Fatal("non-HTML file accepted as inline HTML")
	}
	write("invalid\x00file")
	if r := get("&text_offset=0"); r.Code != 415 {
		t.Fatal("binary text page accepted")
	}
}
