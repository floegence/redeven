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
		"late-receipt-v7.129.1":        "4d396d1a0785df0877fc1b34864abef404b33dff3950bc6c8d7efcccd2c0b41a",
		"compaction-v7.64.0":           "79e710c5e319e21b7441c0d0fad228676de72464fef89a5422d6f608dfa3d056",
		"compaction-v7.68.2":           "30a52ded623f2a3842770d065283b4b618ba9ec9821d1e8dd16d4929317249f7",
		"tool-correction-v7.69.1":      "1eb488ff86b2bae3c70df03fa56a0459e0b7eb04d92f4354e0dacfc11214dabb",
		"host-work-completed-v7.106.2": "8c4b8eba010ad49683b01ca7ced126113c223edb1083d4a5df90e407d804adf7",
		"10ce4c152":                    "dafbc29e8bbe1028d5052d8cee4025aa6606f5f7ffd67081e049060be8f085a3",
		"10ce4c152-lifecycle":          "a4cee6b6ca7321f3edf497ac5e791ef552627d39ec94fd959fe1e91b0a860f54",
		"10ce4c152-waiting":            "b509d11a543933ad9be8a58b82f53b6ffded2d29b170acc647a2dd4fc41dedcb",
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
