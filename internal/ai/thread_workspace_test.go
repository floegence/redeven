package ai

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/tessiven"
)

func TestThreadWorkspaceSeparatesThreadsFromProject(t *testing.T) {
	project := t.TempDir()
	svc := newWorkingDirTestService(t, project)
	meta := workingDirTestMeta()
	first, err := svc.CreateThread(t.Context(), meta, "first", "", "", project)
	if err != nil {
		t.Fatal(err)
	}
	second, err := svc.CreateThread(t.Context(), meta, "second", "", "", project)
	if err != nil {
		t.Fatal(err)
	}
	if first.WorkingDir == second.WorkingDir || first.WorkingDir == project {
		t.Fatalf("threads share project cwd: first=%q second=%q project=%q", first.WorkingDir, second.WorkingDir, project)
	}
	for _, dir := range []string{first.WorkingDir, second.WorkingDir} {
		if !filepath.IsAbs(dir) {
			t.Fatalf("relative cwd: %q", dir)
		}
		if info, err := os.Stat(dir); err != nil || !info.IsDir() {
			t.Fatalf("unprepared cwd %q: %v", dir, err)
		}
	}
}

func TestThreadWorkspacePackagedExecution(t *testing.T) {
	if os.Getenv("REDEVEN_THREAD_WORKSPACE_CHILD") != "1" {
		// The compiled test binary carries the real Runtime and embedded skills.
		// Its child has no repository cwd and receives no source path.
		for range 2 {
			cmd := exec.Command(os.Args[0], "-test.run=^TestThreadWorkspacePackagedExecution$", "-test.v")
			cmd.Dir = t.TempDir()
			cmd.Env = append(os.Environ(), "REDEVEN_THREAD_WORKSPACE_CHILD=1")
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("packaged execution: %v\n%s", err, out)
			}
		}
		return
	}
	svc := newWorkingDirTestService(t, t.TempDir())
	meta := workingDirTestMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Packaged", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	effect, err := svc.prepareThreadEffect(meta, "packaged", RunStartRequest{ThreadID: thread.ThreadID})
	if err != nil {
		t.Fatal(err)
	}
	r := effect.builder
	snapshot, err := r.collectModelContextSnapshot(t.Context(), r.currentPermissionType(), time.Now)
	if err != nil {
		t.Fatal(err)
	}
	text := modelContextSnapshotText(snapshot)
	if !strings.Contains(text, thread.WorkingDir) {
		t.Fatal("model did not receive actual cwd")
	}
	if r.projectDir != "" {
		t.Fatalf("ambient project inherited: %q", r.projectDir)
	}
	if _, err := systemSkillFS.ReadFile("system_skills/redeven-plugin-authoring/SKILL.md"); err != nil {
		t.Fatal(err)
	}
	if _, err := systemSkillFS.ReadFile("system_skills/redeven-tessiven/SKILL.md"); err != nil {
		t.Fatal(err)
	}
	if _, err := r.toolFileWrite(t.Context(), FileWriteArgs{FilePath: "evidence.txt", Content: "owned"}); err != nil {
		t.Fatal(err)
	}
	cwd, err := r.workingDirAbs()
	if err != nil {
		t.Fatal(err)
	}
	command := exec.Command("/bin/sh", "-c", "pwd; cat evidence.txt")
	command.Dir = cwd
	output, err := command.CombinedOutput()
	if err != nil || strings.TrimSpace(string(output)) != cwd+"\nowned" {
		t.Fatalf("actual cwd: %s %v", output, err)
	}
	if _, err := os.Stat("evidence.txt"); !os.IsNotExist(err) {
		t.Fatal("process startup directory was used")
	}
	state := svc.stateDir
	opts := Options{StateDir: state, AgentHomeDir: svc.agentHomeDir, Config: svc.cfg, FilesystemScope: svc.scope, Shell: "/bin/sh", ResolveProviderAPIKey: svc.resolveProviderKey}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	settings, err := reopened.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	retained, err := reopened.executionWorkingDir(t.Context(), meta, settings)
	if err != nil || retained != cwd {
		t.Fatalf("restart cwd: %q %v", retained, err)
	}
	if body, err := os.ReadFile(filepath.Join(retained, "evidence.txt")); err != nil || string(body) != "owned" {
		t.Fatal("restart lost files", err)
	}
}

