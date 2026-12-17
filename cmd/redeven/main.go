package main

import (
	"bytes"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/agent"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/localui"
	"github.com/floegence/redeven/internal/lockfile"
	"github.com/floegence/redeven/internal/redevpluginintegration"
	"github.com/floegence/redeven/internal/runtimemanagement"
	"github.com/floegence/redeven/internal/runtimepresentation"
	"github.com/floegence/redeven/internal/runtimeservice"
	"github.com/floegence/redeven/internal/settings"
	"github.com/floegence/redeven/internal/terminal"
	"github.com/floegence/redeven/internal/webbinding"
)

var (
	// Version is set via -ldflags at build time.
	Version = "dev"
	// Commit is set via -ldflags at build time.
	Commit = "unknown"
	// BuildTime is set via -ldflags at build time.
	BuildTime = "unknown"
)

type cli struct {
	stdin            io.Reader
	stdout           io.Writer
	stderr           io.Writer
	startupSecretEnv startupSecretEnvironment
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "terminal-claude-title-hook" {
		terminal.RunClaudeTitleHook(os.Stdin)
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "run" && os.Getenv("REDEVEN_CLI_PATH") == "" {
		if executable, err := os.Executable(); err == nil {
			_ = os.Setenv("REDEVEN_CLI_PATH", executable)
		}
	}
	os.Exit(runCLI(os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
}

func runCLI(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	return (&cli{
		stdin:            stdin,
		stdout:           stdout,
		stderr:           stderr,
		startupSecretEnv: captureAndUnsetStartupSecretEnvironment(),
	}).run(args)
}

func (c *cli) run(args []string) int {
	if len(args) == 0 {
		writeText(c.stderr, rootHelpText())
		return 2
	}

	if isHelpToken(args[0]) {
		writeText(c.stdout, rootHelpText())
		return 0
	}

	switch strings.TrimSpace(strings.ToLower(args[0])) {
	case "help":
		return c.helpCmd(args[1:])
	case "cloud":
		return c.cloudCmd(args[1:])
	case "web-binding":
		return c.webBindingCmd(args[1:])
	case "models":
		return c.modelsCmd(args[1:])
	case "redi", "flower":
		return c.flowerExtCmd(args[1:])
	case "gateway":
		return c.gatewayCmd(args[1:])
	case "bootstrap":
		return c.bootstrapCmd(args[1:])
	case "run":
		return c.runCmd(args[1:])
	case "browser-bridge":
		return c.browserBridgeCmd(args[1:])
	case "native-bridge":
		return c.nativeBridgeCmd(args[1:])
	case "desktop-bridge":
		return c.desktopBridgeCmd(args[1:])
	case "desktop-runtime-status":
		return c.desktopRuntimeStatusCmd(args[1:])
	case "desktop-service-kit":
		return c.desktopServiceKitCmd(args[1:])
	case "desktop-service-media":
		return c.desktopServiceMediaCmd(args[1:])
	case "desktop-runtime-inventory":
		return c.desktopRuntimeInventoryCmd(args[1:])
	case "desktop-runtime-stop":
		return c.desktopRuntimeStopCmd(args[1:])
	case "desktop-target-process-inventory":
		return c.desktopTargetProcessInventoryCmd(args[1:])
	case "desktop-target-process-stop":
		return c.desktopTargetProcessStopCmd(args[1:])
	case "browser-system-authorize":
		return c.browserSystemAuthorizeCmd(args[1:])
	case "browser-system-install":
		return c.browserSystemInstallCmd(args[1:])
	case "browser-package":
		return c.browserPackageCmd(args[1:])
	case "host-application-package":
		return c.hostApplicationPackageCmd(args[1:])
	case "desktop-model-source":
		return c.desktopModelSourceCmd(args[1:])
	case "security":
		return c.securityCmd(args[1:])
	case "local-authority":
		return c.localAuthorityCmd(args[1:])
	case "env":
		return c.envCmd(args[1:])
	case "search":
		return c.searchCmd(args[1:])
	case "okf":
		return c.okfCmd(args[1:])
	case "targets":
		return c.targetsCmd(args[1:])
	case "theme":
		return c.themeCmd(args[1:])
	case "version":
		if len(args) > 1 && isHelpToken(args[1]) {
			writeText(c.stdout, versionHelpText())
			return 0
		}
		fmt.Fprintf(c.stdout, "redeven %s (%s) %s\n", Version, Commit, BuildTime)
		return 0
	default:
		writeErrorWithHelp(
			c.stderr,
			fmt.Sprintf("unknown command: %s", strings.TrimSpace(args[0])),
			[]string{"Run `redeven help` for usage and startup examples."},
			rootHelpText(),
		)
		return 2
	}
}

func (c *cli) helpCmd(args []string) int {
	text, ok := lookupHelpText(args)
	if !ok {
		topic := strings.TrimSpace(strings.Join(args, " "))
		if topic == "" {
			topic = "<empty>"
		}
		writeErrorWithHelp(
			c.stderr,
			fmt.Sprintf("unknown help topic: %s", topic),
			[]string{"Run `redeven help` for available commands."},
			rootHelpText(),
		)
		return 2
	}
	writeText(c.stdout, text)
	return 0
}

func (c *cli) bootstrapCmd(args []string) int {
	fs := newCLIFlagSet("bootstrap")

	cloudOrigin := fs.String("cloud", "https://redeven.com", "Cloud origin")
	envID := fs.String("env-id", "", "Environment public ID (env_...)")
	linkTicket := fs.String("link-ticket", "", "One-time Runtime link ticket")
	linkTicketStdin := fs.Bool("link-ticket-stdin", false, "Read the Runtime link ticket from stdin; hide input on an interactive terminal")
	linkTicketFile := fs.String("link-ticket-file", "", "File path holding the Runtime link ticket")
	stateRoot := fs.String("state-root", "", "State root override (default: $REDEVEN_STATE_ROOT or ~/.redeven)")

	agentHomeDir := fs.String("agent-home-dir", "", "Runtime home dir used for filesystem-facing features (default: user home dir)")
	shell := fs.String("shell", "", "Shell command (default: $SHELL or /bin/bash)")

	permissionPolicy := fs.String("permission-policy", "", "Local permission policy preset: execute_read (no general shell/process)|read_only|execute_read_write (empty: keep existing; default: execute_read_write)")

	logFormat := fs.String("log-format", "", "Log format: json|text (empty: default json)")
	logLevel := fs.String("log-level", "", "Log level: debug|info|warn|error (empty: default info)")

	timeout := fs.Duration("timeout", 15*time.Second, "Bootstrap request timeout")

	if err := parseCommandFlags(fs, args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			writeText(c.stdout, bootstrapHelpText())
			return 0
		}
		message, details := translateFlagParseError("bootstrap", err)
		writeErrorWithHelp(c.stderr, message, details, bootstrapHelpText())
		return 2
	}

	startupSecrets, err := resolveStartupSecrets(startupSecretsOptions{
		linkTicket:      *linkTicket,
		linkTicketStdin: *linkTicketStdin,
		linkTicketFile:  *linkTicketFile,
		stdin:           c.stdin,
		environment:     &c.startupSecretEnv,
	})
	if err != nil {
		message, details := translateStartupSecretError(err, "redeven bootstrap")
		writeErrorWithHelp(c.stderr, message, details, bootstrapHelpText())
		return 2
	}
	resolvedRuntimeLinkTicket := startupSecrets.linkTicket.value
	missing := findMissingFlags(
		requiredFlag{name: "--cloud", value: *cloudOrigin},
		requiredFlag{name: "--env-id", value: *envID},
		requiredFlag{name: "one Runtime link ticket (--link-ticket, --link-ticket-stdin, or --link-ticket-file)", value: resolvedRuntimeLinkTicket},
	)
	if len(missing) > 0 {
		writeErrorWithHelp(
			c.stderr,
			fmt.Sprintf("missing required flags for `redeven bootstrap`: %s", formatFlagList(missing)),
			[]string{
				fmt.Sprintf("Example: redeven bootstrap --cloud %s --env-id %s --link-ticket-file /run/secrets/redeven-link-ticket", exampleCloudOrigin, exampleEnvID),
			},
			bootstrapHelpText(),
		)
		return 2
	}

	stateLayout, err := resolveBootstrapTargetLayout(*stateRoot)
	if err != nil {
		return c.printRunStateLayoutGuidance(err)
	}
	if err := os.MkdirAll(stateLayout.StateDir, 0o700); err != nil {
		fmt.Fprintln(c.stderr, "Cannot prepare Runtime enrollment state:", err)
		return 1
	}
	lock, err := lockfile.Acquire(stateLayout.LockPath)
	if err != nil {
		fmt.Fprintln(c.stderr, "Stop this Runtime before changing its Cloud enrollment:", err)
		return 1
	}
	defer func() { _ = lock.Release() }()

	ctx, cancel := context.WithTimeout(context.Background(), *timeout)
	defer cancel()
	recordStartupSecretSources(stateLayout.StateDir, startupSecrets)

	_, err = config.BootstrapConfig(ctx, config.BootstrapArgs{
		CloudOrigin:            *cloudOrigin,
		EnvironmentID:          *envID,
		RuntimeLinkTicket:      resolvedRuntimeLinkTicket,
		RuntimeVersion:         Version,
		StateRoot:              stateLayout.StateRoot,
		AgentHomeDir:           *agentHomeDir,
		Shell:                  *shell,
		LogFormat:              *logFormat,
		LogLevel:               *logLevel,
		PermissionPolicyPreset: *permissionPolicy,
	})
	if err != nil {
		fmt.Fprintf(c.stderr, "bootstrap failed: %v\n", err)
		return 1
	}

	fmt.Fprintf(c.stdout, "Bootstrap complete.\n")
	fmt.Fprintf(c.stdout, "Config: %s\n", stateLayout.ConfigPath)
	fmt.Fprintf(c.stdout, "Next: redeven run --mode hybrid\n")
	return 0
}

func (c *cli) runCmd(args []string) int {
	fs := newCLIFlagSet("run")
	cloudOrigin := fs.String("cloud", "https://redeven.com", "Cloud origin for one-shot Local Environment rebind")
	envID := fs.String("env-id", "", "Environment public ID (env_...)")
	linkTicket := fs.String("link-ticket", "", "One-time Runtime link ticket")
	linkTicketStdin := fs.Bool("link-ticket-stdin", false, "Read the Runtime link ticket from stdin; hide input on an interactive terminal")
	linkTicketFile := fs.String("link-ticket-file", "", "File path holding the Runtime link ticket")
	permissionPolicy := fs.String("permission-policy", "", "Local permission policy preset: execute_read (no general shell/process)|read_only|execute_read_write (optional; applies when bootstrapping)")
	stateRoot := fs.String("state-root", "", "State root override (default: $REDEVEN_STATE_ROOT or ~/.redeven)")
	modeRaw := fs.String("mode", string(defaultRunMode), "Run mode: remote|hybrid|local|desktop")
	localUIBindRaw := fs.String("local-ui-bind", "", "Local UI bind address (saved configuration or localhost:23998)")
	localUIBindOverride := fs.String("local-ui-bind-override", "", "One-start Local UI bind override; does not change saved access settings")
	localUIDefaultPortFallback := fs.Bool("local-ui-default-port-fallback", false, "Allow Desktop to use a free loopback port when localhost:23998 is occupied")
	localUIProtocolRaw := fs.String("local-ui-protocol", "", "Local UI connection security: http|https (default: saved protocol or http)")
	passwordPrompt := fs.Bool("password-prompt", false, "Prompt for the Local UI access password without echo")
	passwordStdin := fs.Bool("password-stdin", false, "Read the access password from stdin")
	passwordFile := fs.String("password-file", "", "File path holding the access password")
	passwordClear := fs.Bool("password-clear", false, "Explicitly remove the saved environment password (loopback access only)")
	startupSecretsStdin := fs.Bool("startup-secrets-stdin", false, "Read the Desktop startup secrets envelope from stdin")
	startupReportFile := fs.String("startup-report-file", "", "Write Local UI readiness JSON to the given file (advanced)")
	presentationRaw := fs.String("presentation", string(runtimepresentation.ModeAuto), "Startup presentation: auto|rich|plain|machine")
	var desktopLaunchFailure func(string, string, config.StateLayout, int, string) int

	if err := parseCommandFlags(fs, args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			writeText(c.stdout, runHelpText())
			return 0
		}
		message, details := translateFlagParseError("run", err)
		writeErrorWithHelp(c.stderr, message, details, runHelpText())
		return 2
	}

	requestedPresentation, err := runtimepresentation.ParseMode(*presentationRaw)
	if err != nil {
		writeErrorWithHelp(
			c.stderr,
			fmt.Sprintf("invalid value for `--presentation`: %s", strings.TrimSpace(*presentationRaw)),
			[]string{
				"Allowed values: auto, rich, plain, machine.",
				"Example: redeven run --presentation rich",
			},
			runHelpText(),
		)
		return 2
	}

	mode, err := parseRunMode(*modeRaw)
	if err != nil {
		writeErrorWithHelp(
			c.stderr,
			fmt.Sprintf("invalid value for `--mode`: %s", strings.TrimSpace(*modeRaw)),
			[]string{
				"Allowed values: remote, hybrid, local, desktop.",
				"Example: redeven run --mode local",
			},
			runHelpText(),
		)
		return 2
	}

	stateLayout, err := resolveRunStateLayout(*stateRoot)
	if err != nil {
		return c.printRunStateLayoutGuidance(err)
	}
	savedAccess, err := config.ReadEnvironmentCatalogAccess(stateLayout)
	if err != nil {
		writeErrorWithHelp(c.stderr, fmt.Sprintf("read saved Local UI access: %v", err), nil, runHelpText())
		return 2
	}
	localUIProtocol := strings.TrimSpace(*localUIProtocolRaw)
	if savedAccess != nil {
		if strings.TrimSpace(*localUIBindRaw) == "" {
			*localUIBindRaw = savedAccess.LocalUIBind
		}
		if localUIProtocol == "" {
			localUIProtocol = savedAccess.LocalUIProtocol
		}
	} else if localUIProtocol == "" {
		localUIProtocol = config.LocalUIProtocolHTTP
	}
	if err := config.ValidateLocalUIProtocol(localUIProtocol); err != nil && mode != runModeRemote {
		writeErrorWithHelp(c.stderr, err.Error(), []string{
			"Use --local-ui-protocol http or --local-ui-protocol https. When unset, Runtime uses the saved protocol or defaults to HTTP.",
			"HTTP needs no certificate. HTTPS requires a valid Local UI device CA and explicit client trust.",
		}, runHelpText())
		return 2
	}
	localUIBind, err := localui.ParseBind(*localUIBindRaw)
	if err != nil {
		writeErrorWithHelp(
			c.stderr,
			fmt.Sprintf("invalid value for `--local-ui-bind`: %v", err),
			[]string{
				"Accepted examples: localhost:23998, 127.0.0.1:0, 192.168.1.20:23998, 0.0.0.0:23998, [2001:db8::20]:23998, [::]:23998.",
				"Non-loopback binds require a fixed port and an environment access password. HTTPS also requires a valid Local UI device CA.",
			},
			runHelpText(),
		)
		return 2
	}
	configuredLocalUIBind := localUIBind
	if strings.TrimSpace(*localUIBindOverride) != "" {
		localUIBind, err = localui.ParseBind(*localUIBindOverride)
		if err != nil {
			writeErrorWithHelp(c.stderr, fmt.Sprintf("invalid value for `--local-ui-bind-override`: %v", err), nil, runHelpText())
			return 2
		}
	}

	if strings.TrimSpace(*startupReportFile) != "" && mode == runModeRemote {
		writeErrorWithHelp(
			c.stderr,
			"`--startup-report-file` requires a Local UI run mode",
			[]string{"Hint: use `redeven run --mode desktop --presentation machine --startup-report-file <path>` when a desktop shell needs machine-readable readiness output."},
			runHelpText(),
		)
		return 2
	}
	if strings.TrimSpace(*startupReportFile) != "" &&
		requestedPresentation != runtimepresentation.ModeAuto &&
		requestedPresentation != runtimepresentation.ModeMachine {
		writeErrorWithHelp(
			c.stderr,
			"`--startup-report-file` requires `--presentation machine`",
			[]string{"Hint: Desktop and startup-report consumers must use the machine presentation contract."},
			runHelpText(),
		)
		return 2
	}
	if mode == runModeRemote && (*passwordPrompt || *passwordStdin || *passwordClear || strings.TrimSpace(*passwordFile) != "") {
		writeErrorWithHelp(
			c.stderr,
			"Local UI password options require a Local UI run mode",
			[]string{"Hint: use --mode hybrid, --mode local, or --mode desktop when enabling Local UI password protection."},
			runHelpText(),
		)
		return 2
	}
	startupSecrets, err := resolveStartupSecrets(startupSecretsOptions{
		linkTicket:          *linkTicket,
		passwordPrompt:      *passwordPrompt,
		passwordStdin:       *passwordStdin,
		passwordFile:        *passwordFile,
		linkTicketStdin:     *linkTicketStdin,
		linkTicketFile:      *linkTicketFile,
		startupSecretsStdin: *startupSecretsStdin,
		stdin:               c.stdin,
		environment:         &c.startupSecretEnv,
		usePasswordEnv:      mode != runModeRemote,
		desktopEnvelopeAllowed: mode == runModeDesktop &&
			(requestedPresentation == runtimepresentation.ModeAuto || requestedPresentation == runtimepresentation.ModeMachine),
	})
	if err != nil {
		message, details := translateStartupSecretError(err, "redeven run")
		writeErrorWithHelp(c.stderr, message, details, runHelpText())
		return 2
	}
	resolvedRuntimeLinkTicket := startupSecrets.linkTicket.value
	var passwordHash []byte
	if mode != runModeRemote {
		if *passwordClear && startupSecrets.localUIPassword.value != "" {
			writeErrorWithHelp(c.stderr, "--password-clear cannot be combined with a new password", nil, runHelpText())
			return 2
		}
		if startupSecrets.localUIPassword.value != "" {
			existing, readErr := accessgate.ReadPasswordHash(stateLayout.StateDir)
			if readErr != nil {
				err = readErr
			} else if current, e := accessgate.NewWithPasswordHash(existing); e == nil && len(existing) > 0 && current.VerifyPassword(startupSecrets.localUIPassword.value) {
				passwordHash = existing
			} else {
				passwordHash, err = accessgate.HashPassword(startupSecrets.localUIPassword.value)
			}
		} else if !*passwordClear {
			passwordHash, err = accessgate.ReadPasswordHash(stateLayout.StateDir)
		}
		if err != nil {
			writeErrorWithHelp(c.stderr, err.Error(), nil, runHelpText())
			return 2
		}
	}
	passwordRequired := len(passwordHash) > 0
	if mode != runModeRemote && savedAccess != nil && savedAccess.LocalUIPasswordConfigured && !passwordRequired && !*passwordClear {
		writeErrorWithHelp(c.stderr, "this environment requires its configured access password", []string{"Supply it using --password-prompt, --password-stdin, --password-file, or REDEVEN_LOCAL_UI_PASSWORD."}, runHelpText())
		return 2
	}
	localUIExposure := runtimemanagement.NewLocalUIExposure(localUIProtocol, localUIBind.IsNetworkExposure(), passwordRequired)
	if mode != runModeRemote && localUIBind.IsNetworkExposure() {
		if !passwordRequired {
			writeErrorWithHelp(
				c.stderr,
				"network Local UI exposure requires a non-empty access password",
				[]string{"Use --password-prompt, --password-stdin, --password-file, or the fixed REDEVEN_LOCAL_UI_PASSWORD secret injection."},
				runHelpText(),
			)
			return 2
		}
		if err := localUIExposure.Validate(); err != nil {
			writeErrorWithHelp(c.stderr, err.Error(), nil, runHelpText())
			return 2
		}
	}

	presentationConfig := runtimepresentation.ResolveConfig(requestedPresentation, runtimepresentation.ResolveInput{
		Stdin:             c.stdin,
		Stdout:            c.stdout,
		Stderr:            c.stderr,
		StartupReportFile: *startupReportFile,
	})

	presentationSnapshot := runtimepresentation.Snapshot{
		Version:          Version,
		Commit:           Commit,
		RequestedRunMode: string(mode),
		PresentationMode: string(presentationConfig.Effective),
		StateDir:         stateLayout.StateDir,
		LocalUIBind:      localUIBind.ListenLabel(),
		LocalUIExposure:  localUIExposure,
	}
	logBuffer := runtimepresentation.NewLogBuffer(500)
	presentationRenderer := runtimepresentation.NewRendererWithOptions(c.stderr, presentationConfig, runtimepresentation.RendererOptions{
		Input: c.stdin,
		Logs:  logBuffer,
	})
	startupReporter := runtimepresentation.NewReporter(
		presentationSnapshot,
		presentationRenderer,
	)
	_ = startupReporter.Start()
	_ = startupReporter.Emit(runtimepresentation.Event{
		Kind:  runtimepresentation.EventPhaseDone,
		Phase: runtimepresentation.PhaseResolveState,
		Title: fmt.Sprintf("local state: %s", stateLayout.StateDir),
	})
	if desktopLaunchReportEnabled(mode, *startupReportFile) {
		desktopLaunchFailure = func(code string, message string, layout config.StateLayout, exitCode int, failureCode string) int {
			if reportErr := writeDesktopBlockedLaunchReport(*startupReportFile, code, message, layout, failureCode); reportErr != nil {
				fmt.Fprintf(c.stderr, "failed to write desktop launch report: %v\n", reportErr)
				return 1
			}
			fmt.Fprintf(c.stderr, "%s\n", message)
			return exitCode
		}
	}
	failRuntimeLaunch := func(code string, message string, exitCode int, remediation string, failureCode string) int {
		if remediation == "" {
			remediation = remediationForStartupFailure(code)
		}
		if presentationConfig.Effective != runtimepresentation.ModeMachine {
			_ = startupReporter.Emit(runtimepresentation.Event{
				Kind:        runtimepresentation.EventFailure,
				Phase:       runtimepresentation.PhaseShutdown,
				Title:       message,
				ErrorCode:   code,
				Severity:    runtimepresentation.SeverityError,
				Remediation: remediation,
			})
			_ = startupReporter.Close(runtimepresentation.Result{Success: false, Error: errors.New(message)})
		}
		if desktopLaunchFailure != nil {
			return desktopLaunchFailure(code, message, stateLayout, exitCode, failureCode)
		}
		if presentationConfig.Effective == runtimepresentation.ModeMachine {
			fmt.Fprintf(c.stderr, "%s\n", message)
		}
		return exitCode
	}
	failDesktopLaunch := func(code string, message string) int {
		return failRuntimeLaunch(code, message, 1, "", "")
	}

	bootstrapViaFlags := strings.TrimSpace(*envID) != "" ||
		resolvedRuntimeLinkTicket != ""
	if bootstrapViaFlags {
		missing := findMissingFlags(
			requiredFlag{name: "--cloud", value: *cloudOrigin},
			requiredFlag{name: "--env-id", value: *envID},
			requiredFlag{name: "one Runtime link ticket (--link-ticket, --link-ticket-stdin, or --link-ticket-file)", value: resolvedRuntimeLinkTicket},
		)
		if len(missing) > 0 {
			label := "flags"
			if len(missing) == 1 {
				label = "flag"
			}
			message := fmt.Sprintf("incomplete bootstrap flags for `redeven run`: missing %s %s", label, formatFlagList(missing))
			writeErrorWithHelp(
				c.stderr,
				message,
				[]string{
					"Hint: provide --cloud, --env-id, and one link ticket source together, or run `redeven bootstrap` first.",
					fmt.Sprintf("Example: redeven run --mode hybrid --cloud %s --env-id %s --link-ticket-file /run/secrets/redeven-link-ticket", exampleCloudOrigin, exampleEnvID),
				},
				runHelpText(),
			)
			if desktopLaunchFailure != nil {
				return desktopLaunchFailure(desktopLaunchCodeStartupInvalid, message, stateLayout, 2, "")
			}
			return 2
		}
	}

	// Ensure the state/config directory exists before taking the lock.
	// Local mode must work on a clean Local Environment (no bootstrap yet).
	_ = startupReporter.Emit(runtimepresentation.Event{
		Kind:  runtimepresentation.EventPhaseStarted,
		Phase: runtimepresentation.PhaseResolveState,
		Title: "Preparing local state",
	})
	if err := os.MkdirAll(stateLayout.StateDir, 0o700); err != nil {
		return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to init state dir: %v", err))
	}
	recordStartupSecretSources(stateLayout.StateDir, startupSecrets)

	// Prevent multiple runtime processes from managing the same local state directory.
	// This avoids control-plane flapping and data-plane races when users start the runtime twice.
	runtimeInstanceID, err := newRuntimeInstanceID()
	if err != nil {
		return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to create runtime instance id: %v", err))
	}
	lockPath := filepath.Join(stateLayout.StateDir, "agent.lock")
	_ = startupReporter.Emit(runtimepresentation.Event{
		Kind:  runtimepresentation.EventPhaseStarted,
		Phase: runtimepresentation.PhaseAcquireLock,
		Title: "Acquiring runtime lock",
	})
	lk, err := lockfile.Acquire(lockPath)
	if err != nil {
		if errors.Is(err, lockfile.ErrAlreadyLocked) {
			if desktopLaunchReportEnabled(mode, *startupReportFile) {
				handled, exitCode, reportErr := handleDesktopLockConflict(*startupReportFile, lockPath, stateLayout.ConfigPath)
				if reportErr != nil {
					fmt.Fprintf(c.stderr, "failed to resolve desktop startup conflict: %v\n", reportErr)
					return 1
				}
				if handled {
					return exitCode
				}
			}
			return failDesktopLaunch(
				desktopLaunchCodeStateDirLocked,
				fmt.Sprintf("another redeven runtime instance is already using this state directory: %s", lockPath),
			)
		}
		return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to acquire runtime lock (%s): %v", lockPath, err))
	}
	defer func() { _ = lk.Release() }()
	_ = startupReporter.Emit(runtimepresentation.Event{
		Kind:   runtimepresentation.EventPhaseDone,
		Phase:  runtimepresentation.PhaseAcquireLock,
		Title:  "runtime lock acquired",
		Detail: lockPath,
	})

	if mode != runModeRemote && (startupSecrets.localUIPassword.value != "" || *passwordClear) {
		existing, readErr := accessgate.ReadPasswordHash(stateLayout.StateDir)
		if readErr != nil {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, readErr.Error())
		}
		if !bytes.Equal(existing, passwordHash) {
			if err := accessgate.WritePasswordHash(stateLayout.StateDir, passwordHash); err != nil {
				return failDesktopLaunch(desktopLaunchCodeStartupFailed, err.Error())
			}
		}
	}
	accessGate, err := accessgate.OpenPersistent(stateLayout.StateDir)
	if err != nil {
		return failDesktopLaunch(desktopLaunchCodeStartupInvalid, err.Error())
	}
	defer accessGate.Close()
	if accessGate.TwoFactorEnabled() && mode != runModeRemote && localUIProtocol != config.LocalUIProtocolHTTPS {
		return failDesktopLaunch(desktopLaunchCodeStartupInvalid, "Two-factor authentication requires HTTPS for browser and direct URL access.")
	}
	if bootstrapViaFlags {
		_ = startupReporter.Emit(runtimepresentation.Event{
			Kind:  runtimepresentation.EventPhaseStarted,
			Phase: runtimepresentation.PhaseBootstrap,
			Title: "Bootstrapping provider binding",
		})
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()

		_, err = config.BootstrapConfig(ctx, buildRunBootstrapArgs(
			stateLayout.StateRoot,
			*cloudOrigin,
			*envID,
			resolvedRuntimeLinkTicket,
			*permissionPolicy,
			mode,
			Version,
		))
		if err != nil {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("bootstrap failed: %v", err))
		}
		_ = startupReporter.Emit(runtimepresentation.Event{
			Kind:  runtimepresentation.EventPhaseDone,
			Phase: runtimepresentation.PhaseBootstrap,
			Title: "provider binding saved",
		})
	}

	_ = startupReporter.Emit(runtimepresentation.Event{
		Kind:  runtimepresentation.EventPhaseStarted,
		Phase: runtimepresentation.PhaseLoadConfig,
		Title: "Loading runtime config",
	})
	cfg, err := config.LoadForStartup(stateLayout.ConfigPath, func(provider config.AIProvider) ([]config.AIProviderModel, error) {
		key, _, err := settings.NewSecretsStore(stateLayout.SecretsPath).GetAIProviderAPIKey(provider.ID)
		if err != nil {
			return nil, err
		}
		return config.ReadModelCatalogSnapshot(filepath.Join(stateLayout.StateDir, "runtime", "model-catalog"), config.ModelCatalogIdentity(provider, key))
	})
	if err != nil {
		// Local mode must be able to start from a clean Local Environment (no bootstrap yet).
		if (mode == runModeLocal || mode == runModeDesktop) && os.IsNotExist(err) {
			p, _ := config.ParsePermissionPolicyPreset("")
			cfg = &config.Config{
				PermissionPolicy: p,
				LogFormat:        "json",
				LogLevel:         "info",
			}
			if err := config.Save(stateLayout.ConfigPath, cfg); err != nil {
				return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to init default config: %v", err))
			}
		} else if os.IsNotExist(err) {
			return c.printNotBootstrappedGuidance(err)
		} else {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to load config: %v", err))
		}
	}
	_ = startupReporter.Emit(runtimepresentation.Event{
		Kind:  runtimepresentation.EventPhaseDone,
		Phase: runtimepresentation.PhaseLoadConfig,
		Title: "runtime config loaded",
	})
	// Allocate the local Runtime identity before exposing the trusted management
	// channel. Gateway preview binds to this stable identity but does not perform
	// any membership or Cloud mutation itself.
	if (mode == runModeLocal || mode == runModeDesktop) && (cfg.LocalEnvironmentPublicID == "" || cfg.AgentInstanceID == "") {
		if err := cfg.EnsureRuntimeIDs(); err != nil {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to initialize Runtime identity: %v", err))
		}
		if err := config.Save(stateLayout.ConfigPath, cfg); err != nil {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to persist Runtime identity: %v", err))
		}
	}
	remoteErr := cfg.ValidateRemoteStrict()
	// An explicitly configured Gateway path may need to recover an empty pool
	// or observe a new approval after restart. Strict validation still gates the
	// control loop and every credential spend; this only starts its observer.
	remoteEnabled := remoteErr == nil || cfg.ValidateGatewayManagement() == nil

	launchPolicy := resolveRuntimeLaunchPolicy(mode, remoteEnabled)
	controlChannelEnabled := launchPolicy.controlChannelEnabled
	localUIEnabled := launchPolicy.localUIEnabled
	effectiveRunMode := launchPolicy.effectiveRunMode
	processRemoteEnabled := launchPolicy.remoteEnabled
	startupReporter.UpdateSnapshot(func(snapshot *runtimepresentation.Snapshot) {
		snapshot.EffectiveRunMode = string(effectiveRunMode)
		snapshot.RemoteEnabled = processRemoteEnabled
		snapshot.ControlChannelEnabled = controlChannelEnabled
		snapshot.LocalUIEnabled = localUIEnabled
		snapshot.CloudOrigin = cfg.CloudOrigin
		snapshot.AccessPointOrigin = cfg.AccessPointOrigin
		snapshot.CloudID = cfg.CloudID
		snapshot.EnvPublicID = cfg.EnvironmentID
		snapshot.RuntimeControlSocketPath = stateLayout.RuntimeControlSocketPath
		snapshot.EnvironmentURL = runtimepresentation.BuildEnvironmentURL(cfg.AccessPointOrigin, cfg.EnvironmentID)
	})

	if controlChannelEnabled && !remoteEnabled {
		message := fmt.Sprintf("runtime is not bootstrapped for remote or hybrid mode: %v", remoteErr)
		if desktopLaunchFailure != nil {
			return desktopLaunchFailure(desktopLaunchCodeStartupInvalid, message, stateLayout, 1, "")
		}
		return c.printNotBootstrappedGuidance(remoteErr)
	}

	localUIBindLabel := localUIBind.ListenLabel()
	var localUIURLs []string
	lockMetadata, err := newAgentLockMetadata(string(mode), runtimeInstanceID, mode != runModeRemote, stateLayout)
	if err != nil {
		return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to resolve runtime executable identity: %v", err))
	}
	if err := writeAgentLockMetadata(lk, lockMetadata); err != nil {
		return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to write runtime lock metadata: %v", err))
	}
	pluginRuntimeAuthority, err := redevpluginintegration.NewRuntimeProcessAuthority(lk, lockPath, runtimeInstanceID)
	if err != nil {
		return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to bind plugin runtime authority: %v", err))
	}
	var catalogAccess *config.EnvironmentCatalogAccess
	if mode != runModeRemote {
		catalogAccess = &config.EnvironmentCatalogAccess{
			LocalUIBind:               configuredLocalUIBind.ListenLabel(),
			LocalUIProtocol:           localUIProtocol,
			LocalUIPasswordConfigured: accessGate.Enabled(),
		}
	}
	if err := config.WriteEnvironmentCatalogRecord(stateLayout, cfg, catalogAccess); err != nil {
		return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to update environment catalog: %v", err))
	}
	announce := func() {
		startupReporter.UpdateSnapshot(func(snapshot *runtimepresentation.Snapshot) {
			snapshot.LocalUIBind = localUIBindLabel
			snapshot.LocalUIURLs = append([]string(nil), localUIURLs...)
			snapshot.EnvironmentURL = runtimepresentation.BuildEnvironmentURL(cfg.AccessPointOrigin, cfg.EnvironmentID)
		})
		_ = startupReporter.Emit(runtimepresentation.Event{
			Kind:     runtimepresentation.EventReady,
			Phase:    runtimepresentation.PhaseReady,
			Title:    "Redeven runtime is ready",
			Snapshot: startupReporter.Snapshot(),
		})
	}
	logOutput, closeLogOutput := runtimeLogOutput(stateLayout.StateDir, presentationConfig, c.stderr, logBuffer)
	defer closeLogOutput()
	localUILogger := slog.New(slog.NewTextHandler(logOutput, &slog.HandlerOptions{Level: slog.LevelInfo}))

	a, err := agent.New(agent.Options{
		Config:                cfg,
		ConfigPath:            stateLayout.ConfigPath,
		StateRoot:             stateLayout.StateRoot,
		InstanceID:            runtimeInstanceID,
		LocalUIBind:           localUIBind.ListenLabel(),
		LocalUIEnabled:        localUIEnabled,
		ControlChannelEnabled: controlChannelEnabled,
		DisableSelfUpgrade:    mode == runModeDesktop,
		EffectiveRunMode:      string(effectiveRunMode),
		RemoteEnabled:         processRemoteEnabled,
		Version:               Version,
		Commit:                Commit,
		BuildTime:             BuildTime,
		LogOutput:             logOutput,
		OnControlConnected:    announce,
		OnControlConnecting: func() {
			_ = startupReporter.Emit(runtimepresentation.Event{
				Kind:   runtimepresentation.EventPhaseStarted,
				Phase:  runtimepresentation.PhaseConnectControl,
				Title:  "Connecting control plane",
				Detail: cfg.AccessPointOrigin,
			})
		},
		OnControlRetry: func(_ flowersec.ConnectionDiagnostic, delay time.Duration) {
			_ = startupReporter.Emit(runtimepresentation.Event{
				Kind:        runtimepresentation.EventWarning,
				Phase:       runtimepresentation.PhaseConnectControl,
				Title:       "Control plane is temporarily unreachable.",
				Detail:      "Redeven will keep retrying; Local UI remains available.",
				Severity:    runtimepresentation.SeverityWarning,
				Remediation: fmt.Sprintf("Next retry in %s.", delay.Round(time.Second)),
			})
		},
		OnControlFailed: func(binding runtimeservice.CloudLinkBinding) {
			_ = startupReporter.Emit(runtimepresentation.Event{
				Kind: runtimepresentation.EventWarning, Phase: runtimepresentation.PhaseConnectControl,
				Title: "Redeven Cloud connection needs attention.", Severity: runtimepresentation.SeverityWarning,
				Detail: binding.LastErrorCode, Remediation: binding.LastErrorMessage,
			})
		},
		OnControlDisabled: func() {
			if localUIEnabled {
				return
			}
			_ = startupReporter.Emit(runtimepresentation.Event{
				Kind:  runtimepresentation.EventPhaseDone,
				Phase: runtimepresentation.PhaseConnectControl,
				Title: "control channel disabled",
			})
		},
		AccessGate:             accessGate,
		PluginRuntimeAuthority: pluginRuntimeAuthority,
	})
	if err != nil {
		return failRuntimeLaunch(
			desktopLaunchCodeStartupFailed,
			fmt.Sprintf("failed to init runtime: %v", err),
			1,
			"",
			desktopLaunchDiagnosticFailureCode(err),
		)
	}
	presentationRenderer.SetController(&runtimePresentationController{agent: a})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	webBindings, err := webbinding.Open(stateLayout.StateDir, cfg.LocalEnvironmentPublicID)
	if err != nil {
		return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to open Web entry consent: %v", err))
	}
	defer webBindings.Close()

	// Graceful shutdown on SIGINT/SIGTERM.
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	var localUIServer *localui.Server
	if !localUIEnabled && len(cfg.Gateways) > 0 {
		// Gateway membership is independent of the optional public Local UI
		// listener. Inner TLS uses the member's signed service identity.
		srv, err := localui.New(localui.Options{
			WebBindings: webBindings,
			Logger:      localUILogger, Protocol: config.LocalUIProtocolHTTPS,
			EffectiveRunMode: string(effectiveRunMode), RemoteEnabled: processRemoteEnabled,
			AppServer: a.CodeAppServer(), Agent: a, ConfigPath: stateLayout.ConfigPath,
			StateRoot: stateLayout.StateRoot, RuntimeControlSocketPath: stateLayout.RuntimeControlSocketPath,
			Version: Version, Diagnostics: a.DiagnosticsStore(), AccessGate: accessGate,
		})
		if err != nil {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to initialize Gateway application: %v", err))
		}
		localUIServer = srv
		if err := srv.StartGatewayOnly(ctx); err != nil {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to start Gateway membership: %v", err))
		}
		announce()
	}

	// Start the Local UI server before running the control channel loop so users can open
	// the local page immediately.
	if localUIEnabled {
		_ = startupReporter.Emit(runtimepresentation.Event{
			Kind:  runtimepresentation.EventPhaseStarted,
			Phase: runtimepresentation.PhaseStartLocalUI,
			Title: "Starting Local UI",
		})
		appSrv := a.CodeAppServer()
		if appSrv == nil {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, "local ui unavailable: app server not initialized")
		}

		srv, err := localui.New(localui.Options{
			WebBindings:              webBindings,
			Logger:                   localUILogger,
			Bind:                     localUIBind,
			ConfiguredBind:           configuredLocalUIBind,
			AllowDefaultPortFallback: *localUIDefaultPortFallback && mode == runModeDesktop && strings.TrimSpace(*localUIBindOverride) == "",
			DisableSelfUpgrade:       mode == runModeDesktop,
			Protocol:                 localUIProtocol,
			EffectiveRunMode:         string(effectiveRunMode),
			RemoteEnabled:            processRemoteEnabled,
			AccessPointOrigin:        cfg.AccessPointOrigin,
			CloudID:                  cfg.CloudID,
			EnvPublicID:              cfg.EnvironmentID,
			AppServer:                appSrv,
			Agent:                    a,
			ConfigPath:               stateLayout.ConfigPath,
			StateRoot:                stateLayout.StateRoot,
			RuntimeControlSocketPath: stateLayout.RuntimeControlSocketPath,
			Version:                  Version,
			Diagnostics:              a.DiagnosticsStore(),
			AccessGate:               accessGate,
		})
		if err != nil {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to init local ui: %v", err))
		}
		localUIServer = srv
		if err := srv.Start(ctx); err != nil {
			remediation := "Start Redeven on another local port, for example: redeven run --local-ui-bind 127.0.0.1:24000"
			if errors.Is(err, localui.ErrLocalUIDeviceCAMissing) ||
				errors.Is(err, localui.ErrLocalUIDeviceCAInvalid) ||
				errors.Is(err, localui.ErrLocalUIDeviceCAExpired) ||
				errors.Is(err, localui.ErrLocalUIDeviceCANotYetValid) {
				remediation = "Run `redeven local-authority device-ca status --state-root <path>` and repair the explicit Local UI serving identity before restarting."
			}
			return failRuntimeLaunch(
				desktopLaunchCodeStartupFailed,
				fmt.Sprintf("failed to start local ui: %v", err),
				1,
				remediation,
				"",
			)
		}
		localUIBindLabel = srv.ListenLabel()
		localUIURLs = srv.DisplayURLs()
		a.SetLocalUIBind(localUIBindLabel)
		startupReporter.UpdateSnapshot(func(snapshot *runtimepresentation.Snapshot) {
			snapshot.LocalUIBind = localUIBindLabel
			snapshot.LocalUIURLs = append([]string(nil), localUIURLs...)
		})
		_ = startupReporter.Emit(runtimepresentation.Event{
			Kind:   runtimepresentation.EventPhaseDone,
			Phase:  runtimepresentation.PhaseStartLocalUI,
			Title:  "Local UI ready",
			Detail: firstNonEmptyString(localUIURLs),
		})
		if err := config.WriteEnvironmentCatalogRecord(stateLayout, cfg, &config.EnvironmentCatalogAccess{
			LocalUIBind:               configuredLocalUIBind.ListenLabel(),
			LocalUIProtocol:           localUIProtocol,
			LocalUIPasswordConfigured: accessGate.Enabled(),
		}); err != nil {
			return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("failed to refresh environment catalog: %v", err))
		}
		if reportPath := strings.TrimSpace(*startupReportFile); reportPath != "" {
			if err := writeDesktopReadyLaunchReport(reportPath, runtimeStartupReport{
				RuntimePlatform:          runtimemanagement.RuntimePlatform(),
				RuntimeLinuxDistribution: runtimemanagement.RuntimeLinuxDistribution(),
				LocalUIURL:               firstNonEmptyString(localUIURLs),
				LocalUIURLs:              append([]string(nil), localUIURLs...),
				LocalUIAddressIssues:     srv.LocalUIAddressIssues(),
				LocalUIBridgeURL:         srv.LocalUIBridgeURLForDesktop(),
				LocalUIBridgeToken:       srv.LocalUIBridgeTokenForDesktop(),
				RuntimeControl: func() *runtimeControlEndpoint {
					endpoint := srv.RuntimeControlEndpointForDesktopBridge()
					if endpoint == nil {
						return nil
					}
					return &runtimeControlEndpoint{
						ProtocolVersion: endpoint.ProtocolVersion,
						BaseURL:         endpoint.BaseURL,
						Token:           endpoint.Token,
						ExpiresAtUnixMS: endpoint.ExpiresAtUnixMS,
					}
				}(),
				PasswordRequired:         accessGate != nil && accessGate.Enabled(),
				Exposure:                 srv.LocalUIExposure(),
				EffectiveRunMode:         string(effectiveRunMode),
				RemoteEnabled:            processRemoteEnabled,
				CloudOrigin:              cfg.CloudOrigin,
				AccessPointOrigin:        cfg.AccessPointOrigin,
				CloudID:                  cfg.CloudID,
				EnvPublicID:              cfg.EnvironmentID,
				StateDir:                 stateLayout.StateDir,
				RuntimeControlSocketPath: stateLayout.RuntimeControlSocketPath,
				DiagnosticsEnabled:       a.DiagnosticsEnabled(),
				PID:                      os.Getpid(),
				StartedAtUnixMS:          a.ProcessStartedAtUnixMS(),
				RuntimeService:           a.RuntimeServiceSnapshot(),
			}, desktopLaunchStatusReady); err != nil {
				fmt.Fprintf(c.stderr, "failed to write desktop launch report: %v\n", err)
				return 1
			}
		}

		// In local-only modes, print after the Local UI is ready.
		// In remote-connected modes, print after the control channel connects so the
		// final environment URL and Local UI URL are both available together.
		if !controlChannelEnabled {
			_ = startupReporter.Emit(runtimepresentation.Event{
				Kind:  runtimepresentation.EventPhaseDone,
				Phase: runtimepresentation.PhaseConnectControl,
				Title: "control channel disabled",
			})
			announce()
		}
	}

	go func() {
		select {
		case <-stop:
			if localUIServer != nil {
				_ = localUIServer.Close()
			}
			cancel()
		case <-ctx.Done():
		}
	}()
	if err := a.Run(ctx); err != nil && ctx.Err() == nil {
		return failDesktopLaunch(desktopLaunchCodeStartupFailed, fmt.Sprintf("runtime exited with error: %v", err))
	}
	_ = startupReporter.Close(runtimepresentation.Result{Success: true, Snapshot: startupReporter.Snapshot()})
	return 0
}

