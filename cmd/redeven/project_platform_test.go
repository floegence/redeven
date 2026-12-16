package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	larkws "github.com/larksuite/oapi-sdk-go/v3/ws"
)

type platformTransport struct {
	address string
	stream  string
	control string
}

func (fixture platformTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	switch request.URL.Host {
	case "api.github.com", "open.feishu.cn":
	default:
		return nil, fmt.Errorf("unexpected external request in platform qualification")
	}
	local := request.Clone(request.Context())
	local.URL.Path = "/" + request.URL.Host + local.URL.Path
	local.URL.RawPath = ""
	local.URL.Scheme, local.URL.Host, local.Host = "http", fixture.address, fixture.address
	if request.URL.Path == larkws.GenEndpointUri {
		local.Header.Set("X-Fixture-Stream", fixture.stream)
		local.Header.Set("X-Fixture-Control", fixture.control)
	}
	return http.DefaultTransport.RoundTrip(local)
}

type platformSocket struct {
	control string
	mu      sync.Mutex
	client  *websocket.Conn
	ack     chan string
}

func (socket *platformSocket) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	if request.Method == http.MethodPost && request.URL.Path == "/emit" && request.Header.Get("X-Fixture-Control") == socket.control {
		socket.emit(writer, request)
		return
	}
	if request.Method != http.MethodGet || request.URL.Path != "/stream" {
		http.NotFound(writer, request)
		return
	}
	upgrader := websocket.Upgrader{}
	client, err := upgrader.Upgrade(writer, request, nil)
	if err != nil {
		return
	}
	defer client.Close()
	socket.mu.Lock()
	socket.client = client
	socket.mu.Unlock()
	defer func() {
		socket.mu.Lock()
		if socket.client == client {
			socket.client = nil
		}
		socket.mu.Unlock()
	}()
	for {
		_, raw, err := client.ReadMessage()
		if err != nil {
			return
		}
		var frame larkws.Frame
		if frame.Unmarshal(raw) != nil {
			return
		}
		if frame.Method != int32(larkws.FrameTypeData) {
			continue
		}
		var reply larkws.Response
		if json.Unmarshal(frame.Payload, &reply) != nil || reply.StatusCode != 200 {
			return
		}
		select {
		case socket.ack <- larkws.Headers(frame.Headers).GetString(larkws.HeaderMessageID):
		case <-time.After(5 * time.Second):
			return
		}
	}
}

func (socket *platformSocket) emit(writer http.ResponseWriter, request *http.Request) {
	payload, err := io.ReadAll(http.MaxBytesReader(writer, request.Body, 16384))
	if err != nil || !json.Valid(payload) {
		writer.WriteHeader(400)
		return
	}
	id := uuid.NewString()
	headers := larkws.Headers{}
	headers.Add(larkws.HeaderMessageID, id)
	headers.Add(larkws.HeaderSum, "1")
	headers.Add(larkws.HeaderSeq, "0")
	headers.Add(larkws.HeaderType, string(larkws.MessageTypeEvent))
	frame := larkws.Frame{SeqID: 1, LogID: 1, Service: 1, Method: int32(larkws.FrameTypeData), Headers: headers, Payload: payload}
	data, err := frame.Marshal()
	if err != nil {
		writer.WriteHeader(500)
		return
	}
	socket.mu.Lock()
	defer socket.mu.Unlock()
	if socket.client == nil {
		writer.WriteHeader(503)
		return
	}
	if socket.client.WriteMessage(websocket.BinaryMessage, data) != nil {
		writer.WriteHeader(502)
		return
	}
	select {
	case received := <-socket.ack:
		if received == id {
			writer.WriteHeader(204)
			return
		}
	case <-request.Context().Done():
	case <-time.After(5 * time.Second):
	}
	writer.WriteHeader(504)
}

func TestProjectPlatformRuntime(t *testing.T) {
	port := os.Getenv("REDEVEN_TEST_PLATFORM_PORT")
	if port == "" {
		t.Skip("run through test:project-channels")
	}
	number, err := strconv.Atoi(port)
	root := os.Getenv("FLOEGENCE_TEST_RUN_DIR")
	state, stateErr := filepath.EvalSymlinks(os.Getenv("REDEVEN_TEST_PLATFORM_STATE"))
	if err != nil || number < 1024 || number > 65535 || !filepath.IsAbs(root) || stateErr != nil || !strings.HasPrefix(state, root+"/") || filepath.Dir(os.Getenv("HOME")) != filepath.Dir(state) {
		t.Fatal("expected isolated platform qualification")
	}
	control := uuid.NewString()
	server := httptest.NewServer(&platformSocket{control: control, ack: make(chan string, 1)})
	defer server.Close()
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.RegisterProtocol("https", platformTransport{address: "127.0.0.1:" + strconv.Itoa(number), stream: server.URL, control: control})
	http.DefaultTransport = transport
	defer transport.CloseIdleConnections()
	protocol := os.Getenv("REDEVEN_TEST_PLATFORM_PROTOCOL")
	if protocol != "http" && protocol != "https" {
		t.Fatal("invalid local protocol")
	}
	args := []string{"run", "--mode", "local", "--state-root", os.Getenv("REDEVEN_TEST_PLATFORM_STATE"), "--local-ui-bind", "127.0.0.1:0", "--local-ui-protocol", protocol, "--presentation", "machine", "--startup-report-file", filepath.Join(filepath.Dir(state), "startup.json")}
	if code := runCLI(args, os.Stdin, os.Stdout, os.Stderr); code != 0 {
		t.Fatalf("test runtime exited %d", code)
	}
}
