package pluginflowerui

import (
	"embed"
	"fmt"
	"io/fs"
	"path"
	"slices"

	"github.com/floegence/redevplugin/v3/pkg/capability"
)

// The runtime ships its own official Flower source through the released
// capability-view boundary. There are no ambient host credentials in this UI.
//
//go:embed all:dist
var assets embed.FS

func ViewBundle() (*capability.ViewBundle, error) {
	dist, err := fs.Sub(assets, "dist")
	if err != nil {
		return nil, err
	}
	files := map[string]capability.ViewAsset{}
	styles := []string{}
	err = fs.WalkDir(dist, ".", func(name string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		contentType := map[string]string{".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff": "font/woff", ".woff2": "font/woff2"}[path.Ext(name)]
		if contentType == "" {
			return fmt.Errorf("unsupported Flower view asset: %s", name)
		}
		body, err := fs.ReadFile(dist, name)
		if err != nil {
			return err
		}
		files[name] = capability.ViewAsset{ContentType: contentType, Content: body}
		if path.Ext(name) == ".css" {
			styles = append(styles, name)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	slices.Sort(styles)
	return capability.NewViewBundle("view.js", styles, files)
}
