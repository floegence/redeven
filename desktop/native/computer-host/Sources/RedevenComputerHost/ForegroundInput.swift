import AppKit
import ApplicationServices
import FloeNativeDesktop

func isPointerEvent(_ event: CGEvent) -> Bool {
    switch event.type {
    case .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseUp, .rightMouseUp, .otherMouseUp, .scrollWheel: return true
    default: return false
    }
}

// Marked events acknowledge delivery; other input only suppresses optional
// focus restoration. Explicit Stop/takeover owns pausing. Key contents are never read.
final class NativeForegroundInput {
    var target: NativeWindow?
    var confirmedPointer: ((CGEvent) -> Void)?
    private var tap: CFMachPort?
    private var source: CFRunLoopSource?
    private var pending = NativePendingInput()
    private let delivery = NativeInputDelivery()
    private(set) var inputProgress: [String: Any] = [:]
    private(set) var inputCount = 0

    init() {
        let types: [CGEventType] = [.keyDown, .keyUp, .flagsChanged, .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp,
                                   .mouseMoved, .leftMouseDragged, .rightMouseDragged, .scrollWheel]
        let mask = types.reduce(CGEventMask(0)) { $0 | (1 << $1.rawValue) }
        tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask, callback: { _, type, event, pointer in
            guard let pointer else { return Unmanaged.passUnretained(event) }
            let guardState = Unmanaged<NativeForegroundInput>.fromOpaque(pointer).takeUnretainedValue()
            if event.getIntegerValueField(.eventSourceUnixProcessID) != Int64(getpid()) { guardState.inputCount += 1 }
            if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
                guardState.target?.pause(["input_monitor_unavailable"])
                return Unmanaged.passUnretained(event)
            }
            return Unmanaged.passUnretained(event)
        }, userInfo: Unmanaged.passUnretained(self).toOpaque())
        if let tap {
            source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
            if let source { CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes) }
            CGEvent.tapEnable(tap: tap, enable: true)
        }
    }

    deinit {
        if let tap { CGEvent.tapEnable(tap: tap, enable: false) }
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
    }

    var available: Bool { tap.map { CGEvent.tapIsEnabled(tap: $0) } ?? false }

    func resetProgress() { inputProgress = [:] }
    func markActionStarted() { inputProgress["stage"] = "action" }

    func postDirected(_ sequence: NativeInputSequence, window: NativeWindow, started: () -> Void, prepare: () throws -> Void, didPost: () -> Void) throws {
        let delivery = NativeInputDelivery(pid: window.app.processIdentifier, window: window.windowID, directed: true)
        guard delivery.available else {throw HostFailure(code:"TARGET_CAPABILITY_UNAVAILABLE",message:"Directed input observation is unavailable for this application.")}
        inputProgress=["posted":0,"observed":0,"expected":sequence.events.count,"stage":"preparation"]
        var owned=NativePendingInput()
        var lastPoint = CGPoint.zero
        defer {
            let progress=delivery.progress
            inputProgress["posted"]=progress.posted;inputProgress["observed"]=progress.observed
            for release in owned.takeReleases(at:lastPoint,flags:[]) {
                try? delivery.postAuxiliary(release)
            }
        }
        let check = {
            try execution.check();try window.validate()
            guard !window.isPaused else {throw HostFailure(code:"TAKEOVER_REQUIRED",message:"Automation is paused.")}
        }
        try check();started();try prepare()
        try sequence.deliver(check:check,post:{event in
            self.inputProgress["stage"]="input_delivery"
            try delivery.post(event,check:check,didPost:{if isPointerEvent(event) { lastPoint = event.location }; owned.posted(event); didPost()})
            self.confirmedPointer?(event)
        })
        inputProgress["stage"]="input_observed"
    }

    func post(_ sequence: NativeInputSequence, window: NativeWindow, allowed: Bool, privateInput: Bool, activate: Bool = true, started: () -> Void, prepare: () throws -> Void, didPost: () -> Void, settle: () throws -> Void = {}) throws {
        inputProgress = ["posted": 0, "observed": 0, "expected": sequence.events.count, "stage": "preparation"]
        let initialProgress = delivery.progress
        defer {
            let progress = delivery.progress
            inputProgress["posted"] = progress.posted - initialProgress.posted
            inputProgress["observed"] = progress.observed - initialProgress.observed
        }
        try execution.check()
        guard available && delivery.available else { throw HostFailure(code: "TARGET_PERMISSION_REQUIRED", message: "Allow input monitoring before foreground control.") }
        guard allowed || privateInput else { throw HostFailure(code: "FOREGROUND_PERMISSION_REQUIRED", message: "Allow temporary foreground use for this task.") }
        try window.validate()
        guard !window.isPaused || privateInput else { throw HostFailure(code: "TAKEOVER_REQUIRED", message: "Automation is paused. Return control in Flower to continue.") }
        let original = NSWorkspace.shared.frontmostApplication
        let originalWindow = original.flatMap { axValue(AXUIElementCreateApplication($0.processIdentifier), kAXFocusedWindowAttribute) }
        let originalPointer = CGEvent(source: nil)?.location
        target = window
        let initialInputCount = inputCount
        var lastPoint = originalPointer ?? .zero
        started()
        defer {
            // Complete only outstanding releases, even after user intervention.
            for release in pending.takeReleases(at: lastPoint, flags: CGEventSource.flagsState(.hidSystemState)) {
                try? NativeInputDelivery.markAuxiliary(release)
                release.post(tap: .cghidEventTap)
            }
            // Focus restoration is conditional. Never override an intervening
            // user action or a window that disappeared during the operation.
            if inputCount == initialInputCount && !window.isPaused && !privateInput,
               NSWorkspace.shared.frontmostApplication?.processIdentifier == window.app.processIdentifier,
               let original, !original.isTerminated,
               let originalWindow, CFGetTypeID(originalWindow) == AXUIElementGetTypeID() {
                let element = unsafeBitCast(originalWindow, to: AXUIElement.self)
                if !axString(element, kAXRoleAttribute).isEmpty {
                    original.activate(options: [])
                    AXUIElementPerformAction(element, kAXRaiseAction as CFString)
                    // Activation is asynchronous. Settle the restoration before
                    // another request can race it; never override human input.
                    let restoreDeadline = ProcessInfo.processInfo.systemUptime + 1
                    while inputCount == initialInputCount && !original.isTerminated &&
                          NSWorkspace.shared.frontmostApplication?.processIdentifier != original.processIdentifier &&
                          ProcessInfo.processInfo.systemUptime < restoreDeadline {
                        CFRunLoopRunInMode(.defaultMode, 0.01, true)
                    }
                    if inputCount == initialInputCount, let point = originalPointer, let move = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left) {
                        if (try? NativeInputDelivery.markAuxiliary(move)) != nil { move.post(tap: .cghidEventTap) }
                    }
                }
            }
        }
        if activate {
        guard window.app.activate(options: []) else { throw HostFailure(code: "TARGET_NOT_READY", message: "The application could not become active.") }
        guard AXUIElementPerformAction(window.element, kAXRaiseAction as CFString) == .success else { throw HostFailure(code: "TARGET_NOT_READY", message: "The window could not become active.") }
        let activationDeadline = Date().addingTimeInterval(2)
        let activation = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { _ in CFRunLoopWakeUp(CFRunLoopGetMain()) }
        defer { NSWorkspace.shared.notificationCenter.removeObserver(activation) }
        while NSWorkspace.shared.frontmostApplication?.processIdentifier != window.app.processIdentifier && Date() < activationDeadline && !window.isPaused {
            try execution.check()
            CFRunLoopRunInMode(.defaultMode, activationDeadline.timeIntervalSinceNow, true)
        }
        }
        try execution.check()
        CFRunLoopRunInMode(.defaultMode, 0, true)
        guard (!window.isPaused || privateInput) else { throw HostFailure(code: "TAKEOVER_REQUIRED", message: "Automation is paused. Return control in Flower to continue.") }
        try execution.check()
        try prepare()
        try sequence.deliver(check: {
            try execution.check()
            guard !window.isPaused || privateInput else { throw HostFailure(code: "TAKEOVER_REQUIRED", message: "Automation is paused.") }
        }, post: { event in
            // Drain queued input notifications before every injection.
            CFRunLoopRunInMode(.defaultMode, 0, true)
            try execution.check()
            guard (!window.isPaused || privateInput) else { throw HostFailure(code: "TAKEOVER_REQUIRED", message: "Automation is paused. Return control in Flower to continue.") }
            try window.validate()
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier == window.app.processIdentifier else {
                window.pause(["target_focus_changed"])
                throw HostFailure(code: "TAKEOVER_REQUIRED", message: "The target application is no longer foreground.")
            }
            guard let focused = axValue(window.application, kAXFocusedWindowAttribute), CFGetTypeID(focused) == AXUIElementGetTypeID(), CFEqual(focused, window.element) else {
                window.pause(["target_focus_changed"])
                throw HostFailure(code: "TAKEOVER_REQUIRED", message: "Select the active application window before continuing.")
            }
            inputProgress["stage"] = "input_delivery"
            try delivery.post(event, check: {
                try execution.check()
                guard !window.isPaused || privateInput else { throw HostFailure(code: "TAKEOVER_REQUIRED", message: "Automation is paused.") }
            }, didPost: {
                if isPointerEvent(event) { lastPoint = event.location }
                self.pending.posted(event)
                didPost()
            })
            if !privateInput { self.confirmedPointer?(event) }
        })
        inputProgress["stage"] = "input_observed"
        // Event-tap receipt precedes the application's editor. Observe requested
        // editing effects before restoring focus; never dispatch another input.
        try settle()
        CFRunLoopRunInMode(.defaultMode, 0, true)
    }
}
