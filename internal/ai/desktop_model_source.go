package ai

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/floegence/floret/v7/observation"
	flprovider "github.com/floegence/floret/v7/provider"
	contextadapter "github.com/floegence/redeven/internal/ai/context/adapter"
	contextmodel "github.com/floegence/redeven/internal/ai/context/model"
	"github.com/floegence/redeven/internal/chatgpt"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/logsafe"
	"github.com/floegence/redeven/internal/runtimeservice"
	"github.com/floegence/redeven/internal/settings"
	"github.com/gorilla/websocket"
)

const (
	DesktopModelSourceProviderType      = "desktop_model_source"
	DesktopModelSourceProtocolVersion   = "redeven-desktop-model-source-rpc-v9"
	DesktopModelSourceDefaultSource     = "desktop_local_environment"
	desktopModelSourceModelIDPrefix     = "desktop:model_"
	defaultDesktopModelSourceRPCTimeout = 30 * time.Second
	desktopModelSourcePartBytes         = 32 << 10
	desktopModelSourceMaxPayloadBytes   = 32 << 20
	desktopModelSourceMaxBufferedBytes  = 64 << 20
	desktopModelSourceMaxPending        = 32
	desktopModelSourceMaxWireBytes      = 64 << 20
)

var errDesktopModelSourceProtocol = errors.New("desktop model source protocol error")

var desktopModelSourceReconnectBackoff = [...]time.Duration{
	time.Second,
	2 * time.Second,
	5 * time.Second,
	10 * time.Second,
	30 * time.Second,
}

type desktopModelSourceHTTPError struct {
	StatusCode int
	Cause      error
}

func (e *desktopModelSourceHTTPError) Error() string {
	if e == nil {
		return "desktop model source HTTP connection failed"
	}
	if e.Cause != nil {
		return e.Cause.Error()
	}
	return fmt.Sprintf("runtime-control returned HTTP %d", e.StatusCode)
}

func (e *desktopModelSourceHTTPError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Cause
}

type DesktopModelSourceSession struct {
	SessionID       string
	Source          string
	ProtocolVersion string
	ExpiresAtUnixMS int64
}

type DesktopModelSourceStatus struct {
	BindingState          string   `json:"binding_state,omitempty"`
	Connected             bool     `json:"connected"`
	Configured            bool     `json:"configured"`
	Available             bool     `json:"available"`
	ModelSource           string   `json:"model_source,omitempty"`
	SessionID             string   `json:"session_id,omitempty"`
	ExpiresAtUnixMS       int64    `json:"expires_at_unix_ms,omitempty"`
	ConnectedAtUnixMS     int64    `json:"connected_at_unix_ms,omitempty"`
	ModelCount            int      `json:"model_count"`
	MissingKeyProviderIDs []string `json:"missing_key_provider_ids,omitempty"`
	LastError             string   `json:"last_error,omitempty"`
}

type AIRuntimeStatus struct {
	PlatformError      string                    `json:"platform_error,omitempty"`
	PlatformAvailable  bool                      `json:"platform_available,omitempty"`
	RemoteConfigured   bool                      `json:"remote_configured"`
	DesktopModelSource *DesktopModelSourceStatus `json:"desktop_model_source,omitempty"`
}

type DesktopModelSourceModel struct {
	AccountID                     string                        `json:"account_id,omitempty"`
	BillingSource                 string                        `json:"billing_source,omitempty"`
	AliasGroup                    string                        `json:"alias_group,omitempty"`
	Quantization                  string                        `json:"quantization,omitempty"`
	ID                            string                        `json:"id"`
	Label                         string                        `json:"label,omitempty"`
	Provider                      string                        `json:"provider,omitempty"`
	ContextWindow                 int                           `json:"context_window,omitempty"`
	MaxOutputTokens               int                           `json:"max_output_tokens,omitempty"`
	EffectiveContextWindowPercent int                           `json:"effective_context_window_percent,omitempty"`
	InputModalities               []string                      `json:"input_modalities,omitempty"`
	SupportsImageInput            bool                          `json:"supports_image_input,omitempty"`
	ReasoningCapability           config.AIReasoningCapability  `json:"reasoning_capability,omitempty"`
	Capability                    *contextmodel.ModelCapability `json:"capability,omitempty"`
}

type DesktopAccountFact struct {
	State    string `json:"state"`
	Revision uint64 `json:"revision"`
}

type DesktopModelSourceModelSnapshot struct {
	Accounts              map[string]DesktopAccountFact `json:"accounts,omitempty"`
	Configured            bool                          `json:"configured"`
	CurrentModel          string                        `json:"current_model"`
	Models                []DesktopModelSourceModel     `json:"models"`
	MissingKeyProviderIDs []string                      `json:"missing_key_provider_ids,omitempty"`
}

type DesktopModelSourceConnectorOptions struct {
	Logger                *slog.Logger
	ConfigPath            string
	SecretsPath           string
	RuntimeControlBaseURL string
	RuntimeControlToken   string
	SessionID             string
	Source                string
	ExpiresAtUnixMS       int64
	StartupReportFile     string
	HTTPClient            *http.Client
}

type DesktopModelSourceStartupReport struct {
	Status                string   `json:"status"`
	SessionID             string   `json:"session_id"`
	PID                   int      `json:"pid"`
	Configured            bool     `json:"configured"`
	ModelCount            int      `json:"model_count"`
	MissingKeyProviderIDs []string `json:"missing_key_provider_ids,omitempty"`
}

type DesktopModelSourceRPCFrame struct {
	ProtocolVersion string                      `json:"protocol_version,omitempty"`
	ID              string                      `json:"id,omitempty"`
	Type            string                      `json:"type"`
	Method          string                      `json:"method,omitempty"`
	Params          json.RawMessage             `json:"params,omitempty"`
	Event           *StreamEvent                `json:"event,omitempty"`
	Result          json.RawMessage             `json:"result,omitempty"`
	Error           *DesktopModelSourceRPCError `json:"error,omitempty"`
	Part            []byte                      `json:"part,omitempty"`
	Final           bool                        `json:"final,omitempty"`
}

type DesktopModelSourceRPCError struct {
	Capacity    *FlowerCompactionCapacity `json:"capacity,omitempty"`
	Reprepare   bool                      `json:"reprepare,omitempty"`
	Code        string                    `json:"code,omitempty"`
	Message     string                    `json:"message,omitempty"`
	RetryAdvice *flprovider.RetryAdvice   `json:"retry_advice,omitempty"`
}

// Reconstruct only typed provider facts; prose is never recovery authority.
func (e *DesktopModelSourceRPCError) Unwrap() error {
	if e == nil {
		return nil
	}
	if e.Code == runErrorCodeHostedToolsConflict {
		return flprovider.ErrCompactionHostedToolsConflict
	}
	if c := e.Capacity; c != nil {
		if c.Kind == "image_count" {
			return &flprovider.MediaLimitError{Kind: "count", Actual: c.ActualImages, Limit: c.LimitImages}
		}
		if c.Kind == "image_bytes" {
			return &flprovider.MediaLimitError{Kind: "total_bytes", Actual: c.ActualBytes, Limit: c.LimitBytes}
		}
		if c.Source == "host_policy" {
			return &flprovider.RequestByteLimitError{ActualBytes: c.ActualBytes, LimitBytes: c.LimitBytes}
		}
		return errors.Join(&flprovider.ProviderHTTPError{StatusCode: 413}, flprovider.ErrContextOverflow)
	}
	if e.Reprepare {
		return &flprovider.RequestPreparationError{Cause: errors.New("temporary image reference unavailable")}
	}
	return nil
}

func (e *DesktopModelSourceRPCError) ProviderRetryAdvice() flprovider.RetryAdvice {
	if e == nil || e.RetryAdvice == nil {
		return flprovider.RetryAdvice{}
	}
	return *e.RetryAdvice
}
func validateDesktopModelSourceRPCError(e *DesktopModelSourceRPCError, model bool) error {
	if e == nil || strings.TrimSpace(e.Code) == "" || strings.TrimSpace(e.Message) == "" || (model && e.RetryAdvice == nil) {
		return fmt.Errorf("%w: missing error facts", errDesktopModelSourceProtocol)
	}
	if e.Capacity != nil {
		c := e.Capacity
		valid := (&observation.CompactionCapacity{Kind: c.Kind, Stage: c.Stage, Source: c.Source, ActualBytes: c.ActualBytes, LimitBytes: c.LimitBytes, ActualImages: c.ActualImages, LimitImages: c.LimitImages}).Validate() == nil
		if !model || !valid || e.Reprepare {
			return fmt.Errorf("%w: invalid capacity evidence", errDesktopModelSourceProtocol)
		}
	}
	if e.Reprepare && !model {
		return fmt.Errorf("%w: unexpected preparation evidence", errDesktopModelSourceProtocol)
	}
	if model {
		if _, ok := parseProviderFailure(e.Message); !ok {
			return fmt.Errorf("%w: missing provider failure envelope", errDesktopModelSourceProtocol)
		}
	}
	if e.RetryAdvice != nil {
		switch e.RetryAdvice.Category {
		case "", flprovider.RetryTransient, flprovider.RetryRateLimit, flprovider.RetryTimeout, flprovider.RetryStreamInterrupted, flprovider.RetryPermanent:
		default:
			return fmt.Errorf("%w: invalid retry category", errDesktopModelSourceProtocol)
		}
	}
	return nil
}

func desktopModelSourceFailureMessage(err error) string {
	if errors.Is(err, errDesktopModelSourceProtocol) {
		return "Desktop model source protocol is incompatible. Update and reconnect Desktop."
	}
	if errors.Is(err, context.Canceled) {
		return "Desktop model source disconnected."
	}
	code := classifyRunFailureCode(err, runErrorCodeProviderRequestFailed)
	return userFacingRunError(code, "")
}

// The connector owns readiness; this mapping only classifies a failed call.
func desktopModelSourceTransportError(err error) error {
	if err == nil {
		return nil
	}
	var adviser flprovider.RetryAdviser
	if errors.As(err, &adviser) {
		return err
	}
	advice := flprovider.RetryAdviceForError(err)
	if errors.Is(err, errDesktopModelSourceProtocol) || errors.Is(err, context.Canceled) {
		advice = flprovider.RetryAdvice{Category: flprovider.RetryPermanent}
	}
	var closed *websocket.CloseError
	if errors.As(err, &closed) {
		advice.Category = flprovider.RetryStreamInterrupted
		if !desktopModelSourceConnectionErrorRetryable(err) {
			advice.Category = flprovider.RetryPermanent
		}
	}
	return flprovider.WithRetryAdvice(err, advice)
}

func (e *DesktopModelSourceRPCError) Error() string {
	if e == nil {
		return "desktop model source request failed"
	}
	msg := strings.TrimSpace(e.Message)
	if msg == "" {
		msg = strings.TrimSpace(e.Code)
	}
	if msg == "" {
		msg = "desktop model source request failed"
	}
	return msg
}

type desktopModelSourceStreamRequest struct {
	Request ModelGatewayRequest `json:"request"`
}

type desktopModelSourcePrepareResult struct {
	CanCountInput bool                     `json:"can_count_input,omitempty"`
	Handle        string                   `json:"handle,omitempty"`
	Fingerprint   string                   `json:"fingerprint,omitempty"`
	Estimate      flprovider.TokenEstimate `json:"estimate"`
	Supported     bool                     `json:"supported"`
}

type desktopModelSourcePreparedOperation struct {
	Handle       string `json:"handle"`
	AttemptID    string `json:"attempt_id,omitempty"`
	AttemptEpoch int    `json:"attempt_epoch,omitempty"`
	OutputLimit  int64  `json:"output_limit,omitempty"`
}

type desktopModelSourceRegistryEntry struct {
	ModelName     string
	Model         DesktopModelSourceModel
	ProviderID    string
	WireModelName string
	ProviderCfg   config.AIProvider
}

