package terminal

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"os/exec"
	"path/filepath"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

type codexStatus struct {
	Type  string   `json:"type"`
	Flags []string `json:"activeFlags"`
}

func (status codexStatus) phase() string {
	switch status.Type {
	case "idle":
		return "idle"
	case "active":
		for _, flag := range status.Flags {
			if flag == "waitingOnApproval" || flag == "waitingOnUserInput" {
				return "waiting_user"
			}
		}
		return "working"
	}
	return "unknown"
}

type codexThreadSelection struct {
	mu                   sync.Mutex
	pending              string
	thread, title, phase string
}

func (selection *codexThreadSelection) message(body []byte, fromTUI bool, publish func(string, string)) {
	var header struct {
		Method string
		ID     json.RawMessage
	}
	if json.Unmarshal(body, &header) != nil {
		return
	}
	selection.mu.Lock()
	defer selection.mu.Unlock()
	if fromTUI {
		switch header.Method {
		case "thread/start", "thread/resume", "thread/fork":
			var request struct{ Params struct{ Ephemeral bool } }
			if json.Unmarshal(body, &request) == nil && !request.Params.Ephemeral {
				selection.pending = string(header.ID)
			}
		case "turn/start", "thread/name/set":
			var request struct {
				Params struct {
					ThreadID string `json:"threadId"`
				}
			}
			if json.Unmarshal(body, &request) == nil && request.Params.ThreadID != "" && request.Params.ThreadID != selection.thread {
				selection.thread, selection.title, selection.phase = request.Params.ThreadID, "", "unknown"
				selection.pending = ""
				publish(selection.title, selection.phase)
			}
		}
		return
	}
	if header.Method == "" && len(header.ID) > 0 && string(header.ID) == selection.pending {
		selection.pending = ""
		var response struct {
			Result struct {
				Thread struct {
					ID, Name string
					Status   codexStatus
				}
			}
		}
		if json.Unmarshal(body, &response) == nil && response.Result.Thread.ID != "" {
			thread := response.Result.Thread
			selection.thread, selection.title, selection.phase = thread.ID, thread.Name, thread.Status.phase()
			publish(selection.title, selection.phase)
		}
		return
	}
	switch header.Method {
	case "thread/name/updated", "thread/status/changed", "turn/started", "turn/completed":
	default:
		return
	}
	var event struct {
		Params struct {
			ThreadID   string `json:"threadId"`
			ThreadName string `json:"threadName"`
			Status     codexStatus
		}
	}
	if json.Unmarshal(body, &event) != nil || selection.thread == "" || event.Params.ThreadID != selection.thread {
		return
	}
	switch header.Method {
	case "thread/name/updated":
		selection.title = event.Params.ThreadName
	case "thread/status/changed":
		selection.phase = event.Params.Status.phase()
	case "turn/started":
		selection.phase = "working"
	case "turn/completed":
		selection.phase = "idle"
	}
	publish(selection.title, selection.phase)
}

func prepareCodexObserver(ctx context.Context, dir, exe, cwd string) ([]string, func(context.Context, func(string, string))) {
	socket := filepath.Join(dir, "c.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		return nil, nil
	}
	closeListener := context.AfterFunc(ctx, func() { listener.Close() })
	return []string{"--remote", "unix://" + socket, "--cd", cwd}, func(ctx context.Context, publish func(string, string)) {
		defer closeListener()
		defer listener.Close()
		var admission sync.Mutex
		var admitted bool
		var handlers sync.WaitGroup
		server := &http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			admission.Lock()
			if ctx.Err() != nil || request.URL.Path != "/rpc" || request.Header.Get("Origin") != "" || admitted {
				admission.Unlock()
				http.Error(writer, "unavailable", http.StatusForbidden)
				return
			}
			admitted = true
			handlers.Add(1)
			admission.Unlock()
			defer func() { admission.Lock(); admitted = false; admission.Unlock(); handlers.Done() }()
			upgrader := websocket.Upgrader{}
			conn, err := upgrader.Upgrade(writer, request, nil)
			if err != nil {
				slog.Warn("Codex terminal handshake failed", "error", err)
				return
			}
			defer conn.Close()
			bridgeCodex(ctx, conn, exe, cwd, publish)
		})}
		_ = server.Serve(listener)
		server.Close()
		admission.Lock()
		admitted = true
		admission.Unlock()
		handlers.Wait()
	}
}

func bridgeCodex(parent context.Context, conn *websocket.Conn, exe, cwd string, publish func(string, string)) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	cmd := exec.CommandContext(ctx, exe, "app-server", "--listen", "stdio://")
	cmd.Dir = cwd
	input, err := cmd.StdinPipe()
	if err != nil {
		return
	}
	defer input.Close()
	output, err := cmd.StdoutPipe()
	if err != nil {
		return
	}
	defer output.Close()
	if err := cmd.Start(); err != nil {
		slog.Warn("Codex terminal app-server start failed", "error", err)
		return
	}
	var selection codexThreadSelection
	finished := make(chan struct{})
	go func() {
		defer close(finished)
		defer cancel()
		scanner := bufio.NewScanner(output)
		scanner.Buffer(make([]byte, 64<<10), 64<<20)
		for scanner.Scan() {
			body := scanner.Bytes()
			if conn.WriteMessage(websocket.TextMessage, body) != nil {
				return
			}
			selection.message(body, false, publish)
		}
	}()
	conn.SetReadLimit(64 << 20)
	for {
		_, body, err := conn.ReadMessage()
		if err != nil {
			break
		}
		var line bytes.Buffer
		if json.Compact(&line, body) != nil {
			slog.Warn("Codex terminal received a non-JSON message")
			break
		}
		selection.message(body, true, publish)
		line.WriteByte('\n')
		if _, err := line.WriteTo(input); err != nil {
			break
		}
	}
	cancel()
	input.Close()
	<-finished
	_ = cmd.Wait()
	publish("", "unknown")
}