func resolveBootstrapTargetLayout(
	stateRoot string,
) (config.StateLayout, error) {
	return config.LocalEnvironmentStateLayout(stateRoot)
}

func resolveRunStateLayout(
	stateRoot string,
) (config.StateLayout, error) {
	return config.LocalEnvironmentStateLayout(stateRoot)
}

func (c *cli) printRunStateLayoutGuidance(reason error) int {
	if errors.Is(reason, config.ErrHomeDirUnavailable) {
		writeErrorWithHelp(
			c.stderr,
			fmt.Sprintf("failed to resolve runtime state layout: %v", reason),
			[]string{"Hint: export HOME before running `redeven run`, or pass --state-root <path>."},
			runHelpText(),
		)
		return 1
	}
	fmt.Fprintf(c.stderr, "failed to resolve runtime state layout: %v\n", reason)
	return 1
}

func buildRunBootstrapArgs(
	stateRoot string,
	cloudOrigin string,
	envID string,
	linkTicket string,
	permissionPolicy string,
	mode runMode,
	runtimeVersion string,
) config.BootstrapArgs {
	args := config.BootstrapArgs{
		CloudOrigin:            cloudOrigin,
		EnvironmentID:          envID,
		RuntimeLinkTicket:      linkTicket,
		RuntimeVersion:         runtimeVersion,
		StateRoot:              stateRoot,
		PermissionPolicyPreset: permissionPolicy,
	}
	if mode == runModeDesktop {
		// Desktop startup should stay on the normal logging baseline unless the
		// user later opts into debug mode explicitly from Runtime Settings.
		args.LogLevel = "info"
	}
	return args
}