type desktopModelSourceClient struct {
	log *slog.Logger

	mu                sync.Mutex
	session           DesktopModelSourceSession
	conn              *desktopModelSourceRuntimeConn
	connectedAtUnixMS int64
	lastErr           string
	connectionErr     error
	lastSnapshot      *DesktopModelSourceModelSnapshot
	currentModelID    string
}

type desktopModelSourceProvider struct {
	client         *desktopModelSourceClient
	defaultModelID string
	accountStopped func()
}

type desktopModelSourceRuntimeConn struct {
	ws        *websocket.Conn
	writeGate chan struct{}
	cleanupMu sync.Mutex
	mu        sync.Mutex
	pending   map[string]chan DesktopModelSourceRPCFrame
	failed    map[string]error
	buffered  int
	closed    bool
	closeErr  error
}

type desktopModelSourcePreparedTurn struct {
	canCountInput  bool
	conn           *desktopModelSourceRuntimeConn
	lifetime       context.Context
	accountStopped func()
	handle         string
	estimate       flprovider.TokenEstimate
	fingerprint    string
}

func (p *desktopModelSourceProvider) prepareTurn(ctx context.Context, req ModelGatewayRequest) (preparedModelGatewayTurn, error) {
	if p == nil || p.client == nil {
		return nil, ErrNotConfigured
	}
	if !isDesktopModelSourceModelID(req.Model) {
		req.Model = p.defaultModelID
	}
	preparedImages, err := prepareModelGatewayImages(ctx, req)
	if err != nil {
		return nil, err
	}
	p.client.mu.Lock()
	conn, session := p.client.conn, p.client.session
	p.client.mu.Unlock()
	if conn == nil || (session.ExpiresAtUnixMS > 0 && time.Now().UnixMilli() >= session.ExpiresAtUnixMS) {
		return nil, flprovider.WithRetryAdvice(errors.New("desktop model source is not connected"), flprovider.RetryAdvice{Category: flprovider.RetryTransient})
	}
	var out desktopModelSourcePrepareResult
	if err := conn.call(ctx, "ai.turn.prepare", desktopModelSourceStreamRequest{Request: preparedImages}, nil, &out); err != nil {
		if out.Handle != "" {
			(&desktopModelSourcePreparedTurn{conn: conn, handle: out.Handle}).release()
		}
		return nil, err
	}
	if !out.Supported {
		if out.Handle != "" {
			(&desktopModelSourcePreparedTurn{conn: conn, handle: out.Handle}).release()
			return nil, fmt.Errorf("%w: unsupported preparation returned a handle", errDesktopModelSourceProtocol)
		}
		return nil, errModelGatewayPreparationUnsupported
	}
	if out.Handle == "" || out.Fingerprint == "" || out.Estimate.EstimatedInputTokens <= 0 {
		if out.Handle != "" {
			(&desktopModelSourcePreparedTurn{conn: conn, handle: out.Handle}).release()
		}
		return nil, fmt.Errorf("%w: invalid prepared request", errDesktopModelSourceProtocol)
	}
	if err := ctx.Err(); err != nil {
		(&desktopModelSourcePreparedTurn{conn: conn, handle: out.Handle}).release()
		return nil, err
	}
	prepared := newDesktopModelSourcePreparedTurn(ctx, conn, out)
	prepared.accountStopped = p.accountStopped
	return prepared, nil
}

func newDesktopModelSourcePreparedTurn(ctx context.Context, conn *desktopModelSourceRuntimeConn, result desktopModelSourcePrepareResult) *desktopModelSourcePreparedTurn {
	p := &desktopModelSourcePreparedTurn{conn: conn, lifetime: ctx, handle: result.Handle, estimate: result.Estimate, fingerprint: result.Fingerprint, canCountInput: result.CanCountInput}
	context.AfterFunc(ctx, func() { p.release() })
	return p
}

func (p *desktopModelSourcePreparedTurn) release() {
	p.conn.cleanupMu.Lock()
	defer p.conn.cleanupMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_ = p.conn.call(ctx, "ai.turn.prepared.release", desktopModelSourcePreparedOperation{Handle: p.handle}, nil, nil)
}

func (p *desktopModelSourcePreparedTurn) TokenEstimate() flprovider.TokenEstimate {
	return cloneModelTokenEstimate(p.estimate)
}

func (p *desktopModelSourcePreparedTurn) RenderedPayloadFingerprint() string { return p.fingerprint }

type desktopPreparedCount struct {
	Tokens      *int64 `json:"tokens,omitempty"`
	Fingerprint string `json:"fingerprint,omitempty"`
}

func (p *desktopModelSourcePreparedTurn) CountPreparedInput(ctx context.Context) (int64, bool) {
	if !p.canCountInput {
		return 0, false
	}
	var out desktopPreparedCount
	err := p.conn.call(ctx, "ai.turn.prepared.count", desktopModelSourcePreparedOperation{Handle: p.handle}, nil, &out)
	if err != nil || out.Tokens == nil || *out.Tokens < 0 || out.Fingerprint != p.fingerprint {
		return 0, false
	}
	return *out.Tokens, true
}

func (p *desktopModelSourcePreparedTurn) StreamTurn(ctx context.Context, onEvent func(StreamEvent)) (ModelGatewayResult, error) {
	var result ModelGatewayResult
	err := p.conn.call(ctx, "ai.turn.prepared.stream", desktopModelSourcePreparedOperation{Handle: p.handle}, onEvent, &result)
	var failure *DesktopModelSourceRPCError
	if p.accountStopped != nil && errors.As(err, &failure) && (failure.Code == "CHATGPT_AUTHORIZATION_REQUIRED" || failure.Code == "CHATGPT_STORAGE_UNAVAILABLE") {
		p.accountStopped()
	}
	return result, err
}

func (p *desktopModelSourcePreparedTurn) Close() error {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	return p.conn.call(ctx, "ai.turn.prepared.close", desktopModelSourcePreparedOperation{Handle: p.handle}, nil, nil)
}

func (p *desktopModelSourcePreparedTurn) replay(ctx context.Context, next flprovider.Request) (preparedModelGatewayTurn, error) {
	return p.derive(ctx, "ai.turn.prepared.replay", desktopModelSourcePreparedOperation{Handle: p.handle, AttemptID: next.AttemptID, AttemptEpoch: next.AttemptEpoch})
}

func (p *desktopModelSourcePreparedTurn) withMaxOutputTokens(ctx context.Context, limit int64) (preparedModelGatewayTurn, error) {
	return p.derive(ctx, "ai.turn.prepared.refit", desktopModelSourcePreparedOperation{Handle: p.handle, OutputLimit: limit})
}

func (p *desktopModelSourcePreparedTurn) derive(ctx context.Context, method string, operation desktopModelSourcePreparedOperation) (preparedModelGatewayTurn, error) {
	var out desktopModelSourcePrepareResult
	if err := p.conn.call(ctx, method, operation, nil, &out); err != nil {
		if out.Handle != "" {
			(&desktopModelSourcePreparedTurn{conn: p.conn, handle: out.Handle}).release()
		}
		return nil, err
	}
	if !out.Supported || out.Handle == "" || out.Fingerprint == "" || out.Estimate.EstimatedInputTokens <= 0 {
		if out.Handle != "" {
			(&desktopModelSourcePreparedTurn{conn: p.conn, handle: out.Handle}).release()
		}
		return nil, fmt.Errorf("%w: invalid derived request", errDesktopModelSourceProtocol)
	}
	if err := ctx.Err(); err != nil {
		(&desktopModelSourcePreparedTurn{conn: p.conn, handle: out.Handle}).release()
		return nil, err
	}
	prepared := newDesktopModelSourcePreparedTurn(p.lifetime, p.conn, out)
	prepared.accountStopped = p.accountStopped
	return prepared, nil
}

func normalizeDesktopModelSourceSession(session DesktopModelSourceSession) (DesktopModelSourceSession, error) {
	out := DesktopModelSourceSession{
		SessionID:       strings.TrimSpace(session.SessionID),
		Source:          strings.TrimSpace(session.Source),
		ProtocolVersion: strings.TrimSpace(session.ProtocolVersion),
		ExpiresAtUnixMS: session.ExpiresAtUnixMS,
	}
	if out.SessionID == "" {
		return DesktopModelSourceSession{}, errors.New("missing desktop model source session id")
	}
	if out.Source == "" {
		out.Source = DesktopModelSourceDefaultSource
	}
	if out.ProtocolVersion == "" {
		out.ProtocolVersion = DesktopModelSourceProtocolVersion
	}
	if out.ProtocolVersion != DesktopModelSourceProtocolVersion {
		return DesktopModelSourceSession{}, fmt.Errorf("unsupported desktop model source protocol %q", out.ProtocolVersion)
	}
	return out, nil
}

func newDesktopModelSourceClient(log *slog.Logger) *desktopModelSourceClient {
	return &desktopModelSourceClient{log: log}
}