func TestThreadWorkspaceCanvasChildForkAndCleanup(t *testing.T) {
	project := t.TempDir()
	svc := newWorkingDirTestService(t, project)
	meta := workingDirTestMeta()
	library, err := tessiven.Open(filepath.Join(t.TempDir(), "canvas.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer library.Close()
	svc.tessiven = library
	canvas, err := library.Create(t.Context(), "create", "Design")
	if err != nil {
		t.Fatal(err)
	}
	_, err = svc.PatchConversationPreferences(t.Context(), meta, ConversationPreferencePatch{ExpectedRevision: new(int64), WorkingDir: &project})
	if err != nil {
		t.Fatal(err)
	}
	thread, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "canvas", TessivenCanvasID: canvas.Canvas.ID, WorkingDir: new(project)})
	if err != nil {
		t.Fatal(err)
	}
	if thread.ProjectDir != "" || thread.WorkingDir == project {
		t.Fatal("canvas inherited ordinary project")
	}
	if err := os.WriteFile(filepath.Join(thread.WorkingDir, "same.txt"), []byte("parent"), 0600); err != nil {
		t.Fatal(err)
	}
	parent := newRun(runOptions{EndpointID: meta.EndpointID, ThreadID: thread.ThreadID})
	if err := svc.ensureChildThreadSettings(t.Context(), parent, "child", thread.ThreadID); err != nil {
		t.Fatal(err)
	}
	child, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, "child")
	if err != nil {
		t.Fatal(err)
	}
	childDir, err := svc.executionWorkingDir(t.Context(), meta, child)
	if err != nil || childDir == thread.WorkingDir {
		t.Fatal("child shares parent cwd", err)
	}
	fork, err := svc.ForkThreadWithOptions(t.Context(), meta, thread.ThreadID, ForkThreadRequest{ClientRequestID: "fork"})
	if err != nil {
		t.Fatal(err)
	}
	if fork.WorkingDir == thread.WorkingDir {
		t.Fatal("fork shares cwd")
	}
	if body, err := os.ReadFile(filepath.Join(fork.WorkingDir, "same.txt")); err != nil || string(body) != "parent" {
		t.Fatal("fork did not retain independent files", err)
	}
	if err := svc.CleanTaskFiles(t.Context(), meta, fork.ThreadID); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(fork.WorkingDir); err != nil {
		t.Fatal("cleanup removed cwd", err)
	}
	if body, err := os.ReadFile(filepath.Join(thread.WorkingDir, "same.txt")); err != nil || string(body) != "parent" {
		t.Fatal("cleanup changed parent files", err)
	}
	if err := os.Remove(childDir); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.executionWorkingDir(t.Context(), meta, child); !errors.Is(err, ErrThreadWorkspaceUnavailable) {
		t.Fatalf("lost workspace silently recreated: %v", err)
	}
}

func TestThreadWorkspaceRetainsAdmittedDirectory(t *testing.T) {
	project := t.TempDir()
	svc := newWorkingDirTestService(t, project)
	meta := workingDirTestMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Historical", "", "", project)
	if err != nil {
		t.Fatal(err)
	}
	settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	authority, err := executionAuthorityFromMeta(meta, thread.ThreadID, "old", "old-turn", "approval_required")
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.threadsDB.PutExecutionAuthority(t.Context(), authority); err != nil {
		t.Fatal(err)
	}
	legacy, err := svc.executionWorkingDir(t.Context(), meta, settings, "old")
	if err != nil || legacy != settings.WorkingDir {
		t.Fatalf("old execution changed cwd: %q %v", legacy, err)
	}
	if err := svc.persistExecutionAuthority(t.Context(), meta, thread.ThreadID, "new", "", "approval_required"); err != nil {
		t.Fatal(err)
	}
	fresh, err := svc.executionWorkingDir(t.Context(), meta, settings, "new")
	if err != nil || fresh != thread.WorkingDir || fresh == legacy {
		t.Fatal("new execution did not use owned cwd", err)
	}
	saved, err := svc.threadsDB.GetExecutionAuthority(t.Context(), "old")
	if err != nil || saved.ThreadWorkspace {
		t.Fatal("legacy authority rewritten", err)
	}
	foreign := *settings
	foreign.ThreadID = "foreign"
	if _, err := svc.executionWorkingDir(t.Context(), meta, &foreign, "old"); !errors.Is(err, threadstore.ErrExecutionAuthorityConflict) {
		t.Fatal("foreign authority accepted", err)
	}
}