func runtimeLogOutput(stateDir string, presentation runtimepresentation.Config, fallback io.Writer, extra ...io.Writer) (io.Writer, func()) {
	writers := make([]io.Writer, 0, 2+len(extra))
	for _, writer := range extra {
		if writer != nil {
			writers = append(writers, writer)
		}
	}
	if presentation.Effective == runtimepresentation.ModeMachine {
		if len(writers) == 0 {
			return fallback, func() {}
		}
		return io.MultiWriter(append([]io.Writer{fallback}, writers...)...), func() {}
	}
	if strings.TrimSpace(stateDir) == "" {
		if len(writers) == 0 {
			return fallback, func() {}
		}
		return io.MultiWriter(append([]io.Writer{fallback}, writers...)...), func() {}
	}
	logPath := filepath.Join(stateDir, "runtime.log")
	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		if len(writers) == 0 {
			return fallback, func() {}
		}
		return io.MultiWriter(append([]io.Writer{fallback}, writers...)...), func() {}
	}
	writers = append([]io.Writer{f}, writers...)
	return io.MultiWriter(writers...), func() { _ = f.Close() }
}

func remediationForStartupFailure(code string) string {
	switch code {
	case desktopLaunchCodeStateDirLocked:
		return "Stop the existing Redeven runtime for this state directory, or start with a different --state-root."
	case desktopLaunchCodeStartupInvalid:
		return "Check the startup flags and run `redeven help run` for the supported startup shapes."
	case desktopLaunchCodeStartupFailed:
		return "Check the diagnostics log in the Local Environment state directory."
	default:
		return ""
	}
}

