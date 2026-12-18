package ai

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Each CLI owns one conversation. A task-scoped MCP connection grants it
// access to the authorized working tree. No authority is inferred from stdout.
type workerWorkspace struct {
	started chan int
	pid     int
	server  *http.Server
	cancel  context.CancelFunc
	mu      sync.Mutex
	stopped chan struct{}
	stop    sync.Once
	failure error
	count   int
}

// Command evidence and CLI text share the output journal. Track the CLI
// reply separately so a successful command cannot stand in for an answer.
type workerReply struct {
	io.Writer
	received bool
}

func (r *workerReply) Write(data []byte) (int, error) {
	r.received = r.received || len(bytes.TrimSpace(data)) > 0
	return r.Writer.Write(data)
}

type workspaceCommand struct {
	Command string `json:"command" jsonschema:"Shell command in the selected repository"`
	Verify  bool   `json:"verify,omitempty" jsonschema:"For approved copies only. Mark the final regression check for independent replay on a fresh copy."`
}

func (w *workerWorkspace) close() error {
	if w == nil {
		return nil
	}
	w.stop.Do(func() {
		w.cancel()
		_ = w.server.Close()
		close(w.stopped)
	})
	// Drain any active command before taking a patch snapshot or removing state.
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.failure
}

func (m *workerAgentManager) openWorkerWorkspace(ctx context.Context, request workerAgentStartRequest, identity, scratch string, capture *workerAgentOutputCapture) (*workerWorkspace, string, string, error) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, "", "", err
	}
	token := rand.Text()
	lifetime, cancel := context.WithCancel(ctx)
	w := &workerWorkspace{cancel: cancel, started: make(chan int, 1), stopped: make(chan struct{})}
	server := mcp.NewServer(&mcp.Implementation{Name: "redeven", Version: "1"}, nil)
	mcp.AddTool(server, &mcp.Tool{Name: "run", Description: "Run a shell command in the offline, authorized repository. Each call starts at its root. Files persist. Returns the observed exit code and bounded output."}, func(call context.Context, _ *mcp.CallToolRequest, input workspaceCommand) (*mcp.CallToolResult, workerCommandObservation, error) {
		w.mu.Lock()
		defer w.mu.Unlock()
		var empty workerCommandObservation
		if w.failure != nil || lifetime.Err() != nil || call.Err() != nil {
			return nil, empty, errors.New("workspace closed")
		}
		if strings.TrimSpace(input.Command) == "" || len(input.Command) > 8192 || strings.ContainsRune(input.Command, 0) {
			return nil, empty, errors.New("invalid repository command")
		}
		if input.Verify && request.Scope == nil {
			return nil, empty, errors.New("only approved delivery copies support independent verification")
		}
		if w.pid == 0 {
			select {
			case w.pid = <-w.started:
			case <-call.Done():
				return nil, empty, call.Err()
			case <-lifetime.Done():
				return nil, empty, lifetime.Err()
			}
		}
		if w.count >= 24 || capture.reason() != "" || request.AuthorizeDevelopment != nil && request.AuthorizeDevelopment(ctx) != nil {
			w.failure = errors.New("repository access ended")
			return nil, empty, w.failure
		}
		w.count++
		m.store.SetWorkerProcess(capture.workID, "command", 0, w.pid)
		defer m.store.SetWorkerProcess(capture.workID, "model", 0, w.pid)
		capture.verifyCommand = ""
		step, stop := context.WithCancel(lifetime)
		defer stop()
		unsubscribe := context.AfterFunc(call, stop)
		defer unsubscribe()
		fmt.Fprintln(capture, "Running in selected repository:", input.Command)
		observed, err := runRepositoryCommand(step, request.WorkingDir, scratch, identity, input.Command)
		if err != nil {
			w.failure = err
			// Never deliver another observation to a client being stopped. Closing
			// the transport after CLI exit also releases disconnected MCP calls.
			if ctx.Err() != nil {
				<-w.stopped
			}
			return nil, empty, errors.New("repository command interrupted. Inspect any partial changes before continuing")
		}
		fmt.Fprintf(capture, "Exit code: %d\n%s\n", observed.Code, observed.Output)
		if input.Verify && observed.Code == 0 {
			capture.verifyCommand = input.Command
		}
		return nil, observed, nil
	})
	handler := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true})
	w.server = &http.Server{ReadTimeout: 10 * time.Second, IdleTimeout: 10 * time.Second, MaxHeaderBytes: 16 << 10, Handler: http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		if r.Host != listener.Addr().String() || r.URL.Path != "/mcp" || r.Header.Get("Origin") != "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			http.Error(rw, "forbidden", http.StatusForbidden)
			return
		}
		r.Body = http.MaxBytesReader(rw, r.Body, 64<<10)
		handler.ServeHTTP(rw, r)
	})}
	go func() { _ = w.server.Serve(listener) }()
	return w, "http://" + listener.Addr().String() + "/mcp", token, nil
}

