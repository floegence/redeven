package ai

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func installThreadLayoutFixture(t *testing.T, state, name string) {
	t.Helper()
	digests := map[string]string{
		"late-receipt-v7.129.1":        "b265945f926b3a6bf3404c31fe220daa5f09d8ef8676a9c054a25a4d6d0712c3",
		"compaction-v7.64.0":           "cedec25cc7fbf6c478f2a8d7b3ea478546dd9138aa689b7f0f61b098d9036ce4",
		"compaction-v7.68.2":           "975950a2b014649ec5f428469e7dc0ff63367755249fa507d8c982c9a1d7bc30",
		"tool-correction-v7.69.1":      "5b5aa44773e63059a5c7d0637e3d0e5e3f471cf56b88a4ce6c4be16326a964d9",
		"host-work-completed-v7.106.2": "ad366d3bfb52ce42ea10d57c8d32e1ee0547a5f930148cf1372dd3e4c51c83c6",
		"10ce4c152":                    "35eb1ddc67f4d88232109b50d161359b1fc4d71e661764d6a960a16b7a26d3a4",
		"10ce4c152-lifecycle":          "d4221f0dbd4b3275f17391b8d5e1f57816838e31375ac2489a82a833b938a843",
		"10ce4c152-waiting":            "3ddd03bdef2b67fe181cbac4db98c9a0b2cc0d346a3711a58f5d7474acb10e67",
	}
	data, err := os.ReadFile(filepath.Join("testdata", "thread-layout-v1", name+".tar.gz"))
	if err != nil || fmt.Sprintf("%x", sha256.Sum256(data)) != digests[name] {
		t.Fatalf("invalid converted fixture %s: %v", name, err)
	}
	archive, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	defer archive.Close()
	reader := tar.NewReader(archive)
	for {
		member, err := reader.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		if member.Typeflag != tar.TypeReg || !filepath.IsLocal(member.Name) || (member.Name != "floret_threads.sqlite" && !strings.HasPrefix(member.Name, "floret_threads.sqlite.d/")) {
			t.Fatalf("unexpected fixture member %q", member.Name)
		}
		path := filepath.Join(state, "ai", member.Name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			t.Fatal(err)
		}
		_, err = io.Copy(file, reader)
		closeErr := file.Close()
		if err != nil || closeErr != nil {
			t.Fatalf("extract %s: %v %v", name, err, closeErr)
		}
	}
}
