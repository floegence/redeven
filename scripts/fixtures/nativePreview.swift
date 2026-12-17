import AppKit

// Unprivileged test-only target. Receipts contain no input from other windows.
final class Pad: NSView {
    var tick = 0
    override var isFlipped: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func draw(_ dirty: NSRect) {
        NSColor(srgbRed:0.1,green:0.16,blue:0.23,alpha:1).setFill(); bounds.fill()
        let title: [NSAttributedString.Key: Any] = [.font:NSFont.systemFont(ofSize: 24, weight: .semibold), .foregroundColor:NSColor.white]
        ("Preview Lab" as NSString).draw(at: CGPoint(x: 28,y: 22), withAttributes: title)
        for i in 0..<32 {
            NSColor(srgbRed: 0.26,green: 0.84,blue: 0.74,alpha: 0.6 + Double(i%4)*0.1).setFill()
            let h = 70 + 45 * sin(Double(tick+i)*0.21)
            NSBezierPath(roundedRect: CGRect(x: 28+i*18, y: 272-Int(h),width: 11,height:Int(h)),xRadius:5,yRadius:5).fill()
        }
        ("Native window   /   Live capture" as NSString).draw(at: CGPoint(x:28,y:305), withAttributes: [.font:NSFont.systemFont(ofSize:16),.foregroundColor:NSColor.white])
    }
    func record(_ e: NSEvent) {
        let p = convert(e.locationInWindow, from: nil)
        print("event", e.type.rawValue, p.x, p.y + (window!.frame.height - bounds.height)); fflush(stdout)
    }
    override func mouseDown(with event: NSEvent) { record(event) }
    override func mouseUp(with event: NSEvent) { record(event) }
    override func mouseDragged(with event: NSEvent) { record(event) }
    override func rightMouseDown(with event: NSEvent) { record(event) }
    override func rightMouseUp(with event: NSEvent) { record(event) }
    override func scrollWheel(with event: NSEvent) { record(event) }
}
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let window = NSWindow(contentRect: CGRect(x: 30,y: 80,width:640,height:360),styleMask:[.titled,.miniaturizable,.resizable],backing:.buffered,defer:false)
window.title = "Preview Lab"
let pad = Pad(frame: window.contentView!.bounds)
pad.setAccessibilityElement(true); pad.setAccessibilityRole(.group); pad.setAccessibilityLabel("Preview Lab")
window.contentView = pad; window.orderFrontRegardless()
let clock = Timer.scheduledTimer(withTimeInterval: 1.0/15,repeats:true) { _ in pad.tick += 1; pad.needsDisplay = true }
DispatchQueue.main.asyncAfter(deadline: .now()+0.4) {
    print("ready",window.windowNumber,window.frame.width,window.frame.height,window.backingScaleFactor,NSRunningApplication.current.bundleIdentifier ?? "unregistered")
    fflush(stdout)
}
// The qualification driver may change only this disposable window.
var sheet: NSWindow?
let control = ProcessInfo.processInfo.environment["REDEVEN_PREVIEW_FIXTURE_CONTROL"].map { URL(fileURLWithPath: $0) }
let driver = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in
    guard let control, let command = try? String(contentsOf: control, encoding: .utf8) else { return }
    try? FileManager.default.removeItem(at: control)
    switch command {
    case "freeze": clock.invalidate()
    case "sheet":
        let dialog = NSWindow(contentRect: CGRect(x: 0, y: 0, width: 372, height: 184), styleMask: [.titled], backing: .buffered, defer: false)
        dialog.title = "Preview Lab Sheet"
        dialog.backgroundColor = NSColor.systemTeal
        let title = NSTextField(labelWithString: "Preview Lab Sheet")
        title.font = .systemFont(ofSize: 20, weight: .semibold)
        title.textColor = .labelColor; title.sizeToFit(); title.setFrameOrigin(NSPoint(x: 24, y: 120))
        dialog.contentView?.addSubview(title)
        sheet = dialog; window.beginSheet(dialog)
    case "open":
        let dialog = NSOpenPanel()
        dialog.title = "Preview Lab Files"
        dialog.directoryURL = control.deletingLastPathComponent()
        sheet = dialog
        dialog.beginSheetModal(for: window) { _ in }
    case "dismiss":
        if let sheet { if let dialog = sheet as? NSOpenPanel { dialog.cancel(nil) } else { window.endSheet(sheet) } }
        sheet = nil
    case "menu":
        let popup = NSMenu(title: "Preview Lab")
        popup.addItem(withTitle: "Sample", action: nil, keyEquivalent: "")
        DispatchQueue.main.asyncAfter(deadline: .now()+0.8) { popup.cancelTracking() }
        popup.popUp(positioning: nil, at: CGPoint(x: 76, y: 130), in: pad)
    case "minimize": window.miniaturize(nil)
    case "restore": window.deminiaturize(nil); window.orderFrontRegardless()
    case "move": window.setFrameOrigin(NSPoint(x: 97, y: 132))
    case "resize": window.setContentSize(NSSize(width: 720, height: 380))
    case "close": window.close()
    default: return
    }
    print("fixture", command, window.windowNumber, window.frame, window.attachedSheet?.windowNumber ?? 0); fflush(stdout)
}
// Inspect only the helper bundled under this fixture's isolated run.
var decorated = false
let proof = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in
    guard let root = ProcessInfo.processInfo.environment["FLOEGENCE_TEST_ARTIFACTS"],
          let rows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String:Any]],
          let index = rows.firstIndex(where: { ($0[kCGWindowNumber as String] as? NSNumber)?.intValue == window.windowNumber }),
          let rect = rows[index][kCGWindowBounds as String] as? NSDictionary else { return }
    let matches = rows.prefix(index).filter { row in
        guard let pid = (row[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value,
              let other = row[kCGWindowBounds as String] as? NSDictionary, other == rect,
              let path = NSRunningApplication(processIdentifier: pid)?.bundleURL?.path else { return false }
        return path.hasPrefix(root + "/") && path.hasSuffix("/Redeven Desktop Access Dev.app")
    }
    if decorated != !matches.isEmpty {
        decorated = !matches.isEmpty
        print("outline", decorated, matches.count, window.frame, window.isKeyWindow); fflush(stdout)
    }
}
app.run()
