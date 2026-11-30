package session

import (
	"bufio"
	"encoding/json"
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	platformversion "github.com/floegence/redevplugin/v3/pkg/version"
	"golang.org/x/mod/modfile"
	"gopkg.in/yaml.v3"
)

const (
	flowersecGoModule    = "github.com/floegence/flowersec/flowersec-go/v7"
	flowersecGoVersion   = "v7.4.0"
	flowersecCorePackage = "@floegence/flowersec-core"
	flowersecCoreVersion = "7.4.0"
	floeWebappVersion    = "0.106.1"
	floeEnvCoreVersion   = floeWebappVersion
	floretVersion        = "v7.152.0"
)

var flowersecNPMPackages = []string{
	flowersecCorePackage,
	"@floegence/flowersec-node-native",
	"@floegence/flowersec-node-native-darwin-arm64",
	"@floegence/flowersec-node-native-darwin-x64",
	"@floegence/flowersec-node-native-linux-arm64-gnu",
	"@floegence/flowersec-node-native-linux-x64-gnu",
}

func TestDesktopPnpmPeerInstallSettingMatchesLockfile(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	var workspace struct {
		AutoInstallPeers *bool `yaml:"autoInstallPeers"`
	}
	if err := yaml.Unmarshal([]byte(readRepoFile(t, root, "desktop", "pnpm-workspace.yaml")), &workspace); err != nil {
		t.Fatalf("parse desktop pnpm workspace: %v", err)
	}
	var lock struct {
		Settings struct {
			AutoInstallPeers *bool `yaml:"autoInstallPeers"`
		} `yaml:"settings"`
	}
	if err := yaml.Unmarshal([]byte(readRepoFile(t, root, "desktop", "pnpm-lock.yaml")), &lock); err != nil {
		t.Fatalf("parse desktop pnpm lockfile: %v", err)
	}
	if workspace.AutoInstallPeers == nil {
		t.Fatal("desktop/pnpm-workspace.yaml must explicitly set autoInstallPeers")
	}
	if lock.Settings.AutoInstallPeers == nil {
		t.Fatal("desktop/pnpm-lock.yaml must explicitly record settings.autoInstallPeers")
	}
	if *workspace.AutoInstallPeers != *lock.Settings.AutoInstallPeers {
		t.Fatalf(
			"desktop pnpm autoInstallPeers mismatch: workspace=%t lockfile=%t",
			*workspace.AutoInstallPeers,
			*lock.Settings.AutoInstallPeers,
		)
	}
}

func TestDesktopPackageManifestHasOneOverrideMap(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	content := readRepoFile(t, root, "desktop", "package.json")
	if got := strings.Count(content, "\n  \"overrides\": {"); got != 1 {
		t.Fatalf("desktop/package.json top-level overrides maps = %d, want 1", got)
	}
}

func TestFlowersecDependencyUsesPublishedRelease(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	notices := readRepoFile(t, root, "THIRD_PARTY_NOTICES.md")
	for _, dir := range []string{".", "internal/envapp/ui_src/scripts/flowersec-smoke-peer"} {
		t.Run(dir, func(t *testing.T) {
			assertFlowersecGoRelease(t, root, dir)
		})
	}
	assertOnlyCurrentFlowersecGoImports(t, root)
	assertNoticeDependencies(t, notices, flowersecGoModule, map[string]string{
		flowersecGoVersion: "https://pkg.go.dev/" + flowersecGoModule + "@" + flowersecGoVersion,
	})
	assertNoticeDependencies(t, notices, flowersecCorePackage, map[string]string{
		flowersecCoreVersion: "https://www.npmjs.com/package/%40floegence%2Fflowersec-core/v/" + flowersecCoreVersion,
	})
}

func assertFlowersecGoRelease(t *testing.T, root, dir string) {
	t.Helper()
	goMod := readRepoFile(t, root, dir, "go.mod")
	goSum := readRepoFile(t, root, dir, "go.sum")

	parsedMod, err := modfile.Parse("go.mod", []byte(goMod), nil)
	if err != nil {
		t.Fatalf("parse go.mod: %v", err)
	}
	var requiredVersions []string
	for _, requirement := range parsedMod.Require {
		if flowersec, _ := classifyFlowersecGoImport(requirement.Mod.Path); flowersec {
			if requirement.Mod.Path != flowersecGoModule {
				t.Fatalf("go.mod requires unexpected Flowersec module %q", requirement.Mod.Path)
			}
			requiredVersions = append(requiredVersions, requirement.Mod.Version)
		}
	}
	if len(requiredVersions) != 1 || requiredVersions[0] != flowersecGoVersion {
		t.Fatalf("go.mod Flowersec requirements=%v, want only %s", requiredVersions, flowersecGoVersion)
	}
	assertNoLocalGoModuleReference(t, "go.mod", goMod, flowersecGoModule, "flowersec")

	wantSumVersions := map[string]bool{
		flowersecGoVersion:             true,
		flowersecGoVersion + "/go.mod": true,
	}
	foundSumVersions := make(map[string]bool, len(wantSumVersions))
	scanner := bufio.NewScanner(strings.NewReader(goSum))
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 2 {
			continue
		}
		if flowersec, _ := classifyFlowersecGoImport(fields[0]); !flowersec {
			continue
		}
		if fields[0] != flowersecGoModule {
			t.Fatalf("go.sum contains unexpected Flowersec module %q", fields[0])
		}
		if !wantSumVersions[fields[1]] {
			t.Fatalf("go.sum contains unexpected Flowersec version %q", fields[1])
		}
		if len(fields) != 3 || !strings.HasPrefix(fields[2], "h1:") {
			t.Fatalf("go.sum has invalid Flowersec checksum entry %q", scanner.Text())
		}
		foundSumVersions[fields[1]] = true
	}
	if err := scanner.Err(); err != nil {
		t.Fatalf("scan go.sum: %v", err)
	}
	for version := range wantSumVersions {
		if !foundSumVersions[version] {
			t.Fatalf("go.sum is missing Flowersec checksum for %s", version)
		}
	}
	assertNoLocalGoModuleReference(t, "go.sum", goSum, flowersecGoModule, "flowersec")
}

func TestFlowersecGoImportPolicyRejectsRetiredModulePaths(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		path      string
		flowersec bool
		current   bool
	}{
		{name: "module root", path: flowersecGoModule, flowersec: true, current: true},
		{name: "current subpackage", path: flowersecGoModule + "/controlplane", flowersec: true, current: true},
		{name: "unversioned", path: "github.com/floegence/flowersec/flowersec-go", flowersec: true, current: false},
		{name: "different major", path: path.Dir(flowersecGoModule) + "/v99/controlplane", flowersec: true, current: false},
		{name: "nearby module", path: "github.com/floegence/flowersec-tools", flowersec: false, current: false},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			flowersecImport, current := classifyFlowersecGoImport(test.path)
			if flowersecImport != test.flowersec || current != test.current {
				t.Fatalf("classifyFlowersecGoImport(%q) = (%v, %v), want (%v, %v)", test.path, flowersecImport, current, test.flowersec, test.current)
			}
		})
	}
}

