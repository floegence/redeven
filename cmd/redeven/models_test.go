package main

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"
)

func TestModelsCLIOffline(t *testing.T) {
	example, err := os.ReadFile("../../examples/flower-model-profile.json")
	if err != nil {
		t.Fatal(err)
	}
	for _, scenario := range []struct {
		args   []string
		input  []byte
		status int
	}{{[]string{"models", "validate"}, example, 0}, {[]string{"models", "validate", "--file", "../../examples/flower-model-profile.json"}, nil, 0}, {[]string{"models", "validate"}, []byte(`{"api_key":"secret"}`), 1}, {[]string{"models", "schema"}, nil, 0}, {[]string{"models", "apply"}, example, 2}} {
		var stdout, stderr bytes.Buffer
		status := runCLI(scenario.args, bytes.NewReader(scenario.input), &stdout, &stderr)
		if status != scenario.status || bytes.Contains(stderr.Bytes(), []byte(`"secret"`)) {
			t.Fatalf("%s: %d, %s", scenario.args, status, stderr.String())
		}
		if scenario.args[1] == "schema" && !json.Valid(stdout.Bytes()) {
			t.Fatal("invalid schema JSON")
		}
	}
}
