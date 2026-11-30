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
		"late-receipt-v7.129.1":        "5005f699f36a8b7f4d26a442783ecb3477a66a5d16c0982509c135a727af490f",
		"compaction-v7.64.0":           "94210aca9c6e1969d9a10e9e1c5666eedf6ea9ce3fff1add9068fc6e03fa6260",
		"compaction-v7.68.2":           "9ca8d22b4ffcf43b2ea86785f9be82aa1f643e8e87e63c438e4f636a9c2a75c2",
		"tool-correction-v7.69.1":      "8adec49e82c1733a356a23821faa54254739b1d302d68743e0d912cd4e30d2a4",
		"host-work-completed-v7.106.2": "a815d3be7409448455f7989ac7783937964a0c86024da48d32bd8fd2c10cb93b",
		"10ce4c152":                    "54cef8fd572b18b9e81cf13ead70991a925723f34068a45c744e0d0f5d724785",
		"10ce4c152-lifecycle":          "5efdba9d1108545beab11501b55b694c02b4ce3b793bd34732d59c6404dd81cb",
		"10ce4c152-waiting":            "ed5516755c038fc691b1f301538ceded69df7ff8fd0c26804d424d1abb1ef132",
	}
	data, err := os.ReadFile(filepath.Join("testdata", "thread-layout-v2", name+".tar.gz"))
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
