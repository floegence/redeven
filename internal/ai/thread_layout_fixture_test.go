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
		"late-receipt-v7.129.1":        "9aa73d08c870b926111a659f54788d2ad4ba41b0d96f0b9795eaf57782be5e20",
		"compaction-v7.64.0":           "d5708baf4eca58b7cff4125080c9e5f682d3bd69684e729964d6a962b5e080c8",
		"compaction-v7.68.2":           "a8f4541ec60de5439b4b0905dacb1b6b675d90ad9b371972cc8fad814872fe02",
		"tool-correction-v7.69.1":      "7e2e7a23896157c6a4861f70a9154e168c35b627631ee01d238543c2e224f391",
		"host-work-completed-v7.106.2": "29d7e6649f72c563f6575e23c66dcabffcc2343593f2b208d8c6f015dc33f044",
		"10ce4c152":                    "cce5025de4d207bfdac55a94f65bdd9c7ede729e374243a33b47aa3ed8ed4938",
		"10ce4c152-lifecycle":          "36b51d46459a94130c0a9e18b996c23cdc0fe863568125c9f994ea6eb852922e",
		"10ce4c152-waiting":            "01153684ea10e8906def4fb827f1064fda20980a0ecaf7985a8f6ad75ef23507",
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