func (c *desktopModelSourceClient) hasBinding() bool {
	if c == nil {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return strings.TrimSpace(c.session.SessionID) != ""
}

func (c *desktopModelSourceClient) isConnected() bool {
	if c == nil {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.conn != nil
}

func (c *desktopModelSourceClient) Prepare(session DesktopModelSourceSession) (*DesktopModelSourceStatus, error) {
	if c == nil {
		return nil, errors.New("nil desktop model source")
	}
	normalized, err := normalizeDesktopModelSourceSession(session)
	if err != nil {
		return nil, err
	}
	var old *desktopModelSourceRuntimeConn
	c.mu.Lock()
	if c.conn != nil && c.session.SessionID != normalized.SessionID {
		old = c.conn
		c.conn = nil
	}
	c.session = normalized
	c.connectedAtUnixMS = 0
	c.lastErr = ""
	c.connectionErr = nil
	c.lastSnapshot = nil
	status := c.statusLocked(time.Now())
	c.mu.Unlock()
	if old != nil {
		old.Close()
	}
	return status, nil
}

func (c *desktopModelSourceClient) ServeRPC(ctx context.Context, session DesktopModelSourceSession, ws *websocket.Conn, onChange func(), catalogChanged ...func()) error {
	if c == nil {
		return errors.New("nil desktop model source")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if ws == nil {
		return errors.New("missing desktop model source websocket")
	}
	normalized, err := normalizeDesktopModelSourceSession(session)
	if err != nil {
		_ = ws.Close()
		return err
	}
	runtimeConn := newDesktopModelSourceRuntimeConn(ws)
	ws.SetReadLimit(desktopModelSourceMaxWireBytes)
	var old *desktopModelSourceRuntimeConn
	c.mu.Lock()
	if c.session.SessionID == normalized.SessionID {
		if normalized.ExpiresAtUnixMS == 0 {
			normalized.ExpiresAtUnixMS = c.session.ExpiresAtUnixMS
		}
		if strings.TrimSpace(normalized.Source) == "" {
			normalized.Source = c.session.Source
		}
	}
	if c.conn != nil {
		old = c.conn
	}
	c.session = normalized
	c.conn = runtimeConn
	c.connectedAtUnixMS = time.Now().UnixMilli()
	c.lastErr = ""
	c.connectionErr = nil
	c.mu.Unlock()
	if old != nil {
		old.Close()
	}
	if onChange != nil {
		onChange()
	}

	observeCtx, cancelObserve := context.WithCancel(ctx)
	observed := make(chan struct{})
	defer func() { cancelObserve(); <-observed }()
	go func() {
		defer close(observed)
		timer := time.NewTimer(0)
		defer timer.Stop()
		for {
			select {
			case <-observeCtx.Done():
				return
			case <-timer.C:
			}
			before := c.Snapshot()
			checkCtx, cancel := context.WithTimeout(observeCtx, 3*time.Second)
			after, listErr := c.ListModels(checkCtx)
			cancel()
			if listErr == nil {
				a, _ := json.Marshal(before)
				b, _ := json.Marshal(after)
				if string(a) != string(b) {
					for _, callback := range catalogChanged {
						if callback != nil {
							callback()
						}
					}
				}
			}
			timer.Reset(time.Second)
		}
	}()
	err = runtimeConn.readLoop(ctx)
	runtimeConn.Close()

	c.mu.Lock()
	if c.conn == runtimeConn {
		c.connectionErr = desktopModelSourceTransportError(err)
		c.conn = nil
		c.connectedAtUnixMS = 0
		if strings.TrimSpace(c.session.SessionID) != "" && c.session.ExpiresAtUnixMS > 0 && time.Now().UnixMilli() >= c.session.ExpiresAtUnixMS {
			c.lastErr = "Desktop model source session expired."
		} else if strings.TrimSpace(c.session.SessionID) != "" {
			c.lastErr = "Desktop model source disconnected."
			if err != nil && !errors.Is(err, context.Canceled) {
				c.lastErr = desktopModelSourceFailureMessage(err)
			}
		}
	}
	c.mu.Unlock()
	if onChange != nil {
		onChange()
	}
	if err != nil && !errors.Is(err, context.Canceled) && !websocket.IsCloseError(err, websocket.CloseNormalClosure, websocket.CloseGoingAway) {
		return err
	}
	return nil
}

func (c *desktopModelSourceClient) Disconnect() {
	if c == nil {
		return
	}
	var old *desktopModelSourceRuntimeConn
	c.mu.Lock()
	old = c.conn
	c.conn = nil
	c.session = DesktopModelSourceSession{}
	c.connectedAtUnixMS = 0
	c.lastErr = ""
	c.connectionErr = nil
	c.lastSnapshot = nil
	c.currentModelID = ""
	c.mu.Unlock()
	if old != nil {
		old.Close()
	}
}

func (c *desktopModelSourceClient) Status(ctx context.Context) *DesktopModelSourceStatus {
	if c == nil {
		return nil
	}
	c.mu.Lock()
	conn := c.conn
	c.mu.Unlock()
	if conn != nil {
		statusCtx := ctx
		cancel := func() {}
		if statusCtx == nil {
			statusCtx = context.Background()
		}
		if _, ok := statusCtx.Deadline(); !ok {
			statusCtx, cancel = context.WithTimeout(statusCtx, 1500*time.Millisecond)
		}
		defer cancel()
		var status DesktopModelSourceStatus
		if err := conn.call(statusCtx, "ai.status.get", nil, nil, &status); err == nil {
			c.mu.Lock()
			c.lastErr = ""
			out := c.mergeStatusLocked(status, time.Now())
			c.mu.Unlock()
			return out
		}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.statusLocked(time.Now())
}

func (c *desktopModelSourceClient) BindingStatus(ctx context.Context) runtimeservice.Binding {
	if c == nil {
		return runtimeservice.Binding{State: runtimeservice.BindingStateUnsupported}
	}
	if ctx != nil {
		_ = c.Status(ctx)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return runtimeservice.NormalizeBinding(c.bindingLocked(time.Now()), runtimeservice.Capability{
		Supported:  true,
		BindMethod: runtimeservice.RuntimeControlBindMethodV2,
	})
}

// BindingSnapshot returns the locally owned binding state without asking the
// Desktop model-source process for a fresh status response. Runtime liveness
// and attach probes must remain independent of that optional process.
func (c *desktopModelSourceClient) BindingSnapshot() runtimeservice.Binding {
	if c == nil {
		return runtimeservice.Binding{State: runtimeservice.BindingStateUnsupported}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return runtimeservice.NormalizeBinding(c.bindingLocked(time.Now()), runtimeservice.Capability{
		Supported:  true,
		BindMethod: runtimeservice.RuntimeControlBindMethodV2,
	})
}

func (c *desktopModelSourceClient) SetCurrentModelID(modelID string) {
	if c == nil {
		return
	}
	c.mu.Lock()
	c.currentModelID = strings.TrimSpace(modelID)
	c.mu.Unlock()
}

func (c *desktopModelSourceClient) CurrentModelID() string {
	if c == nil {
		return ""
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return strings.TrimSpace(c.currentModelID)
}

func (c *desktopModelSourceClient) Snapshot() *DesktopModelSourceModelSnapshot {
	if c == nil {
		return nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.lastSnapshot == nil {
		return nil
	}
	cp := *c.lastSnapshot
	cp.Accounts = maps.Clone(cp.Accounts)
	cp.Models = append([]DesktopModelSourceModel(nil), cp.Models...)
	cp.MissingKeyProviderIDs = append([]string(nil), cp.MissingKeyProviderIDs...)
	return &cp
}

func (c *desktopModelSourceClient) ListModels(ctx context.Context) (*DesktopModelSourceModelSnapshot, error) {
	if c == nil {
		return nil, ErrNotConfigured
	}
	c.mu.Lock()
	conn := c.conn
	c.mu.Unlock()
	if conn == nil {
		return nil, errors.New("desktop model source is not connected")
	}
	checkCtx := ctx
	cancel := func() {}
	if checkCtx == nil {
		checkCtx = context.Background()
	}
	if _, ok := checkCtx.Deadline(); !ok {
		checkCtx, cancel = context.WithTimeout(checkCtx, 3*time.Second)
	}
	defer cancel()
	var out DesktopModelSourceModelSnapshot
	if err := conn.call(checkCtx, "ai.models.list", nil, nil, &out); err != nil {
		c.mu.Lock()
		c.lastErr = desktopModelSourceFailureMessage(err)
		c.mu.Unlock()
		return nil, err
	}
	sort.Strings(out.MissingKeyProviderIDs)
	c.mu.Lock()
	if c.conn != conn {
		c.mu.Unlock()
		return nil, errors.New("desktop model source connection changed")
	}
	c.lastErr = ""
	cp := out
	cp.Accounts = maps.Clone(out.Accounts)
	cp.Models = append([]DesktopModelSourceModel(nil), out.Models...)
	cp.MissingKeyProviderIDs = append([]string(nil), out.MissingKeyProviderIDs...)
	c.lastSnapshot = &cp
	c.mu.Unlock()
	return &out, nil
}

func (c *desktopModelSourceClient) ModelGateway(defaultModelID string) ModelGateway {
	if c == nil {
		return nil
	}
	return &desktopModelSourceProvider{
		client:         c,
		defaultModelID: strings.TrimSpace(defaultModelID),
	}
}

func (c *desktopModelSourceClient) StreamTurn(ctx context.Context, req ModelGatewayRequest, onEvent func(StreamEvent)) (ModelGatewayResult, error) {
	preparedImages, imageErr := prepareModelGatewayImages(ctx, req)
	if imageErr != nil {
		return ModelGatewayResult{}, imageErr
	}
	req = preparedImages

	if c == nil {
		return ModelGatewayResult{}, ErrNotConfigured
	}
	c.mu.Lock()
	conn := c.conn
	session := c.session
	connectionErr := c.connectionErr
	c.mu.Unlock()
	if conn == nil || (session.ExpiresAtUnixMS > 0 && time.Now().UnixMilli() >= session.ExpiresAtUnixMS) {
		advice := flprovider.RetryAdvice{Category: flprovider.RetryPermanent}
		if session.SessionID != "" && (session.ExpiresAtUnixMS == 0 || time.Now().UnixMilli() < session.ExpiresAtUnixMS) {
			advice.Category = flprovider.RetryTransient
			if connectionErr != nil {
				advice = flprovider.RetryAdviceForError(connectionErr)
			}
		}
		return ModelGatewayResult{}, flprovider.WithRetryAdvice(errors.New("desktop model source is not connected"), advice)
	}
	var out ModelGatewayResult
	if err := conn.call(ctx, "ai.turn.stream", desktopModelSourceStreamRequest{Request: req}, onEvent, &out); err != nil {
		c.mu.Lock()
		c.lastErr = desktopModelSourceFailureMessage(err)
		c.mu.Unlock()
		return ModelGatewayResult{}, err
	}
	if err := validateModelGatewayResult(out); err != nil {
		wrapped := fmt.Errorf("desktop model source RPC result: %w", err)
		c.mu.Lock()
		c.lastErr = desktopModelSourceFailureMessage(wrapped)
		c.mu.Unlock()
		if c.log != nil {
			c.log.Error("desktop model source returned an invalid model result",
				"stage", "rpc_decode",
				"model_id", logsafe.Text(req.Model, 256),
				"error", logsafe.Error(err),
			)
		}
		return ModelGatewayResult{}, wrapped
	}
	return out, nil
}

func (c *desktopModelSourceClient) statusLocked(now time.Time) *DesktopModelSourceStatus {
	return c.mergeStatusLocked(DesktopModelSourceStatus{}, now)
}

func (c *desktopModelSourceClient) mergeStatusLocked(remote DesktopModelSourceStatus, now time.Time) *DesktopModelSourceStatus {
	binding := c.bindingLocked(now)
	snapshot := c.lastSnapshot
	modelCount := remote.ModelCount
	if modelCount <= 0 && snapshot != nil {
		modelCount = len(snapshot.Models)
	}
	missing := append([]string(nil), remote.MissingKeyProviderIDs...)
	if len(missing) == 0 && snapshot != nil {
		missing = append([]string(nil), snapshot.MissingKeyProviderIDs...)
	}
	sort.Strings(missing)
	lastErr := strings.TrimSpace(remote.LastError)
	if lastErr == "" {
		lastErr = strings.TrimSpace(binding.LastError)
	}
	status := &DesktopModelSourceStatus{
		BindingState:          string(binding.State),
		Connected:             c.conn != nil && binding.State == runtimeservice.BindingStateBound,
		Configured:            remote.Configured || (remote.BindingState == "" && snapshot != nil && snapshot.Configured),
		Available:             remote.Available || modelCount > 0,
		ModelSource:           firstNonEmpty(remote.ModelSource, binding.ModelSource, DesktopModelSourceDefaultSource),
		SessionID:             firstNonEmpty(remote.SessionID, binding.SessionID),
		ExpiresAtUnixMS:       firstNonEmptyInt64(remote.ExpiresAtUnixMS, binding.ExpiresAtUnixMS),
		ConnectedAtUnixMS:     firstNonEmptyInt64(remote.ConnectedAtUnixMS, binding.ConnectedAtUnixMS),
		ModelCount:            maxInt(modelCount, 0),
		MissingKeyProviderIDs: missing,
		LastError:             lastErr,
	}
	if !status.Connected && status.BindingState == string(runtimeservice.BindingStateBound) {
		status.BindingState = string(runtimeservice.BindingStateError)
	}
	return status
}

func (c *desktopModelSourceClient) bindingLocked(now time.Time) runtimeservice.Binding {
	if c == nil {
		return runtimeservice.Binding{State: runtimeservice.BindingStateUnsupported}
	}
	sessionID := strings.TrimSpace(c.session.SessionID)
	if sessionID == "" {
		return runtimeservice.Binding{State: runtimeservice.BindingStateUnbound}
	}
	state := runtimeservice.BindingStateConnecting
	lastErr := strings.TrimSpace(c.lastErr)
	if c.session.ExpiresAtUnixMS > 0 && now.UnixMilli() >= c.session.ExpiresAtUnixMS {
		state = runtimeservice.BindingStateExpired
		if lastErr == "" {
			lastErr = "Desktop model source session expired."
		}
	} else if c.conn != nil {
		state = runtimeservice.BindingStateBound
		lastErr = ""
	} else if lastErr != "" {
		state = runtimeservice.BindingStateError
	}
	modelCount := 0
	var missing []string
	if c.lastSnapshot != nil {
		modelCount = len(c.lastSnapshot.Models)
		missing = append([]string(nil), c.lastSnapshot.MissingKeyProviderIDs...)
	}
	return runtimeservice.Binding{
		State:                 state,
		SessionID:             sessionID,
		ExpiresAtUnixMS:       c.session.ExpiresAtUnixMS,
		ConnectedAtUnixMS:     c.connectedAtUnixMS,
		ModelSource:           firstNonEmpty(c.session.Source, DesktopModelSourceDefaultSource),
		ModelCount:            modelCount,
		MissingKeyProviderIDs: missing,
		LastError:             lastErr,
	}
}

func newDesktopModelSourceRuntimeConn(ws *websocket.Conn) *desktopModelSourceRuntimeConn {
	return &desktopModelSourceRuntimeConn{
		ws:        ws,
		writeGate: make(chan struct{}, 1),
		pending:   make(map[string]chan DesktopModelSourceRPCFrame),
		failed:    make(map[string]error),
	}
}

func readDesktopModelSourceRPCFrame(ws *websocket.Conn) (DesktopModelSourceRPCFrame, error) {
	var frame DesktopModelSourceRPCFrame
	_, data, err := ws.ReadMessage()
	if err != nil {
		return frame, err
	}
	if json.Unmarshal(data, &frame) != nil {
		return frame, fmt.Errorf("%w: invalid JSON frame", errDesktopModelSourceProtocol)
	}
	return frame, nil
}

func (c *desktopModelSourceRuntimeConn) readLoop(ctx context.Context) (err error) {
	defer func() {
		if c != nil {
			c.mu.Lock()
			if c.closed {
				err = c.closeErr
			}
			c.mu.Unlock()
		}
	}()
	if c == nil || c.ws == nil {
		return errors.New("desktop model source websocket is not connected")
	}
	// A generation's cancellation must unblock an idle read so its lease can
	// drain during Runtime restart, even when Desktop leaves the socket open.
	stopCancellation := context.AfterFunc(ctx, func() { c.closeWithError(ctx.Err()) })
	defer stopCancellation()
	for {
		select {
		case <-ctx.Done():
			c.closeWithError(ctx.Err())
			return ctx.Err()
		default:
		}
		frame, err := readDesktopModelSourceRPCFrame(c.ws)
		if err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			c.closeWithError(err)
			return err
		}
		frame.ProtocolVersion = strings.TrimSpace(frame.ProtocolVersion)
		if frame.ProtocolVersion != DesktopModelSourceProtocolVersion {
			err := fmt.Errorf("%w: unsupported version %q", errDesktopModelSourceProtocol, frame.ProtocolVersion)
			c.closeWithError(err)
			return err
		}
		frame.Type = strings.TrimSpace(frame.Type)
		frame.ID = strings.TrimSpace(frame.ID)
		switch frame.Type {
		case "part":
			if frame.ID == "" || len(frame.Part) == 0 || len(frame.Part) > desktopModelSourcePartBytes {
				err := fmt.Errorf("%w: missing frame fields", errDesktopModelSourceProtocol)
				c.closeWithError(err)
				return err
			}
			c.dispatch(frame)
		case "ping":
			_ = c.writeFrame(ctx, DesktopModelSourceRPCFrame{
				ProtocolVersion: DesktopModelSourceProtocolVersion,
				Type:            "pong",
				ID:              strings.TrimSpace(frame.ID),
			})
		case "pong":
		default:
			err := fmt.Errorf("%w: unsupported frame type", errDesktopModelSourceProtocol)
			c.closeWithError(err)
			return err
		}
	}
}

func (c *desktopModelSourceRuntimeConn) call(ctx context.Context, method string, params any, onEvent func(StreamEvent), out any) error {
	if c == nil {
		return errors.New("desktop model source websocket is not connected")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	id, err := newDesktopModelSourceRPCID()
	if err != nil {
		return err
	}
	ch := make(chan DesktopModelSourceRPCFrame, 1)
	if err := c.addPendingWithPriority(id, ch, method == "ai.turn.prepared.release"); err != nil {
		return err
	}
	defer c.removePending(id)
	completed := false
	defer func() {
		if completed {
			return
		}
		cancelCtx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		_ = c.writeFrame(cancelCtx, DesktopModelSourceRPCFrame{Type: "cancel", ID: id, Method: "ai.turn.cancel"})
	}()
	failProtocol := func(err error) error { c.closeWithError(err); return desktopModelSourceTransportError(err) }

	rawParams, err := marshalRawMessage(params)
	if err != nil {
		return err
	}
	if err := c.writeFrame(ctx, DesktopModelSourceRPCFrame{
		ProtocolVersion: DesktopModelSourceProtocolVersion,
		Type:            "request",
		ID:              id,
		Method:          strings.TrimSpace(method),
		Params:          rawParams,
	}); err != nil {
		return err
	}
	stopCancellation := context.AfterFunc(ctx, func() {
		cancelCtx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		_ = c.writeFrame(cancelCtx, DesktopModelSourceRPCFrame{Type: "cancel", ID: id, Method: "ai.turn.cancel"})
	})
	defer stopCancellation()

	var payload []byte
	reserved := 0
	defer func() { c.releaseBuffered(reserved) }()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case frame, ok := <-ch:
			c.mu.Lock()
			closed, failure := c.closed, c.closeErr
			local := c.failed[id]
			if local != nil {
				failure = local
			}
			c.mu.Unlock()
			if !ok || local != nil || (closed && errors.Is(failure, errDesktopModelSourceProtocol)) {
				return failure
			}
			if frame.Type != "part" || len(payload)+len(frame.Part) > desktopModelSourceMaxPayloadBytes {
				return flprovider.WithRetryAdvice(errors.New("desktop model source response exceeds buffer limit"), flprovider.RetryAdvice{Category: flprovider.RetryPermanent})
			}
			needed := len(payload) + len(frame.Part)
			if needed > cap(payload) {
				capacity := min(desktopModelSourceMaxPayloadBytes, max(needed, max(desktopModelSourcePartBytes, cap(payload)*2)))
				if !c.reserveBuffered(capacity) {
					return flprovider.WithRetryAdvice(errors.New("desktop model source connection exceeds buffer limit"), flprovider.RetryAdvice{Category: flprovider.RetryPermanent})
				}
				next := make([]byte, len(payload), capacity)
				copy(next, payload)
				c.releaseBuffered(reserved)
				payload, reserved = next, capacity
			}
			payload = append(payload, frame.Part...)
			if !frame.Final {
				if err := c.writeFrame(ctx, DesktopModelSourceRPCFrame{Type: "credit", ID: id}); err != nil {
					return err
				}
				continue
			}
			var message DesktopModelSourceRPCFrame
			if err := json.Unmarshal(payload, &message); err != nil || message.ID != id {
				return failProtocol(fmt.Errorf("%w: invalid response payload", errDesktopModelSourceProtocol))
			}
			frame = message
			switch strings.TrimSpace(frame.Type) {
			case "event":
				if frame.Event == nil || frame.Error != nil || len(frame.Result) != 0 {
					return failProtocol(fmt.Errorf("%w: invalid event payload", errDesktopModelSourceProtocol))
				}
				if frame.Event != nil && onEvent != nil {
					if frame.Event.Transport != nil {
						if err := frame.Event.Transport.Validate(); err != nil {
							return failProtocol(fmt.Errorf("%w: invalid transport observation", errDesktopModelSourceProtocol))
						}
					}
					if frame.Event.Usage != nil {
						if err := validatePartialUsage(*frame.Event.Usage); err != nil {
							return failProtocol(fmt.Errorf("%w: invalid usage event", errDesktopModelSourceProtocol))
						}
					}
					onEvent(*frame.Event)
				}
				c.releaseBuffered(reserved)
				payload, reserved = nil, 0
				if err := c.writeFrame(ctx, DesktopModelSourceRPCFrame{Type: "credit", ID: id}); err != nil {
					return err
				}
			case "result":
				if frame.Error != nil || frame.Event != nil {
					return failProtocol(fmt.Errorf("%w: conflicting terminal fields", errDesktopModelSourceProtocol))
				}
				if out == nil {
					completed = true
					return nil
				}
				if len(frame.Result) == 0 || string(frame.Result) == "null" {
					return failProtocol(fmt.Errorf("%w: missing result", errDesktopModelSourceProtocol))
				}
				if method == "ai.turn.stream" || method == "ai.turn.prepared.stream" {
					var result struct {
						FinishReason string `json:"finish_reason"`
					}
					if json.Unmarshal(frame.Result, &result) != nil || strings.TrimSpace(result.FinishReason) == "" {
						return failProtocol(fmt.Errorf("%w: missing model finish reason", errDesktopModelSourceProtocol))
					}
				}
				if err := json.Unmarshal(frame.Result, out); err != nil {
					return failProtocol(fmt.Errorf("%w: invalid result", errDesktopModelSourceProtocol))
				}
				if desktopModelSourcePreparedCreation(method) {
					if err := c.writeFrame(ctx, DesktopModelSourceRPCFrame{Type: "accept", ID: id}); err != nil {
						return err
					}
				}
				completed = true
				return nil
			case "error":
				if len(frame.Result) != 0 || frame.Event != nil {
					return failProtocol(fmt.Errorf("%w: conflicting terminal fields", errDesktopModelSourceProtocol))
				}
				if err := validateDesktopModelSourceRPCError(frame.Error, desktopModelSourceModelMethod(method)); err != nil {
					return failProtocol(err)
				}
				completed = true
				return frame.Error
			default:
				return failProtocol(fmt.Errorf("%w: unsupported response payload", errDesktopModelSourceProtocol))
			}
		}
	}
}

func desktopModelSourceModelMethod(method string) bool {
	return method == "ai.turn.stream" || strings.HasPrefix(method, "ai.turn.prepare")
}

func desktopModelSourcePreparedCreation(method string) bool {
	return method == "ai.turn.prepare" || method == "ai.turn.prepared.replay" || method == "ai.turn.prepared.refit"
}

func (c *desktopModelSourceRuntimeConn) addPending(id string, ch chan DesktopModelSourceRPCFrame) error {
	return c.addPendingWithPriority(id, ch, false)
}

func (c *desktopModelSourceRuntimeConn) addPendingWithPriority(id string, ch chan DesktopModelSourceRPCFrame, cleanup bool) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return c.closeErr
	}
	limit := desktopModelSourceMaxPending - 1
	if cleanup {
		limit++
	}
	if len(c.pending) >= limit {
		return errors.New("desktop model source request capacity exceeded")
	}
	c.pending[id] = ch
	return nil
}

func (c *desktopModelSourceRuntimeConn) removePending(id string) {
	c.mu.Lock()
	delete(c.pending, id)
	delete(c.failed, id)
	c.mu.Unlock()
}

func (c *desktopModelSourceRuntimeConn) dispatch(frame DesktopModelSourceRPCFrame) {
	id := strings.TrimSpace(frame.ID)
	if id == "" {
		return
	}
	c.mu.Lock()
	ch := c.pending[id]
	if ch == nil {
		c.mu.Unlock()
		return
	}
	select {
	case ch <- frame:
		c.mu.Unlock()
	default:
		delete(c.pending, id)
		c.failed[id] = errors.New("desktop model source request exceeded its flow-control window")
		close(ch)
		c.mu.Unlock()
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), time.Second)
			defer cancel()
			_ = c.writeFrame(ctx, DesktopModelSourceRPCFrame{Type: "cancel", ID: id})
		}()
	}
}

func (c *desktopModelSourceRuntimeConn) reserveBuffered(n int) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if n < 0 || n > desktopModelSourceMaxBufferedBytes-c.buffered {
		return false
	}
	c.buffered += n
	return true
}

