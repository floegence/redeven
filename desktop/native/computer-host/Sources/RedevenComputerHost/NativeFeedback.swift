import AppKit
import ApplicationServices
import QuartzCore

// WindowServer and AX use global, top-left points. No display scale belongs
// here. Normalize once against the surface that actually received the event.
struct NativePointer {
    let point: CGPoint
    let kind: String
    let button: String
    let count: Int
    let dx: Int, dy: Int

    init?(_ event: CGEvent, bounds: CGRect) {
        guard bounds.contains(event.location), bounds.width > 0, bounds.height > 0 else { return nil }
        switch event.type {
        case .mouseMoved: kind = "move"
        case .leftMouseDragged, .rightMouseDragged, .otherMouseDragged: kind = "drag"
        case .leftMouseDown, .rightMouseDown, .otherMouseDown: kind = "press"
        case .leftMouseUp, .rightMouseUp, .otherMouseUp: kind = "release"
        case .scrollWheel: kind = "scroll"
        default: return nil
        }
        point = CGPoint(x: (event.location.x - bounds.minX) / bounds.width, y: (event.location.y - bounds.minY) / bounds.height)
        button = kind == "scroll" || kind == "move" ? "" : event.getIntegerValueField(.mouseEventButtonNumber) == 1 ? "right" : event.getIntegerValueField(.mouseEventButtonNumber) == 2 ? "middle" : "left"
        count = button.isEmpty ? 0 : min(3, max(1, Int(event.getIntegerValueField(.mouseEventClickState))))
        dx = kind == "scroll" ? -Int(event.getIntegerValueField(.scrollWheelEventPointDeltaAxis2).signum()) : 0
        dy = kind == "scroll" ? -Int(event.getIntegerValueField(.scrollWheelEventPointDeltaAxis1).signum()) : 0
    }
    func payload(key: String) -> [String: Any] {
        ["viewport_key": key, "kind": kind, "x": point.x, "y": point.y, "button": button, "count": count, "dx": dx, "dy": dy]
    }
}

// A panel is never an input surface. It sits immediately above its owner in
// the normal window level. Mask all higher surfaces, including other documents.
private final class FeedbackPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class FeedbackView: NSView {
    override var isFlipped: Bool { true }
    var pointer: NativePointer?
    var from: CGPoint?
    var started: TimeInterval = 0
    var elapsed: TimeInterval { max(0, CACurrentMediaTime() - started) }
    var reduced: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
    var occluders: [CGRect] = []
    var position: CGPoint? {
        guard let p = pointer else { return nil }
        guard let from, !reduced, p.kind != "drag" else { return p.point }
        let t = pow(max(0, 1 - elapsed / 0.15), 3)
        return CGPoint(x: p.point.x + (from.x - p.point.x) * t, y: p.point.y + (from.y - p.point.y) * t)
    }
    override func draw(_ dirtyRect: NSRect) {
        guard let context = NSGraphicsContext.current?.cgContext else { return }
        context.saveGState()
        defer { context.restoreGState() }
        context.clear(bounds)
        for rect in occluders {
            context.addRect(bounds); context.addRect(rect.intersection(bounds)); context.clip(using: .evenOdd)
        }
        let mint = NSColor(srgbRed: 0.36, green: 0.92, blue: 0.83, alpha: 1)
        let outline = NSBezierPath(roundedRect: bounds.insetBy(dx: 2, dy: 2), xRadius: 10, yRadius: 10)
        NSColor.black.withAlphaComponent(0.35).setStroke(); outline.lineWidth = 3; outline.stroke()
        mint.withAlphaComponent(0.9).setStroke(); outline.lineWidth = 1.6; outline.stroke()
        guard let p = pointer, let location = position else { return }
        context.translateBy(x: location.x * bounds.width, y: location.y * bounds.height)
        let right = p.button == "right"
        let color = right ? NSColor.systemOrange : mint
        if p.kind == "scroll" || p.kind == "release" {
            let phase = elapsed / 0.33
            if phase < Double(max(1, p.count)) {
                let size = reduced ? 12 : 6 + 13 * phase.truncatingRemainder(dividingBy: 1)
                color.setStroke(); context.setLineWidth(2)
                context.strokeEllipse(in: CGRect(x: -size, y: -size, width: size*2, height: size*2))
                if p.kind == "scroll" {
                    context.move(to: .zero); context.addLine(to: CGPoint(x: p.dx * 22, y: p.dy * 22)); context.strokePath()
                }
            }
        }
        if p.kind == "press" || p.kind == "drag" { context.scaleBy(x: 0.85, y: 0.85) }
        let arrow = NSBezierPath(); arrow.move(to: .zero)
        for pt in [CGPoint(x: 17,y: 11), CGPoint(x: 10,y: 12), CGPoint(x: 6,y: 20)] { arrow.line(to: pt) }
        arrow.close(); color.setFill(); arrow.fill(); NSColor.black.setStroke(); arrow.lineWidth = 1.5; arrow.lineJoinStyle = .round; arrow.stroke()
    }
}

