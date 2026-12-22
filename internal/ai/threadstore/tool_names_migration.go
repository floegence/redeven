package threadstore

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"github.com/floegence/redeven/internal/ai/toolnames"
)

// Only product-owned execution configuration changes. Floret journals, effect
// identities and provider state remain opaque and byte-preserved.
func migrateThreadstoreV12ToV13(tx *sql.Tx) error {
	return migrateExecutionAllowlists(tx, 12, toolnames.MigrateAllowlistName)
}

func migrateFloetermAllowlist(tx *sql.Tx) error {
	return migrateExecutionAllowlists(tx, 25, toolnames.MigrateFloetermName)
}

func migrateCommandAllowlist(tx *sql.Tx) error {
	return migrateExecutionAllowlists(tx, 26, toolnames.MigrateCommandName)
}

func migrateExecutionAllowlists(tx *sql.Tx, from int, rename func(string) string) error {
	if err := verifyProductSchemaVersion(tx, from); err != nil {
		return err
	}
	rows, err := tx.Query("SELECT request_key, execution_config_json FROM ai_flower_execution_authority")
	if err != nil {
		return err
	}
	type update struct{ key, old, next string }
	var updates []update
	for rows.Next() {
		var u update
		if err = rows.Scan(&u.key, &u.old); err != nil {
			rows.Close()
			return err
		}
		if u.old == "" {
			continue
		}
		u.next, err = migrateToolAllowlist(u.old, rename, from)
		if err != nil {
			rows.Close()
			return err
		}
		if u.next != u.old {
			updates = append(updates, u)
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, u := range updates {
		result, err := tx.Exec("UPDATE ai_flower_execution_authority SET execution_config_json = ? WHERE request_key = ? AND execution_config_json = ?", u.next, u.key, u.old)
		if err != nil {
			return err
		}
		n, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if n != 1 {
			return errors.New("tool naming migration source changed")
		}
	}
	return verifyProductSchemaVersion(tx, from+1)
}

func migrateToolAllowlist(raw string, rename func(string) string, from int) (string, error) {
	// Request retries compare the frozen configuration byte for byte. Locate
	// just Options.tool_allowlist so unrelated keys retain their original order.
	if !json.Valid([]byte(raw)) {
		return "", errors.New("invalid execution configuration")
	}
	start, end := 0, len(raw)
	for _, field := range []string{"Options", "tool_allowlist"} {
		dec := json.NewDecoder(strings.NewReader(raw[start:end]))
		if token, err := dec.Token(); err != nil || token != json.Delim('{') {
			return "", errors.New("expected execution configuration object")
		}
		found := false
		base := start
		for dec.More() {
			key, err := dec.Token()
			if err != nil {
				return "", err
			}
			var value json.RawMessage
			if err := dec.Decode(&value); err != nil {
				return "", err
			}
			if key != field {
				continue
			}
			if found {
				return "", errors.New("ambiguous execution configuration field")
			}
			found = true
			end = base + int(dec.InputOffset())
			start = end - len(value)
		}
		if !found || raw[start:end] == "null" {
			return raw, nil
		}
	}
	var names []string
	if err := json.Unmarshal([]byte(raw[start:end]), &names); err != nil {
		return "", err
	}
	changed := false
	seen := make(map[string]bool, len(names))
	for i, n := range names {
		target := rename(n)
		if from == 26 {
			if target == "" || seen[target] {
				return "", errors.New("invalid or ambiguous tool allowlist")
			}
			seen[target] = true
		}
		if target != n {
			names[i] = target
			changed = true
		}
	}
	if !changed {
		return raw, nil
	}
	list, err := json.Marshal(names)
	if err != nil {
		return "", err
	}
	return raw[:start] + string(list) + raw[end:], nil
}
