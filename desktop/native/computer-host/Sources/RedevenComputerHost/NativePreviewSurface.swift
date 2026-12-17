import AppKit
import ApplicationServices

// A projection only. Never register the projected sheet as a control target,
// change input coordinates or authorize capture from a matching title alone.
struct NativePreviewSurface {
    let id: CGWindowID
    let bounds: CGRect
    let element: AXUIElement

    func matches(_ other: Self?) -> Bool {
        guard let other else { return false }
        return id == other.id && bounds == other.bounds && CFEqual(element, other.element)
    }

    static func visibleID(pid: pid_t, bounds: CGRect, rows: [[String: Any]]) -> CGWindowID? {
        let surfaces = rows.filter {
            ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == pid &&
            ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0 &&
            ($0[kCGWindowIsOnscreen as String] as? Bool) == true
        }
        return HostApplicationWindows.matchingWindowID(bounds, candidates: surfaces)
    }
}

extension NativeWindow {
    // The same AX element and the same WindowServer surface must both survive.
    // A hidden or ambiguous surface suspends display, without changing the lease.
    func previewSurface() throws -> NativePreviewSurface? {
        try validate()
        guard !isPaused, !app.isHidden, axValue(element, kAXMinimizedAttribute) as? Bool != true,
              let rect = axRect(element), !rect.isEmpty,
              let rows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]],
              NativePreviewSurface.visibleID(pid: app.processIdentifier, bounds: rect, rows: rows) == windowID else { return nil }
        let root = NativePreviewSurface(id: windowID, bounds: rect, element: element)
        let panels = try axChildren(element).filter {
            [kAXSheetRole, "AXPopover"].contains(axString($0, kAXRoleAttribute))
        }
        guard !panels.isEmpty else { return root }
        var owner: pid_t = 0
        guard panels.count == 1, let panel = panels.first,
              AXUIElementGetPid(panel, &owner) == .success, owner == app.processIdentifier,
              let parent = axValue(panel, kAXParentAttribute), CFEqual(parent, element),
              let bounds = axRect(panel), !bounds.isEmpty else { return nil }
        // Some applications draw their sheet inside the document surface.
        guard let id = NativePreviewSurface.visibleID(pid: owner, bounds: bounds, rows: rows) else {
            return rect.contains(bounds) ? root : nil
        }
        guard id != windowID else { return root }
        return NativePreviewSurface(id: id, bounds: bounds, element: panel)
    }
}
