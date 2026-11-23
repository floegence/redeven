package managedwebservice

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"runtime"
	"strings"
	"time"
)

const (
	defaultNodePackageOrigin = "https://nodejs.org"
	nodeVersion              = "24.22.3"
)

type verifiedPackageArtifact struct {
	DownloadURL   string `json:"download_url"`
	SHA256        string `json:"sha256"`
	SizeBytes     int64  `json:"size_bytes"`
	ArchiveRoot   string `json:"archive_root"`
	NodeRelPath   string `json:"node_rel_path"`
	NPMCLIRelPath string `json:"npm_cli_rel_path"`
}

type packageDownloadClient struct {
	client *http.Client
}

func defaultPackageDownloadClient() *packageDownloadClient {
	return &packageDownloadClient{
		client: &http.Client{Timeout: 70 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 4 {
				return errors.New("too many redirects")
			}
			if len(via) > 0 && req.URL.Host != via[0].URL.Host {
				return errors.New("cross-origin redirect rejected")
			}
			return nil
		}},
	}
}

func (c *packageDownloadClient) packageHTTPClient() *http.Client {
	if c == nil || c.client == nil {
		return nil
	}
	client := *c.client
	client.Timeout = 30 * time.Minute
	return &client
}

func decodeStrictJSON(raw []byte, destination any) error {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(destination); err != nil {
		return err
	}
	var trailing any
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		if err == nil {
			return errors.New("trailing JSON value")
		}
		return err
	}
	return nil
}

func currentPlatformKey() string { return runtime.GOOS + "-" + runtime.GOARCH }

func auditedNodeRuntimeArtifact(platform string) (verifiedPackageArtifact, bool) {
	type identity struct {
		SHA256 string
		Size   int64
	}
	identities := map[string]identity{
		"darwin-arm64": {SHA256: "ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd", Size: 53084299},
		"darwin-amd64": {SHA256: "977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7", Size: 54395976},
		"linux-arm64":  {SHA256: "261af2af250dfd7e9f25cf151d1b2713a0adf8f10a9ad116c4947f68627affe8", Size: 58051304},
		"linux-amd64":  {SHA256: "061ec3e3062115705b56b51fa9cc330ab50d34b6969387d4e4b1a50c6809acc2", Size: 58330843},
	}
	entry, ok := identities[platform]
	if !ok {
		return verifiedPackageArtifact{}, false
	}
	parts := strings.Split(platform, "-")
	if len(parts) != 2 {
		return verifiedPackageArtifact{}, false
	}
	arch := parts[1]
	if arch == "amd64" {
		arch = "x64"
	}
	archiveRoot := "node-v" + nodeVersion + "-" + parts[0] + "-" + arch
	return verifiedPackageArtifact{
		DownloadURL:   defaultNodePackageOrigin + "/dist/v" + nodeVersion + "/" + archiveRoot + ".tar.gz",
		SHA256:        entry.SHA256,
		SizeBytes:     entry.Size,
		ArchiveRoot:   archiveRoot,
		NodeRelPath:   archiveRoot + "/bin/node",
		NPMCLIRelPath: archiveRoot + "/lib/node_modules/npm/bin/npm-cli.js",
	}, true
}

func validatePackageURL(raw, origin string) error {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return err
	}
	trusted, err := url.Parse(origin)
	if err != nil {
		return err
	}
	if parsed.Scheme != "https" || parsed.Host != trusted.Host || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return errors.New("package URL is outside the audited package origin")
	}
	return nil
}
