package projects

import (
	"bytes"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

const dropConversationWork = "DROP TABLE project_questions; DROP TABLE project_role_models; DROP TABLE project_role_greetings; DROP TABLE project_worker_activity; DROP TABLE project_worker_review_notes; DROP TABLE project_role_homes; INSERT INTO project_work_threads SELECT conversation_id,item_id FROM project_conversation_work; DROP VIEW project_work_links; DROP TABLE project_conversation_work; "
const dropNativeDeliveries = dropConversationWork + "DROP TABLE project_redi_steps; DROP TABLE project_native_deliveries; "
const dropWorkerModels = dropNativeDeliveries + `DROP TABLE project_worker_models; `
const dropReports = dropWorkerModels + `DROP TABLE project_assignment_reports; `
const dropWorkGroups = dropReports + `DROP TABLE project_work_children; `
const dropDevelopment = dropWorkGroups + `DROP TABLE project_development_jobs; DROP TABLE project_development_grants; `
const dropChannelAnswers = dropDevelopment + `DROP TABLE project_reply_proofs; DROP TABLE project_answer_attempts; DROP TABLE project_answer_grants; `
const dropHandoffs = dropChannelAnswers + `DROP TABLE project_scope_renewals; DROP TABLE project_handoffs; `
const dropExecution = dropHandoffs + `DROP TABLE project_work_progress; DROP TABLE project_execution; DROP TABLE project_patch_receipts; DROP TABLE project_reply_grants; `
const dropDeliveryScopes = dropExecution + `DROP TABLE project_delivery_evidence; DROP TABLE project_delivery_scopes; `
const dropChannelLinks = dropDeliveryScopes + `DROP TABLE project_channel_links; DROP TABLE project_channel_accounts; `

func TestProjectManagedChannelMigrationAndRevocation(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{User: "owner", Namespace: "test", Environment: "local"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Books", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.db.Exec(dropChannelLinks + `PRAGMA user_version=12`); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	plan := ChannelPlan{Platform: "github", Target: "org/repo", Role: workspace.Roles[0].ID, Senders: []string{"user"}, Mention: "reader"}
	id := uuid.NewString()
	for range 2 {
		if err := store.PrepareChannel(ctx, owner, project, id, plan); err != nil {
			t.Fatal(err)
		}
	}
	if links, err := store.ActiveChannelLinks(ctx); err != nil || len(links) != 0 {
		t.Fatal("draft became active", err)
	}
	link := ChannelLink{ChannelPlan: plan, ID: id, Revision: 1, Project: project, Owner: owner, Label: "user", Source: "234", Users: []string{"456"}}
	secret := []byte(uuid.NewString())
	allowed := func() bool { return true }
	if err = store.ConnectChannel(ctx, link, secret, func() bool { return false }); err == nil {
		t.Fatal("revoked grant")
	}
	if err = store.ConnectChannel(ctx, link, secret, allowed); err != nil {
		t.Fatal(err)
	}
	if err = store.ConnectChannel(ctx, link, secret, allowed); err == nil {
		t.Fatal("reused draft")
	}
	accounts, err := store.ChannelAccounts(ctx, owner)
	if err != nil || len(accounts) != 1 {
		t.Fatal(accounts, err)
	}
	var sealed []byte
	if err = store.db.QueryRow(`SELECT sealed FROM project_channel_accounts`).Scan(&sealed); err != nil || bytes.Contains(sealed, secret) {
		t.Fatal("unprotected channel", err)
	}
	foreign := owner
	foreign.User = "other"
	if _, err = store.ChannelCredential(ctx, foreign, "github", accounts[0].ID); err == nil {
		t.Fatal("cross-owner read")
	}
	if err = store.RemoveChannel(ctx, foreign, project, id, 2); err == nil {
		t.Fatal("cross-owner delete")
	}
	if err = store.RemoveChannel(ctx, owner, project, id, 1); err == nil {
		t.Fatal("stale delete")
	}
	if err = store.RemoveChannel(ctx, owner, project, id, 2); err != nil {
		t.Fatal(err)
	}
	if _, err = store.ChannelCredential(ctx, owner, "github", accounts[0].ID); err == nil {
		t.Fatal("credential retained")
	}
}
