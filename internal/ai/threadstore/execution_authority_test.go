package threadstore

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
)

func TestExecutionAuthorityIsStableAndScopedToRequestOrTurn(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	authority := ExecutionAuthority{
		RequestKey: "send-request", ThreadID: "thread-authority", TurnID: "turn-1",
		EndpointID: "endpoint-a", NamespacePublicID: "namespace-a", ChannelID: "channel-a",
		PermissionType: "approval_required", UserPublicID: "user-b", UserEmail: "b@example.com",
	}
	if err := store.PutExecutionAuthority(context.Background(), authority); err != nil {
		t.Fatal(err)
	}
	retry := authority
	retry.TurnID = "turn-1"
	if err := store.PutExecutionAuthority(context.Background(), retry); err != nil {
		t.Fatalf("idempotent authority retry: %v", err)
	}
	for _, test := range []struct {
		name   string
		mutate func(*ExecutionAuthority)
	}{
		{name: "permission", mutate: func(value *ExecutionAuthority) { value.PermissionType = "full_access" }},
		{name: "endpoint", mutate: func(value *ExecutionAuthority) { value.EndpointID = "endpoint-b" }},
		{name: "namespace", mutate: func(value *ExecutionAuthority) { value.NamespacePublicID = "namespace-b" }},
		{name: "channel", mutate: func(value *ExecutionAuthority) { value.ChannelID = "channel-b" }},
		{name: "user", mutate: func(value *ExecutionAuthority) { value.UserPublicID = "user-a" }},
		{name: "email", mutate: func(value *ExecutionAuthority) { value.UserEmail = "other@example.com" }},
	} {
		t.Run(test.name, func(t *testing.T) {
			conflict := authority
			test.mutate(&conflict)
			if err := store.PutExecutionAuthority(context.Background(), conflict); !errors.Is(err, ErrExecutionAuthorityConflict) {
				t.Fatalf("authority conflict=%v", err)
			}
		})
	}
	byRequest, err := store.GetExecutionAuthority(context.Background(), authority.RequestKey)
	if err != nil || byRequest == nil || byRequest.UserPublicID != authority.UserPublicID || byRequest.PermissionType != authority.PermissionType {
		t.Fatalf("by request=%#v err=%v", byRequest, err)
	}
	byTurn, err := store.GetExecutionAuthorityByTurn(context.Background(), authority.ThreadID, authority.TurnID)
	if err != nil || byTurn == nil || byTurn.RequestKey != authority.RequestKey {
		t.Fatalf("by turn=%#v err=%v", byTurn, err)
	}
	missing, err := store.GetExecutionAuthorityByTurn(context.Background(), authority.ThreadID, "foreign-turn")
	if err != nil || missing != nil {
		t.Fatalf("foreign turn lookup=%#v err=%v, want nil", missing, err)
	}
}

func TestExecutionAuthorityRejectsMissingOrInvalidPermission(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	for _, value := range []string{"", "unknown"} {
		if err := store.PutExecutionAuthority(t.Context(), ExecutionAuthority{RequestKey: "request", ThreadID: "thread", EndpointID: "env", UserPublicID: "user", PermissionType: value}); err == nil {
			t.Fatalf("accepted permission %q", value)
		}
	}
}

func TestExecutionConfigurationSurvivesRestartAndRejectsConflict(t *testing.T) {
	path := filepath.Join(t.TempDir(), "threads.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	a := ExecutionAuthority{RequestKey: "request", ThreadID: "thread", TurnID: "turn", EndpointID: "env", UserPublicID: "user", PermissionType: "full_access"}
	if err := store.PutExecutionAuthority(t.Context(), a); err != nil {
		t.Fatal(err)
	}
	a.ExecutionConfigJSON = "{\"Options\":{\"tool_allowlist\":[\"command_read_output\"],\"max_output_tokens\":8192}}"
	if err := store.PutExecutionAuthority(t.Context(), a); err != nil {
		t.Fatal(err)
	}
	empty := a
	empty.ExecutionConfigJSON = ""
	if err := store.PutExecutionAuthority(t.Context(), empty); err != nil {
		t.Fatal(err)
	}
	changed := a
	changed.ExecutionConfigJSON = "{}"
	if err := store.PutExecutionAuthority(t.Context(), changed); !errors.Is(err, ErrExecutionAuthorityConflict) {
		t.Fatalf("conflict=%v", err)
	}
	store.Close()
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	got, err := store.GetExecutionAuthorityByTurn(t.Context(), a.ThreadID, a.TurnID)
	if err != nil || got.ExecutionConfigJSON != a.ExecutionConfigJSON {
		t.Fatalf("lost execution config: %+v %v", got, err)
	}
}

func TestBindExecutionTurnOnlyConfirmsExactReceipt(t *testing.T) {
	ctx := t.Context()
	db, err := Open(filepath.Join(t.TempDir(), "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	a := ExecutionAuthority{RequestKey: "resume:one", ThreadID: "thread", EndpointID: "env", NamespacePublicID: "ns", UserPublicID: "user", PermissionType: "full_access", ExecutionConfigJSON: `{"Model":"saved"}`}
	if err := db.PutExecutionAuthority(ctx, a); err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"request", "thread", "endpoint", "namespace", "user"} {
		copy := a
		switch field {
		case "request":
			copy.RequestKey = "other"
		case "thread":
			copy.ThreadID = "other"
		case "endpoint":
			copy.EndpointID = "other"
		case "namespace":
			copy.NamespacePublicID = "other"
		case "user":
			copy.UserPublicID = "other"
		}
		if err := db.BindExecutionTurn(ctx, copy, "wrong"); !errors.Is(err, ErrExecutionAuthorityConflict) {
			t.Fatalf("%s: %v", field, err)
		}
	}
	for range 2 {
		if err := db.BindExecutionTurn(ctx, a, "admitted"); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.BindExecutionTurn(ctx, a, "different"); !errors.Is(err, ErrExecutionAuthorityConflict) {
		t.Fatalf("rebound: %v", err)
	}
	r, err := db.GetExecutionAuthority(ctx, a.RequestKey)
	if err != nil || r == nil || r.TurnID != "admitted" || r.ExecutionConfigJSON != a.ExecutionConfigJSON {
		t.Fatal("lost frozen configuration or admission")
	}
}
