package ai

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/florettest"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
)

func seedQualificationColdStore(t *testing.T, state string, target int64) int64 {
	t.Helper()
	path, err := floretThreadStorePath(state)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Fatal("cold history must start with a fresh database")
	}
	var size int64
	batchSize := 8
	if target >= 256<<20 {
		batchSize = 32
	}
	for batch := 0; size < target; batch++ {
		func() {
			host, err := flruntime.Open(t.Context(), flruntime.Options{Storage: storage.SQLite(path)})
			if err != nil {
				t.Fatal(err)
			}
			defer func() {
				if err := host.Shutdown(t.Context()); err != nil {
					t.Fatal(err)
				}
			}()
			var reply string
			threads, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) {
				gateway := florettest.NewScriptedGateway(flprovider.Identity{Provider: "test", Model: "cold-history", StateCompatibilityKey: "cold-history:v1"}, flprovider.Capabilities{Reasoning: flprovider.ReasoningUnsupported}, florettest.Step{Events: []flprovider.Event{{Type: flprovider.EventDelta, Text: reply}, {Type: flprovider.EventDone, Reason: "stop"}}})
				return flruntime.NewAgent(flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "cold-history", Name: "Cold history"}, SystemPrompt: "Keep the evidence.", Context: flconfig.ContextPolicy{ContextWindowTokens: 10_000_000}}, gateway)
			}))
			if err != nil {
				t.Fatal(err)
			}
			for index := range batchSize {
				serial := batch*batchSize + index
				key := flruntime.RequestKey(fmt.Sprintf("cold-history-%d", serial))
				thread, err := threads.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: key})
				if err != nil {
					t.Fatal(err)
				}
				line := fmt.Sprintf("Synthetic observation %08d. Store and verify the complete observation.\n", serial)
				reply = strings.Repeat(line, (512<<uint(index%4))*1024/len(line))
				input := fmt.Sprintf("Read synthetic observation %d.", serial)
				if _, err := threads.Send(t.Context(), flruntime.SendInput{ThreadID: thread.ThreadID, RequestKey: key, Input: flruntime.UserInput{Text: input}}); err != nil {
					t.Fatal(err)
				}
				deadline := time.Now().Add(time.Minute)
				for {
					summary, err := threads.(flruntime.ThreadSummaryReader).Summary(t.Context(), thread.ThreadID)
					if err != nil || time.Now().After(deadline) {
						t.Fatalf("wait for cold thread %d: %v", serial, err)
					}
					if summary.Activity == flruntime.ThreadActivityIdle {
						break
					}
					time.Sleep(5 * time.Millisecond)
				}
				view, err := threads.View(t.Context(), thread.ThreadID)
				if err != nil || view.LastOutcome == nil || *view.LastOutcome != flruntime.TurnOutcomeCompleted || len(view.Items) != 2 || view.Items[0].Text != input || view.Items[1].Text != reply {
					t.Fatalf("cold thread %d failed canonical round trip: %v, failure=%v", serial, err, view.Failure)
				}
			}
		}()
		info, err := os.Stat(path)
		if err != nil || info.Size() <= size {
			t.Fatalf("cold store did not grow: %v", err)
		}
		size = info.Size()
		t.Logf("verified cold threads=%d closed SQLite bytes=%d", (batch+1)*batchSize, size)
	}
	return size
}