func (c *desktopModelSourceRuntimeConn) releaseBuffered(n int) {
	c.mu.Lock()
	c.buffered -= n
	c.mu.Unlock()
}

func (c *desktopModelSourceRuntimeConn) writeFrame(ctx context.Context, frame DesktopModelSourceRPCFrame) error {
	if c == nil || c.ws == nil {
		return errors.New("desktop model source websocket is not connected")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	c.mu.Lock()
	closed, closeErr := c.closed, c.closeErr
	c.mu.Unlock()
	if closed {
		return closeErr
	}
	frame.ProtocolVersion = DesktopModelSourceProtocolVersion
	select {
	case c.writeGate <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	defer func() { <-c.writeGate }()
	if err := ctx.Err(); err != nil {
		return err
	}
	deadline := time.Now().Add(defaultDesktopModelSourceRPCTimeout)
	if d, ok := ctx.Deadline(); ok {
		deadline = d
	}
	_ = c.ws.SetWriteDeadline(deadline)
	err := c.ws.WriteJSON(frame)
	if err != nil {
		c.closeWithError(err)
	}
	return err
}

func (c *desktopModelSourceRuntimeConn) Close() {
	c.closeWithError(flprovider.WithRetryAdvice(errors.New("desktop model source disconnected"), flprovider.RetryAdvice{Category: flprovider.RetryPermanent}))
}

func (c *desktopModelSourceRuntimeConn) closeWithError(err error) {
	if c == nil {
		return
	}
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return
	}
	c.closed = true
	if err == nil {
		err = errors.New("desktop model source disconnected")
	}
	c.closeErr = desktopModelSourceTransportError(err)
	pending := c.pending
	c.pending = make(map[string]chan DesktopModelSourceRPCFrame)
	c.mu.Unlock()
	if c.ws != nil {
		_ = c.ws.Close()
	}
	for _, ch := range pending {
		close(ch)
	}
}

func (p *desktopModelSourceProvider) StreamTurn(ctx context.Context, req ModelGatewayRequest, onEvent func(StreamEvent)) (ModelGatewayResult, error) {
	if p == nil || p.client == nil {
		return ModelGatewayResult{}, ErrNotConfigured
	}
	model := strings.TrimSpace(req.Model)
	if model == "" || !isDesktopModelSourceModelID(model) {
		model = strings.TrimSpace(p.defaultModelID)
	}
	if model == "" {
		return ModelGatewayResult{}, errors.New("missing desktop model source model")
	}
	req.Model = model
	result, err := p.client.StreamTurn(ctx, req, onEvent)
	var failure *DesktopModelSourceRPCError
	if p.accountStopped != nil && errors.As(err, &failure) && (failure.Code == "CHATGPT_AUTHORIZATION_REQUIRED" || failure.Code == "CHATGPT_STORAGE_UNAVAILABLE") {
		p.accountStopped()
	}
	return result, err
}

func RunDesktopModelSourceConnector(ctx context.Context, opts DesktopModelSourceConnectorOptions) error {
	if ctx == nil {
		ctx = context.Background()
	}
	session, err := normalizeDesktopModelSourceSession(DesktopModelSourceSession{
		SessionID:       opts.SessionID,
		Source:          opts.Source,
		ProtocolVersion: DesktopModelSourceProtocolVersion,
		ExpiresAtUnixMS: opts.ExpiresAtUnixMS,
	})
	if err != nil {
		return err
	}
	runtimeControlURL := strings.TrimSpace(opts.RuntimeControlBaseURL)
	token := strings.TrimSpace(opts.RuntimeControlToken)
	if runtimeControlURL == "" {
		return errors.New("missing runtime-control url")
	}
	if token == "" {
		return errors.New("missing runtime-control token")
	}
	executor := &desktopModelSourceExecutor{
		log:         opts.Logger,
		configPath:  strings.TrimSpace(opts.ConfigPath),
		secretsPath: strings.TrimSpace(opts.SecretsPath),
		session:     session,
	}
	defer executor.openAIConnectionPool().Close()
	httpClient := opts.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 15 * time.Second}
	}
	wsURL, err := desktopModelSourceRuntimeControlURL(runtimeControlURL, "v2/desktop-model-source/rpc")
	if err != nil {
		return err
	}
	switch wsURL.Scheme {
	case "http":
		wsURL.Scheme = "ws"
	case "https":
		wsURL.Scheme = "wss"
	default:
		return errors.New("runtime-control endpoint must use HTTP or HTTPS")
	}
	q := wsURL.Query()
	q.Set("session_id", session.SessionID)
	wsURL.RawQuery = q.Encode()
	header := http.Header{}
	header.Set("Authorization", "Bearer "+token)
	header.Set("X-Redeven-Desktop-Model-Source-Protocol", DesktopModelSourceProtocolVersion)
	reported := false
	attempt := 0
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		if session.ExpiresAtUnixMS > 0 && time.Now().UnixMilli() >= session.ExpiresAtUnixMS {
			return errors.New("desktop model source session expired")
		}
		err := postDesktopModelSourceConnect(ctx, httpClient, runtimeControlURL, token, session)
		var ws *websocket.Conn
		if err == nil {
			var response *http.Response
			ws, response, err = websocket.DefaultDialer.DialContext(ctx, wsURL.String(), header)
			if response != nil && response.Body != nil {
				_ = response.Body.Close()
			}
			if err != nil && response != nil {
				err = &desktopModelSourceHTTPError{StatusCode: response.StatusCode, Cause: err}
			}
		}
		if err == nil {
			attempt = 0
			if !reported {
				if reportErr := executor.writeStartupReport(opts.StartupReportFile); reportErr != nil {
					_ = ws.Close()
					return reportErr
				}
				reported = true
			}
			err = executor.serve(ctx, ws)
			_ = ws.Close()
			if err == nil && ctx.Err() == nil {
				err = errors.New("desktop model source disconnected")
			}
		}
		if errors.Is(err, context.Canceled) || ctx.Err() != nil {
			return ctx.Err()
		}
		if !desktopModelSourceConnectionErrorRetryable(err) {
			return err
		}
		if opts.Logger != nil {
			opts.Logger.Warn("desktop model source connection unavailable; reconnecting", "error", logsafe.Error(err))
		}
		delay := desktopModelSourceReconnectBackoff[min(attempt, len(desktopModelSourceReconnectBackoff)-1)]
		attempt++
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
}

