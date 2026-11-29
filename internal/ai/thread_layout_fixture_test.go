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
		"late-receipt-v7.129.1":        "103b656fc733bd9f68a703e0ff9b8fa73dac6812a74cea519f2609702fa365cb",
		"compaction-v7.64.0":           "a6fd904f136730451c074134c5b4fa2405eee21fb2384b4b1cc8915df7536af0",
		"compaction-v7.68.2":           "cc52a1a424779fbb29e4074fef53e7ced39a02190ece6306b7c45b23b9aa7fbb",
		"tool-correction-v7.69.1":      "499f8de3e1c0d4e1a90e424b81663f08d27ebea745802a0510a57b310cf25612",
		"host-work-completed-v7.106.2": "c9332b3ea87dd9098a2de183767a78968bf3ae14ca92ac37982a261f9813b203",
		"10ce4c152":                    "207d7b1324a7745c4d4a622c96587f64e14d5ae3cd6b34c06689783325994dac",
		"10ce4c152-lifecycle":          "a5cee38c3eb44ac64466bcb86023121fa0b4a7ead5dfab91efc63a6ad29a3add",
		"10ce4c152-waiting":            "dc84e5b9e0e850466ec1a6f46dc509dad9b75dcaa87515650c2dac30017e7e18",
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