func TestReDevPluginDependenciesMatchPublishedPlatform(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	platform := platformversion.CurrentPlatformVersion()
	goModule := "github.com/floegence/redevplugin/v3"
	goVersion := "v" + platform
	parsedMod, err := modfile.Parse("go.mod", []byte(readRepoFile(t, root, "go.mod")), nil)
	if err != nil {
		t.Fatalf("parse go.mod: %v", err)
	}
	var goVersions []string
	for _, requirement := range parsedMod.Require {
		if requirement.Mod.Path == goModule {
			goVersions = append(goVersions, requirement.Mod.Version)
		}
	}
	if len(goVersions) != 1 || goVersions[0] != goVersion {
		t.Fatalf("ReDevPlugin Go coordinate = %v, want %s", goVersions, goVersion)
	}

	type packageManifest struct {
		Dependencies map[string]string `json:"dependencies"`
	}
	var manifest packageManifest
	if err := json.Unmarshal([]byte(readRepoFile(t, root, "internal/envapp/ui_src/package.json")), &manifest); err != nil {
		t.Fatalf("parse Env App package.json: %v", err)
	}
	var npmLock struct {
		Packages map[string]struct {
			Version      string            `json:"version"`
			Dependencies map[string]string `json:"dependencies"`
		} `json:"packages"`
	}
	if err := json.Unmarshal([]byte(readRepoFile(t, root, "internal/envapp/ui_src/package-lock.json")), &npmLock); err != nil {
		t.Fatalf("parse Env App package-lock.json: %v", err)
	}
	var pnpmLock struct {
		Importers map[string]struct {
			Dependencies map[string]struct {
				Specifier string `yaml:"specifier"`
				Version   string `yaml:"version"`
			} `yaml:"dependencies"`
		} `yaml:"importers"`
		Packages  map[string]any `yaml:"packages"`
		Snapshots map[string]struct {
			Dependencies map[string]string `yaml:"dependencies"`
		} `yaml:"snapshots"`
	}
	if err := yaml.Unmarshal([]byte(readRepoFile(t, root, "internal/envapp/ui_src/pnpm-lock.yaml")), &pnpmLock); err != nil {
		t.Fatalf("parse Env App pnpm-lock.yaml: %v", err)
	}
	rootImporter, ok := pnpmLock.Importers["."]
	if !ok {
		t.Fatal("Env App pnpm lock is missing the root importer")
	}
	notices := readRepoFile(t, root, "THIRD_PARTY_NOTICES.md")
	npmCoordinates := []string{"@floegence/redevplugin-contracts", "@floegence/redevplugin-ui"}
	npmVersions := make(map[string]string, len(npmCoordinates))
	for _, name := range npmCoordinates {
		coordinate := struct{ Name, Version string }{Name: name, Version: platform}
		npmVersions[coordinate.Name] = coordinate.Version
		if got := manifest.Dependencies[coordinate.Name]; got != coordinate.Version {
			t.Fatalf("Env App package.json %s = %q, want %q", coordinate.Name, got, coordinate.Version)
		}
		if got := npmLock.Packages[""].Dependencies[coordinate.Name]; got != coordinate.Version {
			t.Fatalf("Env App npm root %s = %q, want %q", coordinate.Name, got, coordinate.Version)
		}
		installed, ok := npmLock.Packages["node_modules/"+coordinate.Name]
		if !ok || installed.Version != coordinate.Version {
			t.Fatalf("Env App npm lock %s = %q, want %q", coordinate.Name, installed.Version, coordinate.Version)
		}
		pnpmCoordinate, ok := rootImporter.Dependencies[coordinate.Name]
		if !ok || pnpmCoordinate.Specifier != coordinate.Version || pnpmCoordinate.Version != coordinate.Version {
			t.Fatalf("Env App pnpm importer %s = %+v, want %q", coordinate.Name, pnpmCoordinate, coordinate.Version)
		}
		pnpmKey := coordinate.Name + "@" + coordinate.Version
		if _, ok := pnpmLock.Packages[pnpmKey]; !ok {
			t.Fatalf("Env App pnpm lock is missing %s", pnpmKey)
		}
		if marker := coordinate.Name + " | " + coordinate.Version; !strings.Contains(notices, marker) {
			t.Fatalf("THIRD_PARTY_NOTICES.md is missing %q", marker)
		}
	}
	uiName := "@floegence/redevplugin-ui"
	contractsName := "@floegence/redevplugin-contracts"
	uiVersion := npmVersions[uiName]
	contractsVersion := npmVersions[contractsName]
	if got := npmLock.Packages["node_modules/"+uiName].Dependencies[contractsName]; got != contractsVersion {
		t.Fatalf("Env App npm UI contracts dependency = %q, want %q", got, contractsVersion)
	}
	if got := pnpmLock.Snapshots[uiName+"@"+uiVersion].Dependencies[contractsName]; got != contractsVersion {
		t.Fatalf("Env App pnpm UI contracts dependency = %q, want %q", got, contractsVersion)
	}
}

func TestFlowersecTransportPoliciesAreExplicit(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	agentSource := readRepoFile(t, root, "internal/agent/agent.go")
	for _, marker := range []string{
		"flowersec.NewConnectionController(source,",
		"source := &controlArtifactSource{agent: a, expectedConfig: cfg}",
		"defer source.Close()",
		"flowersec.NewRPCHandlers()",
		"RPCHandlers:    handlers",
		"RPCHandlers:    flowersec.NewRPCHandlers()",
		"flowersec.Connect(ctx, lease, connectorOptions)",
		"flowersec.ParseArtifact(grant.ArtifactJSON)",
		"flowersec.NewArtifactLease(artifact",
	} {
		if !strings.Contains(agentSource, marker) {
			t.Fatalf("internal/agent/agent.go must contain explicit remote transport policy %q", marker)
		}
	}
	for _, legacy := range []string{"fsclient.WithYamuxLimits", "endpoint.ConnectTunnel", "rpc.NewServerWithOptions", "OnNotify("} {
		if strings.Contains(agentSource, legacy) {
			t.Fatalf("internal/agent/agent.go must not retain legacy transport implementation %q", legacy)
		}
	}
	if strings.Contains(agentSource, "WithKeepaliveInterval") {
		t.Fatal("internal/agent/agent.go must not use the removed Flowersec keepalive API")
	}

	envAppSource := readRepoFile(t, root, "internal/envapp/ui_src/src/ui/EnvAppShell.tsx")
	for _, marker := range []string{
		"createLocalDirectArtifactSource({",
		"createEnvProxyArtifactSource({",
		"resolveLocalTransportSecurityPolicy(",
		"desktopSessionContext?.document_transport",
		"createEnvAppConnectionRuntime({",
	} {
		if !strings.Contains(envAppSource, marker) {
			t.Fatalf("EnvAppShell.tsx must contain explicit browser transport policy %q", marker)
		}
	}
	envAppRootSource := readRepoFile(t, root, "internal/envapp/ui_src/src/ui/App.tsx")
	if got := strings.Count(envAppRootSource, "<ProtocolProvider"); got != 1 {
		t.Fatalf("App.tsx ProtocolProvider mounts = %d, want exactly one Env App session owner", got)
	}
	if strings.Contains(envAppSource, "<ProtocolProvider") || strings.Count(envAppSource, "createEnvAppConnectionRuntime({") != 1 {
		t.Fatal("EnvAppShell.tsx must consume the root protocol provider through one connection runtime")
	}
	streamConsumers := map[string]string{
		"internal/envapp/ui_src/src/ui/services/terminalTransport.ts": "current.openStream(kind, streamOptions)",
		"internal/envapp/ui_src/src/ui/utils/fileStreamReader.ts":     "session.openStream(redevenV1StreamKinds.fs.readFile)",
	}
	for path, marker := range streamConsumers {
		source := readRepoFile(t, root, path)
		if !strings.Contains(source, marker) {
			t.Fatalf("%s must open an independent ByteStream on the current Env App session", path)
		}
	}
	connectionRuntimeSource := readRepoFile(t, root, "internal/envapp/ui_src/src/ui/services/connectionRuntime.ts")
	for _, marker := range []string{
		"import('@floegence/floe-webapp-boot')",
		"createCachedSource(options.remoteSource)",
		"boot.createArtifactDirectConnectionConfig({",
		"boot.createPrivateLoopbackDirectConnectionConfig({",
		"boot.createHTTPDirectConnectionConfig({",
		"boot.createProxyBootstrapOwner(",
		"boot.createProxyRuntimeTunnelConnectionConfig({",
		"bindSessionHTTP(config.lifecycle)",
		"config.lifecycle.dispose()",
	} {
		if !strings.Contains(connectionRuntimeSource, marker) {
			t.Fatalf("connectionRuntime.ts must contain explicit browser transport lifecycle %q", marker)
		}
	}
	controlplaneAPISource := readRepoFile(t, root, "internal/envapp/ui_src/src/ui/services/controlplaneApi.ts")
	if !strings.Contains(controlplaneAPISource, "createPrivateLoopbackControlplaneArtifactSource(") {
		t.Fatal("controlplaneApi.ts must use the published private-loopback artifact source")
	}
	localTransportPolicySource := readRepoFile(t, root, "internal/envapp/ui_src/src/ui/security/localTransportSecurity.ts")
	for _, marker := range []string{
		"policy: true",
		"hostnameIsLoopback",
		"hostnameIsNumericLoopback",
		"desktop_private_bridge_v2",
		"transport: 'public_http'",
		"Unsupported Runtime connection protocol. Use its reported HTTP or HTTPS address.",
	} {
		if !strings.Contains(localTransportPolicySource, marker) {
			t.Fatalf("localTransportSecurity.ts must contain explicit Local UI transport policy %q", marker)
		}
	}
	if strings.Contains(envAppSource, "\n  AllowPlaintext,\n") ||
		strings.Contains(envAppSource, "transportSecurityPolicy: AllowPlaintext,") ||
		strings.Contains(localTransportPolicySource, "\n  AllowPlaintext,\n") {
		t.Fatal("Env App must not use deprecated unrestricted AllowPlaintext")
	}
	for _, removed := range []string{"createArtifactSourceFromFactory", "keepaliveIntervalMs", "artifactSource:"} {
		if strings.Contains(envAppSource, removed) {
			t.Fatalf("EnvAppShell.tsx must not retain removed Flowersec reconnect API %q", removed)
		}
	}
	browserConfigSource := readRepoFile(t, root, "internal/envapp/ui_src/vitest.browser.config.ts")
	if strings.Contains(browserConfigSource, "@floegence/flowersec-core/streamio") {
		t.Fatal("vitest.browser.config.ts must not optimize the unavailable Flowersec streamio subpath")
	}

	dockerClientSource := readRepoFile(t, root, "tests/docker_runtime_e2e/testclient/main.go")
	for _, marker := range []string{
		"flowersec.ParseArtifact",
		"flowersec.NewArtifactLease",
		"flowersec.Connect",
	} {
		if !strings.Contains(dockerClientSource, marker) {
			t.Fatalf("Docker Local UI test client must contain explicit Flowersec policy marker %q", marker)
		}
	}

	localUISource := readRepoFile(t, root, "internal/localui/localui.go")
	for _, marker := range []string{
		"flowersec.NewAcceptor(",
		"controlplane.AuthorizeRuntime(",
		"flowersec.WebSocketDirectPath",
		"PrivateLoopbackHandler(",
		"IssuePrivateLoopbackDirect(",
	} {
		if !strings.Contains(localUISource, marker) {
			t.Fatalf("Local UI direct server must use the current Flowersec Acceptor boundary %q", marker)
		}
	}
}

