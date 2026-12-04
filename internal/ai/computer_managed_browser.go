package ai

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/session"
)

type ComputerManagedProfile struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	State       string `json:"state,omitempty"`
	Pages       *int   `json:"pages,omitempty"`
	Downloads   *int   `json:"downloads,omitempty"`
	NeedsReview int    `json:"needs_review,omitempty"`
}

// The Runtime owns one browser process per managed profile. Tab executors only
// attach to an explicit page, so creating a tab never duplicates a profile lock.
type managedBrowserReply struct {
	Disposition string               `json:"disposition,omitempty"`
	Idle        *bool                `json:"idle,omitempty"`
	Pages       *int                 `json:"pages,omitempty"`
	Downloads   *int                 `json:"downloads,omitempty"`
	ID          string               `json:"id"`
	Error       string               `json:"error"`
	Tabs        []ComputerBrowserTab `json:"tabs"`
	Tab         *ComputerBrowserTab  `json:"tab"`
}
type managedBrowserPending struct {
	result chan managedBrowserReply
	timer  *time.Timer
}
type managedBrowserProfile struct {
	pageTransactions bool
	journal          *managedPageJournal
	browser          *managedBrowserProcess
	closeErr         error
	idleSince        time.Time
	cmd              *exec.Cmd
	input            io.WriteCloser
	reader           *bufio.Reader
	output           io.Closer
	endpoint         string
	done             chan struct{}
	mu               sync.Mutex
	writeMu          sync.Mutex
	readOnce         sync.Once
	closeOnce        sync.Once
	retired          bool
	sequence         uint64
	ready            chan []byte
	pending          map[string]*managedBrowserPending
	onFailure        func()
}

func (p *managedBrowserProfile) fault() {
	p.mu.Lock()
	unexpected := !p.retired
	callback := p.onFailure
	p.retired = true
	p.mu.Unlock()
	if unexpected && callback != nil {
		callback()
	}
	p.close()
}

// A failed startup belongs to installation readiness, not the shared service.
// Arm service failure handling only after a valid successful handshake.
func (p *managedBrowserProfile) establish(onFailure func()) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.retired {
		return false
	}
	select {
	case <-p.done:
		return false
	default:
	}
	p.onFailure = onFailure
	return true
}

func (p *managedBrowserProfile) stopped() bool {
	p.mu.Lock()
	retired := p.retired
	p.mu.Unlock()
	if retired {
		return true
	}
	select {
	case <-p.done:
		return true
	default:
		return false
	}
}

func (p *managedBrowserProfile) close() {
	p.closeOnce.Do(func() {
		p.mu.Lock()
		p.retired = true
		for _, request := range p.pending {
			request.timer.Stop()
		}
		clear(p.pending)
		p.mu.Unlock()
		_ = p.input.Close()
		select {
		case <-p.done:
		case <-time.After(2 * time.Second):
			_ = p.cmd.Process.Kill()
			select {
			case <-p.done:
			case <-time.After(time.Second):
				p.closeErr = errors.New("browser helper cleanup incomplete")
			}
		}
		p.closeErr = errors.Join(p.closeErr, p.browser.close())
	})
}
func (p *managedBrowserProfile) closeResult() error { p.close(); return p.closeErr }

