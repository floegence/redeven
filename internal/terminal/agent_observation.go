package terminal

import (
	"context"
	_ "embed"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/redeven/internal/sessionrpc"
	"github.com/google/uuid"
)

//go:embed agent_observers/labels.mjs
var piObserver []byte

//go:embed agent_observers/opencode.mjs
var openCodeObserver []byte

var piSessionID = regexp.MustCompile(`^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$`)

var localClaudePIDDomain = sync.OnceValue(func() string {
	if runtime.GOOS != "linux" {
		return runtime.GOOS
	}
	machine, err := os.ReadFile("/etc/machine-id")
	namespace, nsErr := os.Readlink("/proc/self/ns/pid")
	if err != nil || nsErr != nil || strings.TrimSpace(string(machine)) == "" || namespace == "" {
		return ""
	}
	return "linux:" + strings.TrimSpace(string(machine)) + ":" + namespace
})

type agentConversation struct {
	Agent           string `json:"agent"`
	Title           string `json:"title"`
	WindowTitle     string `json:"window_title,omitempty"`
	Preview         string `json:"preview,omitempty"`
	Phase           string `json:"phase"`
	Revision        uint64 `json:"revision"`
	ContextRevision uint64 `json:"context_revision,omitempty"`
}

type groupAgentSession struct {
	launched      bool // Created as a program, not detected inside an ordinary shell.
	conversation  agentConversation
	identity, dir string
	ctx           context.Context
	pendingRename *claudeTitleEdit
	renameRunning bool
	cancel        context.CancelFunc
	done          chan struct{}
}

type agentUpdate struct {
	claudeProject   string
	Agent           string `json:"-"`
	ContextRevision uint64 `json:"-"`
	Identity        string
	Title, Preview  *string
	WindowTitle     *string `json:"-"`
	Phase           string
}
type agentReader func(pid int) agentUpdate

