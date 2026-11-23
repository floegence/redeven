package ai

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
)

func TestRetainedMediaSweepRequiresFreshInventoryBeforeAnyDeletion(t *testing.T) {
	ctx := t.Context()
	store := newToolMediaStore(t.TempDir())
	body, attachment := computerFrameFixture(t)
	if err := store.put(ctx, attachment, body); err != nil {
		t.Fatal(err)
	}
	owner := identity.ThreadID("owner")
	reads, checks := 0, 0
	ready := true
	var inventoryErr error
	inventory := flruntime.MediaInventory{Idle: true, References: []flruntime.MediaReference{{ThreadID: owner, Attachment: flruntime.MessageAttachment{ResourceRef: attachment.ResourceRef}}}}
	svc := Service{toolMedia: store, floretMediaInventory: func(context.Context) (flruntime.MediaInventory, error) { reads++; return inventory, inventoryErr }, floretThreadReadiness: func(_ context.Context, id identity.ThreadID) (flruntime.ThreadReadiness, error) {
		checks++
		return flruntime.ThreadReadiness{ThreadID: id, Ready: ready}, nil
	}}
	sweep := func(wantRemoved, wantReads int, wantErr error) {
		t.Helper()
		removed, err := svc.sweepToolMedia(ctx, false)
		if !errors.Is(err, wantErr) || removed != wantRemoved || reads != wantReads {
			t.Fatalf("removed=%d reads=%d checks=%d err=%v; want %d/%d/%v", removed, reads, checks, err, wantRemoved, wantReads, wantErr)
		}
	}
	sweep(0, 1, nil)
	sweep(0, 1, nil)
	if checks != 1 {
		t.Fatalf("unchanged candidates did not recheck the owner: %d", checks)
	}
	orphan, _, orphanBody, err := imageSnapshot(imageReadFixture(t, "jpeg"), "orphan.jpg")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.put(ctx, orphan, orphanBody); err != nil {
		t.Fatal(err)
	}
	inventory.Idle = false
	sweep(0, 2, errToolMediaExecutionActive)
	if _, err := store.read(ctx, orphan.ResourceRef); err != nil {
		t.Fatal(err)
	}
	inventory.Idle = true
	sweep(1, 3, nil)
	sweep(0, 3, nil)
	ready = false
	inventoryErr = errors.New("corrupt inventory")
	sweep(0, 4, inventoryErr)
	if _, err := store.read(ctx, attachment.ResourceRef); err != nil {
		t.Fatal(err)
	}
	inventoryErr = nil
	inventory.References[0].ThreadID = "fork"
	sweep(0, 5, nil)
	ready = true
	sweep(0, 5, nil)
	ready = false
	inventory.References = nil
	sweep(1, 6, nil)
	if _, err := store.read(ctx, attachment.ResourceRef); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("last owner deletion left media: %v", err)
	}
}

func TestRetainedMediaSweepDropsInapplicableEvidence(t *testing.T) {
	for _, scenario := range []string{"restart", "unavailable", "wrong-owner", "cancel", "too-many-owners"} {
		t.Run(scenario, func(t *testing.T) {
			ctx := t.Context()
			store := newToolMediaStore(t.TempDir())
			body, attachment := computerFrameFixture(t)
			if err := store.put(ctx, attachment, body); err != nil {
				t.Fatal(err)
			}
			ref := flruntime.MediaReference{ThreadID: "owner", Attachment: flruntime.MessageAttachment{ResourceRef: attachment.ResourceRef}}
			refs := []flruntime.MediaReference{ref}
			if scenario == "too-many-owners" {
				for index := range 300 {
					ref.ThreadID = identity.ThreadID(fmt.Sprintf("owner-%d", index))
					refs = append(refs, ref)
				}
			}
			reads := 0
			full := func(context.Context) (flruntime.MediaInventory, error) {
				reads++
				return flruntime.MediaInventory{Idle: true, References: refs}, nil
			}
			scan, cancel := context.WithCancel(ctx)
			defer cancel()
			lookup := func(_ context.Context, id identity.ThreadID) (flruntime.ThreadReadiness, error) {
				switch scenario {
				case "cancel":
					cancel()
				case "wrong-owner":
					id = "other"
				case "unavailable":
					return flruntime.ThreadReadiness{}, errors.New("readiness unavailable")
				case "too-many-owners":
					t.Fatal("unbounded set reused")
				}
				return flruntime.ThreadReadiness{ThreadID: id, Ready: true}, nil
			}
			service := &Service{toolMedia: store, floretMediaInventory: full, floretThreadReadiness: lookup}
			if n, err := service.sweepToolMedia(ctx, false); n != 0 || err != nil || reads != 1 {
				t.Fatalf("initial scan %d %d %v", n, reads, err)
			}
			if scenario == "restart" {
				service = &Service{toolMedia: newToolMediaStore(store.directory), floretMediaInventory: full, floretThreadReadiness: lookup}
			}
			n, err := service.sweepToolMedia(scan, false)
			if scenario == "cancel" {
				if n != 0 || !errors.Is(err, context.Canceled) || reads != 1 {
					t.Fatalf("cancelled scan %d %d %v", n, reads, err)
				}
			} else if n != 0 || err != nil || reads != 2 {
				t.Fatalf("recheck %d %d %v", n, reads, err)
			}
			if _, err := store.read(ctx, attachment.ResourceRef); err != nil {
				t.Fatal(err)
			}
		})
	}
}
