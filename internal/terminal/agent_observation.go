package terminal

import (
	"context"
	_ "embed"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
	"unicode"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/redeven/internal/sessionrpc"
	"github.com/google/uuid"
)

//go:embed agent_observers/labels.mjs
var piObserver []byte

type agentConversation struct {
	Agent    string `json:"agent"`
	Title    string `json:"title"`
	Preview  string `json:"preview,omitempty"`
	Phase    string `json:"phase"`
	Revision uint64 `json:"revision"`
}

type groupAgentSession struct {
	conversation  agentConversation
	identity, dir string
	cancel        context.CancelFunc
	done          chan struct{}
}

type agentUpdate struct {
	Identity       string
	Title, Preview *string
	Phase          string
}
type agentReader func(pid int, window string) agentUpdate

func (m *Manager) agentConversation(id string) *agentConversation {
	m.mu.Lock()
	defer m.mu.Unlock()
	if session := m.agentSessions[id]; session != nil {
		value := session.conversation
		return &value
	}
	return nil
}

func (m *Manager) closeGroupAgent(id string) {
	m.mu.Lock()
	session := m.agentSessions[id]
	delete(m.agentSessions, id)
	m.mu.Unlock()
	if session != nil {
		session.cancel()
		select {
		case <-session.done:
		case <-time.After(150 * time.Millisecond):
		}
	}
}

func (m *Manager) createAgentTerminal(agent, name, cwd string, labels bool) (*termgo.Session, error) {
	if !validGroupLauncher(agent) || agent == "" {
		return nil, terminalGroupRPCError(errUnknownLauncher)
	}
	executable, err := exec.LookPath(agent)
	if err != nil || !filepath.IsAbs(executable) {
		return nil, &sessionrpc.Error{Code: 404, Message: agent + " CLI not found on the Environment PATH"}
	}
	ctx, cancel := context.WithCancel(context.Background())
	observed := &groupAgentSession{conversation: agentConversation{Agent: agent, Phase: "unknown", Revision: 1}, cancel: cancel, done: make(chan struct{})}
	program, read, dir := prepareAgentProgram(executable, func(program *termgo.Program, metadata *groupAgentSession) agentReader {
		return configureAgentReader(agent, labels, m.agentCacheDir, metadata, program)
	})
	observed.dir = dir
	session, err := m.term.CreateProgramSession(name, cwd, program)
	if err != nil {
		cancel()
		if observed.dir != "" {
			_ = os.RemoveAll(observed.dir)
		}
		return nil, &sessionrpc.Error{Code: 500, Message: "failed to create Agent terminal"}
	}
	id := session.GetID()
	m.mu.Lock()
	m.agentSessions[id] = observed
	m.mu.Unlock()
	go func() {
		defer close(observed.done)
		if observed.dir != "" {
			defer os.RemoveAll(observed.dir)
		}
		if read == nil {
			return
		}
		ticker := time.NewTicker(200 * time.Millisecond)
		defer ticker.Stop()
		var lastSignal time.Time
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-ticker.C:
				pid, title := session.ProgramObservation()
				var update agentUpdate
				if pid > 0 {
					update = read(pid, title)
				}
				if update != (agentUpdate{}) {
					lastSignal = now
					m.applyAgentUpdate(id, observed, update)
				} else if !lastSignal.IsZero() && now.Sub(lastSignal) >= 2*time.Second {
					lastSignal = time.Time{}
					blank := ""
					m.applyAgentUpdate(id, observed, agentUpdate{Title: &blank, Preview: &blank, Phase: "unknown"})
				}
			}
		}
	}()
	return session, nil
}

func prepareAgentProgram(executable string, configure func(*termgo.Program, *groupAgentSession) agentReader) (termgo.Program, agentReader, string) {
	type candidate struct {
		program termgo.Program
		read    agentReader
		dir     string
	}
	result := make(chan candidate)
	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel()
	go func() {
		program := termgo.Program{Executable: executable}
		var metadata groupAgentSession
		read := configure(&program, &metadata)
		select {
		case result <- candidate{program, read, metadata.dir}:
		case <-ctx.Done():
			if metadata.dir != "" {
				_ = os.RemoveAll(metadata.dir)
			}
		}
	}()
	select {
	case ready := <-result:
		return ready.program, ready.read, ready.dir
	case <-ctx.Done():
		return termgo.Program{Executable: executable}, nil, ""
	}
}

