package terminal

import "testing"

func TestCodexSelectionIgnoresPrivateThreads(t *testing.T) {
	var selection codexThreadSelection
	var title, phase string
	observe := func(body string, fromTUI bool) {
		selection.message([]byte(body), fromTUI, func(name, state string) { title, phase = name, state })
	}
	observe(`{"id":1,"method":"thread/start","params":{}}`, true)
	observe(`{"id":2,"method":"thread/start","params":{"ephemeral":true}}`, true)
	observe(`{"id":1,"result":{"thread":{"id":"main","name":"Review","status":{"type":"idle"}}}}`, false)
	observe(`{"id":2,"result":{"thread":{"id":"other","name":"Private"}}}`, false)
	observe(`{"method":"thread/name/updated","params":{"threadId":"other","threadName":"Wrong"}}`, false)
	observe(`{"method":"thread/status/changed","params":{"threadId":"main","status":{"type":"active","activeFlags":["waitingOnApproval"]}}}`, false)
	if title != "Review" || phase != "waiting_user" {
		t.Fatalf("selection = %q %q", title, phase)
	}
	observe(`{"method":"thread/name/updated","params":{"threadId":"main","threadName":"New title"}}`, false)
	if title != "New title" {
		t.Fatal(title)
	}
}
