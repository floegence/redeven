package gitruntime

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var projectCommit = regexp.MustCompile(`^[0-9a-f]{40}([0-9a-f]{24})?$`)

func (runtime *Runtime) projectGit(ctx context.Context, root string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	options := []string{"-c", "core.hooksPath=" + os.DevNull, "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false", "-c", "core.autocrlf=false", "-c", "submodule.recurse=false", "-c", "maintenance.auto=false"}
	result, err := runtime.run(ctx, commandProjectCopy, root, nil, nil, append(options, args...)...)
	if err != nil || result.UnknownOutcome {
		return "", errors.New("project Git operation did not complete")
	}
	return string(result.Stdout), nil
}

func (runtime *Runtime) ProjectBaseline(ctx context.Context, root string) (string, error) {
	info, err := os.Lstat(filepath.Join(root, ".git"))
	if err != nil || !info.IsDir() {
		return "", errors.New("an independent Git checkout is required")
	}
	for _, relative := range []string{"commondir", "objects/info/alternates", "objects/info/http-alternates"} {
		if _, err := os.Lstat(filepath.Join(root, ".git", relative)); !os.IsNotExist(err) {
			return "", errors.New("shared Git storage is unsupported")
		}
	}
	value, err := runtime.projectGit(ctx, root, "rev-parse", "--verify", "HEAD^{commit}")
	value = strings.TrimSpace(value)
	if err != nil || !projectCommit.MatchString(value) {
		return "", errors.New("committed project baseline required")
	}
	return value, nil
}

func (runtime *Runtime) CopyProjectBaseline(ctx context.Context, source, target, baseline string) error {
	current, err := runtime.ProjectBaseline(ctx, source)
	if err != nil || current != baseline || !filepath.IsAbs(source) || !filepath.IsAbs(target) {
		return errors.New("project baseline changed")
	}
	if err := os.Mkdir(target, 0700); err != nil {
		return err
	}
	if _, err := runtime.projectGit(ctx, filepath.Dir(target), "clone", "--quiet", "--local", "--no-hardlinks", "--no-recurse-submodules", "--no-checkout", "--template=", "--", source, target); err != nil {
		return err
	}
	if _, err := runtime.projectGit(ctx, target, "checkout", "--quiet", "--detach", baseline); err != nil {
		return err
	}
	if actual, err := runtime.ProjectBaseline(ctx, target); err != nil || actual != baseline {
		return errors.New("project copy mismatch")
	}
	return nil
}

func (runtime *Runtime) ProjectCopyPatch(ctx context.Context, root, baseline string) (string, error) {
	if current, err := runtime.ProjectBaseline(ctx, root); err != nil || current != baseline {
		return "", errors.New("project copy changed")
	}
	if _, err := runtime.projectGit(ctx, root, "add", "-N", "--all", "--", "."); err != nil {
		return "", err
	}
	return runtime.projectGit(ctx, root, "diff", "--no-ext-diff", "--no-textconv", "--binary", "--full-index", baseline, "--")
}

func (runtime *Runtime) ApplyProjectCheckPatch(ctx context.Context, root, patch string) error {
	if !filepath.IsAbs(patch) {
		return os.ErrInvalid
	}
	_, err := runtime.projectGit(ctx, root, "apply", "--index", "--binary", "--", patch)
	return err
}

func (runtime *Runtime) ProjectChangedFiles(ctx context.Context, root, baseline string) ([]string, error) {
	if !projectCommit.MatchString(baseline) {
		return nil, os.ErrInvalid
	}
	data, err := runtime.projectGit(ctx, root, "diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--diff-filter=AM", "--name-only", "-z", baseline, "--")
	if err != nil || data == "" {
		return nil, err
	}
	if !strings.HasSuffix(data, "\x00") {
		return nil, os.ErrInvalid
	}
	return strings.Split(strings.TrimSuffix(data, "\x00"), "\x00"), nil
}

func (runtime *Runtime) ApplyReviewedPatch(ctx context.Context, root, baseline, patch string, claim func() error) error {
	if !filepath.IsAbs(root) || !filepath.IsAbs(patch) || claim == nil {
		return os.ErrInvalid
	}
	clean := func() bool {
		current, err := runtime.ProjectBaseline(ctx, root)
		if err != nil || current != baseline {
			return false
		}
		status, err := runtime.projectGit(ctx, root, "status", "--porcelain=v1", "--untracked-files=normal", "--ignore-submodules=none")
		return err == nil && status == ""
	}
	if !clean() {
		return errors.New("original checkout changed")
	}
	if _, err := runtime.projectGit(ctx, root, "apply", "--check", "--binary", "--whitespace=nowarn", "--", patch); err != nil {
		return err
	}
	if !clean() {
		return errors.New("original checkout changed")
	}
	if err := claim(); err != nil {
		return err
	}
	if _, err := runtime.projectGit(ctx, root, "apply", "--binary", "--whitespace=nowarn", "--", patch); err != nil {
		return err
	}
	_, err := runtime.projectGit(ctx, root, "apply", "--reverse", "--check", "--binary", "--", patch)
	return err
}
