package ai

import (
	"bytes"
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

func TestWorkerClaudeSDKModels(t *testing.T) {
	ids, err := claudeModels(strings.NewReader(`["default","opus[1m]","provider/custom-release"]`))
	if err != nil || !slices.Equal(ids, []string{"default", "opus[1m]", "provider/custom-release"}) {
		t.Fatal(ids, err)
	}
	for _, bad := range []string{`null`, `["--option"]`, `["one"][]`, `[{"value":"private"}]`} {
		if _, err := claudeModels(strings.NewReader(bad)); err == nil {
			t.Fatalf("accepted %s", bad)
		}
	}
}

func TestWorkerModelProtocols(t *testing.T) {
	var input bytes.Buffer
	models, err := codexModels(json.NewEncoder(&input), json.NewDecoder(strings.NewReader(`
 {"id":1,"result":{}}
 {"method":"notice"}
 {"id":2,"result":{"data":[{"model":"first","id":"other"},{"model":"secret","hidden":true}],"nextCursor":"next"}}
 {"id":3,"result":{"data":[{"model":"second"}]}}
 `)))
	if err != nil || !slices.Equal(models, []string{"first", "second"}) || !strings.Contains(input.String(), `"cursor":"next"`) || strings.Contains(input.String(), "turn/start") {
		t.Fatal(models, err, input.String())
	}
	input.Reset()
	models, err = piModels(&input, json.NewDecoder(strings.NewReader(`{"id":"1","type":"response","command":"get_available_models","success":true,"data":{"models":[{"provider":"local","id":"nested/model","headers":{"secret":"private"}}]}}`)))
	if err != nil || !slices.Equal(models, []string{"local/nested/model"}) || !strings.Contains(input.String(), "get_available_models") {
		t.Fatal(models, err)
	}
	for _, tc := range []struct{ worker, model, tail string }{
		{"claude_code", "sonnet", "--model sonnet"}, {"antigravity", "fixture-1", "--model fixture-1"},
		{"opencode", "team/ns/model", "--model team/ns/model"}, {"codex", "fixture", "--model fixture -"},
	} {
		cli := workerAgentCLI{id: tc.worker}
		args, err := workerModelInvocation(cli, tc.model)
		if err != nil || !strings.HasSuffix(strings.Join(args, " "), tc.tail) {
			t.Fatal(args, err)
		}
		defaults, _ := workerModelInvocation(cli, "")
		if slices.Contains(defaults, "--model") {
			t.Fatal("default overridden")
		}
		for _, bad := range []string{"--anything", "name/*", "team/--bad", "local/a b", "local/../bad", "local/a\n"} {
			if _, err := workerModelInvocation(cli, bad); err == nil {
				t.Fatal("unsafe model", bad)
			}
		}
	}
}