func TestThreadWorkspaceRejectsForeignAndLinkedStorage(t *testing.T) {
	for _, damage := range []string{"foreign_marker", "linked_scratch", "missing_root"} {
		t.Run(damage, func(t *testing.T) {
			svc := newWorkingDirTestService(t, t.TempDir())
			meta := workingDirTestMeta()
			thread, err := svc.CreateThread(t.Context(), meta, "isolated", "", "", "")
			if err != nil {
				t.Fatal(err)
			}
			settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, thread.ThreadID)
			if err != nil {
				t.Fatal(err)
			}
			switch damage {
			case "foreign_marker":
				err = os.WriteFile(filepath.Join(filepath.Dir(thread.WorkingDir), threadWorkspaceOwnerFile), []byte("foreign"), 0600)
			case "linked_scratch":
				if err = os.Remove(thread.WorkingDir); err != nil {
					t.Fatal(err)
				}
				err = os.Symlink(t.TempDir(), thread.WorkingDir)
			case "missing_root":
				err = os.RemoveAll(filepath.Dir(thread.WorkingDir))
			}
			if err != nil {
				t.Fatal(err)
			}
			if _, err := svc.executionWorkingDir(t.Context(), meta, settings); !errors.Is(err, ErrThreadWorkspaceUnavailable) {
				t.Fatalf("damaged workspace accepted: %v", err)
			}
			if damage == "missing_root" {
				if _, err := svc.OpenTaskFile(t.Context(), meta, thread.ThreadID, filepath.Join(thread.WorkingDir, "missing"), true); err == nil {
					t.Fatal("missing file opened")
				}
				if _, err := os.Stat(filepath.Dir(thread.WorkingDir)); !os.IsNotExist(err) {
					t.Fatal("read recreated missing workspace", err)
				}
			}
		})
	}
}

func TestThreadWorkspaceRejectsSiblingFileAccess(t *testing.T) {
	svc := newWorkingDirTestService(t, t.TempDir())
	meta := workingDirTestMeta()
	first, err := svc.CreateThread(t.Context(), meta, "first", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	second, err := svc.CreateThread(t.Context(), meta, "second", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	foreign := filepath.Join(second.WorkingDir, "private.txt")
	if err := os.WriteFile(foreign, []byte("private"), 0600); err != nil {
		t.Fatal(err)
	}
	effect, err := svc.prepareThreadEffect(meta, "isolation", RunStartRequest{ThreadID: first.ThreadID})
	if err != nil {
		t.Fatal(err)
	}
	scope, err := effect.builder.runPathScope()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := scope.ResolveExistingPath(foreign); err == nil {
		t.Fatal("sibling path entered tool scope")
	}
	if _, err := svc.OpenTaskFile(t.Context(), meta, first.ThreadID, foreign, true); err == nil {
		t.Fatal("sibling path entered task file scope")
	}
	if _, err := svc.scope.Resolve(first.WorkingDir, filesystemscope.ResolveOptions{RequireExisting: true}); err == nil {
		t.Fatal("private cwd exposed through environment browser scope")
	}
}

func TestThreadWorkspacePreservesLegacyCreateReceipt(t *testing.T) {
	svc := newWorkingDirTestService(t, t.TempDir())
	meta := workingDirTestMeta()
	const key = "legacy-create"
	current, err := svc.threadRuntime.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: key})
	if err != nil {
		t.Fatal(err)
	}
	settings, err := svc.buildThreadCreateSettings(t.Context(), meta, CreateThreadRequest{ClientRequestID: key})
	if err != nil {
		t.Fatal(err)
	}
	settings.ThreadID, settings.WorkingDir = current.ThreadID.String(), svc.agentHomeDir
	if err := svc.threadsDB.AdoptCanonicalRootSettings(t.Context(), settings); err != nil {
		t.Fatal(err)
	}
	replayed, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: key})
	if err != nil || replayed.ThreadID != settings.ThreadID || replayed.WorkingDir != svc.agentHomeDir {
		t.Fatalf("legacy create receipt changed: %+v %v", replayed, err)
	}
	if _, err := os.Stat(filepath.Join(svc.stateDir, "task-files", settings.ThreadID)); !os.IsNotExist(err) {
		t.Fatal("create replay changed legacy storage", err)
	}
	oldAuthority, err := executionAuthorityFromMeta(meta, settings.ThreadID, key, "old-turn", settings.PermissionType)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.threadsDB.PutExecutionAuthority(t.Context(), oldAuthority); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.executionWorkingDir(t.Context(), meta, &settings); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: key}); err != nil {
		t.Fatalf("prepared legacy replay: %v", err)
	}
	prepared, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, settings.ThreadID)
	if err != nil || !prepared.WorkspaceReady || prepared.SettingsUpdatedAtUnixMs <= settings.SettingsUpdatedAtUnixMs {
		t.Fatalf("readiness not published: %+v %v", prepared, err)
	}
}