func desktopModelSourceConnectionErrorRetryable(err error) bool {
	if err == nil || errors.Is(err, context.Canceled) || errors.Is(err, errDesktopModelSourceProtocol) {
		return false
	}
	var httpErr *desktopModelSourceHTTPError
	if errors.As(err, &httpErr) {
		return httpErr.StatusCode == http.StatusRequestTimeout ||
			httpErr.StatusCode == http.StatusTooEarly ||
			httpErr.StatusCode == http.StatusTooManyRequests ||
			httpErr.StatusCode >= http.StatusInternalServerError
	}
	var closeErr *websocket.CloseError
	if errors.As(err, &closeErr) {
		switch closeErr.Code {
		case websocket.CloseProtocolError,
			websocket.CloseUnsupportedData,
			websocket.CloseInvalidFramePayloadData,
			websocket.ClosePolicyViolation,
			websocket.CloseMessageTooBig,
			websocket.CloseMandatoryExtension:
			return false
		default:
			return true
		}
	}
	return true
}

type desktopModelSourceExecutor struct {
	poolMu             sync.Mutex
	responsesPool      *openAIResponsesPool
	deepSeekImageFiles *deepSeekImageFileOwners
	log                *slog.Logger
	configPath         string
	secretsPath        string
	session            DesktopModelSourceSession
}

type desktopModelSourceActiveRequest struct {
	cancel   context.CancelFunc
	credit   chan struct{}
	accepted chan struct{}
	mu       sync.Mutex
	waiting  bool
}

func (r *desktopModelSourceActiveRequest) acquire(ctx context.Context) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-r.credit:
	}
	r.mu.Lock()
	r.waiting = true
	r.mu.Unlock()
	return nil
}

func (r *desktopModelSourceActiveRequest) grant() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.waiting {
		return false
	}
	r.waiting = false
	r.credit <- struct{}{}
	return true
}

type desktopModelSourcePreparedEntry struct {
	turn          preparedModelGatewayTurn
	request       ModelGatewayRequest
	provider      string
	size          int
	closed        bool
	streamed      bool
	keepForReplay bool
}

type desktopModelSourcePreparedStore struct {
	mu      sync.Mutex
	entries map[string]*desktopModelSourcePreparedEntry
	bytes   int
}

func (s *desktopModelSourcePreparedStore) release(handle string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if entry := s.entries[handle]; entry != nil {
		delete(s.entries, handle)
		s.bytes -= entry.size
		_ = entry.turn.Close()
	}
}

func newDesktopModelSourcePreparedStore() *desktopModelSourcePreparedStore {
	return &desktopModelSourcePreparedStore{entries: map[string]*desktopModelSourcePreparedEntry{}}
}

func (s *desktopModelSourcePreparedStore) add(entry *desktopModelSourcePreparedEntry) (desktopModelSourcePrepareResult, error) {
	id, err := newDesktopModelSourceRPCID()
	if err != nil {
		return desktopModelSourcePrepareResult{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.entries) >= 64 || entry.size > 64<<20-s.bytes {
		return desktopModelSourcePrepareResult{}, errors.New("desktop prepared request capacity exceeded")
	}
	s.entries[id] = entry
	s.bytes += entry.size
	wire, ok := entry.turn.(*preparedModelWire)
	return desktopModelSourcePrepareResult{Supported: true, Handle: id, Fingerprint: entry.turn.RenderedPayloadFingerprint(), Estimate: entry.turn.TokenEstimate(), CanCountInput: ok && wire.countInput != nil}, nil
}

func (s *desktopModelSourcePreparedStore) closeAll() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, entry := range s.entries {
		_ = entry.turn.Close()
		delete(s.entries, id)
	}
	s.bytes = 0
}

func (e *desktopModelSourceExecutor) serve(ctx context.Context, ws *websocket.Conn) error {
	if e == nil {
		return errors.New("missing desktop model source executor")
	}
	if ws == nil {
		return errors.New("missing desktop model source websocket")
	}
	ws.SetReadLimit(desktopModelSourceMaxWireBytes)
	stopWatch := make(chan struct{})
	defer close(stopWatch)
	go func() {
		select {
		case <-ctx.Done():
			_ = ws.WriteControl(
				websocket.CloseMessage,
				websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""),
				time.Now().Add(time.Second),
			)
			_ = ws.Close()
		case <-stopWatch:
		}
	}()
	var writeMu sync.Mutex
	var activeMu sync.Mutex
	active := map[string]*desktopModelSourceActiveRequest{}

	cancelAll := func() {
		activeMu.Lock()
		defer activeMu.Unlock()
		for id, request := range active {
			request.cancel()
			delete(active, id)
		}
	}
	var workers sync.WaitGroup
	pool := e.openAIConnectionPool()
	prepared := newDesktopModelSourcePreparedStore()
	defer func() {
		_ = ws.Close()
		cancelAll()
		pool.closeConnections()
		workers.Wait()
		prepared.closeAll()
	}()

	write := func(frame DesktopModelSourceRPCFrame) error {
		frame.ProtocolVersion = DesktopModelSourceProtocolVersion
		writeMu.Lock()
		defer writeMu.Unlock()
		_ = ws.SetWriteDeadline(time.Now().Add(defaultDesktopModelSourceRPCTimeout))
		err := ws.WriteJSON(frame)
		if err != nil {
			cancelAll()
			_ = ws.Close()
		}
		return err
	}

	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		frame, err := readDesktopModelSourceRPCFrame(ws)
		if err != nil {
			return err
		}
		frame.ProtocolVersion = strings.TrimSpace(frame.ProtocolVersion)
		if frame.ProtocolVersion != DesktopModelSourceProtocolVersion {
			return fmt.Errorf("%w: unsupported version %q", errDesktopModelSourceProtocol, frame.ProtocolVersion)
		}
		frame.ID = strings.TrimSpace(frame.ID)
		frame.Type = strings.TrimSpace(frame.Type)
		frame.Method = strings.TrimSpace(frame.Method)
		switch frame.Type {
		case "request":
			if frame.ID == "" || frame.Method == "" {
				return fmt.Errorf("%w: missing request fields", errDesktopModelSourceProtocol)
			}
			reqCtx, cancel := context.WithCancel(ctx)
			activeMu.Lock()
			if len(active) >= desktopModelSourceMaxPending {
				activeMu.Unlock()
				cancel()
				return fmt.Errorf("%w: too many active requests", errDesktopModelSourceProtocol)
			}
			if active[frame.ID] != nil {
				activeMu.Unlock()
				cancel()
				return fmt.Errorf("%w: duplicate request ID", errDesktopModelSourceProtocol)
			}
			request := &desktopModelSourceActiveRequest{cancel: cancel, credit: make(chan struct{}, 1), accepted: make(chan struct{}, 1)}
			request.credit <- struct{}{}
			active[frame.ID] = request
			activeMu.Unlock()
			workers.Add(1)
			go func(frame DesktopModelSourceRPCFrame) {
				defer workers.Done()
				defer func() {
					activeMu.Lock()
					delete(active, frame.ID)
					activeMu.Unlock()
					cancel()
				}()
				terminated := false
				writeResponse := func(response DesktopModelSourceRPCFrame) error {
					if terminated {
						return errors.New("desktop model source response already terminated")
					}
					raw, err := json.Marshal(response)
					if err != nil {
						return err
					}
					oversized := len(raw) > desktopModelSourceMaxPayloadBytes
					if oversized {
						failure := &DesktopModelSourceRPCError{Code: "RESPONSE_TOO_LARGE", Message: "Desktop model source response exceeds its transport limit."}
						if desktopModelSourceModelMethod(frame.Method) {
							failure.Message = (&providerFailure{diagnostic: providerFailureDiagnostic{Provider: "unknown", Code: runErrorCodeProviderRequestFailed, Shape: "unknown"}}).Error()
							failure.RetryAdvice = &flprovider.RetryAdvice{Category: flprovider.RetryPermanent}
						}
						raw, _ = json.Marshal(DesktopModelSourceRPCFrame{Type: "error", ID: frame.ID, Error: failure})
					}
					for len(raw) > 0 {
						if err := request.acquire(reqCtx); err != nil {
							return err
						}
						n := min(len(raw), desktopModelSourcePartBytes)
						part := DesktopModelSourceRPCFrame{Type: "part", ID: frame.ID, Part: raw[:n], Final: n == len(raw)}
						if err := write(part); err != nil {
							return err
						}
						raw = raw[n:]
					}
					if oversized {
						terminated = true
						return errors.New("desktop model source response exceeds payload limit")
					}
					if response.Type == "result" && desktopModelSourcePreparedCreation(frame.Method) {
						select {
						case <-request.accepted:
						case <-reqCtx.Done():
							return reqCtx.Err()
						}
					}
					return nil
				}
				e.handleRequest(reqCtx, frame, writeResponse, prepared)
			}(frame)
		case "cancel":
			if frame.ID == "" {
				return fmt.Errorf("%w: missing cancellation identity", errDesktopModelSourceProtocol)
			}
			activeMu.Lock()
			request := active[frame.ID]
			activeMu.Unlock()
			if request != nil {
				request.cancel()
			}
		case "credit":
			activeMu.Lock()
			request := active[frame.ID]
			activeMu.Unlock()
			if request != nil && !request.grant() {
				request.cancel()
			}
		case "accept":
			activeMu.Lock()
			request := active[frame.ID]
			activeMu.Unlock()
			if request != nil {
				select {
				case request.accepted <- struct{}{}:
				default:
					request.cancel()
				}
			}
		case "ping":
			if err := write(DesktopModelSourceRPCFrame{Type: "pong", ID: frame.ID}); err != nil {
				return err
			}
		case "pong":
		default:
			return fmt.Errorf("%w: unsupported frame type", errDesktopModelSourceProtocol)
		}
	}
}