final class NativeFeedback {
    static let shared = NativeFeedback()
    private var panel: FeedbackPanel?
    private var timer: Timer?
    private weak var window: NativeWindow?
    private var owner = ""
    private var lastGeometry: TimeInterval = 0
    private var lastDraw: TimeInterval = 0
    private let view = FeedbackView()
    static func appKitFrame(_ rect: CGRect, primaryHeight: CGFloat) -> CGRect {
        CGRect(x: rect.minX, y: primaryHeight - rect.maxY, width: rect.width, height: rect.height)
    }
    func clear(target: String? = nil, scope: String? = nil) {
        guard target == nil || window?.id == target, scope == nil || scope == owner else { return }
        timer?.invalidate(); timer = nil
        panel?.orderOut(nil); panel?.contentView = nil; panel?.close(); panel = nil
        window = nil; owner = ""; view.pointer = nil; view.from = nil; view.occluders = []
    }
    func show(_ p: NativePointer?, on next: NativeWindow, scope: String) {
        guard !scope.isEmpty, !next.isPaused, !next.destructionObserved else { return }
        if window !== next || owner != scope { clear(); window = next; owner = scope }
        view.from = view.pointer?.kind == "drag" ? nil : view.position
        view.pointer = p; view.started = CACurrentMediaTime(); lastDraw = 0
        if p?.kind == "release" { lastGeometry = 0 }
        if let timer { timer.fireDate = Date(); return }
        lastGeometry = 0
        // Coalesce the work on the next run-loop tick, outside event delivery.
        let clock = Timer(timeInterval: 1.0 / 60, repeats: true) { [weak self] _ in self?.tick() }
        timer = clock; RunLoop.main.add(clock, forMode: .common)
    }
    private func tick() {
        let now = CACurrentMediaTime(), age = view.elapsed
        guard age < 15, let window, !window.isPaused, !window.destructionObserved,
              !window.app.isTerminated, !window.app.isHidden else { clear(); return }
        if now - lastGeometry >= (age < 1 ? 0.033 : 0.1) {
            lastGeometry = now
            guard AXIsProcessTrusted(), CGPreflightScreenCaptureAccess(),
                  let rows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String:Any]],
                  let index = rows.firstIndex(where: { ($0[kCGWindowNumber as String] as? NSNumber)?.uint32Value == window.windowID }),
                  (rows[index][kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == window.app.processIdentifier,
                  let raw = rows[index][kCGWindowBounds as String] as? NSDictionary, let rect = CGRect(dictionaryRepresentation: raw),
                  NativePreviewSurface.visibleID(pid: window.app.processIdentifier, bounds: rect, rows: rows) == window.windowID,
                  let primary = NSScreen.screens.first, !rect.isEmpty else { clear(); return }
            let frame = Self.appKitFrame(rect, primaryHeight: primary.frame.height)
            guard NSScreen.screens.contains(where: { $0.frame.intersects(frame) }) else { clear(); return }
            if panel == nil {
                _ = NSApplication.shared
                let panel = FeedbackPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
                panel.ignoresMouseEvents = true; panel.isOpaque = false; panel.backgroundColor = .clear
                panel.hidesOnDeactivate = false; panel.hasShadow = false; panel.sharingType = .none
                panel.collectionBehavior = [.ignoresCycle, .transient, .fullScreenAuxiliary]
                panel.contentView = view; panel.isReleasedWhenClosed = false
                self.panel = panel
            }
            guard let panel else { return }
            let covers = rows.prefix(index).compactMap { row -> CGRect? in
                guard (row[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value != getpid(),
                      let raw = row[kCGWindowBounds as String] as? NSDictionary, let other = CGRect(dictionaryRepresentation: raw), other.intersects(rect) else { return nil }
                return other.offsetBy(dx: -rect.minX, dy: -rect.minY)
            }
            if covers != view.occluders { view.occluders = covers; view.needsDisplay = true }
            if panel.frame != frame { panel.setFrame(frame, display: true) }
            // Some apps raise their document on a directed click. Restore only
            // our ordering relative to that document, never order front globally.
            let above = rows.prefix(index).contains { ($0[kCGWindowNumber as String] as? NSNumber)?.intValue == panel.windowNumber }
            if !panel.isVisible || !above { panel.order(.above, relativeTo: Int(window.windowID)) }
            panel.alphaValue = age < 2 ? 1 : age < 8 ? 0.57 : 0.3 * (15 - age) / 7
        }
        if lastDraw == 0 || lastDraw < view.started + 1.05 {
            view.needsDisplay = true; lastDraw = now
        } else {
            timer?.fireDate = Date(timeIntervalSinceNow: 0.1)
        }
        // The helper services the main run loop directly, without NSApp.run().
        panel?.displayIfNeeded()
    }
}