func (m *Manager) agentConversation(id string) *agentConversation {
	m.mu.Lock()
	defer m.mu.Unlock()
	if session := m.agentSessions[id]; session != nil && session.conversation.Agent != "" {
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

func (m *Manager) createAgentTerminal(agent, name, cwd string, labels, preview bool, naming ...bool) (*termgo.Session, error) {
	if !validGroupLauncher(agent) || agent == "" {
		return nil, terminalGroupRPCError(errUnknownLauncher)
	}
	executable, err := resolveGroupAgent(agent)
	if err != nil {
		return nil, &sessionrpc.Error{Code: 404, Message: err.Error()}
	}
	ctx, cancel := context.WithCancel(context.Background())
	observed := &groupAgentSession{launched: true, conversation: agentConversation{Agent: agent, Phase: "unknown", Revision: 1}, ctx: ctx, cancel: cancel, done: make(chan struct{})}
	program, read, dir := prepareAgentProgram(executable, func(program *termgo.Program, metadata *groupAgentSession) agentReader {
		if agent == "claude" && labels {
			installClaudeNaming(m.agentCacheDir, metadata, program, len(naming) == 1 && naming[0])
		}
		return configureAgentReader(agent, labels, preview, m.agentCacheDir, cwd, metadata, program)
	})
	observed.dir = dir
	program, err = termgo.ProgramThroughShell(m.defaultShell(), program)
	var session *termgo.Session
	if err == nil {
		session, err = m.term.CreateProgramSession(name, cwd, program)
	}
	if err != nil {
		cancel()
		if observed.dir != "" {
			_ = os.RemoveAll(observed.dir)
		}
		return nil, &sessionrpc.Error{Code: 500, Message: "failed to create Agent terminal: " + err.Error()}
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
		if read == nil && !labels {
			return
		}
		ticker := time.NewTicker(200 * time.Millisecond)
		defer ticker.Stop()
		var lastSignal time.Time
		var namingState claudeNamingObservation
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-ticker.C:
				pid, title := session.ProgramObservation()
				var update agentUpdate
				if pid > 0 && read != nil {
					update = read(pid)
				}
				if update != (agentUpdate{}) {
					lastSignal = now
				} else if !lastSignal.IsZero() && now.Sub(lastSignal) >= 2*time.Second {
					lastSignal = time.Time{}
					blank := ""
					update = agentUpdate{Title: &blank, Preview: &blank, Phase: "unknown"}
				}
				if labels {
					update.WindowTitle = &title
				}
				if observed.dir != "" && agent == "claude" {
					m.observeClaudeNaming(id, observed.dir, &namingState, &update)
				}
				if update != (agentUpdate{}) {
					m.applyAgentUpdate(id, observed, update)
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

func configureAgentReader(agent string, labels, preview bool, cache, cwd string, observed *groupAgentSession, program *termgo.Program) agentReader {
	switch agent {
	case "codex":
		if labels && filepath.Base(program.Executable) == "codex" && codexUsesDefaultTitle(cwd) {
			program.Args = []string{"-c", `tui.terminal_title=["thread-name"]`}
		}
	case "claude":
		dir := claudeConfigDir()
		if dir == "" {
			return nil
		}
		started := time.Now().UnixMilli()
		return func(pid int) agentUpdate { return claudeUpdate(dir, pid, started, labels) }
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
		program.Env = []string{"REDEVEN_PI_STATE=" + filepath.Join(dir, "state.json"), "REDEVEN_PI_LABELS=" + strconv.FormatBool(labels), "REDEVEN_PI_PREVIEW=" + strconv.FormatBool(labels && preview)}
		return func(int) agentUpdate {
			var value agentUpdate
			if !readAgentRecord(dir, "state.json", &value) || !piSessionID.MatchString(value.Identity) {
				return agentUpdate{}
			}
			if !labels {
				value.Title = nil
			}
			if !labels || !preview {
				value.Preview = nil
			}
			return value
		}
	case "opencode":
		if _, customized := os.LookupEnv("OPENCODE_TUI_CONFIG"); !labels || customized || os.MkdirAll(cache, 0700) != nil {
			return nil
		}
		dir, err := os.MkdirTemp(cache, "rd-")
		if err != nil {
			return nil
		}
		observed.dir = dir
		program.Env = openCodeEnv(dir)
		if len(program.Env) == 0 {
			return nil
		}
		if content, ok := openCodeGroupPlugin(dir); ok {
			program.Env = append(program.Env, "OPENCODE_CLI_CONFIG_CONTENT="+content)
		}
		return func(pid int) agentUpdate { return openCodeUpdate(dir, pid, 0) }
	}
	return nil
}

func validAgentID(id string) bool { return len(id) == 36 && uuid.Validate(id) == nil }

func openCodeEnv(dir string) []string {
	if _, customized := os.LookupEnv("OPENCODE_TUI_CONFIG"); customized {
		return nil
	}
	plugin := filepath.Join(dir, "observer.mjs")
	config := filepath.Join(dir, "tui.json")
	body, err := json.Marshal(map[string][]string{"plugin": {plugin}})
	if err != nil || os.WriteFile(plugin, openCodeObserver, 0600) != nil || os.WriteFile(config, body, 0600) != nil {
		return nil
	}
	return []string{"OPENCODE_TUI_CONFIG=" + config, "REDEVEN_OPENCODE_STATE_DIR=" + dir}
}

func openCodeUpdate(dir string, pid int, started int64) agentUpdate {
	var value struct {
		agentUpdate
		ObservedAt int64
	}
	now := time.Now().UnixMilli()
	if readAgentRecord(dir, "opencode-"+strconv.Itoa(pid)+".json", &value) && value.Title != nil && value.ObservedAt >= started && value.ObservedAt <= now && now-value.ObservedAt < 5000 {
		return agentUpdate{Identity: value.Identity, Title: value.Title, Phase: "unknown"}
	}
	return agentUpdate{}
}

func claudeConfigDir() string {
	dir := os.Getenv("CLAUDE_CONFIG_DIR")
	if dir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return ""
		}
		dir = filepath.Join(home, ".claude")
	}
	if !filepath.IsAbs(dir) {
		return ""
	}
	return dir
}

func readAgentRecord(dir, name string, target any) bool {
	return readAgentRecordSince(dir, name, target, 0)
}

func readAgentRecordSince(dir, name string, target any, started int64) bool {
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
	if err != nil || !opened.Mode().IsRegular() || !os.SameFile(opened, info) || opened.ModTime().UnixMilli() < started {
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

func claudeUpdate(dir string, pid int, started int64, labels bool) agentUpdate {
	var record struct {
		PID                                                       int
		StartedAt                                                 int64
		PidDomain, Kind, SessionID, NameSource, Name, Status, Cwd string
	}
	if !readAgentRecord(filepath.Join(dir, "sessions"), strconv.Itoa(pid)+".json", &record) || record.PID != pid || record.PidDomain == "" || (record.PidDomain != runtime.GOOS && record.PidDomain != localClaudePIDDomain()) || record.Kind != "interactive" || record.StartedAt < started || !validAgentID(record.SessionID) {
		return agentUpdate{}
	}
	update := agentUpdate{Identity: record.SessionID, Phase: "unknown"}
	if record.PidDomain == localClaudePIDDomain() && filepath.IsAbs(record.Cwd) {
		update.claudeProject = record.Cwd
	}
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
	if update.Agent != "" && (update.Agent != next.Agent || update.ContextRevision != next.ContextRevision) {
		next = agentConversation{Agent: update.Agent, ContextRevision: update.ContextRevision, Revision: previous.Revision, Phase: "unknown"}
		session.identity = ""
	}
	identityChanged := update.Identity != "" && update.Identity != session.identity
	if identityChanged {
		session.identity = update.Identity
		next.Title = ""
		next.Preview = ""
		next.Phase = "unknown"
	}
	if update.Title != nil {
		next.Title = cleanAgentLabel(*update.Title)
	}
	if update.WindowTitle != nil {
		next.WindowTitle = cleanAgentLabel(*update.WindowTitle)
	}
	if update.Preview != nil {
		next.Preview = cleanAgentLabel(*update.Preview)
	}
	switch update.Phase {
	case "unknown", "idle", "working", "waiting_user":
		next.Phase = update.Phase
	}
	m.dispatchClaudeTitleLocked(session, next, update)
	if next == previous && !identityChanged {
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
