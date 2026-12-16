package agentplugins

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
)

const (
	officialRepository = "floegence/agent-plugins"
	officialCommit     = "90528e8c87e162b7c8dac11df35e9d9c9f83014c"
	officialPluginPath = "plugins/cli-agents"
)

//go:embed official/cli-agents/plugin.json official/cli-agents/skills/cli-agents/SKILL.md
var officialPackages embed.FS

type OfficialPlugin struct {
	Manifest Manifest
	Source   Source
}

func officialSource() Source {
	return Source{Type: "builtin", Repository: officialRepository, Ref: officialCommit, Path: officialPluginPath, Commit: officialCommit}
}

func OfficialPlugins() ([]OfficialPlugin, error) {
	manifestBytes, err := officialPackages.ReadFile("official/cli-agents/plugin.json")
	if err != nil {
		return nil, err
	}
	var manifest Manifest
	if err = json.Unmarshal(manifestBytes, &manifest); err != nil {
		return nil, err
	}
	if manifest.Schema != ManifestSchema || "plugins/"+manifest.Name != officialPluginPath || manifest.Version == "" {
		return nil, errors.New("invalid official plugin manifest")
	}
	return []OfficialPlugin{{Manifest: manifest, Source: officialSource()}}, nil
}

// Only files named in the embed directive can enter the private staging directory.
func snapshotBuiltin(ctx context.Context, dest string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	files, err := fs.Sub(officialPackages, "official/cli-agents")
	if err != nil {
		return err
	}
	if err := os.Mkdir(dest, 0700); err != nil {
		return err
	}
	return os.CopyFS(dest, files)
}
