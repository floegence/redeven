import AppKit
import CoreGraphics

// Explicit, foreground-only acceptance. Never deliver input to another app.
let args = CommandLine.arguments
let pid = Int32(args[1])!
let (x, y, endX, endY) = (Double(args[2])!, Double(args[3])!, Double(args[4])!, Double(args[5])!)
guard CGPreflightPostEventAccess() else { fatalError("Native pointer access unavailable") }
let source = CGEventSource(stateID: .hidSystemState)
func post(_ type: CGEventType, _ point: CGPoint) {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], 0) as? [[String: Any]]
    let hit = windows?.first { window in
        guard window[kCGWindowLayer as String] as? Int == 0,
              let dict = window[kCGWindowBounds as String] as? NSDictionary,
              let bounds = CGRect(dictionaryRepresentation: dict) else { return false }
        return bounds.contains(point)
    }
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
          hit?[kCGWindowOwnerPID as String] as? Int32 == pid else { fatalError("Test window is not the input target") }
    CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: .left)!.post(tap: .cghidEventTap)
}
post(.mouseMoved, CGPoint(x: x, y: y))
usleep(20000)
post(.leftMouseDown, CGPoint(x: x, y: y))
for step in 1...6 {
    usleep(9000)
    post(.leftMouseDragged, CGPoint(x: x + (endX - x) * Double(step) / 6, y: y + (endY - y) * Double(step) / 6))
}
post(.leftMouseUp, CGPoint(x: endX, y: endY))
