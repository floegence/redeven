package terminal

import (
	"context"
	"embed"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
	"unicode"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/redeven/internal/sessionrpc"
)

//go:embed agent_observers/*
var agentObservers embed.FS

type agentConversation struct {
	Agent    string `json:"agent"`
	Title    string `json:"title"`
	Phase    string `json:"phase"`
	Revision uint64 `json:"revision"`
}

type groupAgentSession struct {
	conversation agentConversation
	dir          string
	cancel       context.CancelFunc
	done         chan struct{}
}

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
		<-session.done
		if session.dir != "" {
			_ = os.RemoveAll(session.dir)
		}
	}
}

func (m *Manager) createAgentTerminal(agent, name, cwd string) (*termgo.Session, error) {
	if !validGroupLauncher(agent) || agent == "" {
		return nil, terminalGroupRPCError(errUnknownLauncher)
	}
	executable, err := exec.LookPath(agent)
	if err != nil || !filepath.IsAbs(executable) {
		return nil, &sessionrpc.Error{Code: 404, Message: agent + " CLI not found on the Environment PATH"}
	}
	program := termgo.Program{Executable: executable}
	ctx, cancel := context.WithCancel(context.Background())
	observed := &groupAgentSession{conversation: agentConversation{Agent: agent, Phase: "unknown", Revision: 1}, cancel: cancel, done: make(chan struct{})}
	var observe func(context.Context, func(string, string))
	if err = os.MkdirAll(m.agentCacheDir, 0700); err == nil {
		parent := m.agentCacheDir
		if agent == "codex" && len(parent)+24 > 100 {
			parent = os.TempDir()
		}
		observed.dir, err = os.MkdirTemp(parent, "rd-")
	}
	if err == nil {
		if agent == "codex" {
			program.Args, observe = prepareCodexObserver(ctx, observed.dir, executable, cwd)
		} else if args, setupErr := prepareFileObserver(agent, observed.dir); setupErr == nil {
			program.Args = args
			observe = observed.watch
		}
	}
	session, err := m.term.CreateProgramSession(name, cwd, program)
	if err != nil {
		cancel()
		if observed.dir != "" {
			_ = os.RemoveAll(observed.dir)
		}
		return nil, &sessionrpc.Error{Code: 500, Message: "failed to create Agent terminal"}
	}
	id := session.ToSessionInfo().ID
	m.mu.Lock()
	m.agentSessions[id] = observed
	m.mu.Unlock()
	go func() {
		defer close(observed.done)
		if observe != nil {
			observe(ctx, func(title, phase string) { m.updateAgentConversation(id, observed, title, phase) })
		}
	}()
	return session, nil
}

func prepareFileObserver(agent, dir string) ([]string, error) {
	statusPath, _ := json.Marshal(filepath.Join(dir, "state.json"))
	install := func(asset, relative string) error {
		body, err := agentObservers.ReadFile("agent_observers/" + asset)
		if err != nil {
			return err
		}
		target := filepath.Join(dir, relative)
		if err = os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return err
		}
		return os.WriteFile(target, []byte(strings.ReplaceAll(string(body), "__STATE_PATH__", string(statusPath))), 0600)
	}
	if agent == "pi" {
		return []string{"--extension", filepath.Join(dir, "pi.mjs")}, install("pi.mjs", "pi.mjs")
	}
	for _, entry := range [][2]string{{"claude.json", ".claude-plugin/plugin.json"}, {"hooks.json", "hooks/hooks.json"}, {"claude.mjs", "hooks/register.mjs"}, {"index.d.ts", "types/index.d.ts"}} {
		if err := install(entry[0], entry[1]); err != nil {
			return nil, err
		}
	}
	return []string{"--plugin-dir", dir}, nil
}

func (session *groupAgentSession) watch(ctx context.Context, publish func(string, string)) {
	root, err := os.OpenRoot(session.dir)
	if err != nil {
		return
	}
	defer root.Close()
	ticker := time.NewTicker(400 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			info, err := root.Lstat("state.json")
			if err != nil || !info.Mode().IsRegular() || info.Size() > 4096 {
				continue
			}
			file, err := root.OpenFile("state.json", agentStateReadFlags, 0)
			if err != nil {
				continue
			}
			if opened, err := file.Stat(); err != nil || !opened.Mode().IsRegular() || !os.SameFile(info, opened) {
				file.Close()
				continue
			}
			body, err := io.ReadAll(io.LimitReader(file, 4097))
			file.Close()
			if err != nil || len(body) > 4096 {
				continue
			}
			var state struct {
				Title string `json:"title"`
				Phase string `json:"phase"`
			}
			if json.Unmarshal(body, &state) == nil {
				publish(state.Title, state.Phase)
			}
		}
	}
}

func (m *Manager) updateAgentConversation(id string, session *groupAgentSession, title, phase string) {
	switch phase {
	case "unknown", "idle", "working", "waiting_user":
	default:
		return
	}
	title = strings.TrimSpace(strings.Map(func(char rune) rune {
		if unicode.IsControl(char) || unicode.In(char, unicode.Cf) {
			return -1
		}
		return char
	}, title))
	chars := []rune(title)
	if len(chars) > 120 {
		title = string(chars[:120])
	}
	m.mu.Lock()
	if m.agentSessions[id] != session || (session.conversation.Title == title && session.conversation.Phase == phase) {
		m.mu.Unlock()
		return
	}
	session.conversation.Title = title
	session.conversation.Phase = phase
	session.conversation.Revision++
	snapshot := session.conversation
	m.mu.Unlock()
	if current, ok := m.term.GetSession(id); ok && !m.sessionHidden(id) {
		m.broadcastTerminalMetadata(TypeID_TERMINAL_WORK_STATE_UPDATE, terminalWorkStateUpdatePayload{SessionID: id, WorkState: toWorkStateInfo(current.ToSessionInfo().WorkState), Conversation: &snapshot})
	}
}
