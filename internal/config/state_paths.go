package config

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"github.com/floegence/redeven/internal/storagecontract"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

var ErrHomeDirUnavailable = errors.New("user home directory is unavailable")

const (
	DefaultLocalEnvironmentID = "local"
	localEnvironmentDirName   = "local-environment"
	stateRootEnvName          = "REDEVEN_STATE_ROOT"
	maxUnixSocketPathBytes    = 100
)

var (
	userHomeDir = os.UserHomeDir
	lookupEnv   = os.LookupEnv
)

type StateLayout struct {
	StateRoot                string
	ConfigPath               string
	SecretsPath              string
	LockPath                 string
	StateDir                 string
	RuntimeControlSocketPath string
	RuntimeMaintenancePath   string
	DiagnosticsDir           string
	AuditDir                 string
	AppsDir                  string
}

func DefaultConfigPath() (string, error) {
	layout, err := DefaultStateLayout()
	if err != nil {
		return "", err
	}
	return layout.ConfigPath, nil
}

// DefaultStateLayout returns the single Local Environment layout rooted under the resolved state root.
func DefaultStateLayout() (StateLayout, error) {
	return LocalEnvironmentStateLayout("")
}

func LocalEnvironmentStateLayout(stateRoot string) (StateLayout, error) {
	root, err := ResolveStateRoot(stateRoot)
	if err != nil {
		return StateLayout{}, err
	}
	return stateLayoutForResolvedRoot(root), nil
}

func ResolveStateRoot(override string) (string, error) {
	cleanOverride := strings.TrimSpace(override)
	if cleanOverride == "" {
		if value, ok := lookupEnv(stateRootEnvName); ok {
			cleanOverride = strings.TrimSpace(value)
		}
	}
	if cleanOverride != "" {
		absPath, err := filepath.Abs(cleanOverride)
		if err != nil {
			return "", fmt.Errorf("resolve state root %q: %w", cleanOverride, err)
		}
		return filepath.Clean(absPath), nil
	}

	home, err := userHomeDir()
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrHomeDirUnavailable, err)
	}
	cleanHome := strings.TrimSpace(home)
	if cleanHome == "" {
		return "", ErrHomeDirUnavailable
	}
	return filepath.Join(cleanHome, ".redeven"), nil
}

func stateLayoutForResolvedRoot(stateRoot string) StateLayout {
	stateDir := filepath.Join(stateRoot, localEnvironmentDirName)
	runtimeDir := storagecontract.LocationPath(stateDir, "runtime")
	return StateLayout{
		StateRoot:                stateRoot,
		ConfigPath:               storagecontract.LocationPath(stateDir, "configuration"),
		SecretsPath:              storagecontract.LocationPath(stateDir, "credentials"),
		LockPath:                 filepath.Join(stateDir, "agent.lock"),
		StateDir:                 stateDir,
		RuntimeControlSocketPath: RuntimeControlSocketPathForStateDir(stateDir),
		RuntimeMaintenancePath:   filepath.Join(runtimeDir, "maintenance", "current.json"),
		DiagnosticsDir:           storagecontract.LocationPath(stateDir, "diagnostics"),
		AuditDir:                 storagecontract.LocationPath(stateDir, "audit"),
		AppsDir:                  filepath.Join(stateDir, "apps"),
	}
}

// RuntimeControlSocketPathForStateDir keeps the default state-local path when
// the host can represent it and otherwise derives one stable short Unix path.
func RuntimeControlSocketPathForStateDir(stateDir string) string {
	cleanStateDir := filepath.Clean(strings.TrimSpace(stateDir))
	localPath := filepath.Join(cleanStateDir, "runtime", "control.sock")
	if (runtime.GOOS != "darwin" && runtime.GOOS != "linux") || len([]byte(localPath)) <= maxUnixSocketPathBytes {
		return localPath
	}
	digest := sha256.Sum256([]byte(canonicalPathForDigest(cleanStateDir)))
	fileName := "redeven-runtime-" + hex.EncodeToString(digest[:12]) + ".sock"
	return filepath.Join("/tmp", fileName)
}

func canonicalPathForDigest(path string) string {
	cursor := filepath.Clean(path)
	suffix := make([]string, 0)
	for {
		if _, err := os.Lstat(cursor); err == nil {
			canonicalParent, canonicalErr := filepath.EvalSymlinks(cursor)
			if canonicalErr == nil {
				parts := append([]string{canonicalParent}, suffix...)
				return filepath.Join(parts...)
			}
			return filepath.Clean(path)
		}
		parent := filepath.Dir(cursor)
		if parent == cursor {
			return filepath.Clean(path)
		}
		suffix = append([]string{filepath.Base(cursor)}, suffix...)
		cursor = parent
	}
}

func RuntimeControlSocketPathFromConfigPath(configPath string) string {
	configPath = strings.TrimSpace(configPath)
	if configPath == "" {
		return filepath.Join("runtime", "control.sock")
	}
	return RuntimeControlSocketPathForStateDir(filepath.Dir(configPath))
}

func RuntimeMaintenancePathFromConfigPath(configPath string) string {
	configPath = strings.TrimSpace(configPath)
	if configPath == "" {
		return filepath.Join("runtime", "maintenance", "current.json")
	}
	return filepath.Join(filepath.Dir(configPath), "runtime", "maintenance", "current.json")
}

func normalizeAccessPointOrigin(raw string) (string, error) {
	value := strings.TrimSpace(raw)
	if value == "" {
		return "", errors.New("missing controlplane url")
	}
	parsedURL, err := url.Parse(value)
	if err != nil {
		return "", fmt.Errorf("invalid controlplane url: %w", err)
	}
	if strings.TrimSpace(parsedURL.Scheme) == "" || strings.TrimSpace(parsedURL.Host) == "" {
		return "", errors.New("invalid controlplane url: missing scheme or host")
	}
	parsedURL.Scheme = strings.ToLower(strings.TrimSpace(parsedURL.Scheme))
	if parsedURL.Scheme != "https" {
		return "", errors.New("remote provider and controlplane URLs must use https")
	}
	if parsedURL.User != nil || parsedURL.RawQuery != "" || parsedURL.Fragment != "" {
		return "", errors.New("remote provider and controlplane URLs must not include user info, query, or fragment")
	}
	if parsedURL.Path != "" && parsedURL.Path != "/" {
		return "", errors.New("remote provider and controlplane URLs must not include a path")
	}
	parsedURL.Host = strings.ToLower(strings.TrimSpace(parsedURL.Host))
	parsedURL.Path = ""
	parsedURL.RawPath = ""
	parsedURL.RawQuery = ""
	parsedURL.Fragment = ""
	parsedURL.User = nil
	return strings.TrimSuffix(parsedURL.String(), "/"), nil
}
