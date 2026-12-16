package codeapp

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/automation/schedule"
	"github.com/floegence/redeven/internal/codeapp/appserver"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/settings"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Exercises real provider turns, real HTTP tools and durable scheduling with no
// browser/session bearer. Cluster endpoints are explicitly controlled test APIs.
func TestE2E_AutomationScheduledHTTPReportsAndRestart(t *testing.T) {
	if os.Getenv("REDEVEN_AUTOMATION_REAL_MODEL") != "1" {
		t.Skip("requires explicit real-model qualification")
	}
	source := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	cfg, err := config.Load(filepath.Join(source, "config.json"))
	if err != nil || cfg.AI == nil {
		t.Fatal("configured model unavailable")
	}
	sourceConfig, err := os.ReadFile(filepath.Join(source, "config.json"))
	if err != nil {
		t.Fatal(err)
	}
	sourceSecrets, err := os.ReadFile(filepath.Join(source, "secrets.json"))
	if err != nil {
		t.Fatal(err)
	}
	sourceSecretsDigest := sha256.Sum256(sourceSecrets)
	defer func() {
		after, e := os.ReadFile(filepath.Join(source, "config.json"))
		if e != nil || string(after) != string(sourceConfig) {
			t.Error("source config changed")
		}
		secretsAfter, e := os.ReadFile(filepath.Join(source, "secrets.json"))
		if e != nil || sha256.Sum256(secretsAfter) != sourceSecretsDigest {
			t.Error("source credentials changed")
		}
	}()
	providerID := os.Getenv("REDEVEN_FLOWER_PROMPT_PROVIDER_ID")
	var provider config.AIProvider
	var model config.AIProviderModel
	for _, p := range cfg.AI.Providers {
		if p.ID == providerID && p.Type == "deepseek" {
			for _, m := range p.EffectiveModels() {
				if m.ModelName == "deepseek-flash" {
					provider, model = p, m
				}
			}
		}
	}
	if provider.ID == "" {
		t.Fatal("explicit DeepSeek qualification provider unavailable")
	}
	// The settings reader acquires a file lock. Keep it inside the test root.
	profile := filepath.Join(t.TempDir(), "secrets.json")
	if err = os.WriteFile(profile, sourceSecrets, 0600); err != nil {
		t.Fatal(err)
	}
	key, found, err := settings.NewSecretsStore(profile).GetAIProviderAPIKey(provider.ID)
	if err != nil || !found || key == "" {
		t.Fatal("credential unavailable")
	}
	provider.ModelSelection = nil
	provider.Models = []config.AIProviderModel{model}
	modelID := provider.ID + "/" + model.ModelName
	root := t.TempDir()
	home := filepath.Join(root, "home")
	if err = os.MkdirAll(home, 0700); err != nil {
		t.Fatal(err)
	}
	configPath := filepath.Join(root, "config.json")
	local := &config.Config{LocalEnvironmentPublicID: "acceptance-env", PermissionPolicy: &config.PermissionPolicy{SchemaVersion: 1, LocalMax: &config.PermissionSet{Read: true, Write: true, Execute: true}}}
	if err = config.Save(configPath, local); err != nil {
		t.Fatal(err)
	}
	owner := automation.Owner{User: "acceptance-user", Environment: local.LocalEnvironmentPublicID}
	storePath := filepath.Join(root, "workflows.sqlite")
	var store *automation.Store
	var ready *aiReadinessController
	var executor *automationExecutor
	var engine *automation.Engine
	var schedules *automation.Schedules
	open := func() {
		store, err = automation.Open(storePath)
		if err != nil {
			t.Fatal(err)
		}
		authority := automationAuthority(store, configPath, nil)
		opts := ai.Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: filepath.Join(root, "ai"), AgentHomeDir: home, Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: modelID, Providers: []config.AIProvider{provider}}, ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 2 * time.Minute, FirstOutputTimeout: time.Minute, IdleTimeout: time.Minute}, ResolveProviderAPIKey: func(id string) (string, bool, error) { return key, id == provider.ID, nil }, Automation: store, AutomationAuthorize: authority}
		ready = newAIReadinessController(context.Background(), opts, nil, nil)
		ready.Start()
		waitForAIReadinessState(t, ready, appserver.AIReadinessReady)
		executor = &automationExecutor{provider: ready, store: store, configPath: configPath}
		engine = &automation.Engine{Store: store, Executor: executor}
		schedules = &automation.Schedules{Store: store, Authorize: executor.Authorize}
	}
	closeAll := func() {
		if ready != nil {
			_ = ready.Close()
			ready = nil
		}
		if store != nil {
			_ = store.Close()
			store = nil
		}
	}
	open()
	defer closeAll()
	ctx, cancel := context.WithTimeout(t.Context(), 14*time.Minute)
	defer cancel()
	var mu sync.Mutex
	observations := map[string][]string{}
	var outages atomic.Int32
	sourceServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/recover" {
			switch outages.Add(1) {
			case 1:
				panic(http.ErrAbortHandler)
			case 2:
				<-r.Context().Done()
				return
			}
			r.URL.Path = "/beta"
		}
		if r.URL.Path == "/missing" {
			http.Error(w, "controlled missing source", 503)
			return
		}
		id := strings.TrimPrefix(r.URL.Path, "/")
		if id != "alpha" && id != "beta" {
			http.NotFound(w, r)
			return
		}
		observed := time.Now().UTC().Format(time.RFC3339Nano)
		mu.Lock()
		observations[id] = append(observations[id], observed)
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"cluster_id": id, "healthy": true, "observed_at": observed})
	}))
	defer sourceServer.Close()
	takeObservations := func() map[string][]string {
		mu.Lock()
		defer mu.Unlock()
		batch := observations
		observations = map[string][]string{}
		return batch
	}
	reader := qualificationClusterReader(sourceServer)
	defer reader.Close()
	checkTools := func(r automation.Run) {
		t.Helper()
		service, leaseCtx, _, release, err := ready.AcquireAIService(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer release()
		meta, err := automationAuthority(store, configPath, nil)(leaseCtx, owner, r)
		if err != nil {
			t.Fatal(err)
		}
		for _, attempt := range r.Attempts {
			t.Logf("node=%s state=%s error=%s", attempt.NodeID, attempt.State, attempt.Error)
			if attempt.ThreadID == "" {
				continue
			}
			view, readErr := service.GetFlowerThreadDetail(leaseCtx, meta, attempt.ThreadID)
			if readErr != nil {
				t.Fatal(readErr)
			}
			if attempt.State == "failed" {
				t.Logf("canonical failure=%+v", view.Current.Failure)
			}
			readFile := false
			for _, item := range view.Current.Items {
				if item.Activity != nil {
					t.Logf("tool=%s status=%s", item.Activity.ToolName, item.Activity.Status)
					if item.Activity.ToolName == "file_read" && item.Activity.Status == "success" {
						readFile = true
					}
				}
			}
			if n, _ := r.Node(attempt.NodeID); (n.Origin == "inspect/verify" || n.ID == "finish") && !readFile {
				t.Error("missing successful file_read", attempt.NodeID)
			}
		}
	}
	runToEnd := func(id string) automation.Run {
		for ctx.Err() == nil {
			if err = engine.Step(ctx, owner, id); err != nil {
				t.Fatal(err)
			}
			r, e := store.Run(ctx, owner, id)
			if e != nil {
				t.Fatal(e)
			}
			if r.Status == "completed" || r.Status == "partial" || r.Status == "failed" || r.Status == "canceled" {
				checkTools(r)
				return r
			}
			select {
			case <-ctx.Done():
			case <-time.After(150 * time.Millisecond):
			}
		}
		t.Fatal("workflow qualification deadline")
		return automation.Run{}
	}
	publish := func(request string, d automation.Definition, clusters bool, tools ...string) automation.Workflow {
		w, e := store.Create(ctx, owner, request, d)
		if e != nil {
			t.Fatal(e)
		}
		service, leaseCtx, _, release, e := ready.AcquireAIService(ctx)
		if e != nil {
			t.Fatal(e)
		}
		defer release()
		meta := &session.Meta{UserPublicID: owner.User, EndpointID: owner.Environment, NamespacePublicID: "acceptance", FloeApp: "automation-qualification", CanRead: true, CanWrite: true, CanExecute: true}
		var options []ai.AutomationToolOption
		if clusters {
			ext, err := service.WorkflowExtensions(leaseCtx, meta, w.ID)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = ext.SaveMCPServer(leaseCtx, ai.MCPServerInput{Name: "Inspection", URL: reader.URL, Transport: "http", Enabled: true}); err != nil {
				t.Fatal(err)
			}
			options, err = service.WorkflowExtensionTools(leaseCtx, meta, w.ID)
			if err != nil || len(options) != 1 {
				t.Fatal("cluster reader unavailable", err)
			}
			tools = append(tools, options[0].Name)
		}
		if e = service.ValidateAutomationPublication(leaseCtx, meta, w.Definition, tools, options...); e != nil {
			t.Fatal(e)
		}
		_, e = store.Publish(ctx, owner, w.ID, w.Revision, automation.Grant{Enabled: true, Tools: tools, Model: d.Model, WorkingDirectory: d.WorkingDirectory, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: "acceptance", App: "automation-qualification", Read: true, Write: true, Execute: true}})
		if e != nil {
			t.Fatal(e)
		}
		w, e = store.Get(ctx, owner, w.ID)
		if e != nil {
			t.Fatal(e)
		}
		return w
	}
	scheduled := func(w automation.Workflow, cadence schedule.Cadence) automation.Run {
		plan, e := schedules.Save(ctx, owner, w.ID, automation.ScheduleInput{Version: w.PublishedVersion, Enabled: true, Cadence: cadence, Overlap: "skip", Missed: "latest", QueueLimit: 1})
		if e != nil {
			t.Fatal(e)
		}
		if e = schedules.Tick(ctx, plan.NextAt.Add(time.Millisecond), false); e != nil {
			t.Fatal(e)
		}
		claims, e := schedules.Claims(ctx, owner, w.ID)
		if e != nil || len(claims) != 1 || claims[0].Reference == "" {
			t.Fatal(claims, e)
		}
		receipt := claims[0]
		closeAll()
		open()
		retained, e := schedules.Claims(ctx, owner, w.ID)
		if e != nil || len(retained) != 1 || retained[0].Reference != receipt.Reference {
			t.Fatal("claim not recovered", e)
		}
		if e = schedules.Pause(ctx, owner, w.ID); e != nil {
			t.Fatal(e)
		}
		r, e := store.Run(ctx, owner, receipt.Reference)
		if e != nil {
			t.Fatal(e)
		}
		return r
	}
	parameters := func(url string) json.RawMessage { raw, _ := json.Marshal(map[string]string{"url": url}); return raw }
	news := automation.Definition{Title: "Daily news acceptance", Goal: "Read real technology news with explicit unavailable-source coverage and save an HTML report", Model: modelID, WorkingDirectory: home, MaxConcurrent: 2, TimeoutSeconds: 600, AllowPartial: true, Nodes: []automation.Node{
		{ID: "source", Title: "BBC technology feed", Kind: "tool", Tool: "http_get", Parameters: parameters("https://feeds.bbci.co.uk/news/technology/rss.xml")},
		{ID: "business", Title: "BBC business feed", Kind: "tool", Tool: "http_get", Parameters: parameters("https://feeds.bbci.co.uk/news/business/rss.xml")},
		{ID: "missing", Title: "Controlled unavailable source", Kind: "tool", Tool: "http_get", Parameters: parameters(sourceServer.URL + "/missing"), OutputSchema: json.RawMessage(`{"type":"object","properties":{"status":{"const":200}},"required":["status"]}`)},
		{ID: "coverage", Title: "Source coverage", Kind: "join", DependsOn: []string{"source", "business", "missing"}, JoinPolicy: "partial", MinimumSuccess: 2},
		{ID: "summary", Title: "Verify news", Kind: "agent", DependsOn: []string{"coverage"}, Instruction: "Read workflow context. Summarize exactly two distinct stories from the fetched BBC RSS feeds, the first from technology and the second from business. Deduplicate by URL. Retain original titles and URLs. Mark the unavailable source as a gap. Never claim complete coverage. Submit JSON {headline:string,stories:[{title:string,url:string}],complete:false,gaps:[string]}.", OutputSchema: json.RawMessage(`{"type":"object","required":["headline","stories","complete","gaps"],"properties":{"headline":{"type":"string"},"stories":{"type":"array","minItems":2,"maxItems":2,"items":{"type":"object","required":["title","url"],"properties":{"title":{"type":"string"},"url":{"type":"string"}}}},"complete":{"const":false},"gaps":{"type":"array","minItems":1,"items":{"type":"string"}}}}`)},
		{ID: "report", Title: "HTML news report", Kind: "render", DependsOn: []string{"summary"}, Template: `<h1>{{.Title}}</h1>{{range index .Inputs "summary"}}<h2>{{.headline}}</h2>{{range .stories}}<p><a href="{{.url}}">{{.title}}</a></p>{{end}}{{range .gaps}}<p>Gap: {{.}}</p>{{end}}{{end}}`},
		{ID: "save", Title: "Save report", Kind: "deliver", Tool: "artifact.save", DependsOn: []string{"report"}},
	}}
	newsFlow := publish("news", news, false)
	upcoming := time.Now().UTC().Add(3 * time.Minute)
	newsRun := scheduled(newsFlow, schedule.Cadence{Kind: "daily", Timezone: "UTC", Hour: upcoming.Hour(), Minute: upcoming.Minute()})
	newsRun = runToEnd(newsRun.ID)
	if newsRun.Status != "partial" || len(newsRun.Artifacts) != 1 || !strings.Contains(newsRun.Artifacts[0].Content, "bbc") {
		t.Fatalf("news outcome: %s artifacts=%d", newsRun.Status, len(newsRun.Artifacts))
	}
	checkNewsSource(t, newsRun)
	inspection := automation.Definition{Title: "Controlled cluster API inspection", Goal: "Inspect two isolated local cluster APIs and report actual observed coverage", Model: modelID, WorkingDirectory: home, MaxConcurrent: 2, TimeoutSeconds: 600, Nodes: []automation.Node{
		{ID: "inspect", Title: "Inspect cluster endpoints", Kind: "parallel", Concurrency: 2, Items: []automation.Item{{ID: "alpha", Label: "Alpha", Data: parameters(sourceServer.URL + "/alpha")}, {ID: "beta", Label: "Beta", Data: parameters(sourceServer.URL + "/beta")}}, Instruction: "Use the read_cluster MCP tool to fetch the exact assigned HTTP URL. This is a controlled read-only test endpoint. Submit the actual JSON cluster_id and healthy fields. Never infer health from an inaccessible endpoint.", OutputSchema: json.RawMessage(`{"type":"object","required":["cluster_id","healthy"],"properties":{"cluster_id":{"enum":["alpha","beta"]},"healthy":{"const":true}}}`)},
		{ID: "coverage", Title: "Verified coverage", Kind: "join", DependsOn: []string{"inspect"}},
		{ID: "report", Title: "Inspection report", Kind: "render", DependsOn: []string{"coverage"}, Template: `<h1>{{.Title}}</h1>{{range index .Inputs "coverage"}}<p>Observed {{.coverage.completed}} of {{.coverage.total}}</p>{{range index .results "inspect"}}<p>{{.cluster_id}}: {{.healthy}}</p>{{end}}{{end}}`},
		{ID: "save", Title: "Save inspection", Kind: "deliver", Tool: "artifact.save", DependsOn: []string{"report"}},
	}}
	inspectionFlow := publish("inspection", inspection, true)
	inspectionRun := scheduled(inspectionFlow, schedule.Cadence{Kind: "interval", IntervalMS: 1000})
	inspectionRun = runToEnd(inspectionRun.ID)
	if inspectionRun.Status != "completed" || len(inspectionRun.Artifacts) != 1 {
		t.Fatalf("inspection outcome %s", inspectionRun.Status)
	}
	checkClusterReads(t, inspectionRun, takeObservations())

	generic := automation.Definition{Format: automation.FlowFormat, Title: "Generic multistep inspection", Goal: "Inspect explicit targets and create arbitrary files", Model: modelID, MaxConcurrent: 2, TimeoutSeconds: 600, References: []automation.Reference{{ID: "format", Kind: "text", Label: "Report reference", Value: "Use an HTML heading and a table with cluster_id and healthy. Include observed coverage.", Mode: "fixed"}}, Nodes: []automation.Node{
		{ID: "start", Kind: "trigger", Title: "Manual", Trigger: &automation.Trigger{Mode: "manual", Overlap: "skip", Capacity: 1, QueueLimit: 1}},
		{ID: "inspect", Kind: "parallel", Title: "Inspect each cluster", DependsOn: []string{"start"}, Concurrency: 2, Items: []automation.Item{{ID: "alpha", Label: "Alpha", Data: parameters(sourceServer.URL + "/alpha")}, {ID: "beta", Label: "Beta", Data: parameters(sourceServer.URL + "/beta")}}, Steps: []automation.Node{
			{ID: "read", Kind: "task", Title: "Read target", Instruction: "Read the exact URL in your assigned item using the read_cluster MCP tool. Use file_write to save the response JSON to observed.json in your assigned attempt directory. Preserve every field including the exact observed_at timestamp and all fractional digits. Submit {cluster_id:string,healthy:boolean,file:string} with the actual identity, observed health and the full run-relative file path starting with steps/ and ending in /observed.json. Do not infer successful health without a response.", OutputSchema: json.RawMessage(`{"type":"object","required":["cluster_id","healthy","file"],"properties":{"file":{"type":"string","pattern":"^steps/.+/observed[.]json$"}}}`)},
			{ID: "verify", Kind: "task", Title: "Verify observation", DependsOn: []string{"read"}, Instruction: "Use automation_read_context to read the result body and file path. Read the actual observed.json from your predecessor for the same assigned cluster. Use file_read. Verify the target identity and observed health. Submit {verified:true,cluster_id:string,healthy:boolean,observed_at:string} only if the file supports it. Copy the exact timestamp from the file.", OutputSchema: json.RawMessage(`{"type":"object","required":["verified","cluster_id","healthy","observed_at"],"properties":{"verified":{"const":true}}}`)},
		}},
		{ID: "finish", Kind: "task", Title: "Create requested output", DependsOn: []string{"inspect"}, Instruction: "Read the report reference in inputs/references.json under the run workspace. Use the shared context index to fetch the verified result bodies for both items by ID. Write outputs/inspection.html under the run workspace with a table of alpha and beta, their observed health and coverage. Use file_write. Submit {file:string,targets:2} with the run-relative output path. Never claim a file exists before the tool succeeds.", OutputSchema: json.RawMessage(`{"type":"object","required":["file","targets"],"properties":{"file":{"const":"outputs/inspection.html"},"targets":{"const":2}}}`)},
	}}
	genericFlow := publish("generic", generic, true, "file_read", "file_write")
	genericRun, err := store.CreateRun(ctx, owner, genericFlow.ID, "generic-once", 1, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	genericRun = runToEnd(genericRun.ID)
	output, err := os.ReadFile(filepath.Join(genericRun.Directory, "outputs", "inspection.html"))
	if err != nil || genericRun.Status != "completed" || !strings.Contains(string(output), "alpha") || !strings.Contains(string(output), "beta") {
		t.Fatalf("generic outcome %s: %v", genericRun.Status, err)
	}
	if out := os.Getenv("REDEVEN_AUTOMATION_REPORT_DIR"); out != "" {
		if err = os.MkdirAll(out, 0700); err != nil {
			t.Fatal(err)
		}
		raw, _ := json.MarshalIndent(genericRun, "", "  ")
		if err = os.WriteFile(filepath.Join(out, "generic-run.json"), raw, 0600); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(filepath.Join(out, "generic-inspection.html"), output, 0600); err != nil {
			t.Fatal(err)
		}
	}
	checkClusterReads(t, genericRun, takeObservations())
	// Two independent reads. Drop the second connection, then let the real
	// HTTP deadline elapse. Reopen before each explicit, idempotent retry.
	recovery := automation.Definition{Title: "Recover interrupted reads", Goal: "Count confirmed endpoints", Model: modelID, WorkingDirectory: home, MaxConcurrent: 2, TimeoutSeconds: 180, Nodes: []automation.Node{
		{ID: "alpha", Title: "First endpoint", Kind: "tool", Tool: "http_get", Parameters: parameters(sourceServer.URL + "/alpha")},
		{ID: "beta", Title: "Recovering endpoint", Kind: "tool", Tool: "http_get", Parameters: parameters(sourceServer.URL + "/recover")},
		{ID: "verify", Title: "Verify identities", Kind: "agent", DependsOn: []string{"alpha", "beta"}, Instruction: "Read both confirmed endpoint responses from the shared workflow context. Submit the observed cluster_id values in alphabetical order as an object with the array field ids.", OutputSchema: json.RawMessage(`{"type":"object","required":["ids"],"properties":{"ids":{"type":"array","items":{"type":"string"}}}}`)},
	}}
	recoveryFlow := publish("recovery", recovery, false)
	recovered, err := store.CreateRun(ctx, owner, recoveryFlow.ID, "recover-reads", 1, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	for i := range 2 {
		recovered = runToEnd(recovered.ID)
		if recovered.Status != "failed" || outages.Load() != int32(i+1) {
			t.Fatalf("outage %d: %+v", i, recovered.Attempts)
		}
		closeAll()
		open()
		request := automation.RetryRequest{ID: fmt.Sprintf("retry-%d", i), Revision: recovered.Revision}
		for range 2 {
			if _, err = store.Retry(ctx, owner, recovered.ID, request); err != nil {
				t.Fatal(err)
			}
		}
	}
	recovered = runToEnd(recovered.ID)
	actual := takeObservations()
	var result struct {
		IDs []string `json:"ids"`
	}
	for _, a := range recovered.Attempts {
		if a.NodeID == "verify" && a.State == "completed" {
			if err := json.Unmarshal(a.Result, &result); err != nil {
				t.Fatal(err)
			}
		}
	}
	if recovered.Status != "completed" || outages.Load() != 3 || len(actual["alpha"]) != 1 || len(actual["beta"]) != 1 || !slices.Equal(result.IDs, []string{"alpha", "beta"}) {
		t.Fatalf("recovered status=%s reads=%v ids=%v", recovered.Status, actual, result.IDs)
	}
	t.Logf("interrupted connection, deadline and two explicit retries: %d requests for beta, %d for alpha", outages.Load(), len(actual["alpha"]))
	// Revoke after planning: no new run or source read can be admitted.
	plan, err := schedules.Save(ctx, owner, inspectionFlow.ID, automation.ScheduleInput{Revision: 2, Version: 1, Enabled: true, Cadence: schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: "skip", Missed: "latest", QueueLimit: 1})
	if err != nil {
		t.Fatal(err)
	}
	if err = store.Revoke(ctx, owner, inspectionFlow.ID); err != nil {
		t.Fatal(err)
	}
	if err = schedules.Tick(ctx, plan.NextAt.Add(time.Millisecond), false); err != nil {
		t.Fatal(err)
	}
	if len(takeObservations()) != 0 {
		t.Error("revoked schedule read sources")
	}
	if got, err := schedules.Claims(ctx, owner, inspectionFlow.ID); err != nil || len(got) != 1 {
		t.Fatal("revoked schedule admitted", got, err)
	}
	if out := os.Getenv("REDEVEN_AUTOMATION_REPORT_DIR"); out != "" {
		if err = os.MkdirAll(out, 0700); err != nil {
			t.Fatal(err)
		}
		for name, r := range map[string]automation.Run{"scheduled-news": newsRun, "scheduled-cluster-apis": inspectionRun, "recovered-reads": recovered} {
			raw, _ := json.MarshalIndent(r, "", "  ")
			if err = os.WriteFile(filepath.Join(out, name+".json"), raw, 0600); err != nil {
				t.Fatal(err)
			}
			digest := sha256.Sum256(raw)
			t.Log(name + " evidence SHA256 " + hex.EncodeToString(digest[:]))
			if len(r.Artifacts) == 0 {
				continue
			}
			if err = os.WriteFile(filepath.Join(out, name+".html"), []byte(r.Artifacts[0].Content), 0600); err != nil {
				t.Fatal(err)
			}
		}
	}
}

func qualificationClusterReader(sourceServer *httptest.Server) *httptest.Server {
	// Isolated workflows cannot run shell commands. Grant only a workflow-local
	// MCP reader that can fetch the two controlled APIs, including after reopen.
	remote := mcp.NewServer(&mcp.Implementation{Name: "inspection", Version: "1"}, nil)
	mcp.AddTool(remote, &mcp.Tool{Name: "read_cluster", Description: "GET the assigned cluster URL and return its JSON observation"}, func(ctx context.Context, _ *mcp.CallToolRequest, in struct {
		URL string `json:"url"`
	}) (*mcp.CallToolResult, any, error) {
		if in.URL != sourceServer.URL+"/alpha" && in.URL != sourceServer.URL+"/beta" {
			return nil, nil, fmt.Errorf("unknown cluster URL %q", in.URL)
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, in.URL, nil)
		if err != nil {
			return nil, nil, err
		}
		res, err := sourceServer.Client().Do(req)
		if err != nil {
			return nil, nil, err
		}
		defer res.Body.Close()
		body, err := io.ReadAll(res.Body)
		if err != nil {
			return nil, nil, err
		}
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(body)}}}, nil, nil
	})
	return httptest.NewServer(mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return remote }, &mcp.StreamableHTTPOptions{Stateless: true}))
}

