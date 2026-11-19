package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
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
	source, digest := os.Getenv("REDEVEN_CPU_SYNTHETIC_STORE_COPY"), os.Getenv("REDEVEN_CPU_SYNTHETIC_STORE_SHA256")
	if source != "" || digest != "" {
		size, err := copyQualificationColdStore(source, path, digest, target)
		if err != nil {
			t.Fatal(err)
		}
		return size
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

func copyQualificationColdStore(source, destination, digest string, target int64) (int64, error) {
	expected, err := hex.DecodeString(digest)
	if source == "" || err != nil || len(expected) != sha256.Size {
		return 0, fmt.Errorf("a closed synthetic SQLite fixture and its SHA-256 are required together")
	}
	for _, suffix := range []string{"-wal", "-journal"} {
		if _, err := os.Lstat(source + suffix); !os.IsNotExist(err) {
			return 0, fmt.Errorf("cold fixture requires a closed, checkpointed database")
		}
	}
	info, err := os.Lstat(source)
	if err != nil || !info.Mode().IsRegular() || info.Size() < target {
		return 0, fmt.Errorf("cold fixture must be a regular file of at least the target size")
	}
	if err := copyTargetThreadFile(source, destination); err != nil {
		return 0, err
	}
	got, err := targetThreadFileSHA256(destination)
	if err != nil {
		return 0, err
	}
	if !bytes.Equal(got[:], expected) {
		return 0, fmt.Errorf("cold fixture checksum mismatch")
	}
	return info.Size(), nil
}

func TestColdQualificationCopyRequiresFrozenSource(t *testing.T) {
	for _, reason := range []string{"valid", "checksum", "size", "wal", "journal", "existing"} {
		t.Run(reason, func(t *testing.T) {
			dir := t.TempDir()
			source, destination := filepath.Join(dir, "source"), filepath.Join(dir, "copy")
			body := []byte("fixture")
			if err := os.WriteFile(source, body, 0600); err != nil {
				t.Fatal(err)
			}
			digest := fmt.Sprintf("%x", sha256.Sum256(body))
			target := int64(len(body))
			switch reason {
			case "checksum":
				digest = strings.Repeat("0", 64)
			case "size":
				target++
			case "wal", "journal", "existing":
				blocked := source + "-" + reason
				if reason == "existing" {
					blocked = destination
				}
				if err := os.WriteFile(blocked, nil, 0600); err != nil {
					t.Fatal(err)
				}
			}
			size, err := copyQualificationColdStore(source, destination, digest, target)
			if (err == nil) != (reason == "valid") || err == nil && size != target {
				t.Fatalf("size=%d err=%v", size, err)
			}
		})
	}
}