func TestFloeWebappDependenciesUsePublishedSecurityRelease(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	expectedPackages := map[string][]string{
		"desktop/package.json": {
			"\"@floegence/floe-webapp-boot\": \"" + floeWebappVersion + "\"",
			"\"@floegence/floe-webapp-core\": \"" + floeEnvCoreVersion + "\"",
		},
		"desktop/package-lock.json": {
			"floe-webapp-boot-" + floeWebappVersion + ".tgz",
			"floe-webapp-core-" + floeEnvCoreVersion + ".tgz",
		},
		"desktop/pnpm-lock.yaml": {
			"@floegence/floe-webapp-boot@" + floeWebappVersion,
			"@floegence/floe-webapp-core@" + floeEnvCoreVersion,
		},
		"internal/envapp/ui_src/package.json": {
			"\"@floegence/floe-webapp-boot\": \"" + floeEnvCoreVersion + "\"",
			"\"@floegence/floe-webapp-core\": \"" + floeEnvCoreVersion + "\"",
			"\"@floegence/floe-webapp-protocol\": \"" + floeEnvCoreVersion + "\"",
			"\"@floegence/floeterm-terminal-web\": \"0.28.2\"",
			"\"@floegence/flowersec-core\": \"" + flowersecCoreVersion + "\"",
		},
		"internal/envapp/ui_src/package-lock.json": {
			"floe-webapp-boot-" + floeEnvCoreVersion + ".tgz",
			"floe-webapp-core-" + floeEnvCoreVersion + ".tgz",
			"floe-webapp-protocol-" + floeEnvCoreVersion + ".tgz",
			"floeterm-terminal-web-0.28.2.tgz",
			"flowersec-core-" + flowersecCoreVersion + ".tgz",
		},
		"internal/envapp/ui_src/pnpm-lock.yaml": {
			"@floegence/floe-webapp-boot@" + floeEnvCoreVersion,
			"@floegence/floe-webapp-core@" + floeEnvCoreVersion,
			"@floegence/floe-webapp-protocol@" + floeEnvCoreVersion,
			"@floegence/floeterm-terminal-web@0.28.2",
			"@floegence/flowersec-core@" + flowersecCoreVersion,
		},
		"internal/codeapp/ui_src/package.json": {
			"\"@floegence/floe-webapp-boot\": \"" + floeWebappVersion + "\"",
			"\"@floegence/flowersec-core\": \"" + flowersecCoreVersion + "\"",
		},
		"internal/codeapp/ui_src/package-lock.json": {
			"floe-webapp-boot-" + floeWebappVersion + ".tgz",
			"flowersec-core-" + flowersecCoreVersion + ".tgz",
		},
		"internal/codeapp/ui_src/pnpm-lock.yaml": {
			"@floegence/floe-webapp-boot@" + floeWebappVersion,
		},
		"THIRD_PARTY_NOTICES.md": {
			"@floegence/floe-webapp-boot | " + floeWebappVersion,
			"@floegence/floe-webapp-core | " + floeEnvCoreVersion,
			"@floegence/floe-webapp-protocol | " + floeEnvCoreVersion,
			"@floegence/floeterm-terminal-web | 0.28.2",
			"@floegence/flowersec-core | " + flowersecCoreVersion,
		},
		"okf/architecture/runtime-transport-dependencies.md": {
			"terminal-go v0.28.2",
			"Flowersec Go " + flowersecGoVersion,
			"Env App and Desktop use Flowersec TypeScript v" + flowersecCoreVersion,
		},
		"okf/architecture/env-app-upstream-web-dependencies.md": {
			"terminal-web v0.28.2",
			"Floeterm supplies Presentation/session exports.",
			"Floe Boot/Core/Protocol v" + floeEnvCoreVersion,
			"Flowersec Core v" + flowersecCoreVersion,
		},
	}
	for file, expectedMarkers := range expectedPackages {
		content := readRepoFile(t, root, file)
		for _, expected := range expectedMarkers {
			if !strings.Contains(content, expected) {
				t.Fatalf("%s must contain published dependency marker %q", file, expected)
			}
		}
		assertNoLocalNPMReference(t, file, content)
	}
	for _, file := range []string{
		"desktop/package.json",
		"desktop/package-lock.json",
		"desktop/pnpm-lock.yaml",
		"internal/envapp/ui_src/package.json",
		"internal/envapp/ui_src/package-lock.json",
		"internal/envapp/ui_src/pnpm-lock.yaml",
		"internal/codeapp/ui_src/package.json",
		"internal/codeapp/ui_src/package-lock.json",
		"internal/codeapp/ui_src/pnpm-lock.yaml",
	} {
		assertOnlyCurrentFlowersecNPMDependency(t, root, file)
	}
	for file, packages := range map[string][]string{
		"desktop/package.json":                     {"@floegence/floe-webapp-boot", "@floegence/floe-webapp-core"},
		"desktop/package-lock.json":                {"@floegence/floe-webapp-boot", "@floegence/floe-webapp-core"},
		"desktop/pnpm-lock.yaml":                   {"@floegence/floe-webapp-boot", "@floegence/floe-webapp-core"},
		"internal/envapp/ui_src/package.json":      {"@floegence/floe-webapp-boot", "@floegence/floe-webapp-core", "@floegence/floe-webapp-protocol"},
		"internal/envapp/ui_src/package-lock.json": {"@floegence/floe-webapp-boot", "@floegence/floe-webapp-core", "@floegence/floe-webapp-protocol"},
		"internal/envapp/ui_src/pnpm-lock.yaml":    {"@floegence/floe-webapp-boot", "@floegence/floe-webapp-core", "@floegence/floe-webapp-protocol"},
	} {
		for _, packageName := range packages {
			version := floeWebappVersion
			if strings.HasPrefix(file, "internal/envapp/") || packageName == "@floegence/floe-webapp-core" {
				version = floeEnvCoreVersion
			}
			assertOnlyCurrentNPMDependency(t, root, file, packageName, version)
		}
	}

	for _, relDir := range []string{
		filepath.Join("internal", "envapp", "ui_src", "src"),
		filepath.Join("internal", "codeapp", "ui_src", "src"),
		filepath.Join("desktop", "src"),
	} {
		err := filepath.WalkDir(filepath.Join(root, relDir), func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if entry.IsDir() {
				return nil
			}
			switch filepath.Ext(path) {
			case ".js", ".mjs", ".ts", ".tsx":
			default:
				return nil
			}
			content, readErr := os.ReadFile(path)
			if readErr != nil {
				return readErr
			}
			for _, marker := range []string{
				"request" + "ChannelGrant",
				"request" + "EntryChannelGrant",
				"@floegence/flowersec-core/" + "internal",
				flowersecCorePackage + "/" + "client",
				flowersecCorePackage + "/" + "reconnect",
				flowersecCorePackage + "/" + "rpc",
				flowersecCorePackage + "/" + "stream",
				flowersecCorePackage + "/" + "protocolio",
				flowersecCorePackage + "/" + "controlplane",
				flowersecCorePackage + "/" + "observability",
				flowersecCorePackage + "/" + "endpoint",
				flowersecCorePackage + "/" + "origin",
				flowersecCorePackage + "/" + "gen",
				"parseAppProxyFetchMessage",
				"registerAppProxyServiceWorkerBridge",
				"flowersec-proxy:" + "fetch",
				"flowersec-proxy:" + "response_error",
				"response_" + "flow_control",
				"response" + "FlowControl",
			} {
				if strings.Contains(string(content), marker) {
					rel, _ := filepath.Rel(root, path)
					t.Fatalf("%s must not retain removed Flowersec API marker %q", rel, marker)
				}
			}
			return nil
		})
		if err != nil {
			t.Fatalf("scan %s: %v", relDir, err)
		}
	}

	codeAppBridge := readRepoFile(t, root, "internal", "codeapp", "ui_src", "src", "runtimeBridge.ts")
	if !strings.Contains(codeAppBridge, "registerProxyAppWindowWithServiceWorkerRuntime") {
		t.Fatal("Code App must delegate Service Worker lifecycle composition to Flowersec")
	}
	for _, marker := range []string{
		"parseAppProxyFetchMessage",
		"registerAppProxyServiceWorkerBridge",
		"flowersec-proxy:" + "fetch",
		"flowersec-proxy:" + "response_error",
		"response_" + "flow_control",
		"response" + "FlowControl",
	} {
		if strings.Contains(codeAppBridge, marker) {
			t.Fatalf("Code App must not reimplement Flowersec's private Service Worker protocol marker %q", marker)
		}
	}
}