func configureAgentReader(agent string, labels bool, cache string, observed *groupAgentSession, program *termgo.Program) agentReader {
	switch agent {
	case "claude":
		dir := os.Getenv("CLAUDE_CONFIG_DIR")
		if dir == "" {
			home, err := os.UserHomeDir()
			if err != nil {
				return nil
			}
			dir = filepath.Join(home, ".claude")
		}
		if !filepath.IsAbs(dir) {
			return nil
		}
		started := time.Now().UnixMilli()
		return func(pid int, _ string) agentUpdate { return claudeUpdate(dir, pid, started, labels) }
	case "pi":
		if !knownPiLauncher(program.Executable) || os.MkdirAll(cache, 0700) != nil {
			return nil
		}
		dir, err := os.MkdirTemp(cache, "rd-")
		if err != nil {
			return nil
		}
		observed.dir = dir
		extension := filepath.Join(dir, "labels.mjs")
		if os.WriteFile(extension, piObserver, 0600) != nil {
			return nil
		}
		program.Args = []string{"--extension", extension}
		program.Env = []string{"REDEVEN_PI_STATE=" + filepath.Join(dir, "state.json"), "REDEVEN_PI_LABELS=" + strconv.FormatBool(labels)}
		return func(int, string) agentUpdate {
			var value agentUpdate
			if !readAgentRecord(dir, "state.json", &value) || !validAgentID(value.Identity) {
				return agentUpdate{}
			}
			if !labels {
				value.Title, value.Preview = nil, nil
			}
			return value
		}
	case "codex":
		if !knownCodexLauncher(program.Executable) {
			return nil
		}
		if !labels {
			program.Args = []string{"-c", `tui.terminal_title=["run-state"]`}
			return func(_ int, title string) agentUpdate { return agentUpdate{Phase: codexUpdate(title).Phase} }
		}
		program.Args = []string{"-c", `tui.terminal_title=["run-state","thread-title"]`}
		return func(_ int, title string) agentUpdate { return codexUpdate(title) }
	}
	return nil
}

func validAgentID(id string) bool { return len(id) == 36 && uuid.Validate(id) == nil }

func readAgentRecord(dir, name string, target any) bool {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return false
	}
	defer root.Close()
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 8192 {
		return false
	}
	file, err := root.OpenFile(name, agentStateReadFlags, 0)
	if err != nil {
		return false
	}
	defer file.Close()
	opened, err := file.Stat()
	if err != nil || !opened.Mode().IsRegular() || !os.SameFile(opened, info) {
		return false
	}
	body, err := io.ReadAll(io.LimitReader(file, 8193))
	return err == nil && len(body) <= 8192 && json.Unmarshal(body, target) == nil
}

func knownPiLauncher(path string) bool {
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil {
		return false
	}
	if packageDeclaresAgent(resolved, "@earendil-works/pi-coding-agent", "pi") {
		return true
	}
	agentDir := filepath.Dir(filepath.Dir(resolved))
	if resolved != filepath.Join(agentDir, "bin", "pi") {
		return false
	}
	var marker struct {
		Kind, Layout  string
		SchemaVersion int
		Entrypoint    struct{ Type, Path string }
	}
	if !readAgentRecord(filepath.Join(agentDir, "install"), "managed-install.json", &marker) ||
		marker.Kind != "pi-managed-install" || marker.SchemaVersion != 1 || marker.Layout != "releases-v1" ||
		(marker.Entrypoint.Type != "script" && marker.Entrypoint.Type != "symlink") || !filepath.IsAbs(marker.Entrypoint.Path) {
		return false
	}
	entry, err := filepath.EvalSymlinks(marker.Entrypoint.Path)
	return err == nil && entry == resolved
}

