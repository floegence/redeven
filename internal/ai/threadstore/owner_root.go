package threadstore

import (
	"context"
	"database/sql"
	"errors"
)

func addOwnerRoot(tx *sql.Tx) error {
	_, err := tx.Exec(`ALTER TABLE ai_thread_settings ADD COLUMN owner_root_id TEXT NOT NULL DEFAULT ''`)
	return err
}

func migrateOwnerRoot(tx *sql.Tx) error {
	if err := verifyProductSchemaVersion(tx, 17); err != nil {
		return err
	}
	if err := addOwnerRoot(tx); err != nil {
		return err
	}
	rows, err := tx.Query(`SELECT thread_id, parent_thread_id, endpoint_id, namespace_public_id FROM ai_thread_settings`)
	if err != nil {
		return err
	}
	defer rows.Close()
	type route struct{ thread, endpoint, namespace string }
	type owned struct{ target, root route }
	var queue []owned
	children := make(map[route][]route)
	total := 0
	for rows.Next() {
		var target route
		var parent string
		if err := rows.Scan(&target.thread, &parent, &target.endpoint, &target.namespace); err != nil {
			return err
		}
		if target.thread == "" {
			return errors.New("empty ownership identity")
		}
		if parent == "" {
			queue = append(queue, owned{target, target})
		} else {
			owner := route{parent, target.endpoint, target.namespace}
			children[owner] = append(children[owner], target)
		}
		total++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for index := 0; index < len(queue); index++ {
		member := queue[index]
		for _, child := range children[member.target] {
			queue = append(queue, owned{child, member.root})
		}
	}
	if len(queue) != total {
		return errors.New("thread settings contain unreachable ownership roots")
	}
	for _, member := range queue {
		if _, err := tx.Exec(`UPDATE ai_thread_settings SET owner_root_id = ? WHERE thread_id = ?`, member.root.thread, member.target.thread); err != nil {
			return err
		}
	}
	return verifyProductSchemaVersion(tx, 18)
}

func ownerRootForInsert(ctx context.Context, tx *sql.Tx, settings ThreadSettings) (string, error) {
	if settings.ParentThreadID == "" {
		return settings.ThreadID, nil
	}
	var root string
	err := tx.QueryRowContext(ctx, `SELECT owner_root_id FROM ai_thread_settings WHERE thread_id = ? AND endpoint_id = ? AND namespace_public_id = ?`, settings.ParentThreadID, settings.EndpointID, settings.NamespacePublicID).Scan(&root)
	if err == nil && root == "" {
		return "", errors.New("missing parent ownership root")
	}
	return root, err
}

func (s *Store) OwnerRoot(ctx context.Context, threadID string) (string, error) {
	var root string
	err := s.db.QueryRowContext(ctx, `SELECT owner_root_id FROM ai_thread_settings WHERE thread_id = ?`, threadID).Scan(&root)
	if err == nil && root == "" {
		return "", errors.New("missing thread ownership root")
	}
	return root, err
}
