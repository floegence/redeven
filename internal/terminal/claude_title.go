package terminal

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

type claudeTitleEdit struct {
	identity, title string
	contextRevision uint64
	expires         time.Time
}

var claudeTitleSlots = make(chan struct{}, 4)

func (m *Manager) dispatchClaudeTitleLocked(session *groupAgentSession, next agentConversation, update agentUpdate) {
	edit := session.pendingRename
	if edit == nil {
		return
	}
	if time.Now().After(edit.expires) || next.Agent != "claude" || edit.contextRevision != next.ContextRevision || edit.identity != update.Identity || update.claudeProject == "" {
		session.pendingRename = nil
		return
	}
	if session.renameRunning {
		return
	}
	session.pendingRename = nil
	select {
	case claudeTitleSlots <- struct{}{}:
	default:
		return
	}
	session.renameRunning = true
	go func() {
		defer func() {
			<-claudeTitleSlots
			m.mu.Lock()
			session.renameRunning = false
			m.mu.Unlock()
		}()
		ctx, cancel := context.WithTimeout(session.ctx, 3*time.Second)
		defer cancel()
		python := os.Getenv("REDEVEN_CLAUDE_SDK_PYTHON")
		if python == "" {
			python, _ = exec.LookPath("python3")
		}
		if !filepath.IsAbs(python) {
			return
		}
		const rename = "import sys; from claude_agent_sdk import rename_session; rename_session(sys.argv[1], sys.stdin.buffer.read().decode('utf-8'), directory=sys.argv[2])"
		cmd := exec.CommandContext(ctx, python, "-I", "-B", "-c", rename, edit.identity, update.claudeProject)
		cmd.Stdin = strings.NewReader(edit.title)
		_ = cmd.Run()
	}()
}