func (m *workerAgentManager) prepareWorker(ctx context.Context, cli workerAgentCLI, binary string, request workerAgentStartRequest, identity, dir, source string, capture *workerAgentOutputCapture) (*exec.Cmd, *workerWorkspace, error) {
	args, err := workerModelInvocation(cli, request.WorkerModel)
	if err != nil {
		return nil, nil, err
	}
	env := workerAgentEnvironment(cli.id, os.Environ(), dir, source)
	execDir := dir
	var workspace *workerWorkspace
	var endpoint, token string
	if cli.taskMode() == "repository" {
		execDir = request.WorkingDir
	}
	if cli.supportsDevelopment() {
		scratch := filepath.Join(dir, "scratch")
		if err := os.Mkdir(scratch, 0700); err != nil {
			return nil, nil, err
		}
		workspace, endpoint, token, err = m.openWorkerWorkspace(ctx, request, identity, scratch, capture)
		if err != nil {
			return nil, nil, err
		}
		env = append(env, "REDEVEN_WORKSPACE_TOKEN="+token)
		switch cli.id {
		case "codex":
			args = slices.Insert(args, len(args)-1, "-c", fmt.Sprintf(`mcp_servers.redeven={url=%q,bearer_token_env_var="REDEVEN_WORKSPACE_TOKEN",required=true,tool_timeout_sec=135,default_tools_approval_mode="approve"}`, endpoint))
		case "pi":
			// --approve applies only to this fresh, private directory.
			config := filepath.Join(dir, ".pi")
			if err = os.Mkdir(config, 0700); err == nil {
				settings := fmt.Sprintf(`{"autoEnableCodemode":false,"mcpServers":{"redeven":{"url":%q,"headers":{"Authorization":"Bearer ${REDEVEN_WORKSPACE_TOKEN}"},"exposure":"direct","timeout":135}}}`, endpoint)
				err = os.WriteFile(filepath.Join(config, "mcp.json"), []byte(settings), 0600)
			}
			if err != nil {
				workspace.close()
				return nil, nil, err
			}
		}
	}
	if cli.id == "opencode" {
		env = append(env, openCodeWorkspacePolicy(endpoint))
	}
	launcher, argv := workerProcessInvocation(request.WorkingDir, identity, execDir, binary, args)
	cmd := workerCommandProcess(ctx, launcher, argv, request.WorkingDir, env)
	if cli.id == "opencode" && workspace != nil {
		// Allow the standalone client to stop its private server before exit.
		// CommandContext enforces WaitDelay if the client fails to exit.
		cmd.Cancel = func() error { return cmd.Process.Signal(os.Interrupt) }
	}
	if cli.id == "pi" && workspace != nil {
		return cmd, workspace, nil
	}
	cmd.Stdin = strings.NewReader(buildWorkerAgentPrompt(request))
	cmd.Stdout = &workerReply{Writer: capture}
	if cli.id == "opencode" {
		cmd.Stdout = &openCodeWorkerOutput{answer: capture}
	}
	return cmd, workspace, nil
}

func openCodeWorkspacePolicy(endpoint string) string {
	type rule struct {
		Action   string `json:"action"`
		Resource string `json:"resource"`
		Effect   string `json:"effect"`
	}
	permissions := []rule{{"*", "*", "deny"}}
	policies := []rule{}
	for _, action := range []string{"tool.use", "integration.connect", "mcp.use", "plugin.use", "skill.use", "websearch.use"} {
		policies = append(policies, rule{action, "*", "deny"})
	}
	config := map[string]any{"share": "disabled"}
	if endpoint != "" {
		permissions = append(permissions, rule{"redeven_run", "*", "allow"})
		policies = append(policies, rule{"mcp.use", "redeven", "allow"}, rule{"tool.use", "redeven_run:*", "allow"})
		workspace := map[string]any{
			"type": "remote", "url": endpoint, "oauth": false, "codemode": false,
			"headers": map[string]string{"Authorization": "Bearer {env:REDEVEN_WORKSPACE_TOKEN}"},
			"timeout": map[string]int{"execution": 135000},
		}
		config["mcp"] = map[string]any{"servers": map[string]any{"redeven": workspace}}
	}
	config["permissions"], config["policies"] = permissions, policies
	data, _ := json.Marshal(config)
	return "OPENCODE_CONFIG_CONTENT=" + string(data)
}