// One process-owned reader drains every response, including abandoned requests.
// Only the process health deadline can retire an unresponsive helper.
func (p *managedBrowserProfile) startReader() {
	p.readOnce.Do(func() {
		p.ready = make(chan []byte, 1)
		p.pending = make(map[string]*managedBrowserPending)
		go func() {
			defer p.fault()
			if p.output != nil {
				defer p.output.Close()
			}
			defer close(p.ready)
			receivedReady := false
			for {
				body, err := readComputerLine(p.reader, 262144)
				if err != nil {
					return
				}
				var envelope struct {
					ID   string
					Type string
				}
				if json.Unmarshal(body, &envelope) != nil {
					return
				}
				if envelope.ID == "" {
					if receivedReady || envelope.Type != "ready" {
						return
					}
					receivedReady = true
					p.ready <- body
					continue
				}
				var reply managedBrowserReply
				if json.Unmarshal(body, &reply) != nil || len(reply.Tabs) > 128 {
					return
				}
				p.mu.Lock()
				request := p.pending[reply.ID]
				if request != nil {
					delete(p.pending, reply.ID)
					request.timer.Stop()
				}
				p.mu.Unlock()
				if request == nil {
					return
				}
				request.result <- reply
				if reply.Error == "MANAGED_BROWSER_DISCONNECTED" {
					return
				}
			}
		}()
	})
}
func (p *managedBrowserProfile) receive(ctx context.Context, destination any) error {
	p.startReader()
	timer := time.NewTimer(20 * time.Second)
	defer timer.Stop()
	select {
	case body, ok := <-p.ready:
		if !ok {
			return errors.New("managed browser disconnected")
		}
		return json.Unmarshal(body, destination)
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return context.DeadlineExceeded
	}
}
func (p *managedBrowserProfile) request(ctx context.Context, command string) (managedBrowserReply, error) {
	return p.pageRequest(ctx, command, "")
}
func (p *managedBrowserProfile) pageRequest(ctx context.Context, command, operation string) (managedBrowserReply, error) {
	if err := ctx.Err(); err != nil {
		return managedBrowserReply{}, err
	}
	p.startReader()
	p.writeMu.Lock()
	p.mu.Lock()
	if p.retired || len(p.pending) >= 32 {
		p.mu.Unlock()
		p.writeMu.Unlock()
		return managedBrowserReply{}, errors.New("managed browser unavailable")
	}
	p.sequence++
	id := fmt.Sprint(p.sequence)
	request := &managedBrowserPending{result: make(chan managedBrowserReply, 1)}
	request.timer = time.AfterFunc(20*time.Second, func() {
		p.mu.Lock()
		expired := p.pending[id] == request
		p.mu.Unlock()
		if expired {
			p.fault()
		}
	})
	p.pending[id] = request
	p.mu.Unlock()
	message := map[string]string{"id": id, "command": command}
	if operation != "" {
		message["operation"] = operation
	}
	body, _ := json.Marshal(message)
	_, err := p.input.Write(append(body, '\n'))
	p.writeMu.Unlock()
	if err != nil {
		p.close()
		if command == "new_tab" {
			return managedBrowserReply{}, errors.Join(errBrowserOutcomeUnknown, err)
		}
		return managedBrowserReply{}, err
	}
	var reply managedBrowserReply
	select {
	case reply = <-request.result:
	case <-ctx.Done():
		if command == "new_tab" {
			return managedBrowserReply{}, errors.Join(errBrowserOutcomeUnknown, ctx.Err())
		}
		return managedBrowserReply{}, ctx.Err()
	case <-p.done:
		if command == "new_tab" {
			return managedBrowserReply{}, errBrowserOutcomeUnknown
		}
		return managedBrowserReply{}, errors.New("managed browser disconnected")
	}
	if reply.Error != "" {
		if command == "new_tab" {
			if reply.Error == "PAGE_LIMIT" {
				return reply, errors.New("managed browser page limit reached")
			}
			if reply.Tab != nil && reply.Tab.ID != "" {
				return reply, errors.New("managed page preparation failed")
			}
			return managedBrowserReply{}, errBrowserOutcomeUnknown
		}
		return managedBrowserReply{}, errors.New("managed browser command failed")
	}
	return reply, nil
}
func (p *managedBrowserProfile) call(ctx context.Context, command string) ([]ComputerBrowserTab, error) {
	reply, err := p.request(ctx, command)
	if err != nil {
		return nil, err
	}
	if reply.Tab != nil {
		return []ComputerBrowserTab{*reply.Tab}, nil
	}
	return reply.Tabs, nil
}
func (r *ComputerUseRuntime) managedResources() (*PlaywrightTargetExecutor, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	if r.closed {
		return nil, errors.New("computer runtime closed")
	}
	executor, ok := r.executors["browser-main"].(*PlaywrightTargetExecutor)
	if !ok {
		return nil, &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: "browser_adapter_unavailable"}
	}
	if !filepath.IsAbs(executor.ProfileDir) || !filepath.IsAbs(executor.NodeBinary) || !filepath.IsAbs(executor.HelperPath) {
		return nil, &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: "browser_paths_not_absolute"}
	}
	return executor, nil
}
func (r *ComputerUseRuntime) managedProfilesLocked() ([]ComputerManagedProfile, error) {
	resources, err := r.managedResources()
	if err != nil {
		return nil, err
	}
	profiles := []ComputerManagedProfile{{ID: "browser-main", Name: "Default"}}
	entries, err := os.ReadDir(resources.ProfileDir)
	if errors.Is(err, os.ErrNotExist) {
		return profiles, nil
	}
	if err != nil {
		return nil, err
	}
	for _, entry := range entries {
		if !strings.HasPrefix(entry.Name(), "profile-") {
			continue
		}
		if !entry.IsDir() || entry.Type()&os.ModeSymlink != 0 || len(entry.Name()) != 40 {
			return nil, errors.New("invalid managed profile directory")
		}
		if _, err := hex.DecodeString(strings.TrimPrefix(entry.Name(), "profile-")); err != nil {
			return nil, errors.New("invalid managed profile identity")
		}
		filename := filepath.Join(resources.ProfileDir, entry.Name(), "flower-profile.json")
		info, err := os.Lstat(filename)
		if err != nil || !info.Mode().IsRegular() || info.Size() > 1024 {
			return nil, errors.New("invalid managed profile metadata")
		}
		file, err := os.Open(filename)
		if err != nil {
			return nil, err
		}
		body, readErr := io.ReadAll(io.LimitReader(file, 1025))
		_ = file.Close()
		var profile ComputerManagedProfile
		decoder := json.NewDecoder(bytes.NewReader(body))
		decoder.DisallowUnknownFields()
		if readErr != nil || len(body) > 1024 || decoder.Decode(&profile) != nil || decoder.Decode(new(any)) != io.EOF || profile.State != "" || profile.Pages != nil || profile.Downloads != nil || profile.NeedsReview != 0 || profile.ID != entry.Name() || strings.TrimSpace(profile.Name) != profile.Name || profile.Name == "" || len(profile.Name) > 120 {
			return nil, errors.New("invalid managed profile")
		}
		profiles = append(profiles, profile)
		if len(profiles) > 16 {
			return nil, errors.New("managed profile limit")
		}
	}
	return profiles, nil
}
func (r *ComputerUseRuntime) managedProfileLocked(ctx context.Context, profileID string) (*managedBrowserProfile, error) {
	executable, err := r.requireManagedBrowser()
	if err != nil {
		return nil, err
	}
	status := r.browserServiceSnapshot()
	if status.State == "failed" || status.State == "recovering" {
		return nil, errBrowserHostFailed
	}
	profiles, err := r.managedProfilesLocked()
	if err != nil {
		return nil, err
	}
	index := slices.IndexFunc(profiles, func(p ComputerManagedProfile) bool { return p.ID == profileID })
	if index < 0 {
		return nil, errors.New("select an available managed profile")
	}
	if profile := r.managedProfiles[profileID]; profile != nil {
		if profile.stopped() {
			return nil, errors.New("managed browser unavailable; stop or recover it before starting")
		} else {
			return profile, nil
		}
	}
	resources, err := r.managedResources()
	if err != nil {
		return nil, err
	}
	directory := filepath.Join(resources.ProfileDir, profiles[index].ID)
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	if info, err := os.Lstat(directory); err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, errors.New("invalid managed profile directory")
	}
	browser, err := startManagedBrowserProcess(ctx, executable, directory)
	if err != nil {
		var startup *TargetStartupError
		if errors.As(err, &startup) && startup.Reason == "browser_sandbox_unavailable" {
			r.browserInstallation.RequireSystemPreparation()
		}
		return nil, err
	}
	started := false
	defer func() {
		if !started {
			_ = browser.close()
		}
	}()
	cmd := exec.Command(resources.NodeBinary, filepath.Join(filepath.Dir(resources.HelperPath), "redevenManagedBrowser.mjs"), directory, browser.endpoint)
	input, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	output, writer, err := os.Pipe()
	if err != nil {
		_ = input.Close()
		return nil, err
	}
	// Own the pipe separately: exec.Cmd.Wait closes StdoutPipe before a fast
	// failing process's structured startup result has necessarily been drained.
	cmd.Stdout = writer
	if err := cmd.Start(); err != nil {
		_ = input.Close()
		_ = output.Close()
		_ = writer.Close()
		return nil, err
	}
	_ = writer.Close()
	profile := &managedBrowserProfile{browser: browser, cmd: cmd, input: input, reader: bufio.NewReader(output), output: output, done: make(chan struct{})}
	go func() { _ = cmd.Wait(); close(profile.done) }()
	var ready struct {
		PageTransactions bool   `json:"page_transactions"`
		Type             string `json:"type"`
		Version          int    `json:"protocol_version"`
		Error            string `json:"error"`
		Endpoint         string `json:"endpoint"`
		Reason           string `json:"reason"`
	}
	if err := profile.receive(ctx, &ready); err != nil {
		profile.close()
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: "browser_handshake_missing"}
	}
	if ready.Type != "ready" || ready.Version != 2 {
		profile.close()
		return nil, &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: "browser_handshake_invalid"}
	}
	if ready.Error != "" {
		profile.close()
		reason := "browser_launch_failed"
		if ready.Reason == "browser_dependency_missing" || ready.Reason == "browser_sandbox_unavailable" {
			reason = ready.Reason
		}
		if reason == "browser_sandbox_unavailable" {
			r.browserInstallation.RequireSystemPreparation()
		}
		return nil, &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: reason}
	}
	if !strings.HasPrefix(ready.Endpoint, "http://127.0.0.1:") {
		profile.close()
		return nil, &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: "browser_handshake_invalid"}
	}

	if !profile.establish(func() { r.browserHostStopped(status.Generation) }) {
		profile.close()
		return nil, &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: "browser_launch_failed"}
	}
	if ready.Endpoint != browser.endpoint {
		profile.close()
		return nil, errors.New("managed browser endpoint identity mismatch")
	}
	profile.endpoint = ready.Endpoint
	profile.pageTransactions = ready.PageTransactions
	if ready.PageTransactions {
		profile.journal, err = openPageJournal(directory)
		if err != nil {
			profile.close()
			return nil, err
		}
	}
	if r.managedProfiles == nil {
		r.managedProfiles = make(map[string]*managedBrowserProfile)
	}
	r.managedProfiles[profileID] = profile
	started = true
	go func() { <-browser.done; profile.fault() }()
	r.startManagedBrowserMaintenanceLocked()
	return profile, nil
}
func (r *ComputerUseRuntime) connectManagedBrowserLocked(ctx context.Context, connection ComputerBrowserConnection, targetID string) (_ TargetDescriptor, resultErr error) {
	createdTargetID := ""
	var transaction *managedPageTransaction
	defer func() {
		cleanup := ""
		stage := ""
		if transaction != nil {
			cleanup = transaction.finish(resultErr == nil || transaction.protected)
			if createdTargetID == "" && transaction.native != "" {
				createdTargetID = targetID
				if createdTargetID == "" {
					createdTargetID = "managed-" + transaction.native
				}
			}
			stage = transaction.stage
		}
		if createdTargetID != "" && resultErr != nil {
			resultErr = &computerTabCreatedError{cause: resultErr, targetID: createdTargetID, targetKind: "browser.managed", cleanup: cleanup, stage: stage}
		}
	}()
	profile, err := r.managedProfileLocked(ctx, connection.ManagedProfileID)
	if err != nil {
		return TargetDescriptor{}, err
	}
	profile.idleSince = time.Time{}
	command := "inventory"
	if connection.NewTab {
		command = "new_tab"
	}
	var tabs []ComputerBrowserTab
	if connection.NewTab && profile.pageTransactions {
		op, startErr := profile.journal.begin(connection.selection)
		if startErr != nil {
			return TargetDescriptor{}, startErr
		}
		transaction = &managedPageTransaction{profile: profile, operation: op, stage: "create"}
		var reply managedBrowserReply
		reply, err = profile.pageRequest(ctx, command, transaction.operation)
		if reply.Error == "PAGE_LIMIT" {
			_ = profile.journal.record(op, "", "rejected")
			transaction = nil
			return TargetDescriptor{}, err
		}
		if reply.Tab != nil {
			tabs = []ComputerBrowserTab{*reply.Tab}
			transaction.native = reply.Tab.ID
			if transaction.native != "" {
				err = errors.Join(err, profile.journal.record(op, transaction.native, "pending"))
			}
		}
	} else {
		tabs, err = profile.call(ctx, command)
	}
	if connection.NewTab {
		if len(tabs) == 0 || tabs[0].ID == "" {
			if err != nil {
				return TargetDescriptor{}, err
			}
			return TargetDescriptor{}, errBrowserOutcomeUnknown
		}
		createdTargetID = targetID
		if createdTargetID == "" {
			createdTargetID = "managed-" + tabs[0].ID
		}
	}
	if err != nil {
		return TargetDescriptor{}, err
	}
	if transaction != nil {
		transaction.stage = "inventory"
	}
	nativeCreated := ""
	if connection.NewTab {
		nativeCreated = tabs[0].ID
	}
	tabs, err = r.browserInventoryPrivacy(ctx, profile.endpoint, tabs)
	if err != nil {
		return TargetDescriptor{}, err
	}
	var chosen *ComputerBrowserTab
	for i := range tabs {
		if connection.NewTab && tabs[i].ID == nativeCreated || !connection.NewTab && tabs[i].ID == connection.TabID {
			chosen = &tabs[i]
			break
		}
	}
	if chosen == nil || chosen.Private && !connection.privatePopup {
		return TargetDescriptor{}, errors.New("select an available managed tab")
	}
	if !connection.NewTab && connection.TabURL != "" && (chosen.URL != connection.TabURL || chosen.Title != connection.TabTitle) {
		return TargetDescriptor{}, &targetToolPolicyError{code: "target_selection_stale"}
	}
	if existing := r.managedTabTargetID(profile.endpoint, chosen.ID); existing != "" {
		if connection.NewTab {
			if transaction != nil {
				transaction.protected = true
			}
			return TargetDescriptor{}, errors.New("new browser page identity already in use")
		}
		return r.registry.ResolveTarget(ctx, existing)
	}
	if targetID == "" {
		targetID = "managed-" + chosen.ID
	}
	resources, err := r.managedResources()
	if err != nil {
		return TargetDescriptor{}, err
	}
	executor := NewPlaywrightTargetExecutor(resources.NodeBinary, resources.HelperPath, resources.ProfileDir)
	executor.CDPURL, executor.TabID, executor.BrowserContextID, executor.ManagedAttachment = profile.endpoint, chosen.ID, chosen.ProfileID, true
	executor.DownloadDir = filepath.Join(resources.ProfileDir, connection.ManagedProfileID, "downloads")
	if transaction != nil {
		transaction.stage = "source_ready"
	}
	executor.sourceHost, err = r.browserSourceHostLocked(ctx)
	if err != nil {
		return TargetDescriptor{}, err
	}
	profiles, err := r.managedProfilesLocked()
	if err != nil {
		_ = executor.Close()
		return TargetDescriptor{}, err
	}
	profileName := connection.ManagedProfileID
	for _, item := range profiles {
		if item.ID == connection.ManagedProfileID {
			profileName = item.Name
		}
	}
	target := TargetDescriptor{ID: targetID, Kind: "browser.managed", DisplayName: computerBrowserDisplayName(computerBrowserProfile{kind: "browser.managed", name: profileName, connection: connection}), Locality: "local", Capabilities: []string{"observe", "interaction"}, State: "ready", PermissionState: "granted", Ready: true}
	if err := executor.EnsureTargetReady(ctx, target.ID); err != nil {
		_ = executor.Close()
		return TargetDescriptor{}, err
	}
	if connection.selection != nil {
		if transaction != nil {
			transaction.stage = "selection"
		}
		_, err = r.selectPreparedComputerTarget(ctx, *connection.selection, target, executor, transaction)
		if err != nil && (transaction == nil || !transaction.protected) {
			_ = executor.Close()
			r.mu.Lock()
			delete(r.controls, target.ID)
			r.mu.Unlock()
			return TargetDescriptor{}, err
		}
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if prior := r.executors[target.ID]; prior != nil && targetID != "browser-main" {
		_ = executor.Close()
		return r.registry.ResolveTarget(ctx, targetID)
	}
	r.executors[target.ID] = executor
	return target, errors.Join(err, r.registry.Register(target))
}
func (s *Service) ManagedBrowserProfiles(ctx context.Context, meta *session.Meta, name string) ([]ComputerManagedProfile, error) {
	ctx, finishOperation, admissionErr := s.beginComputerOperation(ctx)
	if admissionErr != nil {
		return nil, admissionErr
	}
	defer finishOperation()
	host, ok := s.targetToolExecutor.(*ComputerUseRuntime)
	if !ok {
		return nil, errors.New("computer runtime unavailable")
	}
	return host.ManagedBrowserProfiles(ctx, meta, name)
}

func (host *ComputerUseRuntime) ManagedBrowserProfiles(ctx context.Context, meta *session.Meta, name string) ([]ComputerManagedProfile, error) {
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	if host == nil {
		return nil, errors.New("computer runtime unavailable")
	}
	host.connectMu.Lock()
	defer host.connectMu.Unlock()
	profiles, err := host.managedProfilesLocked()
	if err != nil {
		return nil, err
	}
	for i := range profiles {
		profiles[i].State = "stopped"
		if p := host.managedProfiles[profiles[i].ID]; p != nil {
			profiles[i].State = "running"
			if p.journal != nil {
				profiles[i].NeedsReview = p.journal.uncertain()
				if !p.stopped() {
					probe, cancel := context.WithTimeout(ctx, time.Second)
					status, err := p.request(probe, "idle_status")
					cancel()
					if err == nil {
						profiles[i].Pages, profiles[i].Downloads = status.Pages, status.Downloads
					}
				}
			}
			if p.stopped() {
				profiles[i].State = "failed"
			} else if !p.idleSince.IsZero() {
				profiles[i].State = "idle"
			}
		}
	}
	if name == "" {
		return profiles, nil
	}
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 120 || len(profiles) >= 16 {
		return nil, errors.New("invalid managed profile name")
	}
	seed := make([]byte, 16)
	if _, err := rand.Read(seed); err != nil {
		return nil, err
	}
	profile := ComputerManagedProfile{ID: "profile-" + hex.EncodeToString(seed), Name: name}
	resources, err := host.managedResources()
	if err != nil {
		return nil, err
	}
	directory := filepath.Join(resources.ProfileDir, profile.ID)
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	body, _ := json.Marshal(profile)
	if err := os.WriteFile(filepath.Join(directory, "flower-profile.json"), append(body, '\n'), 0600); err != nil {
		_ = os.Remove(directory)
		return nil, err
	}
	profile.State = "stopped"
	return append(profiles, profile), nil
}
func (s *Service) ManagedBrowserTabs(ctx context.Context, meta *session.Meta, profileID string) ([]ComputerBrowserTab, error) {
	ctx, finishOperation, admissionErr := s.beginComputerOperation(ctx)
	if admissionErr != nil {
		return nil, admissionErr
	}
	defer finishOperation()
	host, ok := s.targetToolExecutor.(*ComputerUseRuntime)
	if !ok {
		return nil, errors.New("computer runtime unavailable")
	}
	return host.ManagedBrowserTabs(ctx, meta, profileID)
}

func (host *ComputerUseRuntime) ManagedBrowserTabs(ctx context.Context, meta *session.Meta, profileID string) ([]ComputerBrowserTab, error) {
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	if host == nil {
		return nil, errors.New("computer runtime unavailable")
	}
	host.connectMu.Lock()
	defer host.connectMu.Unlock()
	profiles, err := host.managedProfilesLocked()
	if err != nil {
		return nil, err
	}
	if !slices.ContainsFunc(profiles, func(p ComputerManagedProfile) bool { return p.ID == profileID }) {
		return nil, errors.New("select an available managed profile")
	}
	profile := host.managedProfiles[profileID]
	if profile == nil {
		return []ComputerBrowserTab{}, nil
	}
	if profile.stopped() {
		return nil, errors.New("managed browser unavailable")
	}
	tabs, err := profile.call(ctx, "inventory")
	if err != nil {
		return nil, err
	}
	tabs, err = host.browserInventoryPrivacy(ctx, profile.endpoint, tabs)
	return slices.DeleteFunc(tabs, func(tab ComputerBrowserTab) bool { return tab.Private }), err
}