func checkClusterReads(t *testing.T, run automation.Run, observations map[string][]string) {
	t.Helper()
	for _, id := range []string{"alpha", "beta"} {
		t.Logf("%s: %s reads=%d", run.Definition.Title, id, len(observations[id]))
		if len(observations[id]) == 0 {
			t.Fatalf("missing read of %s", id)
		}
	}
	type observation struct {
		ID       string `json:"cluster_id"`
		Healthy  bool   `json:"healthy"`
		Observed string `json:"observed_at"`
		File     string `json:"file"`
	}
	saved := map[string]string{}
	verified := map[string]string{}
	for _, a := range run.Attempts {
		n, _ := run.Node(a.NodeID)
		id := a.ItemID()
		if n.AssignedItem != nil {
			id = n.AssignedItem.ID
		}
		if id == "" {
			continue
		}
		var result observation
		if json.Unmarshal(a.Result, &result) != nil || result.ID != id || !result.Healthy {
			t.Fatalf("unexpected result for %s: %s", id, a.Result)
		}
		switch n.Origin {
		case "inspect/read":
			path := filepath.Join(a.Directory, "observed.json")
			data, err := os.ReadFile(path)
			var raw observation
			if err != nil || filepath.Join(run.Directory, result.File) != path {
				t.Fatalf("%s: file receipt %q does not match %q (%v)", id, result.File, path, err)
			}
			if json.Unmarshal(data, &raw) != nil || raw.ID != id || !raw.Healthy || !slices.Contains(observations[id], raw.Observed) {
				t.Fatalf("%s: file %.256s does not match observed responses %v", id, data, observations[id])
			}
			saved[id] = raw.Observed
		case "inspect/verify":
			if !slices.ContainsFunc(run.Contributions, func(c automation.Contribution) bool {
				return c.Kind == "result" && slices.Contains(n.DependsOn, c.NodeID) && slices.Contains(a.EvidenceRevisions, c.Revision)
			}) {
				t.Fatalf("%s: missing predecessor evidence, read %v", id, a.EvidenceRevisions)
			}
			verified[id] = result.Observed
			t.Logf("%s verification timestamp %s with evidence revisions %v", id, result.Observed, a.EvidenceRevisions)
		}
	}
	if run.Definition.Format == automation.FlowFormat {
		for _, id := range []string{"alpha", "beta"} {
			if saved[id] == "" || verified[id] != saved[id] {
				t.Fatalf("%s: verification %q, file %q", id, verified[id], saved[id])
			}
		}
	}
}

func checkNewsSource(t *testing.T, run automation.Run) {
	t.Helper()
	type story struct {
		Title string `xml:"title"`
		URL   string `xml:"link"`
	}
	type rss struct {
		Items []story `xml:"channel>item"`
	}
	feeds := map[string]rss{}
	var summary struct{ Stories []story }
	for _, a := range run.Attempts {
		switch a.NodeID {
		case "source", "business":
			var feed rss
			var response struct {
				Body   string
				Status int
			}
			if json.Unmarshal(a.Result, &response) != nil || response.Status != http.StatusOK || xml.Unmarshal([]byte(response.Body), &feed) != nil {
				t.Fatal("invalid BBC feed", a.NodeID)
			}
			feeds[a.NodeID] = feed
		case "summary":
			if json.Unmarshal(a.Result, &summary) != nil {
				t.Fatal("invalid news result")
			}
		}
	}
	if len(summary.Stories) != 2 || summary.Stories[0].URL == summary.Stories[1].URL {
		t.Fatal("expected two distinct stories")
	}
	for i, id := range []string{"source", "business"} {
		item := summary.Stories[i]
		if !slices.Contains(feeds[id].Items, item) {
			t.Fatalf("story not found in fetched RSS: %+v", item)
		}
	}
}
