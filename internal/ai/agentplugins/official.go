package agentplugins

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
)

const (
	officialRepository = "floegence/agent-plugins"
	officialCommit     = "5a21834d97aac585b79fd6991a4d56a7987ac594"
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

// migrateCommandSkill upgrades only the two reviewed, built-in text packages.
// Publish the new directory before the registry transaction. The old directory
// remains authoritative until saveLocked succeeds and cleanup runs.
func (m *Manager) migrateCommandSkill(next *State) (bool, error) {
	for i := range next.Installs {
		in := &next.Installs[i]
		if in.Source.Type != "builtin" || in.Source.Key() != officialSource().Key() {
			continue
		}
		var expected string
		switch in.Source.Commit {
		case "90528e8c87e162b7c8dac11df35e9d9c9f83014c":
			expected = "65765ffcf4823e41ed73ef8fc767bb9215ed2dfee62f4a5a67146bcbb01bf327"
		case "5ac2d6fde9beeac5bdc705bda9bda7646b300ce4":
			expected = "2ddf5aa20bf047e52f6495b4038d2c9ab2571cabe8827b4bb0f05b5b9444e1db"
		default:
			continue
		}
		actual, err := Digest(filepath.Join(m.root, "packages", in.Digest))
		if err != nil || actual != expected || in.Digest != expected {
			return false, errors.New("built-in CLI Agents migration source changed")
		}
		stage := filepath.Join(m.root, "staging", uuid.NewString())
		defer os.RemoveAll(stage)
		if err := snapshotBuiltin(m.ctx, stage); err != nil {
			return false, err
		}
		digest, err := Digest(stage)
		if err != nil || digest != "00355e3289b64a63b1f6935b98423a3aa2829ea057452c32b1e49ab7642b66d5" {
			return false, errors.New("unreviewed CLI Agents command migration target")
		}
		pkg, err := Load(stage)
		if err != nil {
			return false, err
		}
		if err := publishPackage(stage, filepath.Join(m.root, "packages", digest), digest); err != nil {
			return false, err
		}
		in.Source = officialSource()
		in.Package = pkg
		in.Digest = digest
		in.Revision++
		in.UpdatedAt = time.Now().UnixMilli()
		return true, nil
	}
	return false, nil
}
