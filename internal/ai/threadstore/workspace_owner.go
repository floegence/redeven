package threadstore

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

var ErrWorkspaceOwnerMismatch = errors.New("Flower workspace belongs to a different Runtime")

type WorkspaceOwner struct {
	RuntimePublicID   string
	EndpointID        string
	NamespacePublicID string
}

func addWorkspaceOwner(tx *sql.Tx) error {
	_, err := tx.Exec(`CREATE TABLE ai_workspace_owner (
 singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
 runtime_public_id TEXT NOT NULL CHECK(length(runtime_public_id) > 0),
 endpoint_id TEXT NOT NULL CHECK(length(endpoint_id) > 0),
 namespace_public_id TEXT NOT NULL CHECK(length(namespace_public_id) > 0)
)`)
	return err
}

func migrateWorkspaceOwner(tx *sql.Tx) error {
	if err := verifyProductSchemaVersion(tx, 18); err != nil {
		return err
	}
	if err := addWorkspaceOwner(tx); err != nil {
		return err
	}
	return verifyProductSchemaVersion(tx, 19)
}

func (s *Store) BindWorkspaceOwner(ctx context.Context, owner WorkspaceOwner) error {
	if s == nil || s.db == nil || owner.RuntimePublicID == "" || strings.TrimSpace(owner.RuntimePublicID) != owner.RuntimePublicID || owner.EndpointID == "" || owner.NamespacePublicID == "" {
		return errors.New("missing persistent Flower workspace identity")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var stored WorkspaceOwner
	err = tx.QueryRowContext(ctx, `SELECT runtime_public_id, endpoint_id, namespace_public_id FROM ai_workspace_owner WHERE singleton = 1`).Scan(&stored.RuntimePublicID, &stored.EndpointID, &stored.NamespacePublicID)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		_, err = tx.ExecContext(ctx, `INSERT INTO ai_workspace_owner(singleton,runtime_public_id,endpoint_id,namespace_public_id) VALUES(1,?,?,?)`, owner.RuntimePublicID, owner.EndpointID, owner.NamespacePublicID)
	case err == nil && stored != owner:
		return ErrWorkspaceOwnerMismatch
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}
