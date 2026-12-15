package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sort"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
)

type SideDeletionReview struct {
	Count int    `json:"count"`
	Scope string `json:"scope"`
}

type sideFamilyMember struct{ id, unpublishedKey string }
type sideFamilyLockKey struct{}
type sideFamilyLock struct {
	service          *Service
	endpoint, parent string
}

func sideFamilyLocked(ctx context.Context, s *Service, endpoint, parent string) bool {
	if ctx == nil {
		return false
	}
	v, _ := ctx.Value(sideFamilyLockKey{}).(sideFamilyLock)
	return v == (sideFamilyLock{s, endpoint, parent})
}

func (s *Service) reviewSideFamilyLocked(ctx context.Context, meta *session.Meta, parent string) (SideDeletionReview, []sideFamilyMember, error) {
	var review SideDeletionReview
	p, err := s.sideThreadParentForWrite(ctx, meta, parent)
	if err != nil {
		return review, nil, err
	}
	var members []sideFamilyMember
	_, _, err = s.classifyRootInventory(ctx, parent, func(member sideFamilyMember) error {
		if member.unpublishedKey == "" {
			if _, err := s.bindSidePrincipal(ctx, meta, p, member.id); err != nil {
				return err
			}
		} else {
			// Check the product-owned snapshot without publishing a hidden fork.
			base, err := openTaskFilesParent(s.stateDir, false)
			if err != nil {
				return err
			}
			defer base.Close()
			origin := taskForkSource{ThreadID: parent, SideRequestKey: member.unpublishedKey, SideUserHash: sideUserHash(sideCreator(meta))}
			snapshot, err := ownedForkTaskSnapshot(base, member.id, origin)
			if err != nil {
				return sql.ErrNoRows
			}
			if snapshot == nil {
				snapshot, err = ownedForkTaskSnapshot(base, forkTaskStagingName(parent, member.unpublishedKey), origin)
				if err != nil || snapshot == nil {
					return sql.ErrNoRows
				}
			}
		}
		members = append(members, member)
		return nil
	})
	if err != nil {
		return review, nil, err
	}
	sort.Slice(members, func(i, j int) bool { return members[i].id < members[j].id })
	fields := []string{"flower.delete-family.v1", s.storageGeneration, meta.EndpointID, meta.NamespacePublicID, sideCreator(meta), parent}
	for _, m := range members {
		fields = append(fields, m.id)
	}
	data, err := json.Marshal(fields)
	if err != nil {
		return review, nil, err
	}
	sum := sha256.Sum256(data)
	return SideDeletionReview{len(members), hex.EncodeToString(sum[:])}, members, nil
}

func (s *Service) ReviewSideFamilyDeletion(ctx context.Context, meta *session.Meta, parent string) (SideDeletionReview, error) {
	p, err := s.sideThreadParentForWrite(ctx, meta, parent)
	if err != nil {
		return SideDeletionReview{}, err
	}
	unlock, err := s.lockSideThreadFamily(ctx, p.EndpointID, parent)
	if err != nil {
		return SideDeletionReview{}, err
	}
	defer unlock()
	r, _, err := s.reviewSideFamilyLocked(ctx, meta, parent)
	return r, err
}

func (s *Service) DeleteSideFamily(ctx context.Context, meta *session.Meta, parent, scope string) error {
	p, err := s.sideThreadParentForWrite(ctx, meta, parent)
	if err != nil {
		return err
	}
	unlock, err := s.lockSideThreadFamily(ctx, p.EndpointID, parent)
	if err != nil {
		return err
	}
	defer unlock()
	review, members, err := s.reviewSideFamilyLocked(ctx, meta, parent)
	if err != nil {
		return err
	}
	if scope == "" || review.Scope != scope {
		return ErrSideThreadsRequireConfirmation
	}
	for _, m := range members {
		if _, err := s.sideThreadParentForWrite(ctx, meta, parent); err != nil {
			return err
		}
		if m.unpublishedKey == "" {
			bound, err := s.bindSidePrincipal(ctx, meta, p, m.id)
			if err != nil {
				return err
			}
			if err = s.DeleteThread(bound, meta, m.id, true); err != nil {
				return err
			}
		} else {
			err := s.threadRuntime.Delete(ctx, flruntime.DeleteThreadInput{ThreadID: identity.ThreadID(m.id), RequestKey: flruntime.RequestKey("delete:" + m.id)})
			if err != nil && !errors.Is(err, flruntime.ErrThreadDeleted) {
				return err
			}
			if err := s.removeUnpublishedForkFiles(ctx, m.id); err != nil {
				return err
			}
			base, err := openTaskFilesParent(s.stateDir, false)
			if err != nil {
				return err
			}
			err = s.sweepForkStage(ctx, base, forkTaskStagingName(parent, m.unpublishedKey))
			base.Close()
			if err != nil {
				return err
			}
		}
	}
	return s.DeleteThread(context.WithValue(ctx, sideFamilyLockKey{}, sideFamilyLock{s, p.EndpointID, parent}), meta, parent, true)
}

func (s *Service) DeleteSideConversation(ctx context.Context, meta *session.Meta, parent, child string, force bool) error {
	p, err := s.sideThreadParentForWrite(ctx, meta, parent)
	if err != nil {
		return err
	}
	unlock, err := s.lockSideThreadFamily(ctx, p.EndpointID, parent)
	if err != nil {
		return err
	}
	defer unlock()
	bound, err := s.sideThreadAccess(ctx, meta, parent, child)
	if err != nil {
		return err
	}
	_, found, err := s.sideFirstInput(bound, parent, child)
	if err != nil && !errors.Is(err, flruntime.ErrThreadDeleted) {
		return err
	}
	if err == nil && !found {
		return sql.ErrNoRows
	}
	return s.DeleteThread(bound, meta, child, force)
}