func (c *cli) printNotBootstrappedGuidance(reason error) int {
	writeErrorWithHelp(
		c.stderr,
		fmt.Sprintf("runtime is not bootstrapped for remote or hybrid mode: %v", reason),
		[]string{
			"Hint: run `redeven bootstrap` first, or pass --cloud, --env-id, and a one-time link ticket directly to `redeven run`.",
			"Examples:",
			fmt.Sprintf("  redeven bootstrap --cloud %s --env-id %s --link-ticket-file /run/secrets/redeven-link-ticket", exampleCloudOrigin, exampleEnvID),
			fmt.Sprintf("  redeven run --mode hybrid --cloud %s --env-id %s --link-ticket-file /run/secrets/redeven-link-ticket", exampleCloudOrigin, exampleEnvID),
		},
		"",
	)
	return 1
}

type runMode string

const (
	runModeRemote  runMode = "remote"
	runModeHybrid  runMode = "hybrid"
	runModeLocal   runMode = "local"
	runModeDesktop runMode = "desktop"
	defaultRunMode runMode = runModeLocal
)

type runtimeLaunchPolicy struct {
	localUIEnabled        bool
	controlChannelEnabled bool
	effectiveRunMode      runMode
	remoteEnabled         bool
}

func resolveRuntimeLaunchPolicy(mode runMode, remoteConfigValid bool) runtimeLaunchPolicy {
	switch mode {
	case runModeRemote:
		return runtimeLaunchPolicy{
			localUIEnabled:        false,
			controlChannelEnabled: true,
			effectiveRunMode:      runModeRemote,
			remoteEnabled:         true,
		}
	case runModeHybrid:
		return runtimeLaunchPolicy{
			localUIEnabled:        true,
			controlChannelEnabled: true,
			effectiveRunMode:      runModeHybrid,
			remoteEnabled:         true,
		}
	case runModeLocal:
		return runtimeLaunchPolicy{
			localUIEnabled:        true,
			controlChannelEnabled: false,
			effectiveRunMode:      runModeLocal,
			remoteEnabled:         false,
		}
	case runModeDesktop:
		if remoteConfigValid {
			// IMPORTANT: A saved provider link is an explicit user authorization.
			// Desktop shell startup must restore that provider control channel;
			// provider cards still never initiate runtime management.
			return runtimeLaunchPolicy{
				localUIEnabled:        true,
				controlChannelEnabled: true,
				effectiveRunMode:      runModeHybrid,
				remoteEnabled:         true,
			}
		}
		return runtimeLaunchPolicy{
			localUIEnabled:        true,
			controlChannelEnabled: false,
			effectiveRunMode:      runModeLocal,
			remoteEnabled:         false,
		}
	default:
		return runtimeLaunchPolicy{
			localUIEnabled:        mode != runModeRemote,
			controlChannelEnabled: false,
			effectiveRunMode:      mode,
			remoteEnabled:         false,
		}
	}
}

func parseRunMode(raw string) (runMode, error) {
	v := strings.ToLower(strings.TrimSpace(raw))
	switch v {
	case string(runModeRemote):
		return runModeRemote, nil
	case string(runModeHybrid):
		return runModeHybrid, nil
	case string(runModeLocal):
		return runModeLocal, nil
	case string(runModeDesktop):
		return runModeDesktop, nil
	default:
		return "", fmt.Errorf("want remote|hybrid|local|desktop, got %q", raw)
	}
}
