package ai

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestFlowerFileChunksPreserveBinaryMediaAcrossOffsets(t *testing.T) {
	data := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0, 127, 255}, 100000)...)
	name := filepath.Join(t.TempDir(), "extensionless")
	if err := os.WriteFile(name, data, 0600); err != nil {
		t.Fatal(err)
	}
	file, err := os.Open(name)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	first, err := ReadFlowerFileChunk(file, 0)
	if err != nil {
		t.Fatal(err)
	}
	second, err := ReadFlowerFileChunk(file, first.NextOffset)
	if err != nil {
		t.Fatal(err)
	}
	if first.MediaType != "image/png" || second.MediaType != first.MediaType || first.Version != second.Version || second.NextOffset != int64(len(data)) || !bytes.Equal(append(first.Bytes, second.Bytes...), data) {
		t.Fatal("binary file transfer lost media identity or bytes")
	}
	if _, err := ReadFlowerFileChunk(file, int64(len(data)+1)); !errors.Is(err, ErrFlowerFileOffset) {
		t.Fatalf("invalid offset: %v", err)
	}
}

func TestFlowerFileChunkSupportsEmptyDownloads(t *testing.T) {
	name := filepath.Join(t.TempDir(), "empty.json")
	if err := os.WriteFile(name, nil, 0600); err != nil {
		t.Fatal(err)
	}
	file, err := os.Open(name)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	chunk, err := ReadFlowerFileChunk(file, 0)
	if err != nil || chunk.MediaType != "application/json" || chunk.Size != 0 || chunk.NextOffset != 0 || len(chunk.Bytes) != 0 || chunk.Version == "" {
		t.Fatalf("empty download: %+v %v", chunk, err)
	}
}