func (e *desktopModelSourceExecutor) handleRequest(ctx context.Context, frame DesktopModelSourceRPCFrame, write func(DesktopModelSourceRPCFrame) error, stores ...*desktopModelSourcePreparedStore) {
	sendErr := func(code string, err error) {
		failure := &DesktopModelSourceRPCError{Code: code, Message: "Desktop model source request failed."}
		if desktopModelSourceModelMethod(frame.Method) {
			var media *flprovider.MediaLimitError
			var bytes *flprovider.RequestByteLimitError
			var httpError *flprovider.ProviderHTTPError
			var reprepare *flprovider.RequestPreparationError
			switch {
			case errors.Is(err, flprovider.ErrCompactionHostedToolsConflict):
				failure.Code = runErrorCodeHostedToolsConflict
			case errors.As(err, &media) && (media.Kind == "count" || media.Kind == "total_bytes"):
				kind, actual, limit := media.RequestCapacityLimit()
				if kind != "" {
					failure.Capacity = &FlowerCompactionCapacity{Kind: kind, Stage: "prepare", Source: "provider"}
					if kind == "image_count" {
						failure.Capacity.ActualImages, failure.Capacity.LimitImages = actual, limit
					} else {
						failure.Capacity.ActualBytes, failure.Capacity.LimitBytes = actual, limit
					}
				}
			case errors.As(err, &bytes):
				failure.Capacity = &FlowerCompactionCapacity{Kind: "request_bytes", Stage: "prepare", Source: "host_policy", ActualBytes: bytes.ActualBytes, LimitBytes: bytes.LimitBytes}
			case errors.As(err, &httpError) && httpError.StatusCode == 413 && errors.Is(err, flprovider.ErrContextOverflow):
				failure.Capacity = &FlowerCompactionCapacity{Kind: "request_bytes", Stage: "response", Source: "provider"}
			case errors.As(err, &reprepare):
				failure.Reprepare = true
			}
			err = providerTransportFailure(err, "unknown")
			if _, ok := parseProviderFailure(err.Error()); ok {
				failure.Message = err.Error()
			} else {
				failure.Message = (&providerFailure{diagnostic: providerFailureDiagnostic{Provider: "unknown", Code: runErrorCodeProviderRequestFailed, Shape: "unknown"}}).Error()
			}
			advice := flprovider.RetryAdviceForError(err)
			failure.RetryAdvice = &advice
		}
		_ = write(DesktopModelSourceRPCFrame{Type: "error", ID: frame.ID, Error: failure})
	}

	sendResult := func(v any) error {
		raw, err := json.Marshal(v)
		if err != nil {
			sendErr("RESULT_ENCODE_FAILED", err)
			return err
		}
		return write(DesktopModelSourceRPCFrame{Type: "result", ID: frame.ID, Result: raw})
	}
	switch frame.Method {
	case "ai.thread.transport.release":
		var input struct {
			ThreadID string `json:"thread_id"`
		}
		if err := json.Unmarshal(frame.Params, &input); err != nil || strings.TrimSpace(input.ThreadID) == "" {
			sendErr("INVALID_THREAD", errors.New("missing thread_id"))
			return
		}
		e.openAIConnectionPool().releaseThread(input.ThreadID)
		sendResult(struct{}{})
	case "ai.status.get":
		status, err := e.status()
		if err != nil {
			sendErr("STATUS_FAILED", err)
			return
		}
		sendResult(status)
	case "ai.models.list":
		snapshot, _, _, _, err := e.snapshot()
		if err != nil {
			sendErr("MODELS_FAILED", err)
			return
		}
		sendResult(snapshot)
	case "ai.turn.prepare", "ai.turn.prepared.stream", "ai.turn.prepared.close", "ai.turn.prepared.release", "ai.turn.prepared.replay", "ai.turn.prepared.refit", "ai.turn.prepared.count":
		if len(stores) == 0 || stores[0] == nil {
			sendErr("PREPARED_UNAVAILABLE", errors.New("desktop prepared store unavailable"))
			return
		}
		value, err := e.handlePrepared(ctx, frame, write, stores[0])
		if err != nil {
			code := "PREPARED_FAILED"
			var failure *chatgpt.Error
			if errors.As(err, &failure) && (failure.Code == "authorization_required" || failure.Code == "storage_unavailable") {
				code = "CHATGPT_" + strings.ToUpper(failure.Code)
			}
			sendErr(code, err)
			return
		}
		if prepared, ok := value.(desktopModelSourcePrepareResult); ok && prepared.Handle != "" {
			if err := sendResult(value); err != nil {
				stores[0].release(prepared.Handle)
			}
			return
		}
		sendResult(value)
	case "ai.turn.stream":
		result, err := e.streamTurn(ctx, frame, write)
		if err != nil {
			err = canonicalProviderFailure(err)
			code := "TURN_STREAM_FAILED"
			var contractErr *modelGatewayContractError
			if errors.As(err, &contractErr) {
				code = "MODEL_RESULT_INVALID"
			}
			var failure *chatgpt.Error
			if errors.As(err, &failure) && (failure.Code == "authorization_required" || failure.Code == "storage_unavailable") {
				code = "CHATGPT_" + strings.ToUpper(failure.Code)
			}
			sendErr(code, err)
			return
		}
		sendResult(result)
	default:
		sendErr("METHOD_NOT_FOUND", fmt.Errorf("unknown desktop model source method %q", frame.Method))
	}
}

func (e *desktopModelSourceExecutor) status() (*DesktopModelSourceStatus, error) {
	snapshot, _, _, _, err := e.snapshot()
	if err != nil {
		return nil, err
	}
	return &DesktopModelSourceStatus{
		BindingState:          string(runtimeservice.BindingStateBound),
		Connected:             true,
		Configured:            snapshot != nil && snapshot.Configured,
		Available:             snapshot != nil && len(snapshot.Models) > 0,
		ModelSource:           firstNonEmpty(e.session.Source, DesktopModelSourceDefaultSource),
		SessionID:             e.session.SessionID,
		ExpiresAtUnixMS:       e.session.ExpiresAtUnixMS,
		ConnectedAtUnixMS:     time.Now().UnixMilli(),
		ModelCount:            len(snapshot.Models),
		MissingKeyProviderIDs: append([]string(nil), snapshot.MissingKeyProviderIDs...),
	}, nil
}

func (e *desktopModelSourceExecutor) handlePrepared(ctx context.Context, frame DesktopModelSourceRPCFrame, write func(DesktopModelSourceRPCFrame) error, store *desktopModelSourcePreparedStore) (any, error) {
	if frame.Method == "ai.turn.prepare" {
		var body desktopModelSourceStreamRequest
		if err := json.Unmarshal(frame.Params, &body); err != nil {
			return nil, err
		}
		adapter, request, providerType, err := e.resolveTurn(ctx, body.Request)
		if err != nil {
			return nil, err
		}
		if raw, err := json.Marshal(request); err != nil {
			return nil, err
		} else if err := flprovider.CheckRequestBytes(raw, flowerModelRequestMaxBytes); err != nil {
			return nil, err
		}
		preparer, ok := adapter.(modelGatewayRequestPreparer)
		if !ok {
			return desktopModelSourcePrepareResult{}, nil
		}
		turn, err := preparer.prepareTurn(ctx, request)
		if err != nil {
			return nil, providerTransportFailure(err, providerType)
		}
		result, err := store.add(&desktopModelSourcePreparedEntry{turn: turn, request: request, provider: providerType, size: len(frame.Params), keepForReplay: true})
		if err != nil {
			_ = turn.Close()
		}
		return result, err
	}
	var operation desktopModelSourcePreparedOperation
	if err := json.Unmarshal(frame.Params, &operation); err != nil || operation.Handle == "" {
		return nil, errors.New("invalid desktop prepared request handle")
	}
	store.mu.Lock()
	entry := store.entries[operation.Handle]
	if entry == nil {
		store.mu.Unlock()
		if frame.Method == "ai.turn.prepared.release" || frame.Method == "ai.turn.prepared.close" {
			return struct{}{}, nil
		}
		return nil, errors.New("desktop prepared request expired or unavailable")
	}
	switch frame.Method {
	case "ai.turn.prepared.count":
		counter, ok := entry.turn.(flprovider.PreparedInputCounter)
		usable := !entry.closed && !entry.streamed
		store.mu.Unlock()
		if ok && usable {
			if n, available := counter.CountPreparedInput(ctx); available && n >= 0 {
				return desktopPreparedCount{Tokens: &n, Fingerprint: entry.turn.RenderedPayloadFingerprint()}, nil
			}
		}
		return desktopPreparedCount{}, nil
	case "ai.turn.prepared.release":
		delete(store.entries, operation.Handle)
		store.bytes -= entry.size
		err := entry.turn.Close()
		store.mu.Unlock()
		return struct{}{}, err
	case "ai.turn.prepared.close":
		if !entry.keepForReplay {
			delete(store.entries, operation.Handle)
			store.bytes -= entry.size
			entry.closed = true
			err := entry.turn.Close()
			store.mu.Unlock()
			return struct{}{}, err
		}
		if entry.closed {
			store.mu.Unlock()
			return struct{}{}, nil
		}
		entry.closed = true
		err := entry.turn.Close()
		store.mu.Unlock()
		return struct{}{}, err
	case "ai.turn.prepared.stream":
		if entry.closed || entry.streamed {
			store.mu.Unlock()
			return nil, errors.New("desktop prepared request already used or closed")
		}
		entry.streamed = true
		store.mu.Unlock()
		return e.streamResolvedTurn(ctx, frame.ID, entry.request.Model, entry.request, func(ctx context.Context, _ ModelGatewayRequest, onEvent func(StreamEvent)) (ModelGatewayResult, error) {
			return entry.turn.StreamTurn(ctx, onEvent)
		}, write)
	case "ai.turn.prepared.replay", "ai.turn.prepared.refit":
		var turn preparedModelGatewayTurn
		var err error
		request := entry.request
		if frame.Method == "ai.turn.prepared.replay" {
			replayer, ok := entry.turn.(interface {
				replay(context.Context, flprovider.Request) (preparedModelGatewayTurn, error)
			})
			if !ok {
				store.mu.Unlock()
				return nil, errors.New("desktop prepared request cannot replay")
			}
			request.AttemptID, request.AttemptEpoch = operation.AttemptID, operation.AttemptEpoch
			turn, err = replayer.replay(ctx, flprovider.Request{AttemptID: operation.AttemptID, AttemptEpoch: operation.AttemptEpoch})
		} else {
			limiter, ok := entry.turn.(interface {
				withMaxOutputTokens(context.Context, int64) (preparedModelGatewayTurn, error)
			})
			if !ok || entry.closed || entry.streamed {
				store.mu.Unlock()
				return nil, errors.New("desktop prepared request cannot refit")
			}
			turn, err = limiter.withMaxOutputTokens(ctx, operation.OutputLimit)
			request.Budgets.MaxOutputToken = int(operation.OutputLimit)
		}
		size, providerType := entry.size, entry.provider
		store.mu.Unlock()
		if err != nil {
			return nil, err
		}
		result, err := store.add(&desktopModelSourcePreparedEntry{turn: turn, request: request, provider: providerType, size: size, keepForReplay: frame.Method == "ai.turn.prepared.refit"})
		if err != nil {
			_ = turn.Close()
		}
		return result, err
	}
	store.mu.Unlock()
	return nil, errors.New("unsupported desktop prepared request operation")
}

