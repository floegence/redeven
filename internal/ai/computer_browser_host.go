package ai

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	browserHostProtocolVersion = 1
)

// Explicit startup CDP configuration follows the same source owner as pages
// connected later through the product UI. It cannot fall back to a page helper.
func (r *ComputerUseRuntime) prepareRegisteredBrowserSource(ctx context.Context, target string) error {
	r.connectMu.Lock()
	defer r.connectMu.Unlock()
	r.mu.RLock()
	executor, ok := r.executors[target].(*PlaywrightTargetExecutor)
	needed := ok && executor.runtimeManaged && executor.CDPURL != "" && executor.sourceHost == nil
	r.mu.RUnlock()
	if !needed {
		return nil
	}
	if _, err := r.managedResources(); err != nil {
		return err
	}
	host, err := r.browserSourceHostLocked(ctx)
	if err != nil {
		return err
	}
	executor.mu.Lock()
	defer executor.mu.Unlock()
	if executor.closed || len(executor.clients) != 0 {
		return errors.New("browser source already initialized")
	}
	r.mu.Lock()
	executor.sourceHost = host
	r.mu.Unlock()
	return nil
}

// Called with connectMu held. Recovery is explicit and retires all old grants.
func (r *ComputerUseRuntime) browserSourceHostLocked(ctx context.Context) (*browserSourceHost, error) {
	status := r.browserServiceSnapshot()
	if status.State == "recovering" || status.State == "failed" {
		return nil, errBrowserHostFailed
	}
	if r.browserHost != nil {
		if err := r.browserHost.ctx.Err(); err != nil {
			return nil, errBrowserHostFailed
		}
		return r.browserHost, nil
	}
	resources, err := r.managedResources()
	if err != nil {
		return nil, err
	}
	generation := r.browserServiceSnapshot().Generation
	host, err := startBrowserSourceHost(ctx, resources.NodeBinary, filepath.Join(filepath.Dir(resources.HelperPath), "redevenBrowserHost.mjs"), browserHostHandlers{Event: func(event browserHostEvent) { r.browserSourceGenerationEvent(generation, event) }})
	if err != nil {
		r.browserHostStopped(generation)
		return nil, err
	}
	r.browserHost = host
	r.mu.Lock()
	r.browserService.State = "ready"
	r.mu.Unlock()
	go func() { <-host.ctx.Done(); r.browserHostStopped(generation) }()
	return host, nil
}

type browserHostEvent struct {
	Reason  string `json:"reason,omitempty"`
	Binding string `json:"binding,omitempty"`
	Type    string `json:"type"`
	Target  string `json:"target,omitempty"`
	TabID   string `json:"tab_id,omitempty"`
}

type browserHostHandlers struct {
	Event func(browserHostEvent)
}

// The Runtime owns one source host. HTTP over its private Unix socket separates
// request lifetimes and data lanes; canceling one target never kills its peers.
// The socket and helper endpoint are never sent to a browser renderer.
type browserSourceHost struct {
	ctx       context.Context
	cancel    context.CancelFunc
	client    *http.Client
	cmd       *exec.Cmd
	stdin     io.WriteCloser
	directory string
	done      chan struct{}
	sequence  atomic.Uint64
	closeOnce sync.Once
	handlers  browserHostHandlers
}

const browserHostSocketName = "s"

func startBrowserSourceHost(ctx context.Context, node, helper string, handlers browserHostHandlers) (*browserSourceHost, error) {
	if !filepath.IsAbs(node) || !filepath.IsAbs(helper) {
		return nil, errors.New("browser host paths must be absolute")
	}
	directory, err := os.MkdirTemp("", "rdb-")
	if err != nil {
		return nil, err
	}
	socket := filepath.Join(directory, browserHostSocketName)
	lifetime, cancel := context.WithCancel(context.Background())
	host := &browserSourceHost{ctx: lifetime, cancel: cancel, directory: directory, done: make(chan struct{}), handlers: handlers}
	host.client = &http.Client{Transport: &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", socket)
		},
		MaxIdleConns: 32, MaxIdleConnsPerHost: 32, IdleConnTimeout: time.Minute,
	}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	cmd := exec.Command(node, helper, socket)
	host.cmd = cmd
	stdin, err := cmd.StdinPipe()
	if err != nil {
		cancel()
		_ = os.RemoveAll(directory)
		return nil, err
	}
	host.stdin = stdin
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		cancel()
		_ = os.RemoveAll(directory)
		return nil, err
	}
	cmd.Stderr = io.Discard
	if err := cmd.Start(); err != nil {
		_ = stdin.Close()
		cancel()
		_ = os.RemoveAll(directory)
		return nil, err
	}
	go func() {
		err := cmd.Wait()
		if err != nil && lifetime.Err() == nil {
			slog.Warn("browser source host exited", "pid", cmd.Process.Pid, "exit_code", cmd.ProcessState.ExitCode())
		}
		cancel()
		close(host.done)
	}()
	reader := bufio.NewReader(stdout)
	ready := make(chan error, 1)
	go func() {
		line, err := readComputerLine(reader, 16384)
		if err == nil {
			var response struct {
				Type    string `json:"type"`
				Version int    `json:"protocol_version"`
				Error   string `json:"error"`
			}
			if json.Unmarshal(line, &response) != nil || response.Type != "ready" || response.Version != browserHostProtocolVersion || response.Error != "" {
				err = errors.New("browser host protocol mismatch")
			}
		}
		ready <- err
	}()
	timer := time.NewTimer(20 * time.Second)
	defer timer.Stop()
	select {
	case err := <-ready:
		if err != nil {
			_ = host.Close()
			return nil, &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: "browser_host_handshake_invalid"}
		}
	case <-ctx.Done():
		_ = host.Close()
		return nil, ctx.Err()
	case <-timer.C:
		_ = host.Close()
		return nil, context.DeadlineExceeded
	}
	go host.events(reader)
	return host, nil
}

