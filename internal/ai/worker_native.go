package ai

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

//go:embed worker_pi_permissions.mjs
var piPermissions []byte

// Keep CLI state separate from the working directory. Only the CLI owns its
// tools and conversation. The role supplies any independent delivery check.
func prepareWorker(ctx context.Context, cli workerAgentCLI, binary string, request workerAgentStartRequest, identity, dir, source string, capture *workerAgentOutputCapture) (*exec.Cmd, error) {
	args, err := workerModelInvocation(cli, request.WorkerModel)
	if err != nil {
		return nil, err
	}
	env := workerAgentEnvironment(cli.id, os.Environ(), dir, source)
	cwd := request.WorkingDir
	if cli.taskMode() == "text_only" {
		cwd = dir
	}
	if cli.id == "opencode" {
		if cli.supportsDevelopment() {
			if err := checkOpenCodeLinks(ctx, cwd); err != nil {
				return nil, err
			}
		}
		env = append(env, openCodePolicy(cli.supportsDevelopment()))
	}
	if cli.id == "pi" && cli.supportsDevelopment() {
		policy := filepath.Join(dir, "permissions.mjs")
		if err := os.WriteFile(policy, piPermissions, 0600); err != nil {
			return nil, err
		}
		args = append(args, "--extension", policy)
	}
	launcher, argv := workerProcessInvocation(request.WorkingDir, identity, cwd, binary, args)
	cmd := workerCommandProcess(ctx, launcher, argv, request.WorkingDir, env)
	if cli.id == "pi" && cli.supportsDevelopment() {
		return cmd, nil
	}
	cmd.Stdin = strings.NewReader(buildWorkerAgentPrompt(request))
	cmd.Stdout = capture
	if cli.id == "opencode" {
		cmd.Stdout = &openCodeWorkerOutput{answer: capture}
	}
	if cli.id == "codex" || cli.id == "opencode" {
		// Give the CLI time to stop its own tool sessions and private server.
		// CommandContext still enforces WaitDelay.
		cmd.Cancel = func() error { return cmd.Process.Signal(os.Interrupt) }
	}
	return cmd, nil
}

// OpenCode checks external_directory on requested paths. Its native file
// operations can follow repository symlinks, so also check their destinations.
func checkOpenCodeLinks(ctx context.Context, root string) error {
	return filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if err = ctx.Err(); err != nil {
			return err
		}
		if path == filepath.Join(root, ".git") && entry.IsDir() {
			return filepath.SkipDir
		}
		if entry.Type()&os.ModeSymlink == 0 {
			return nil
		}
		target, err := filepath.EvalSymlinks(path)
		if err != nil || !insideWorkerRepository(root, target) {
			return errors.New("OpenCode requires repository links to resolve within the working tree")
		}
		rel, err := filepath.Rel(root, target)
		first, _, _ := strings.Cut(rel, string(os.PathSeparator))
		if err != nil || rel == "." || protectedWorkerPath(first) {
			return errors.New("OpenCode cannot use links to protected repository paths")
		}
		return nil
	})
}

func protectedWorkerPath(name string) bool {
	switch strings.ToLower(name) {
	case ".git", ".codex", ".agents":
		return true
	}
	return false
}

// OpenCode checks external_directory boundaries before file access.
// A shell inherits the client's account and network, so grant file access only.
func openCodePolicy(files bool) string {
	type rule struct {
		Action   string `json:"action"`
		Resource string `json:"resource"`
		Effect   string `json:"effect"`
	}
	permissions := []rule{{"*", "*", "deny"}}
	policies := []rule{}
	for _, action := range []string{"tool.use", "integration.connect", "mcp.use", "plugin.use", "skill.use", "websearch.use"} {
		policies = append(policies, rule{action, "*", "deny"})
	}
	if files {
		for _, action := range []string{"read", "edit"} {
			policies = append(policies, rule{"tool.use", action + ":*", "allow"})
			permissions = append(permissions, rule{action, "*", "allow"})
			for _, path := range []string{".git", ".codex", ".agents"} {
				permissions = append(permissions, rule{action, path, "deny"}, rule{action, path + "/*", "deny"})
			}
		}
	}
	config := map[string]any{"share": "disabled", "lsp": false, "formatter": false, "snapshots": false, "permissions": permissions, "policies": policies}
	data, _ := json.Marshal(config)
	return "OPENCODE_CONFIG_CONTENT=" + string(data)
}