func (e *desktopModelSourceExecutor) streamTurn(ctx context.Context, frame DesktopModelSourceRPCFrame, write func(DesktopModelSourceRPCFrame) error) (result ModelGatewayResult, err error) {
	var body desktopModelSourceStreamRequest
	if len(frame.Params) > 0 {
		if err := json.Unmarshal(frame.Params, &body); err != nil {
			return ModelGatewayResult{}, err
		}
	}
	adapter, req, providerType, err := e.resolveTurn(ctx, body.Request)
	if err != nil {
		return ModelGatewayResult{}, err
	}
	defer func() {
		if err != nil {
			err = providerTransportFailure(err, providerType)
		}
	}()
	return e.streamResolvedTurn(ctx, frame.ID, body.Request.Model, req, adapter.StreamTurn, write)
}

func (e *desktopModelSourceExecutor) resolveTurn(ctx context.Context, req ModelGatewayRequest) (ModelGateway, ModelGatewayRequest, string, error) {
	snapshot, cfg, secretStore, registry, err := e.snapshot()
	if err != nil {
		return nil, req, "", err
	}
	publicModelID := strings.TrimSpace(req.Model)
	if publicModelID == "" {
		publicModelID = strings.TrimSpace(snapshot.CurrentModel)
	}
	entry, ok := registry[publicModelID]
	if !ok || cfg == nil || !cfg.AI.HasModelProfile() {
		return nil, req, "", fmt.Errorf("model not allowed: %s", publicModelID)
	}
	providerType := strings.TrimSpace(entry.ProviderCfg.Type)
	if !desktopModelSourceSnapshotHasModel(snapshot, publicModelID) {
		return nil, req, providerType, newProviderFailure(providerFailureDiagnostic{Provider: entry.ProviderCfg.Type, Code: runErrorCodeProviderMissingKey, Shape: "unknown"}, errors.New("desktop model is missing its local API key"), flprovider.RetryAdvice{Category: flprovider.RetryPermanent})
	}
	apiKey, available, err := resolveProviderCredential(ctx, entry.ProviderCfg, secretStore.GetAIProviderAPIKey, chatgpt.New(secretStore))
	if err != nil {
		return nil, req, providerType, err
	}
	if !available {
		return nil, req, providerType, newProviderFailure(providerFailureDiagnostic{Provider: entry.ProviderCfg.Type, Code: runErrorCodeProviderMissingKey, Shape: "unknown"}, errors.New("desktop provider is missing its local API key"), flprovider.RetryAdvice{Category: flprovider.RetryPermanent})
	}
	adapter, err := newProviderAdapter(strings.TrimSpace(entry.ProviderCfg.Type), strings.TrimSpace(entry.ProviderCfg.BaseURL), strings.TrimSpace(apiKey), entry.ProviderCfg.StrictToolSchema, parallelToolCallsWireOmit)
	if err != nil {
		return nil, req, providerType, err
	}
	configureChatGPTAdapter(adapter, entry.ProviderCfg, chatgpt.New(secretStore))
	configureResponsesContinuation(adapter, entry.ProviderCfg)
	configureOpenAIConnections(adapter, entry.ProviderCfg.ID, entry.ProviderCfg.BaseURL, string(entry.ProviderCfg.EffectiveAuthMethod())+":"+entry.ProviderCfg.AccountID, e.openAIConnectionPool())
	if err := e.deepSeekFiles().configure(adapter, entry.ProviderCfg.ID); err != nil {
		return nil, req, providerType, err
	}
	req.Model = strings.TrimSpace(entry.WireModelName)
	if req.Compaction {
		if req.ReusePolicy == nil || req.ReusePolicy.PreferContinuation {
			return nil, req, providerType, errors.New("compaction cannot continue a provider response")
		}
		// The server selects the ordinary transport and validates the hosted
		// declaration against its own current model profile. Local schemas are
		// historical input. Floret rejects local tool events during summaries.
		req.Protocol = ""
		if req.WebSearchMode != "" && req.WebSearchMode != providerWebSearchModeDisabled {
			allowed := resolveProviderWebSearchCapability(entry.ProviderCfg, entry.ModelName)
			if !allowed.HostedTool() || allowed.Mode != req.WebSearchMode {
				return nil, req, providerType, errors.New("summary search declaration is unavailable for the selected Desktop model")
			}
		}
		if err := validateSummaryTools(adapter, req); err != nil {
			return nil, req, providerType, err
		}
	}
	return adapter, req, providerType, nil
}

func (e *desktopModelSourceExecutor) streamResolvedTurn(ctx context.Context, requestID, publicModelID string, req ModelGatewayRequest, stream func(context.Context, ModelGatewayRequest, func(StreamEvent)) (ModelGatewayResult, error), write func(DesktopModelSourceRPCFrame) error) (result ModelGatewayResult, err error) {
	streamCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	var writeErr error
	var outputBytes int
	result, err = stream(streamCtx, req, func(ev StreamEvent) {
		if writeErr != nil {
			return
		}
		encoded, err := json.Marshal(ev)
		if err != nil || len(encoded) > desktopModelSourceMaxPayloadBytes-outputBytes {
			writeErr = flprovider.WithRetryAdvice(errors.New("desktop model source stream exceeds output limit"), flprovider.RetryAdvice{Category: flprovider.RetryPermanent})
			cancel()
			return
		}
		outputBytes += len(encoded)
		writeErr = write(DesktopModelSourceRPCFrame{
			Type:  "event",
			ID:    requestID,
			Event: &ev,
		})
		if writeErr != nil {
			cancel()
		}
	})
	if writeErr != nil {
		return ModelGatewayResult{}, writeErr
	}
	if err != nil {
		return ModelGatewayResult{}, err
	}
	if err := validateModelGatewayResult(result); err != nil {
		if e.log != nil {
			e.log.Error("desktop model source provider returned an invalid model result",
				"stage", "provider_complete",
				"request_id", logsafe.Text(requestID, 256),
				"model_id", logsafe.Text(publicModelID, 256),
				"error", logsafe.Error(err),
			)
		}
		return ModelGatewayResult{}, fmt.Errorf("desktop model source provider result: %w", err)
	}
	return result, nil
}

func (e *desktopModelSourceExecutor) snapshot() (*DesktopModelSourceModelSnapshot, *config.Config, *settings.SecretsStore, map[string]desktopModelSourceRegistryEntry, error) {
	cfgPath := strings.TrimSpace(e.configPath)
	if cfgPath == "" {
		return nil, nil, nil, nil, errors.New("missing config path")
	}
	secretStore := settings.NewSecretsStore(e.secretsPath)
	cfg, err := config.Load(cfgPath)
	if err != nil {
		if os.IsNotExist(err) {
			return &DesktopModelSourceModelSnapshot{Configured: false}, nil, secretStore, map[string]desktopModelSourceRegistryEntry{}, nil
		}
		return nil, nil, nil, nil, err
	}
	snapshot, registry, err := buildDesktopModelSourceModelSnapshot(cfg.AI, secretStore, filepath.Join(filepath.Dir(cfgPath), "runtime", "model-catalog"))
	if err != nil {
		return nil, nil, nil, nil, err
	}
	return snapshot, cfg, secretStore, registry, nil
}