func (host *browserSourceHost) events(reader *bufio.Reader) {
	defer host.Close()
	for {
		line, err := readComputerLine(reader, 32768)
		if err != nil {
			return
		}
		var event browserHostEvent
		if json.Unmarshal(line, &event) != nil {
			return
		}
		switch event.Type {
		case "source_closed", "source_fault", "source_popup":
			if host.handlers.Event != nil {
				host.handlers.Event(event)
			}
		default:
			return
		}
	}
}

type browserHostBody struct {
	io.ReadCloser
	release func()
}

func (body *browserHostBody) Close() error {
	body.release()
	return body.ReadCloser.Close()
}

func (host *browserSourceHost) request(ctx context.Context, method, route string, body io.Reader) (*http.Response, error) {
	if err := host.ctx.Err(); err != nil {
		return nil, errBrowserHostFailed
	}
	ctx, cancel := context.WithCancel(ctx)
	stop := context.AfterFunc(host.ctx, cancel)
	release := func() { stop(); cancel() }
	request, err := http.NewRequestWithContext(ctx, method, "http://runtime.invalid"+route, body)
	if err != nil {
		release()
		return nil, err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := host.client.Do(request)
	if err != nil {
		release()
		return nil, err
	}
	response.Body = &browserHostBody{ReadCloser: response.Body, release: release}
	return response, nil
}

// The carrier owns these bounded failure facts. They never establish whether
// an operation ran; only a valid ordinary tool result can confirm that.
type browserHostCallError struct {
	reason string
	cause  error
}

func (e *browserHostCallError) Error() string { return "browser host: " + e.reason }
func (e *browserHostCallError) Unwrap() error { return e.cause }

func (host *browserSourceHost) call(ctx context.Context, method string, params, result any) error {
	return host.callObserved(ctx, method, params, result, "", nil)
}

func (host *browserSourceHost) callObserved(ctx context.Context, method string, params, result any, target string, observe func(computerPointer)) (err error) {
	reason := "response_unavailable"
	defer func() {
		if err != nil {
			err = &browserHostCallError{reason: reason, cause: err}
		}
	}()

	id := strconv.FormatUint(host.sequence.Add(1), 10)
	body, err := json.Marshal(map[string]any{"id": id, "method": method, "params": params})
	if err != nil || len(body) > 256*1024 {
		return errors.New("invalid browser host command")
	}
	response, err := host.request(ctx, http.MethodPost, "/command", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("browser host %s: %w", method, err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return errors.New("browser host command unavailable")
	}
	var reader io.Reader = response.Body
	if observe != nil && response.Header.Get("Content-Type") == "application/x-ndjson" {
		stream := bufio.NewReader(reader)
		if err := readComputerPointers(stream, id, target, observe); err != nil {
			return err
		}
		reader = stream
	}
	payload, err := io.ReadAll(io.LimitReader(reader, (24<<20)+1))
	if err != nil {
		return err
	}
	if len(payload) > 24<<20 {
		return errors.New("invalid browser host response")
	}
	reason = "invalid_response"
	var reply struct {
		ID     string          `json:"id"`
		Result json.RawMessage `json:"result"`
		Error  string          `json:"error"`
	}
	if json.Unmarshal(payload, &reply) != nil || reply.ID != id {
		return errors.New("browser host response provenance mismatch")
	}
	if reply.Error != "" {
		reason = "helper_rejected"
		if method == "source.admit" {
			switch reply.Error {
			case "BROWSER_SOURCE_CONNECTION_FAILED", "BROWSER_SOURCE_IDENTITY_CHANGED", "BROWSER_SOURCE_DISCONNECTED", "BROWSER_SOURCE_PROBE_FAILED", "BROWSER_SOURCE_PAGE_TIMEOUT", "BROWSER_SOURCE_INVENTORY_FAILED", "BROWSER_SOURCE_ALREADY_ADMITTED":
				reason = strings.ToLower(reply.Error)
				return &browserAdmissionError{reason}
			}
		}
		return errors.New("browser host rejected command")
	}
	if result != nil {
		if len(reply.Result) == 0 {
			return errors.New("browser host result missing")
		}
		return json.Unmarshal(reply.Result, result)
	}
	return nil
}

func (host *browserSourceHost) Close() error {
	if host == nil {
		return nil
	}
	host.closeOnce.Do(func() {
		host.cancel()
		host.client.CloseIdleConnections()
		_ = host.stdin.Close()
		select {
		case <-host.done:
		case <-time.After(2 * time.Second):
			_ = host.cmd.Process.Kill()
			<-host.done
		}
		_ = os.RemoveAll(host.directory)
	})
	return nil
}

// Only closed, page-content-free helper codes cross the host boundary.
type browserAdmissionError struct{ reason string }

func (e *browserAdmissionError) Error() string { return e.reason }
