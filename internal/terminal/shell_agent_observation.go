package terminal

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
)

func (m *Manager) createObservedShell(name, cwd string, naming ...bool) (*termgo.Session, error) {
	if m.agentCacheDir == "" {
		return m.term.CreateSession(name, cwd)
	}
	program, _, dir := prepareAgentProgram("", func(program *termgo.Program, metadata *groupAgentSession) agentReader {
		if os.MkdirAll(m.agentCacheDir, 0700) != nil {
			return nil
		}
		dir, err := os.MkdirTemp(m.agentCacheDir, "shell-")
		if err != nil {
			return nil
		}
		metadata.dir = dir
		program.Env = openCodeEnv(dir)
		if len(naming) == 1 && naming[0] {
			installClaudeNaming(m.agentCacheDir, metadata, program)
		}
		extension := filepath.Join(dir, "pi.mjs")
		if os.WriteFile(extension, piObserver, 0600) == nil {
			program.Env = append(program.Env, "REDEVEN_PI_EXTENSION="+extension, "REDEVEN_PI_STATE_DIR="+dir, "REDEVEN_PI_STATE=", "REDEVEN_PI_LABELS=true", "REDEVEN_PI_PREVIEW=false")
		}
		return nil
	})
	session, err := m.term.CreateShellSessionWithEnv(name, cwd, program.Env)
	if err != nil {
		if dir != "" {
			_ = os.RemoveAll(dir)
		}
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	observed := &groupAgentSession{dir: dir, ctx: ctx, cancel: cancel, done: make(chan struct{})}
	id := session.GetID()
	m.mu.Lock()
	m.agentSessions[id] = observed
	m.mu.Unlock()
	go func() {
		defer close(observed.done)
		if dir != "" {
			defer os.RemoveAll(dir)
		}
		claudeDir := claudeConfigDir()
		var namingState claudeNamingObservation
		ticker := time.NewTicker(350 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				info := session.ToSessionInfo()
				location := info.ExecutionContext.Location
				app := info.ExecutionContext.Application
				if !info.IsActive || location.Kind != termgo.TerminalLocationLocal || location.Phase != termgo.TerminalLocationPhaseReady || app.Kind != termgo.TerminalApplicationAgentCLI {
					continue
				}
				pid := session.ForegroundProcessGroup()
				var update agentUpdate
				started := max(session.GetCreatedAt().UnixMilli(), info.ForegroundCommand.UpdatedAt)
				if pid > 0 {
					switch app.Identity {
					case "claude":
						if claudeDir != "" {
							update = claudeUpdate(claudeDir, pid, started, true)
						}
					case "opencode":
						if dir != "" {
							update = openCodeUpdate(dir, pid, started)
						}
					case "pi":
						if dir != "" {
							update = piShellUpdate(dir, pid, started)
						}
					}
				}
				if session.ForegroundProcessGroup() != pid || session.ToSessionInfo().ExecutionContext.Revision != info.ExecutionContext.Revision {
					continue
				}
				if app.Identity == "claude" && len(naming) == 1 && naming[0] && dir != "" {
					m.observeClaudeNaming(id, dir, &namingState, &update)
				}
				if update == (agentUpdate{}) {
					current := m.agentConversation(id)
					if info.ForegroundWindowTitle == "" && (current == nil || current.ContextRevision != info.ExecutionContext.Revision) {
						continue
					}
					blank := ""
					update = agentUpdate{Title: &blank, Phase: "unknown"}
				}
				update.Agent, update.ContextRevision = app.Identity, info.ExecutionContext.Revision
				update.WindowTitle = &info.ForegroundWindowTitle
				m.applyAgentUpdate(id, observed, update)
			}
		}
	}()
	return session, nil
}

func piShellUpdate(dir string, pid int, started int64) agentUpdate {
	if pid <= 0 {
		return agentUpdate{}
	}
	var extension struct {
		agentUpdate
		ObservedAt int64
	}
	hasExtension := readAgentRecordSince(dir, "pi-"+strconv.Itoa(pid)+".json", &extension, started) && piSessionID.MatchString(extension.Identity) && extension.ObservedAt >= started
	if hasExtension {
		return agentUpdate{Identity: extension.Identity, Title: extension.Title, Phase: extension.Phase}
	}
	return agentUpdate{}
}
