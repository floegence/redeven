package ai

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
)

func TestSideFirstTurnClaimsOnlyItsOrderedDraftUploads(t *testing.T) {
	t.Run("copy", func(t *testing.T) { testSideDraftUploads(t, false) })
	t.Run("context-only", func(t *testing.T) { testSideDraftUploads(t, true) })
}

func testSideDraftUploads(t *testing.T, contextOnly bool) {
	s := newRealtimeTestService(t, time.Millisecond)
	s.mu.Lock()
	cfg := *s.cfg
	cfg.SideThreadCreationEnabled = new(true)
	s.cfg = &cfg
	s.mu.Unlock()
	ctx, meta := t.Context(), testSendTurnMeta()
	p, err := s.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	req := StartSideTurnRequest{Question: "Read these in order.", Nonce: "ordered-fixture", ContextOnly: contextOnly}
	scope, err := s.CreateUploadStagingScope(ctx, owner, "side-draft:"+p.ThreadID+":"+req.Nonce)
	if err != nil {
		t.Fatal(err)
	}
	req.StagingScopeID, req.StagingCapability = scope.StagingScopeID, scope.Capability
	for _, text := range []string{"north.txt", "south.txt"} {
		hash := fmt.Sprintf("%x", sha256.Sum256([]byte(text)))
		u, err := s.SaveUpload(ctx, SaveUploadRequest{Owner: owner, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Reader: strings.NewReader(text), DisplayName: text, UploadRequestID: text, ExpectedContentSHA256: hash, ExpectedSizeBytes: int64(len(text)), DisplayNameSHA256: hash})
		if err != nil {
			t.Fatal(err)
		}
		req.AttachmentIDs = append([]string{u.AttachmentID}, req.AttachmentIDs...)
	}
	for _, change := range []func(*StartSideTurnRequest){
		func(r *StartSideTurnRequest) { r.Nonce = "another-draft" },
		func(r *StartSideTurnRequest) { r.StagingCapability = "wrong" },
		func(r *StartSideTurnRequest) { r.StagingScopeID, r.StagingCapability = "", "" },
		func(r *StartSideTurnRequest) { r.AttachmentIDs = []string{r.AttachmentIDs[0], r.AttachmentIDs[0]} },
	} {
		wrong := req
		change(&wrong)
		wrong.ClientRequestID = wrong.boundRequestID(p.ThreadID)
		if _, err := s.StartSideTurn(ctx, meta, p.ThreadID, wrong); err == nil {
			t.Fatal("invalid claim accepted")
		}
		_, found, err := s.threadRuntime.(flruntime.ThreadForkReader).LookupFork(ctx, flruntime.ForkThreadInput{SourceThreadID: identity.ThreadID(p.ThreadID), RequestKey: flruntime.RequestKey(sideRequestKey("fork", wrong.ClientRequestID)), ReferenceHistory: true})
		if err != nil || found {
			t.Errorf("invalid claim created a fork: found=%v err=%v", found, err)
		}
	}
	req.ClientRequestID = req.boundRequestID(p.ThreadID)
	if !contextOnly {
		release, err := s.taskFiles.acquire(ctx, p.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		_, err = s.StartSideTurn(ctx, meta, p.ThreadID, req)
		release()
		if !errors.Is(err, ErrSideParentWorkspaceBusy) {
			t.Fatalf("expected rejection before claiming uploads: %v", err)
		}
	}
	ack, err := s.StartSideTurn(ctx, meta, p.ThreadID, req)
	if err != nil {
		t.Fatal(err)
	}
	waitForFloretThreadIdle(t, s.threadRuntime, identity.ThreadID(ack.ThreadID))
	bound, err := s.OpenSideThread(ctx, meta, p.ThreadID, ack.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	view, err := s.threadRuntime.View(bound, identity.ThreadID(ack.ThreadID))
	if err != nil || len(view.Items) == 0 || len(view.Items[0].Attachments) != 2 {
		t.Fatalf("missing admitted attachments: %v", err)
	}
	for i, id := range req.AttachmentIDs {
		name := []string{"south.txt", "north.txt"}[i]
		if view.Items[0].Attachments[i].Name != name {
			t.Fatal("attachment order changed")
		}
		u, err := s.OpenCanonicalLiveAttachmentForTurn(bound, owner, ack.ThreadID, ack.TurnID, id)
		if err != nil {
			t.Fatal(err)
		}
		b, err := os.ReadFile(u.FilePath)
		if err != nil || string(b) != name {
			t.Fatal("incorrect child bytes", err)
		}
		if _, err := s.OpenCanonicalLiveAttachmentForTurn(ctx, owner, ack.ThreadID, ack.TurnID, id); err == nil {
			t.Fatal("bare child read")
		}
		if _, err := s.OpenCanonicalLiveAttachmentForTurn(ctx, owner, p.ThreadID, ack.TurnID, id); err == nil {
			t.Fatal("parent read child upload")
		}
	}
	if err := s.ReleaseUploadStagingScope(ctx, owner, scope.StagingScopeID, scope.Capability); err != nil {
		t.Fatal(err)
	}
	replay, err := s.StartSideTurn(ctx, meta, p.ThreadID, req)
	if err != nil || replay.ThreadID != ack.ThreadID || replay.TurnID != ack.TurnID {
		t.Fatal("lost receipt after staging release", err)
	}
}

func TestExistingThreadClaimsStagedAttachmentBeforeAdmission(t *testing.T) {
	for _, invalid := range []string{"valid", "initial", "attachment_only", "capability", "target", "owner", "missing_scope", "missing_capability", "duplicate"} {
		t.Run(invalid, func(t *testing.T) {
			svc := newRealtimeTestService(t, time.Millisecond)
			meta := testSendTurnMeta()
			thread, err := svc.CreateThread(t.Context(), meta, "attachment", "", "", "")
			if err != nil {
				t.Fatal(err)
			}
			owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
			if err != nil {
				t.Fatal(err)
			}
			scopeTarget := thread.ThreadID
			if invalid == "initial" {
				scopeTarget = "initial-attachment"
			}
			if invalid == "target" {
				scopeTarget = "another-thread"
			}
			if invalid == "owner" {
				owner, err = NewUploadOwner(meta.EndpointID, "another-user", meta.ChannelID)
				if err != nil {
					t.Fatal(err)
				}
			}
			scope, err := svc.CreateUploadStagingScope(t.Context(), owner, scopeTarget)
			if err != nil {
				t.Fatal(err)
			}
			content, name := "ATTACHMENT_ADMISSION_MARKER\n", "evidence.txt"
			upload, err := svc.SaveUpload(t.Context(), SaveUploadRequest{Owner: owner, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Reader: strings.NewReader(content), DisplayName: name, UploadRequestID: "upload-evidence", ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(content))), ExpectedSizeBytes: int64(len(content)), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
			if err != nil {
				t.Fatal(err)
			}
			capability := scope.Capability
			if invalid == "capability" {
				capability = "invalid"
			}
			req := SendUserTurnRequest{ClientRequestID: "attachment-turn", ThreadID: thread.ThreadID, StagingScopeID: scope.StagingScopeID, StagingCapability: capability, Input: RunInput{Text: "Read the attachment.", Attachments: []RunAttachmentIn{{AttachmentID: upload.AttachmentID}}}}
			if invalid == "attachment_only" {
				req.Input.Text = ""
			}
			if invalid == "initial" {
				req.ThreadID, req.ClientRequestID = "", ""
				req.Create = &CreateThreadRequest{ClientRequestID: scopeTarget, Title: "initial attachment", ModelID: thread.ModelID, WorkingDir: new(thread.ProjectDir)}
			}
			if invalid == "missing_scope" {
				req.StagingScopeID = ""
			}
			if invalid == "missing_capability" {
				req.StagingCapability = ""
			}
			if invalid == "duplicate" {
				req.Input.Attachments = append(req.Input.Attachments, req.Input.Attachments[0])
			}
			response, err := svc.SendUserTurn(t.Context(), meta, req)
			if invalid != "valid" && invalid != "initial" && invalid != "attachment_only" {
				if err == nil {
					t.Fatal("unauthorized staging claim accepted")
				}
				view, viewErr := svc.threadRuntime.View(t.Context(), identity.ThreadID(thread.ThreadID))
				if viewErr != nil || len(view.Items) != 0 {
					t.Fatalf("rejected input admitted: %+v %v", view, viewErr)
				}
				if _, err := svc.OpenStagingUpload(t.Context(), owner, scope.StagingScopeID, scope.Capability, upload.AttachmentID); err != nil {
					t.Fatalf("rejected input mutated upload: %v", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("send staged attachment: %v", err)
			}
			current, readErr := svc.threadRuntime.View(t.Context(), identity.ThreadID(response.ThreadID))
			if readErr != nil || len(current.Items) == 0 || len(current.Items[0].Attachments) != 1 {
				t.Fatalf("missing canonical attachment: %+v %v", current, readErr)
			}
			if _, err := svc.OpenCanonicalLiveAttachmentForTurn(t.Context(), owner, response.ThreadID, response.TurnID, upload.AttachmentID); err != nil {
				t.Fatalf("canonical attachment unreadable: %v", err)
			}
			if _, err := svc.OpenStagingUpload(t.Context(), owner, scope.StagingScopeID, scope.Capability, upload.AttachmentID); err != nil {
				t.Fatalf("in-flight preview lost its exact staging claim: %v", err)
			}
			if err := svc.ReleaseUploadStagingScope(t.Context(), owner, scope.StagingScopeID, scope.Capability); err != nil {
				t.Fatal(err)
			}
			if _, err := svc.OpenStagingUpload(t.Context(), owner, scope.StagingScopeID, scope.Capability, upload.AttachmentID); err == nil {
				t.Fatal("released preview remained readable")
			}
			replay, err := svc.SendUserTurn(t.Context(), meta, req)
			if err != nil || replay.TurnID != response.TurnID {
				t.Fatalf("retry: %+v %v", replay, err)
			}
			changed := req
			changed.Input.Attachments = nil
			if _, err := svc.SendUserTurn(t.Context(), meta, changed); !errors.Is(err, ErrTurnIdempotencyConflict) {
				t.Fatalf("changed attachment replay: %v", err)
			}
		})
	}
}

func TestFourIndependentImageDraftsBeforeFirstSend(t *testing.T) {
	svc := newRealtimeTestService(t, time.Millisecond)
	meta := testSendTurnMeta()
	owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	const name = "snapshot.png"
	var drafts [4]struct {
		request      SendUserTurnRequest
		body         []byte
		attachmentID string
	}
	for i := range drafts {
		id := fmt.Sprintf("independent-image-%d", i)
		target := id
		req := SendUserTurnRequest{Input: RunInput{Text: fmt.Sprintf("Image %d\nSecond line", i)}}
		if i < 2 {
			th, err := svc.CreateThread(t.Context(), meta, id, "", "", "")
			if err != nil {
				t.Fatal(err)
			}
			req.ClientRequestID, req.ThreadID, target = id, th.ThreadID, th.ThreadID
		} else {
			req.Create = &CreateThreadRequest{ClientRequestID: id, Title: id, WorkingDir: new(t.TempDir())}
		}
		scope, err := svc.CreateUploadStagingScope(t.Context(), owner, target)
		if err != nil {
			t.Fatal(err)
		}
		img := image.NewRGBA(image.Rect(0, 0, 1, 1))
		img.Set(0, 0, color.RGBA{R: uint8(40 * i), A: 255})
		var body bytes.Buffer
		if err := png.Encode(&body, img); err != nil {
			t.Fatal(err)
		}
		upload, err := svc.SaveUpload(t.Context(), SaveUploadRequest{Owner: owner, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Reader: bytes.NewReader(body.Bytes()), DisplayName: name, UploadRequestID: id, ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256(body.Bytes())), ExpectedSizeBytes: int64(body.Len()), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
		if err != nil {
			t.Fatal(err)
		}
		req.StagingScopeID, req.StagingCapability = scope.StagingScopeID, scope.Capability
		req.Input.Attachments = []RunAttachmentIn{{AttachmentID: upload.AttachmentID}}
		drafts[i].request, drafts[i].body, drafts[i].attachmentID = req, body.Bytes(), upload.AttachmentID
	}
	for _, i := range []int{2, 0, 3, 1} {
		d := drafts[i]
		sent, err := svc.SendUserTurn(t.Context(), meta, d.request)
		if err != nil {
			t.Fatal(err)
		}
		view, err := svc.threadRuntime.View(t.Context(), identity.ThreadID(sent.ThreadID))
		if err != nil || len(view.Items) == 0 || view.Items[0].Text != d.request.Input.Text || len(view.Items[0].Attachments) != 1 {
			t.Fatalf("wrong history for draft %d: %v", i, err)
		}
		file, err := svc.OpenCanonicalLiveAttachmentForTurn(t.Context(), owner, sent.ThreadID, sent.TurnID, d.attachmentID)
		if err != nil {
			t.Fatal(err)
		}
		result, err := os.ReadFile(file.FilePath)
		if err != nil || !bytes.Equal(result, d.body) {
			t.Fatalf("wrong image for draft %d: %v", i, err)
		}
		foreign := drafts[(i+1)%len(drafts)].attachmentID
		if _, err := svc.OpenCanonicalLiveAttachmentForTurn(t.Context(), owner, sent.ThreadID, sent.TurnID, foreign); err == nil {
			t.Fatalf("foreign image in draft %d", i)
		}
	}
}
