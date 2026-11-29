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
		"late-receipt-v7.129.1":        "86b4e62c746174cda47924cc192611e1a634b65d75e8ed83120d58f7b836cd7c",
		"compaction-v7.64.0":           "371f226946a4141017ef67981f675382dca8c316247afa8211a1ce39fbea06fd",
		"compaction-v7.68.2":           "7c95da0f8af114c6c0078241f498c4fda3bc991a3ca38c3f86e1304d436b6949",
		"tool-correction-v7.69.1":      "c5d5bc4830f34261f8c2be65d3a9e8d6d60ef22918930c89ed4f46e5853b0444",
		"host-work-completed-v7.106.2": "8a24e371ad1d5ace7439a5fd22c0391d6c257248e916baadad9f1e89a5bac6cd",
		"10ce4c152":                    "569d6048d736c6703f65cbf782ba3db69f9140e5ff01a4e0701b602c9c70ed50",
		"10ce4c152-lifecycle":          "270587b4f52d2c18dda91dd546d68ba6ab867cd124114adad74e20f4fa2e0588",
		"10ce4c152-waiting":            "b9122b3d7653b99b215d1171a8fe4103a9e81a5ac03979a7c0ce402a471ab791",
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
