package appserver

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"

	"github.com/floegence/redeven/internal/session"
)

const workspacePluginPinsSection = "plugin_pins"

type workspacePluginPins struct {
	Activity  []string `json:"activity"`
	Workbench []string `json:"workbench"`
}

func readWorkspacePluginPins(root, path string) (map[string]personalUIEntry, error) {
	state, err := readPersonalUI(path)
	if _, exists := state[workspacePluginPinsSection]; exists || err != nil {
		return state, err
	}
	key, _ := json.Marshal([]string{session.LocalEnvironmentNamespace, session.LocalEnvironmentEndpoint, localUserPublicID})
	desktop, err := readPersonalUI(filepath.Join(root, fmt.Sprintf("%x.json", sha256.Sum256(key))))
	if err != nil {
		return nil, err
	}
	pins := workspacePluginPins{Activity: []string{}, Workbench: []string{}}
	for section, target := range map[string]*[]string{"activity": &pins.Activity, "workbench": &pins.Workbench} {
		if entry, exists := desktop[section]; exists {
			var bar struct{ Pins []string }
			if err := json.Unmarshal(entry.Value, &bar); err != nil {
				return nil, err
			}
			if bar.Pins != nil {
				if !validBarIDs(bar.Pins, true) {
					return nil, errors.New("invalid stored plugin shortcuts")
				}
				*target = bar.Pins
			}
		}
	}
	value, err := json.Marshal(pins)
	if err != nil {
		return nil, err
	}
	state[workspacePluginPinsSection] = personalUIEntry{Value: value}
	if len(pins.Activity)+len(pins.Workbench) != 0 {
		raw, err := json.Marshal(state)
		if err != nil {
			return nil, err
		}
		if err := savePersonalUI(root, path, raw); err != nil {
			return nil, err
		}
	}
	return state, nil
}
