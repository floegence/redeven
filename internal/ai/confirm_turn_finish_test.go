package ai

import (
	"errors"
	"testing"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
)

func TestConfirmTurnFinishRequiresOriginalAuthorityAndIntent(t *testing.T) {
	ctx := t.Context()
	svc := newRealtimeTestService(t, 0)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(ctx, meta, "confirmation", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	input := ConfirmTurnFinishRequest{TurnID: "original-turn", RunID: "original-run"}
	authority := threadstore.ExecutionAuthority{RequestKey: "original", ThreadID: thread.ThreadID, TurnID: input.TurnID, EndpointID: meta.EndpointID, UserPublicID: meta.UserPublicID, NamespacePublicID: meta.NamespacePublicID, PermissionType: "full_access"}
	if err := svc.threadsDB.PutExecutionAuthority(ctx, authority); err != nil {
		t.Fatal(err)
	}
	denied := *meta
	denied.CanExecute = false
	if err := svc.ConfirmTurnFinish(ctx, &denied, thread.ThreadID, input); !errors.Is(err, errRWXPermissionDenied) {
		t.Fatalf("read-only confirmation: %v", err)
	}
	foreign := *meta
	foreign.UserPublicID = "other-user"
	if err := svc.ConfirmTurnFinish(ctx, &foreign, thread.ThreadID, input); !errors.Is(err, flruntime.ErrStaleAuthority) {
		t.Fatalf("foreign authority: %v", err)
	}
	if err := svc.ConfirmTurnFinish(ctx, meta, thread.ThreadID, input); !errors.Is(err, flruntime.ErrStaleAuthority) {
		t.Fatalf("completion without canonical intent: %v", err)
	}
}