func TestFloretDependencyUsesPublishedRelease(t *testing.T) {
	t.Parallel()

	const floretModule = "github.com/floegence/floret/v7"
	root := repoRootForTest(t)
	goMod := readRepoFile(t, root, "go.mod")
	goSum := readRepoFile(t, root, "go.sum")
	notices := readRepoFile(t, root, "THIRD_PARTY_NOTICES.md")

	parsedMod, err := modfile.Parse("go.mod", []byte(goMod), nil)
	if err != nil {
		t.Fatalf("parse go.mod: %v", err)
	}
	var requiredVersions []string
	for _, requirement := range parsedMod.Require {
		if requirement.Mod.Path == floretModule {
			requiredVersions = append(requiredVersions, requirement.Mod.Version)
		}
	}
	if len(requiredVersions) != 1 || requiredVersions[0] != floretVersion {
		t.Fatalf("go.mod Floret requirements=%v, want only %s", requiredVersions, floretVersion)
	}
	assertNoLocalGoModuleReference(t, "go.mod", goMod, floretModule, "floret")

	wantSumVersions := map[string]bool{
		floretVersion:             true,
		floretVersion + "/go.mod": true,
	}
	foundSumVersions := make(map[string]bool, len(wantSumVersions))
	scanner := bufio.NewScanner(strings.NewReader(goSum))
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 2 || fields[0] != floretModule {
			continue
		}
		if !wantSumVersions[fields[1]] {
			t.Fatalf("go.sum contains unexpected Floret version %q", fields[1])
		}
		if len(fields) != 3 || !strings.HasPrefix(fields[2], "h1:") {
			t.Fatalf("go.sum has invalid Floret checksum entry %q", scanner.Text())
		}
		foundSumVersions[fields[1]] = true
	}
	if err := scanner.Err(); err != nil {
		t.Fatalf("scan go.sum: %v", err)
	}
	for version := range wantSumVersions {
		if !foundSumVersions[version] {
			t.Fatalf("go.sum is missing Floret checksum for %s", version)
		}
	}
	assertNoLocalGoModuleReference(t, "go.sum", goSum, floretModule, "floret")

	var noticeRows [][]string
	for _, line := range strings.Split(notices, "\n") {
		if !strings.HasPrefix(strings.TrimSpace(line), "|") {
			continue
		}
		columns := strings.Split(line, "|")
		if len(columns) < 7 || strings.TrimSpace(columns[1]) != floretModule {
			continue
		}
		noticeRows = append(noticeRows, columns)
	}
	if len(noticeRows) != 1 {
		t.Fatalf("THIRD_PARTY_NOTICES.md Floret rows=%d, want one", len(noticeRows))
	}
	noticeVersion := strings.TrimSpace(noticeRows[0][2])
	noticeSource := strings.TrimSpace(noticeRows[0][5])
	if noticeVersion != floretVersion || noticeSource != "https://pkg.go.dev/"+floretModule+"@"+floretVersion {
		t.Fatalf("THIRD_PARTY_NOTICES.md Floret row version=%q source=%q", noticeVersion, noticeSource)
	}
}

func TestFlowerDocumentationMatchesPublishedFloretBoundaries(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	expectedMarkers := map[string][]string{
		filepath.Join("okf", "ai", "floret-thread-runtime.md"): {
			"Floret v7 ThreadService alone owns active/canonical lifecycle.",
			"Canonical records deduplicate; drafts and execution tokens stay transient.",
			"Send/Respond/Cancel/Retry/CompactContext return typed state before continuation.",
		},
		filepath.Join("okf", "ui", "flower-live-timeline.md"): {
			"one workspace stream",
			"Broken sequence/authority invalidates.",
			"Viewer/current events prove no coverage.",
		},
		filepath.Join("internal", "runtimeservice", "compatibility_contract.json"): {
			"Published Floret v7.18.2",
			"removes terminal forked Effect Attempt history only when source-thread ancestry and execution identity are verified",
			"desktop-placement-http2-v1",
			"Floret ThreadService is the only lifecycle boundary",
			"one workspace SSE",
			"redeven-desktop-placement-h2/1",
			"flower-title-generation-v1",
			"title_generation",
			"redeven-runtime-v2",
		},
	}
	for rel, markers := range expectedMarkers {
		content := readRepoFile(t, root, rel)
		for _, marker := range markers {
			if !strings.Contains(content, marker) {
				t.Fatalf("%s must document published Floret boundary marker %q", rel, marker)
			}
		}
	}
}

