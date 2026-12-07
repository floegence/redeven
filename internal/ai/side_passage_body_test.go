package ai

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

func TestSideTurnChecksCompletePublishedText(t *testing.T) {
	const selection = "Harbor marker."
	prompt := strings.Repeat("User passage ⚓\n", 2300) + selection
	answer := strings.Repeat("Assistant passage ⚓\n", 1900) + selection
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		writeDeepSeekIntegrationTextResponse(w, w.(http.Flusher), "passage-response", answer)
	}))
	t.Cleanup(provider.Close)
	svc := newSendTurnTestServiceWithActivation(t, false, func(o *Options) {
		o.Config = &config.AIConfig{
			SideThreadCreationEnabled: new(true), CurrentModelID: "deepseek/deepseek-flash",
			Providers: []config.AIProvider{{
				ID: "deepseek", Name: "DeepSeek", Type: "deepseek", BaseURL: provider.URL + "/v1",
				Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}},
			}},
		}
		o.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
	})
	ctx, meta := t.Context(), testSendTurnMeta()
	parent, err := svc.CreateThread(ctx, meta, "Published passages", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: parent.ThreadID, ClientRequestID: "passage-parent", Input: RunInput{Text: prompt}}); err != nil {
		t.Fatal(err)
	}
	waitForFloretThreadIdle(t, svc.threadRuntime, identity.ThreadID(parent.ThreadID))
	page, err := svc.GetFlowerHistoryPage(ctx, meta, parent.ThreadID, flruntime.ThreadItemPageInput{Limit: 12, PreviewBytes: 128})
	if err != nil {
		t.Fatal(err)
	}
	digest := func(text string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(text))) }
	var passages []SideTurnPassage
	for _, item := range page.Items {
		var source string
		switch item.Kind {
		case flruntime.ThreadItemUser:
			source = prompt
		case flruntime.ThreadItemAssistant:
			source = answer
		default:
			continue
		}
		if item.ID == "" || item.Body == nil || item.Live || item.Text == source {
			t.Fatalf("expected bounded settled %s body", item.Kind)
		}
		passages = append(passages, SideTurnPassage{ItemID: item.ID, Label: "Quote", Text: selection, SourceSHA256: digest(source)})
	}
	if len(passages) != 2 || passages[0].SourceSHA256 != digest(prompt) || passages[1].SourceSHA256 != digest(answer) || passages[0].ItemID == passages[1].ItemID {
		t.Fatalf("expected distinct published user and assistant sources; got %+v", passages)
	}
	start := func(nonce string, values []SideTurnPassage) (SendUserTurnResponse, error) {
		req := StartSideTurnRequest{Nonce: nonce, Question: "Compare the passages.", StorageGeneration: svc.storageGeneration, Passages: values}
		req.ClientRequestID = req.boundRequestID(parent.ThreadID)
		return svc.StartSideTurn(ctx, meta, parent.ThreadID, req)
	}
	for i := range passages {
		partial := append([]SideTurnPassage(nil), passages...)
		partial[i].SourceSHA256 = digest(selection)
		var changed *SidePassageChangedError
		if _, err := start(fmt.Sprintf("partial-%d", i), partial); !errors.As(err, &changed) || changed.Index != i {
			t.Fatalf("partial hash %d: %v", i, err)
		}
	}
	if page, err := svc.ListSideThreads(ctx, meta, parent.ThreadID, 1, ""); err != nil || len(page.Threads) != 0 {
		t.Fatalf("rejected passages published a child: %v %v", page, err)
	}
	ack, err := start("complete", passages)
	if err != nil || ack.ThreadID == "" || ack.ThreadID == parent.ThreadID {
		t.Fatalf("full source digests: %v", err)
	}
	waitForFloretThreadIdle(t, svc.threadRuntime, identity.ThreadID(ack.ThreadID))
	children, err := svc.ListSideThreads(ctx, meta, parent.ThreadID, 2, "")
	if err != nil || len(children.Threads) != 1 || children.Threads[0].ThreadID != ack.ThreadID {
		t.Fatalf("expected only the admitted child: %v %v", children, err)
	}
}