func (e *desktopModelSourceExecutor) writeStartupReport(reportFile string) error {
	reportFile = strings.TrimSpace(reportFile)
	if reportFile == "" {
		return nil
	}
	snapshot, _, _, _, err := e.snapshot()
	if err != nil {
		snapshot = &DesktopModelSourceModelSnapshot{}
	}
	report := DesktopModelSourceStartupReport{
		Status:                "connected",
		SessionID:             e.session.SessionID,
		PID:                   os.Getpid(),
		Configured:            snapshot != nil && snapshot.Configured,
		ModelCount:            len(snapshot.Models),
		MissingKeyProviderIDs: append([]string(nil), snapshot.MissingKeyProviderIDs...),
	}
	if err := os.MkdirAll(filepath.Dir(reportFile), 0o700); err != nil {
		return err
	}
	f, err := os.OpenFile(reportFile, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	return json.NewEncoder(f).Encode(report)
}

func buildDesktopModelSourceModelSnapshot(cfg *config.AIConfig, secretStore *settings.SecretsStore, catalogRoots ...string) (*DesktopModelSourceModelSnapshot, map[string]desktopModelSourceRegistryEntry, error) {
	out := &DesktopModelSourceModelSnapshot{Configured: cfg.HasModelProfile()}
	if secretStore != nil {
		accounts, err := chatgpt.New(secretStore).AccountSnapshots(context.Background())
		if err != nil {
			return nil, nil, err
		}
		out.Accounts = make(map[string]DesktopAccountFact, len(accounts))
		for id, account := range accounts {
			out.Accounts[id] = DesktopAccountFact{State: account.Status.State, Revision: account.SessionRevision}
		}
	}
	registry := map[string]desktopModelSourceRegistryEntry{}
	if !cfg.HasModelProfile() {
		return out, registry, nil
	}
	var resolveKey func(string) (string, bool, error)
	if secretStore != nil {
		resolveKey = secretStore.GetAIProviderAPIKey
	}
	if len(catalogRoots) > 0 {
		cfg = config.WithLocalModelCatalogs(cfg, catalogRoots[0], resolveKey)
	}

	providerNameByID := map[string]string{}
	for _, p := range cfg.Providers {
		id := strings.TrimSpace(p.ID)
		if id == "" {
			continue
		}
		name := strings.TrimSpace(p.Name)
		if name == "" {
			name = defaultProviderDisplayName(p)
		}
		if name == "" {
			name = id
		}
		providerNameByID[id] = name
	}
	missing := map[string]struct{}{}
	seen := map[string]struct{}{}
	currentLocal := strings.TrimSpace(cfg.CurrentModelID)
	capabilityResolver := contextadapter.NewResolver()
	for _, p := range cfg.Providers {
		providerID := strings.TrimSpace(p.ID)
		if !p.IsEnabled() || providerID == "" {
			continue
		}
		keySet := p.KeyOptional()
		if secretStore != nil && !keySet {
			var err error
			if p.EffectiveAuthMethod() == config.AIAuthChatGPT {
				keySet = out.Accounts[p.AccountID].State == "ready"
			} else {
				keySet, err = secretStore.HasAIProviderAPIKey(providerID)
			}
			if err != nil {
				return nil, nil, err
			}
		}
		if !keySet {
			missing[providerID] = struct{}{}
			continue
		}
		providerName := firstNonEmpty(providerNameByID[providerID], providerID)
		for _, m := range p.EffectiveModels() {
			modelName := strings.TrimSpace(m.ModelName)
			if modelName == "" {
				continue
			}
			localID := providerID + "/" + modelName
			if _, ok := seen[localID]; ok {
				continue
			}
			seen[localID] = struct{}{}
			publicID := desktopModelSourcePublicModelID(p, m)
			capability, err := capabilityResolver.Resolve(context.Background(), p, localID)
			if err != nil {
				return nil, nil, err
			}
			capability = sanitizeDesktopModelSourceCapability(publicID, capability)
			model := DesktopModelSourceModel{
				ID:                            publicID,
				AliasGroup:                    modelAliasGroup(p, m),
				Quantization:                  m.Quantization,
				Label:                         providerName + " / " + firstNonEmpty(m.DisplayName, modelName),
				BillingSource:                 chatGPTBillingSource(p),
				AccountID:                     p.AccountID,
				Provider:                      providerName,
				ContextWindow:                 m.ContextWindow,
				MaxOutputTokens:               m.MaxOutputTokens,
				EffectiveContextWindowPercent: m.EffectiveContextWindowPercent,
				InputModalities:               m.NormalizedInputModalities(),
				SupportsImageInput:            m.SupportsImageInput(),
				ReasoningCapability:           m.EffectiveReasoningCapability(strings.TrimSpace(p.Type)),
				Capability:                    &capability,
			}
			out.Models = append(out.Models, model)
			registry[publicID] = desktopModelSourceRegistryEntry{
				ModelName:     modelName,
				Model:         model,
				ProviderID:    providerID,
				WireModelName: m.EffectiveWireModelName(),
				ProviderCfg:   p,
			}
			if currentLocal != "" && currentLocal == localID {
				out.CurrentModel = publicID
			}
		}
	}
	for id := range missing {
		out.MissingKeyProviderIDs = append(out.MissingKeyProviderIDs, id)
	}
	sort.Strings(out.MissingKeyProviderIDs)
	return out, registry, nil
}

func sanitizeDesktopModelSourceCapability(modelID string, capability contextmodel.ModelCapability) contextmodel.ModelCapability {
	modelID = strings.TrimSpace(modelID)
	capability = contextmodel.NormalizeCapability(capability)
	capability.ProviderID = DesktopModelSourceProviderType
	capability.ProviderType = DesktopModelSourceProviderType
	capability.ModelName = modelID
	capability.WireModelName = modelID
	return contextmodel.NormalizeCapability(capability)
}

func desktopModelSourceModelCapability(model DesktopModelSourceModel) contextmodel.ModelCapability {
	modelID := strings.TrimSpace(model.ID)
	if model.Capability != nil {
		return sanitizeDesktopModelSourceCapability(modelID, *model.Capability)
	}

	capability := defaultModelCapability(DesktopModelSourceProviderType, modelID, modelID)
	legacyModel := config.AIProviderModel{
		ContextWindow:                 model.ContextWindow,
		MaxOutputTokens:               model.MaxOutputTokens,
		EffectiveContextWindowPercent: model.EffectiveContextWindowPercent,
		InputModalities:               append([]string(nil), model.InputModalities...),
		ReasoningCapability:           model.ReasoningCapability,
	}
	if contextWindow := legacyModel.EffectiveInputWindowTokens(); contextWindow > 0 {
		capability.MaxContextTokens = contextWindow
	}
	if model.MaxOutputTokens > 0 {
		capability.MaxOutputTokens = model.MaxOutputTokens
	}
	capability.SupportsImageInput = model.SupportsImageInput || legacyModel.SupportsImageInput()
	capability.ReasoningCapability = model.ReasoningCapability.Normalize()
	return sanitizeDesktopModelSourceCapability(modelID, capability)
}

func desktopModelSourcePublicModelID(p config.AIProvider, m config.AIProviderModel) string {
	identity := []string{strings.TrimSpace(p.ID), strings.TrimSpace(p.Type), strings.TrimSpace(p.BaseURL), strings.TrimSpace(m.ModelName)}
	if p.EffectiveAuthMethod() == config.AIAuthChatGPT {
		identity = append(identity, config.AIAuthChatGPT, p.AccountID)
	}
	sum := sha256.Sum256([]byte(strings.Join(identity, "\x00")))
	return desktopModelSourceModelIDPrefix + hex.EncodeToString(sum[:])
}

func desktopModelSourceSnapshotHasModel(snapshot *DesktopModelSourceModelSnapshot, modelID string) bool {
	_, ok := desktopModelSourceSnapshotModel(snapshot, modelID)
	return ok
}

func desktopModelSourceSnapshotModel(snapshot *DesktopModelSourceModelSnapshot, modelID string) (DesktopModelSourceModel, bool) {
	if snapshot == nil {
		return DesktopModelSourceModel{}, false
	}
	modelID = strings.TrimSpace(modelID)
	for _, model := range snapshot.Models {
		if strings.TrimSpace(model.ID) == modelID {
			return model, true
		}
	}
	return DesktopModelSourceModel{}, false
}

func isDesktopModelSourceModelID(modelID string) bool {
	modelID = strings.TrimSpace(modelID)
	return strings.HasPrefix(modelID, desktopModelSourceModelIDPrefix) && len(modelID) > len(desktopModelSourceModelIDPrefix)
}

func defaultProviderDisplayName(p config.AIProvider) string {
	switch strings.ToLower(strings.TrimSpace(p.Type)) {
	case "openai":
		return "OpenAI"
	case "anthropic":
		return "Anthropic"
	case "chatglm":
		return "ChatGLM"
	case "deepseek":
		return "DeepSeek"
	case "qwen":
		return "Qwen"
	case "moonshot":
		return "Moonshot"
	case "kimi_code":
		return "Kimi Code"
	case "openai_compatible":
		baseURL := strings.TrimSpace(p.BaseURL)
		if baseURL != "" {
			if u, err := url.Parse(baseURL); err == nil && u != nil {
				if host := strings.TrimSpace(u.Host); host != "" {
					return host
				}
			}
		}
		return "OpenAI compatible"
	default:
		return ""
	}
}

func postDesktopModelSourceConnect(ctx context.Context, client *http.Client, baseURL string, token string, session DesktopModelSourceSession) error {
	u, err := desktopModelSourceRuntimeControlURL(baseURL, "v2/desktop-model-source/connect")
	if err != nil {
		return err
	}
	body := map[string]any{
		"session_id":         session.SessionID,
		"source":             firstNonEmpty(session.Source, DesktopModelSourceDefaultSource),
		"protocol_version":   DesktopModelSourceProtocolVersion,
		"expires_at_unix_ms": session.ExpiresAtUnixMS,
	}
	var buf bytes.Buffer
	if err := json.NewEncoder(&buf).Encode(body); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u.String(), &buf)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	var envelope struct {
		OK    bool                        `json:"ok"`
		Error *DesktopModelSourceRPCError `json:"error,omitempty"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&envelope)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || !envelope.OK {
		var cause error
		if envelope.Error != nil {
			cause = envelope.Error
		} else {
			cause = fmt.Errorf("runtime-control returned HTTP %d", resp.StatusCode)
		}
		return &desktopModelSourceHTTPError{StatusCode: resp.StatusCode, Cause: cause}
	}
	return nil
}

func desktopModelSourceRuntimeControlURL(baseURL string, route string) (*url.URL, error) {
	root, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil {
		return nil, err
	}
	if root == nil || strings.TrimSpace(root.Scheme) == "" || strings.TrimSpace(root.Host) == "" {
		return nil, errors.New("runtime-control endpoint URL is invalid")
	}
	if root.Scheme != "http" && root.Scheme != "https" {
		return nil, errors.New("runtime-control endpoint must use HTTP or HTTPS")
	}
	if !strings.HasSuffix(root.Path, "/") {
		root.Path += "/"
	}
	rel, err := url.Parse(strings.TrimLeft(strings.TrimSpace(route), "/"))
	if err != nil {
		return nil, err
	}
	return root.ResolveReference(rel), nil
}

func marshalRawMessage(v any) (json.RawMessage, error) {
	if v == nil {
		return nil, nil
	}
	if raw, ok := v.(json.RawMessage); ok {
		return raw, nil
	}
	b, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(b), nil
}

func newDesktopModelSourceRPCID() (string, error) {
	b := make([]byte, 18)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "dms_rpc_" + base64.RawURLEncoding.EncodeToString(b), nil
}

func firstNonEmptyInt64(values ...int64) int64 {
	for _, value := range values {
		if value > 0 {
			return value
		}
	}
	return 0
}

func maxInt(a int, b int) int {
	if a > b {
		return a
	}
	return b
}

func (s *Service) PrepareDesktopModelSource(session DesktopModelSourceSession) (*AIRuntimeStatus, error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	s.mu.Lock()
	modelSource := s.desktopModelSource
	if modelSource == nil {
		modelSource = newDesktopModelSourceClient(s.log)
		s.desktopModelSource = modelSource
	}
	s.mu.Unlock()
	if _, err := modelSource.Prepare(session); err != nil {
		return nil, err
	}
	return s.RuntimeStatus(context.Background()), nil
}

func (s *Service) ServeDesktopModelSourceRPC(ctx context.Context, session DesktopModelSourceSession, ws *websocket.Conn, onChange func()) error {
	if s == nil {
		if ws != nil {
			_ = ws.Close()
		}
		return errors.New("nil service")
	}
	s.mu.Lock()
	modelSource := s.desktopModelSource
	if modelSource == nil {
		modelSource = newDesktopModelSourceClient(s.log)
		s.desktopModelSource = modelSource
	}
	s.mu.Unlock()
	wrappedOnChange := func() {
		s.publishModelDirectoryChanged()
		if onChange != nil {
			onChange()
		}
	}
	return modelSource.ServeRPC(ctx, session, ws, wrappedOnChange, s.publishModelDirectoryChanged)
}

func (s *Service) DisconnectDesktopModelSource() *AIRuntimeStatus {
	if s == nil {
		return &AIRuntimeStatus{}
	}
	s.mu.Lock()
	modelSource := s.desktopModelSource
	s.mu.Unlock()
	if modelSource != nil {
		modelSource.Disconnect()
	}
	return s.RuntimeStatus(context.Background())
}

func chatGPTBillingSource(p config.AIProvider) string {
	if p.EffectiveAuthMethod() == config.AIAuthChatGPT {
		return "chatgpt_plan"
	}
	return ""
}

func (e *desktopModelSourceExecutor) openAIConnectionPool() *openAIResponsesPool {
	e.poolMu.Lock()
	defer e.poolMu.Unlock()
	if e.responsesPool == nil {
		e.responsesPool = newOpenAIResponsesPool()
	}
	return e.responsesPool
}

// Deletion is authoritative in Floret. This best-effort management request only
// releases executor memory; a disconnected peer has no durable cleanup queue.
func (c *desktopModelSourceClient) releaseThreadTransport(ctx context.Context, threadID string) {
	if c == nil {
		return
	}
	c.mu.Lock()
	conn := c.conn
	c.mu.Unlock()
	if conn == nil {
		return
	}
	releaseCtx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	_ = conn.call(releaseCtx, "ai.thread.transport.release", struct {
		ThreadID string `json:"thread_id"`
	}{threadID}, nil, nil)
}