func TestFloretDefaultPromptBoundaryStaysInFloret(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	forbidden := []string{
		"Default" + "FloretSystemPrompt",
		"Default" + "SystemPrompt",
		"PromptSource" + "DefaultFloret",
		"PromptSource" + "DefaultAgent",
		"default_" + "floret",
		"default_" + "agent",
		"You are " + "Floret.",
		"You are a helpful AI " + "assistant.",
		"Floret default " + "assistant",
		"Default interactive Floret " + "agent.",
		"Floret Compaction " + "Summary",
		"Floret's context compaction " + "writer.",
		"Context Compaction " + "Summary",
	}
	err := filepath.WalkDir(filepath.Join(root, "internal", "ai"), func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		if filepath.Ext(path) != ".go" || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		content := string(data)
		for _, marker := range forbidden {
			if strings.Contains(content, marker) {
				rel, _ := filepath.Rel(root, path)
				t.Fatalf("%s must not depend on Floret default prompt/profile marker %q", rel, marker)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("scan ai package: %v", err)
	}
}

func TestFloretAssistantProjectionIsNotStoredAsThreadstoreShadowCopy(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	for _, rel := range []string{
		filepath.Join("internal", "ai", "service.go"),
		filepath.Join("internal", "ai", "floret_bootstrap.go"),
		filepath.Join("internal", "ai", "terminal_process_service.go"),
	} {
		content := readRepoFile(t, root, rel)
		for _, marker := range []string{
			"persist" + "AssistantSnapshot",
			"persist" + "FloretProjectionToAssistantMessage",
			"Update" + "TranscriptMessageJSONByRowID",
			"snapshot" + "AssistantMessageJSONWithStatus(\"complete\")",
			"Project" + "ThreadTurn",
		} {
			if strings.Contains(content, marker) {
				t.Fatalf("%s must not store Floret assistant projection shadow copy marker %q", rel, marker)
			}
		}
	}
}

func TestFloretCapabilitiesAreMintedOnlyDuringBootstrap(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	service := readRepoFile(t, root, filepath.Join("internal", "ai", "service.go"))
	for _, marker := range []string{
		"flconfig." + "ProviderFake",
		"Fake" + "Response",
		"flruntime." + "Open",
		"*flruntime." + "Host",
	} {
		if strings.Contains(service, marker) {
			t.Fatalf("service.go must not mint Floret runtime capabilities directly, found %q", marker)
		}
	}
	bootstrap := readRepoFile(t, root, filepath.Join("internal", "ai", "floret_bootstrap.go"))
	for _, marker := range []string{
		"flruntime.Open", "*flruntime.Host", "host.ThreadService(effects)",
		"threadRuntime  flruntime.ThreadService", "effects        *floretEffectAdapter",
	} {
		if !strings.Contains(strings.Join(strings.Fields(bootstrap), " "), strings.Join(strings.Fields(marker), " ")) {
			t.Fatalf("floret_bootstrap.go is missing typed runtime boundary %q", marker)
		}
	}
	for _, marker := range []string{"TurnAdmissionReceipt", "RecoveryHandle", "ProjectionDelta"} {
		if strings.Contains(bootstrap, marker) {
			t.Fatalf("floret_bootstrap.go retained legacy lifecycle boundary %q", marker)
		}
	}
}

func TestFloretActiveSettlementHasNoRecoveryFallback(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	for _, rel := range []string{
		filepath.Join("internal", "ai", "floret_bootstrap.go"),
		filepath.Join("internal", "ai", "run_host_capabilities.go"),
		filepath.Join("internal", "ai", "terminal_process.go"),
	} {
		content := readRepoFile(t, root, rel)
		for _, forbidden := range []string{"PendingToolRecovery", "RecoveryAuthority", "authority barrier", "TurnAdmissionReceipt"} {
			if strings.Contains(content, forbidden) {
				t.Fatalf("%s retained legacy lifecycle authority %q", rel, forbidden)
			}
		}
	}
	runtimeSource := readRepoFile(t, root, filepath.Join("internal", "ai", "floret_runtime.go"))
	if !strings.Contains(runtimeSource, "floretEffectAuthorizationGateForRun") {
		t.Fatal("irreversible effects must retain the one-shot authorization gate")
	}
}

func TestFloretCanonicalThreadCreationIsCreateCoordinatorOnly(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	aiRoot := filepath.Join(root, "internal", "ai")
	allowedCreateRequest := filepath.Join(aiRoot, "thread_create_operation.go")
	allowedCreateInterface := filepath.Join(aiRoot, "floret_contracts.go")
	allowedCreateAdapter := filepath.Join(aiRoot, "floret_bootstrap.go")
	allowedCreateOpener := filepath.Join(aiRoot, "service.go")
	err := filepath.WalkDir(aiRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() || filepath.Ext(path) != ".go" || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		body, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		content := string(body)
		if strings.Contains(content, "Ensure"+"Thread") || strings.Contains(content, "Ensure"+"ThreadRequest") ||
			strings.Contains(content, "floret_"+"ensured") || strings.Contains(content, "Floret"+"Ensured") {
			t.Fatalf("%s reintroduces implicit canonical thread recovery", path)
		}
		parsed, err := parser.ParseFile(token.NewFileSet(), path, body, 0)
		if err != nil {
			return err
		}
		floretRuntimeAliases := map[string]struct{}{}
		for _, spec := range parsed.Imports {
			importPath, err := strconv.Unquote(spec.Path.Value)
			if err != nil {
				return err
			}
			if importPath != "github.com/floegence/floret/v7/runtime" {
				continue
			}
			alias := "runtime"
			if spec.Name != nil {
				alias = spec.Name.Name
			}
			if alias == "." || alias == "_" {
				t.Fatalf("%s uses unsupported Floret runtime import alias %q", path, alias)
			}
			floretRuntimeAliases[alias] = struct{}{}
		}
		ast.Inspect(parsed, func(node ast.Node) bool {
			selector, ok := node.(*ast.SelectorExpr)
			if !ok {
				return true
			}
			ident, ok := selector.X.(*ast.Ident)
			if !ok {
				return true
			}
			if _, ok := floretRuntimeAliases[ident.Name]; !ok {
				return true
			}
			switch selector.Sel.Name {
			case "StartThreadRequest":
				t.Fatalf("%s reintroduces the removed Floret StartThread creation path", path)
			case "CreateThreadRequest":
				if path != allowedCreateRequest && path != allowedCreateInterface && path != allowedCreateAdapter {
					t.Fatalf("%s holds canonical thread creation request outside the create coordinator", path)
				}
			}
			return true
		})
		if strings.Contains(content, "new"+"FloretMaintenanceHost(") && path != allowedCreateOpener {
			t.Fatalf("%s constructs a full Floret maintenance host outside service.go", path)
		}
		if strings.Contains(content, "open"+"FloretThreadCreateHost") && path != allowedCreateRequest && path != allowedCreateOpener {
			t.Fatalf("%s opens canonical thread creation capability outside the create coordinator", path)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestFloretGatewayBoundaryUsesStableAgentIdentity(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	content := readRepoFile(t, root, filepath.Join("internal", "ai", "floret_runtime.go"))
	for _, marker := range []string{
		"flruntime.NewAgent",
		"flruntime.WithAgentDynamicToolSurface(r.liveFloretToolSurface(surfaceConfig))",
		"flruntime.WithAgentRunLabels(labels)",
		"flruntime.WithAgentThreadTitleMode",
		"flruntime.ThreadTitleModeProvider",
	} {
		if !strings.Contains(content, marker) {
			t.Fatalf("floret_runtime.go must construct the immutable hosted Agent with %q", marker)
		}
	}
	for _, marker := range []string{"flruntime.WithAgentTools", "flruntime.WithAgentHostedTools", "floretHostedPreparation", "ensureCanonicalPermissionSnapshotPersisted", "flconfig." + "ProviderFake", "Fake" + "Response", "TurnExecutionHostOptions", "RunTurnRequest"} {
		if strings.Contains(content, marker) {
			t.Fatalf("floret_runtime.go retained removed hosted-Agent marker %q", marker)
		}
	}
}

func TestFloretLifecycleEventsDoNotMirrorEngineState(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	content := readRepoFile(t, root, filepath.Join("internal", "ai", "floret_events.go"))
	for _, marker := range []string{
		"floretEvent" + "MetadataString",
		"floretEventMetadataString(ev.Metadata, \"completion_reason\")",
		"floretEventMetadataString(ev.Metadata, \"continuation_reason\")",
		"floret.step.end",
		"floret.run.end",
		"floret.context.compact",
		"floret.context.continue",
	} {
		if strings.Contains(content, marker) {
			t.Fatalf("floret_events.go must not mirror Floret engine lifecycle marker %q", marker)
		}
	}
	for _, marker := range []string{"ev.FinishReason", "ev.RawFinishReason", "ev.FinishInferred"} {
		if !strings.Contains(content, marker) {
			t.Fatalf("floret_events.go missing typed provider diagnostic field %q", marker)
		}
	}
}

func TestFlowerThreadDeleteUsesTypedRuntimeWithoutCompensation(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	for rel, markers := range map[string][]string{
		filepath.Join("internal", "threadreadstate", "store.go"): {
			"Restore" + "Records",
		},
		filepath.Join("internal", "codeapp", "appserver", "thread_read_state.go"): {
			"restoreFlower" + "ThreadReadState",
			"deleteFlowerThreadWith" + "ReadStateCleanup",
		},
		filepath.Join("internal", "ai", "threads.go"): {"Restore" + "Records"},
	} {
		content := readRepoFile(t, root, rel)
		for _, marker := range markers {
			if strings.Contains(content, marker) {
				t.Fatalf("%s must not retain thread delete compensation marker %q", rel, marker)
			}
		}
	}
	deleteSource := readRepoFile(t, root, filepath.Join("internal", "ai", "threads.go"))
	for _, marker := range []string{"runtime.View", "runtime.Cancel", "runtime.Delete"} {
		if !strings.Contains(deleteSource, marker) {
			t.Fatalf("threads.go must use typed runtime delete boundary %q", marker)
		}
	}
}

func TestFloretSubagentsUseOrdinaryChildThreads(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	content := readRepoFile(t, root, filepath.Join("internal", "ai", "subagents_floret.go"))
	for _, marker := range []string{
		"detached" + "SubagentParentRun",
		"out[\"item\"] =",
		"minimal[\"item\"] =",
		"\"snapshot\":",
		"\"subagent\":",
		"\"item\":",
		"open" + "FloretSubagentReadHost",
	} {
		if strings.Contains(content, marker) {
			t.Fatalf("subagents_floret.go must not retain provider-backed detail or legacy subagent shape marker %q", marker)
		}
	}
	for _, marker := range []string{"flruntime.ThreadService", "threads.Send", "threads.Cancel", "ThreadScope{ParentID:"} {
		if !strings.Contains(content, marker) {
			t.Fatalf("subagents_floret.go must use ordinary child Thread boundary %q", marker)
		}
	}
}

func TestFloretOKFAndContractsAvoidRemovedLifecycleFacades(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	for _, rel := range []string{
		filepath.Join("okf", "ai", "ai-tool-runtime.md"),
		filepath.Join("okf", "ui", "flower-live-timeline.md"),
		filepath.Join("internal", "runtimeservice", "compatibility_contract.json"),
	} {
		content := readRepoFile(t, root, rel)
		for _, marker := range []string{
			"Lifecycle" + "Host",
			"v0.3." + "70",
			"v0.3." + "71",
		} {
			if strings.Contains(content, marker) {
				t.Fatalf("%s must not retain old Floret boundary marker %q", rel, marker)
			}
		}
	}
}

func TestFloretContextLifecycleBoundaryDoesNotUseHostHistoryAPIs(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	forbidden := []string{
		"github.com/floegence/floret/v7/" + "internal",
		"Run" + "ProjectedTurn",
		"ProjectedTurn" + "Request",
		"ProjectedTurn" + "Result",
		"Compact" + "ProjectedContext",
		"Active" + "Transcript",
		"Prompt" + "Pack",
		"Snapshot" + "Compactor",
		"Compact" + "PromptPack",
		"context_" + "snapshots",
		"compacted_" + "context_json",
		"compact" + "Messages",
		"prune" + "ToolResultPayloads",
		"Compressed " + "context summary",
		"tool_result_" + "compacted",
		"modelGatewayDefault" + "CompactThreshold",
		"modelGatewayToolResult" + "Prune",
		"User" + "ProvidedContext",
	}
	allowedPrefixes := []string{
		filepath.Join(root, "okf", "dist") + string(os.PathSeparator),
	}
	allowedFiles := map[string]bool{
		filepath.Join(root, "internal", "session", "dependency_contract_test.go"): true,
	}
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		name := entry.Name()
		if entry.IsDir() {
			if path != root {
				nested, nestedErr := isNestedRepositoryRoot(path)
				if nestedErr != nil {
					return nestedErr
				}
				if nested {
					return filepath.SkipDir
				}
			}
			switch name {
			case ".git", "node_modules", ".next", "dist", "build", "tmp":
				return filepath.SkipDir
			}
			return nil
		}
		if allowedFiles[path] || !floretBoundaryScanFile(path) {
			return nil
		}
		for _, prefix := range allowedPrefixes {
			if strings.HasPrefix(path, prefix) {
				return nil
			}
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		content := string(data)
		for _, marker := range forbidden {
			if strings.Contains(content, marker) {
				rel, _ := filepath.Rel(root, path)
				t.Fatalf("%s must not contain Floret context lifecycle boundary marker %q", rel, marker)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("scan repository: %v", err)
	}
}

func TestNestedRepositoryRootDetection(t *testing.T) {
	t.Parallel()

	repositoryRoot := repoRootForTest(t)
	root := t.TempDir()
	ordinaryDir := filepath.Join(root, "ordinary")
	brokenMarkerDir := filepath.Join(root, "broken-marker")
	symlinkMarkerDir := filepath.Join(root, "symlink-marker")
	for _, dir := range []string{ordinaryDir, brokenMarkerDir, symlinkMarkerDir} {
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatalf("create fixture directory %s: %v", dir, err)
		}
	}
	if err := os.WriteFile(filepath.Join(brokenMarkerDir, ".git"), []byte("not git metadata\n"), 0o644); err != nil {
		t.Fatalf("create broken repository marker: %v", err)
	}
	if err := os.Symlink(filepath.Join(repositoryRoot, ".git"), filepath.Join(symlinkMarkerDir, ".git")); err != nil {
		t.Fatalf("create symlink repository marker: %v", err)
	}

	for _, testCase := range []struct {
		name string
		path string
		want bool
	}{
		{name: "current repository", path: repositoryRoot, want: true},
		{name: "ordinary directory", path: ordinaryDir, want: false},
		{name: "broken marker", path: brokenMarkerDir, want: false},
		{name: "symlink marker", path: symlinkMarkerDir, want: false},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			got, err := isNestedRepositoryRoot(testCase.path)
			if err != nil {
				t.Fatalf("detect nested repository root: %v", err)
			}
			if got != testCase.want {
				t.Fatalf("isNestedRepositoryRoot(%q) = %v, want %v", testCase.path, got, testCase.want)
			}
		})
	}
}

func TestFloretContextPolicyUsesOnlyHostSelectableModelLimits(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	for _, rel := range []string{
		filepath.Join("internal", "ai", "floret_runtime.go"),
	} {
		content := readRepoFile(t, root, rel)
		for _, marker := range []string{
			"Recent" + "TailTokens",
			"Recent" + "UserTokens",
			"Compacted" + "ContextTargetTokens",
			"Summary" + "Tokens",
			"Prompt" + "CacheSegments",
		} {
			if strings.Contains(content, marker) {
				t.Fatalf("%s must not set Floret context policy strategy field %q", rel, marker)
			}
		}
	}
}

func usesLegacyFloretThreadMessage(path string, source []byte) (bool, error) {
	parsed, err := parser.ParseFile(token.NewFileSet(), path, source, 0)
	if err != nil {
		return false, err
	}
	aliases := map[string]bool{}
	for _, spec := range parsed.Imports {
		name, err := strconv.Unquote(spec.Path.Value)
		if err != nil {
			return false, err
		}
		if name == "github.com/floegence/floret/v7/runtime" {
			alias := "runtime"
			if spec.Name != nil {
				alias = spec.Name.Name
			}
			aliases[alias] = true
		}
	}
	found := false
	ast.Inspect(parsed, func(node ast.Node) bool {
		selector, ok := node.(*ast.SelectorExpr)
		if ok && selector.Sel.Name == "ThreadMessage" {
			ident, ok := selector.X.(*ast.Ident)
			found = found || ok && aliases[ident.Name]
		}
		if ident, ok := node.(*ast.Ident); ok && aliases["."] && ident.Name == "ThreadMessage" {
			found = true
		}
		return !found
	})
	return found, nil
}

func TestLegacyTranscriptCheckUsesExactImportedSymbols(t *testing.T) {
	for _, tc := range []struct {
		source string
		want   bool
	}{
		{`package p; import flruntime "github.com/floegence/floret/v7/runtime"; var _ flruntime.ThreadMessage`, true},
		{`package p; import other "github.com/floegence/floret/v7/runtime"; var _ other.ThreadMessage`, true},
		{`package p; import . "github.com/floegence/floret/v7/runtime"; var _ ThreadMessage`, true},
		{`package p; import flruntime "github.com/floegence/floret/v7/runtime"; var _ flruntime.ThreadMessageEditor`, false},
		{`package p; import flruntime "example.com/product"; var _ flruntime.ThreadMessage`, false},
		{`package p; var _ = "flruntime.ThreadMessage"`, false},
	} {
		got, err := usesLegacyFloretThreadMessage("fixture.go", []byte(tc.source))
		if err != nil || got != tc.want {
			t.Fatalf("legacy detection=%t, %v; want %t for %s", got, err, tc.want, tc.source)
		}
	}
}

func TestFloretLegacyThreadTranscriptAPIsAreNotUsedInProduction(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	err := filepath.WalkDir(filepath.Join(root, "internal", "ai"), func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		if filepath.Ext(path) != ".go" || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		legacy, parseErr := usesLegacyFloretThreadMessage(path, data)
		if parseErr != nil {
			return parseErr
		}
		// The published ThreadMessageEditor is not a retired transcript reader.
		if legacy {
			rel, _ := filepath.Rel(root, path)
			t.Fatalf("%s must not use the Floret ThreadMessage transcript API", rel)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("scan ai package: %v", err)
	}
	content := readRepoFile(t, root, filepath.Join("internal", "ai", "subagents_floret.go"))
	for _, marker := range []string{
		"sync" + "ProjectedSubagent",
		"projected" + "Subagent",
		"Upsert" + "ProjectedThreadWithFlowerMetadata",
		"Upsert" + "ProjectedMessage",
	} {
		if strings.Contains(content, marker) {
			t.Fatalf("subagents_floret.go must not retain subagent projection marker %q", marker)
		}
	}
}

func TestFloretDetailBoundaryUsesCurrentWithoutRawRebuild(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	err := filepath.WalkDir(filepath.Join(root, "internal", "ai"), func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		if filepath.Ext(path) != ".go" || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		if strings.Contains(string(data), "IncludeRaw:"+" true") {
			rel, _ := filepath.Rel(root, path)
			t.Fatalf("%s must not read Floret detail events with IncludeRaw=true in production", rel)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("scan ai package: %v", err)
	}

	content := readRepoFile(t, root, filepath.Join("internal", "ai", "subagents_floret.go"))
	for _, marker := range []string{
		"observation." + "BuildActivityTimeline",
		"flowerSubagent" + "ObservationEvent",
		"floretActivity" + "ForToolResult(nil",
	} {
		if strings.Contains(content, marker) {
			t.Fatalf("subagents_floret.go must consume the Floret current view without retaining raw rebuild marker %q", marker)
		}
	}
}

func TestFloretMainActivityBoundaryUsesThreadTurnProjection(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	err := filepath.WalkDir(filepath.Join(root, "internal", "ai"), func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		if filepath.Ext(path) != ".go" || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		content := string(data)
		for _, marker := range []string{
			"observation." + "BuildActivityTimeline",
			"publish" + "FinalActivityTimeline",
			"remove" + "SyntheticSuccessfulFinalToolItems",
		} {
			if strings.Contains(content, marker) {
				rel, _ := filepath.Rel(root, path)
				t.Fatalf("%s must map Floret ThreadTurnProjection instead of retaining marker %q", rel, marker)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("scan ai package: %v", err)
	}
}

func TestFloretV05BoundaryRemovesProjectionAndForkFallbacks(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	for _, rel := range []string{
		filepath.Join("internal", "ai", "floret_runtime.go"),
		filepath.Join("internal", "ai", "threads.go"),
	} {
		content := readRepoFile(t, root, rel)
		for _, marker := range []string{
			"ErrTurnProjectionUnavailable",
			"retryUnavailableFloretTurnProjection",
			"terminalLifecycleFloor",
			"markTerminalSettlementProjectionApplied",
			"deleteFloretForkThread",
		} {
			if strings.Contains(content, marker) {
				t.Fatalf("%s must not retain Floret pre-v0.5 fallback marker %q", rel, marker)
			}
		}
	}
}

func TestTerminalProcessUsesFloretSettlementGateway(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	content := readRepoFile(t, root, filepath.Join("internal", "ai", "terminal_process_service.go"))
	for _, marker := range []string{
		"floret" + "ThreadStorePath",
		"Open" + "SQLiteStore",
		"flruntime." + "NewHost",
		"open" + "FloretLifecycleHost",
		"persist" + "TerminalSettlementProjection",
		"snapshotAssistantMessageJSONWithStatus(\"complete\")",
		"open" + "FloretMaintenanceHost",
		"settlePendingToolWith" + "ActiveRedevenRun",
		"runForFloret" + "Settlement",
	} {
		if strings.Contains(content, marker) {
			t.Fatalf("terminal_process_service.go must hand pending settlements to the Floret integration gateway instead of retaining marker %q", marker)
		}
	}
}

func TestFlowerDoesNotPersistOrRebuildFloretToolState(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	productionRoots := []string{
		filepath.Join(root, "internal", "ai"),
		filepath.Join(root, "internal", "codeapp", "appserver"),
		filepath.Join(root, "cmd", "ai-loop-eval"),
	}
	forbidden := []string{
		"ToolCall" + "Record",
		"ExecutionSpan" + "Record",
		"Upsert" + "ToolCall",
		"Get" + "ToolCall",
		"List" + "ToolCalls",
		"Append" + "ExecutionSpan",
		"List" + "ExecutionSpans",
		"GetTerminal" + "ToolOutput",
		"GetTool" + "Detail",
		"ToolCall" + "Ledger",
		"CompletedAction" + "Facts",
		"BlockedAction" + "Facts",
		"BlockedEvidence" + "Refs",
		"\"tool.call\"",
		"\"tool.result\"",
		"\"tool.error\"",
		"\"floret.tool.lifecycle\"",
		"\"delegation.child.event\"",
	}
	for _, scanRoot := range productionRoots {
		err := filepath.WalkDir(scanRoot, func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if entry.IsDir() {
				return nil
			}
			if filepath.Ext(path) != ".go" || strings.HasSuffix(path, "_test.go") {
				return nil
			}
			if path == filepath.Join(root, "internal", "ai", "threadstore", "schema.go") {
				return nil
			}
			content, readErr := os.ReadFile(path)
			if readErr != nil {
				return readErr
			}
			for _, marker := range forbidden {
				if strings.Contains(string(content), marker) {
					rel, _ := filepath.Rel(root, path)
					t.Fatalf("%s must not retain Floret tool-state mirror marker %q", rel, marker)
				}
			}
			return nil
		})
		if err != nil {
			t.Fatalf("scan %s: %v", scanRoot, err)
		}
	}

	serverSource := readRepoFile(t, root, "internal", "codeapp", "appserver", "server.go")
	for _, marker := range []string{
		"ai_terminal_" + "output",
		"ai_tool_" + "detail",
		"meta_" + "only",
	} {
		if strings.Contains(serverSource, marker) {
			t.Fatalf("AppServer must not retain removed tool-state API marker %q", marker)
		}
	}
}

func TestFloretAskUserIsNotASyntheticToolCallRecord(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	err := filepath.WalkDir(filepath.Join(root, "internal", "ai"), func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		if filepath.Ext(path) != ".go" || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		content := string(data)
		for _, marker := range []string{
			"persist" + "SyntheticToolSuccess",
			"persist" + "AskUserWaitingSignal",
		} {
			if strings.Contains(content, marker) {
				rel, _ := filepath.Rel(root, path)
				t.Fatalf("%s must not persist Floret control signals as synthetic tool-call records: %q", rel, marker)
			}
		}
		if strings.Contains(content, "ai_tool_calls") && strings.Contains(content, `"ask_user"`) {
			rel, _ := filepath.Rel(root, path)
			t.Fatalf("%s must not couple control signals to ai_tool_calls persistence", rel)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("scan ai package: %v", err)
	}
}

func TestRepositoryDoesNotRetainLegacySubagentProjectionMarker(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	canonicalMigrationPath := filepath.Join(root, "internal", "ai", "threadstore", "canonical_migrations.go")
	forbidden := "subagent_" + "projection"
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			switch entry.Name() {
			case ".git", "node_modules", ".next", "build", "tmp":
				return filepath.SkipDir
			default:
				return nil
			}
		}
		if !floretBoundaryScanFile(path) {
			return nil
		}
		// The explicit v15-v40 migration contract must identify and delete the
		// historical marker; current runtime and product schema code must not.
		if path == canonicalMigrationPath {
			return nil
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		if strings.Contains(string(data), forbidden) {
			rel, _ := filepath.Rel(root, path)
			t.Fatalf("%s must not retain legacy subagent projection marker", rel)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("scan repository: %v", err)
	}
}

func TestRepositoryDoesNotUseGoWorkspaceForPublishedDependencies(t *testing.T) {
	t.Parallel()

	root := repoRootForTest(t)
	for _, name := range []string{"go.work", "go.work.sum"} {
		if _, err := os.Stat(filepath.Join(root, name)); err == nil {
			t.Fatalf("repository must not contain %s", name)
		} else if !os.IsNotExist(err) {
			t.Fatalf("stat %s: %v", name, err)
		}
	}
}

func floretBoundaryScanFile(path string) bool {
	switch filepath.Ext(path) {
	case ".go", ".md", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yaml", ".yml", ".sh":
		return true
	default:
		return false
	}
}

func isNestedRepositoryRoot(path string) (bool, error) {
	markerPath := filepath.Join(path, ".git")
	markerInfo, err := os.Lstat(markerPath)
	if os.IsNotExist(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if markerInfo.Mode()&os.ModeSymlink != 0 {
		return false, nil
	}
	if !markerInfo.IsDir() && !markerInfo.Mode().IsRegular() {
		return false, nil
	}

	cmd := exec.Command("git", "-C", path, "rev-parse", "--show-toplevel")
	cmd.Env, err = environmentWithoutLocalGitRepository()
	if err != nil {
		return false, err
	}
	output, err := cmd.Output()
	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			return false, nil
		}
		return false, err
	}
	resolvedTopLevel, err := filepath.EvalSymlinks(strings.TrimSpace(string(output)))
	if err != nil {
		return false, err
	}
	resolvedPath, err := filepath.EvalSymlinks(path)
	if err != nil {
		return false, err
	}
	return filepath.Clean(resolvedTopLevel) == filepath.Clean(resolvedPath), nil
}

func environmentWithoutLocalGitRepository() ([]string, error) {
	output, err := exec.Command("git", "rev-parse", "--local-env-vars").Output()
	if err != nil {
		return nil, err
	}
	localVariables := make(map[string]bool)
	for _, name := range strings.Fields(string(output)) {
		localVariables[name] = true
	}
	environment := make([]string, 0, len(os.Environ()))
	for _, entry := range os.Environ() {
		name, _, _ := strings.Cut(entry, "=")
		if !localVariables[name] {
			environment = append(environment, entry)
		}
	}
	return environment, nil
}

func repoRootForTest(t *testing.T) string {
	t.Helper()

	dir, err := os.Getwd()
	if err != nil {
		t.Fatalf("get working directory: %v", err)
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "go.mod")); err == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			t.Fatal("could not find repository root")
		}
		dir = parent
	}
}

func readRepoFile(t *testing.T, root string, parts ...string) string {
	t.Helper()

	path := filepath.Join(append([]string{root}, parts...)...)
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	return string(data)
}

func assertOnlyCurrentFlowersecGoImports(t *testing.T, root string) {
	t.Helper()

	cmd := exec.Command("git", "-C", root, "ls-files", "-z", "--", "*.go")
	trackedFiles, err := cmd.Output()
	if err != nil {
		t.Fatalf("list tracked Go files: %v", err)
	}
	for _, rel := range strings.Split(string(trackedFiles), "\x00") {
		if rel == "" {
			continue
		}
		path := filepath.Join(root, filepath.FromSlash(rel))
		if _, statErr := os.Stat(path); os.IsNotExist(statErr) {
			continue
		} else if statErr != nil {
			t.Fatalf("stat %s: %v", rel, statErr)
		}
		parsed, parseErr := parser.ParseFile(token.NewFileSet(), path, nil, parser.ImportsOnly)
		if parseErr != nil {
			t.Fatalf("parse imports from %s: %v", rel, parseErr)
		}
		for _, imported := range parsed.Imports {
			importPath, unquoteErr := strconv.Unquote(imported.Path.Value)
			if unquoteErr != nil {
				t.Fatalf("parse import from %s: %v", rel, unquoteErr)
			}
			flowersecImport, current := classifyFlowersecGoImport(importPath)
			if !flowersecImport {
				continue
			}
			if !current {
				t.Fatalf("%s imports a Flowersec package outside %s", rel, flowersecGoModule)
			}
		}
	}
}

func classifyFlowersecGoImport(importPath string) (flowersec bool, current bool) {
	moduleRoot := path.Dir(flowersecGoModule)
	if importPath != moduleRoot && !strings.HasPrefix(importPath, moduleRoot+"/") {
		return false, false
	}
	return true, importPath == flowersecGoModule || strings.HasPrefix(importPath, flowersecGoModule+"/")
}

func assertOnlyCurrentFlowersecNPMDependency(t *testing.T, root string, file string) {
	t.Helper()
	packages := flowersecNPMPackages
	if filepath.Base(file) == "package.json" {
		packages = []string{flowersecCorePackage}
	}
	version := flowersecCoreVersion
	for _, packageName := range packages {
		assertOnlyCurrentNPMDependency(t, root, file, packageName, version)
	}
}

func assertOnlyCurrentNPMDependency(t *testing.T, root string, file string, packageName string, packageVersion string) {
	t.Helper()

	content := readRepoFile(t, root, file)
	var document any
	var err error
	switch filepath.Ext(file) {
	case ".json":
		err = json.Unmarshal([]byte(content), &document)
	case ".yaml", ".yml":
		err = yaml.Unmarshal([]byte(content), &document)
	default:
		t.Fatalf("unsupported dependency document %s", file)
	}
	if err != nil {
		t.Fatalf("parse %s: %v", file, err)
	}
	found := 0
	if filepath.Base(file) == "package-lock.json" {
		// npm retains published transitive declarations even when an override
		// changes their resolution. Check root declarations and every installed
		// copy, including nested copies, against the required release instead.
		lock, ok := document.(map[string]any)
		if !ok {
			t.Fatalf("%s must contain an npm lock object", file)
		}
		entries, ok := lock["packages"].(map[string]any)
		if !ok {
			t.Fatalf("%s must contain npm package entries", file)
		}
		validateExactNPMNode(t, file, packageName, packageVersion, entries[""], &found)
		for packagePath, entry := range entries {
			if packagePath == "node_modules/"+packageName || strings.HasSuffix(packagePath, "/node_modules/"+packageName) {
				validateExactNPMNode(t, file, packageName, packageVersion,
					map[string]any{"node_modules/" + packageName: entry}, &found)
			}
		}
	} else {
		validateExactNPMNode(t, file, packageName, packageVersion, document, &found)
	}
	if found == 0 {
		t.Fatalf("%s does not declare or resolve %s", file, packageName)
	}
}

func validateExactNPMNode(t *testing.T, file string, packageName string, packageVersion string, value any, found *int) {
	t.Helper()

	switch typed := value.(type) {
	case map[string]any:
		for key, child := range typed {
			switch {
			case key == packageName:
				*found++
				assertExactNPMReference(t, file, key, packageVersion, child)
			case key == "node_modules/"+packageName:
				*found++
				resolved, ok := child.(map[string]any)
				if !ok || resolved["version"] != packageVersion {
					t.Fatalf("%s resolves %s without exact version %s", file, key, packageVersion)
				}
			case strings.HasPrefix(key, packageName+"@"):
				*found++
				want := packageName + "@" + packageVersion
				if key != want && !strings.HasPrefix(key, want+"(") {
					t.Fatalf("%s resolves unexpected package key %q", file, key)
				}
			}
			validateExactNPMNode(t, file, packageName, packageVersion, child, found)
		}
	case []any:
		for _, child := range typed {
			validateExactNPMNode(t, file, packageName, packageVersion, child, found)
		}
	case string:
		archiveName := packageName[strings.LastIndex(packageName, "/")+1:]
		filename := typed[strings.LastIndex(typed, "/")+1:]
		versionedArchive := strings.TrimPrefix(filename, archiveName+"-")
		if versionedArchive != filename && len(versionedArchive) > 0 && versionedArchive[0] >= '0' && versionedArchive[0] <= '9' && strings.HasSuffix(filename, ".tgz") {
			*found++
			if filename != archiveName+"-"+packageVersion+".tgz" {
				t.Fatalf("%s contains unexpected %s package artifact %q", file, packageName, typed)
			}
		}
	}
}

func assertExactNPMReference(t *testing.T, file string, key string, packageVersion string, value any) {
	t.Helper()

	switch typed := value.(type) {
	case string:
		if typed != packageVersion {
			t.Fatalf("%s declares %s=%q, want %s", file, key, typed, packageVersion)
		}
	case map[string]any:
		matched := false
		for _, field := range []string{"specifier", "version"} {
			if fieldValue, ok := typed[field]; ok {
				matched = true
				version, ok := fieldValue.(string)
				if !ok || version != packageVersion && (field != "version" || !strings.HasPrefix(version, packageVersion+"(")) {
					t.Fatalf("%s declares %s.%s=%v, want %s", file, key, field, fieldValue, packageVersion)
				}
			}
		}
		if !matched {
			t.Fatalf("%s declares %s without a structured version", file, key)
		}
	default:
		t.Fatalf("%s declares %s using unsupported value %T", file, key, value)
	}
}

func assertNoticeDependencies(t *testing.T, notices string, dependency string, expected map[string]string) {
	t.Helper()

	var rows [][]string
	for _, line := range strings.Split(notices, "\n") {
		if !strings.HasPrefix(strings.TrimSpace(line), "|") {
			continue
		}
		columns := strings.Split(line, "|")
		if len(columns) < 7 || strings.TrimSpace(columns[1]) != dependency {
			continue
		}
		rows = append(rows, columns)
	}
	if len(rows) != len(expected) {
		t.Fatalf("THIRD_PARTY_NOTICES.md %s rows=%d, want %d", dependency, len(rows), len(expected))
	}
	seen := make(map[string]bool, len(expected))
	for _, row := range rows {
		version := strings.TrimSpace(row[2])
		source, known := expected[version]
		if !known || seen[version] {
			t.Fatalf("THIRD_PARTY_NOTICES.md %s has unexpected or duplicate version %q", dependency, version)
		}
		seen[version] = true
		if got := strings.TrimSpace(row[5]); got != source {
			t.Fatalf("THIRD_PARTY_NOTICES.md %s %s source=%q, want %s", dependency, version, got, source)
		}
	}
}

func assertNoLocalNPMReference(t *testing.T, file string, content string) {
	t.Helper()

	for _, marker := range []string{"../" + "flowersec", "../" + "floe-webapp"} {
		if strings.Contains(content, marker) {
			t.Fatalf("%s must not use local npm dependency reference %q", file, marker)
		}
	}
	for _, dependency := range []string{"@floegence/floe-webapp", "@floegence/flowersec-core"} {
		for _, marker := range []string{"file:", "link:", "workspace:", "portal:"} {
			if strings.Contains(content, dependency) && strings.Contains(content, dependency+marker) {
				t.Fatalf("%s must not use local npm dependency reference %q for %s", file, marker, dependency)
			}
			if strings.Contains(content, dependency+"@") && strings.Contains(content, marker) {
				for _, line := range strings.Split(content, "\n") {
					if strings.Contains(line, dependency) && strings.Contains(line, marker) {
						t.Fatalf("%s must not use local npm dependency reference %q for %s", file, marker, dependency)
					}
				}
			}
		}
	}
}

func assertNoLocalGoModuleReference(t *testing.T, file string, content string, module string, sibling string) {
	t.Helper()

	if strings.Contains(content, "\nreplace ") || strings.Contains(content, "\nreplace(") {
		t.Fatalf("%s must not use replace directives", file)
	}
	for _, marker := range []string{"../" + sibling, "./" + sibling, "file:", "link:", "workspace:", "portal:"} {
		for _, line := range strings.Split(content, "\n") {
			if strings.Contains(line, module) && strings.Contains(line, marker) {
				t.Fatalf("%s must not reference local %s checkout via %q", file, sibling, marker)
			}
		}
	}
}