func knownCodexLauncher(path string) bool {
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil {
		return false
	}
	dir := filepath.Dir(filepath.Dir(resolved))
	var manifest struct{ Variant, Entrypoint string }
	if readAgentRecord(dir, "codex-package.json", &manifest) {
		return manifest.Variant == "codex" && filepath.IsLocal(manifest.Entrypoint) && filepath.Join(dir, manifest.Entrypoint) == resolved
	}
	return packageDeclaresAgent(resolved, "@openai/codex", "codex") ||
		(filepath.Join(dir, "bin", "codex") == resolved && filepath.Base(filepath.Dir(dir)) == "codex" && filepath.Base(filepath.Dir(filepath.Dir(dir))) == "Caskroom")
}

func packageDeclaresAgent(executable, packageName, command string) bool {
	for dir := filepath.Dir(executable); dir != filepath.Dir(dir); dir = filepath.Dir(dir) {
		var manifest struct {
			Name string
			Bin  map[string]string
		}
		if readAgentRecord(dir, "package.json", &manifest) && manifest.Name != "" {
			entry := manifest.Bin[command]
			return manifest.Name == packageName && filepath.IsLocal(entry) && filepath.Join(dir, entry) == executable
		}
	}
	return false
}

func codexUpdate(window string) agentUpdate {
	state, title, hasTitle := strings.Cut(window, " | ")
	phase := ""
	switch state {
	case "Ready":
		phase = "idle"
	case "Working", "Thinking":
		phase = "working"
	case "Waiting for approval", "Action Required":
		phase = "waiting_user"
	default:
		return agentUpdate{}
	}
	if !hasTitle || validAgentID(strings.TrimPrefix(title, "☁︎ ")) {
		title = ""
	}
	return agentUpdate{Title: &title, Phase: phase}
}

func claudeUpdate(dir string, pid int, started int64, labels bool) agentUpdate {
	var record struct {
		PID                                                  int
		StartedAt                                            int64
		PidDomain, Kind, SessionID, NameSource, Name, Status string
	}
	if !readAgentRecord(filepath.Join(dir, "sessions"), strconv.Itoa(pid)+".json", &record) || record.PID != pid || record.PidDomain != runtime.GOOS || record.Kind != "interactive" || record.StartedAt < started || !validAgentID(record.SessionID) {
		return agentUpdate{}
	}
	update := agentUpdate{Identity: record.SessionID, Phase: "unknown"}
	switch record.Status {
	case "idle":
		update.Phase = "idle"
	case "working", "running", "busy":
		update.Phase = "working"
	case "waiting", "blocked", "needs_input":
		update.Phase = "waiting_user"
	}
	if labels {
		title := ""
		if record.NameSource == "user" || record.NameSource == "auto" {
			title = record.Name
		}
		update.Title = &title
	}
	return update
}

func cleanAgentLabel(title string) string {
	title = strings.TrimSpace(strings.Map(func(char rune) rune {
		if unicode.IsControl(char) || unicode.In(char, unicode.Cf) {
			return -1
		}
		return char
	}, title))
	chars := []rune(title)
	return string(chars[:min(len(chars), 120)])
}

func (m *Manager) applyAgentUpdate(id string, session *groupAgentSession, update agentUpdate) {
	m.mu.Lock()
	previous := session.conversation
	next := previous
	if m.agentSessions[id] != session {
		m.mu.Unlock()
		return
	}
	if update.Identity != "" && update.Identity != session.identity {
		session.identity = update.Identity
		next.Title = ""
		next.Preview = ""
		next.Phase = "unknown"
	}
	if update.Title != nil {
		next.Title = cleanAgentLabel(*update.Title)
	}
	if update.Preview != nil {
		next.Preview = cleanAgentLabel(*update.Preview)
	}
	switch update.Phase {
	case "unknown", "idle", "working", "waiting_user":
		next.Phase = update.Phase
	}
	if next == previous {
		m.mu.Unlock()
		return
	}
	next.Revision++
	session.conversation = next
	m.mu.Unlock()
	if current, ok := m.term.GetSession(id); ok && !m.sessionHidden(id) {
		m.broadcastTerminalMetadata(TypeID_TERMINAL_WORK_STATE_UPDATE, terminalWorkStateUpdatePayload{SessionID: id, WorkState: toWorkStateInfo(current.ToSessionInfo().WorkState), Conversation: &next})
	}
}
