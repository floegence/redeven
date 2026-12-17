import AppKit
import ApplicationServices
import XCTest
@testable import RedevenComputerHost

final class NativePreviewTests: XCTestCase {
    func testOutlineAndPointerPaintOnlyUnoccludedPixels() throws {
        let view = FeedbackView(frame: NSRect(x: 0, y: 0, width: 240, height: 160))
        let pointer = try NativeInput.pointer(at: CGPoint(x: 80, y: 80))
        view.pointer = try XCTUnwrap(NativePointer(pointer, bounds: view.bounds))
        let bitmap = try XCTUnwrap(NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 240, pixelsHigh: 160,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
            bytesPerRow: 0, bitsPerPixel: 0))
        let graphics = try XCTUnwrap(NSGraphicsContext(bitmapImageRep: bitmap))
        func paint() {
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = graphics
            view.draw(view.bounds)
            NSGraphicsContext.restoreGraphicsState()
        }
        func alpha(_ x: Int, _ y: Int) -> CGFloat { bitmap.colorAt(x: x, y: y)?.alphaComponent ?? 0 }
        paint()
        XCTAssertGreaterThan(alpha(2, 80), 0.3)
        XCTAssertGreaterThan((74...102).map { alpha(85, $0) }.max() ?? 0, 0.7)
        XCTAssertEqual(alpha(130, 80), 0)
        view.occluders = [CGRect(x: 0, y: 0, width: 120, height: 160)]
        paint()
        XCTAssertEqual(alpha(2, 80), 0)
        XCTAssertEqual((74...102).map { alpha(85, $0) }.max(), 0)
        XCTAssertGreaterThan(alpha(237, 80), 0.3)
    }

    func testCoordinatesStayInGlobalPointsAcrossDisplays() throws {
        let bounds = CGRect(x: -1600, y: -300, width: 800, height: 600)
        XCTAssertEqual(NativeFeedback.appKitFrame(bounds, primaryHeight: 900), CGRect(x: -1600, y: 600, width: 800, height: 600))
        let p = CGPoint(x: -1400, y: 150)
        for (type, expected) in [(CGEventType.mouseMoved, "move"), (.rightMouseDown, "press"),
                                 (.rightMouseDragged, "drag"), (.rightMouseUp, "release")] {
            let event = try XCTUnwrap(CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: p, mouseButton: .right))
            event.setIntegerValueField(.mouseEventClickState, value: 2)
            let action = try XCTUnwrap(NativePointer(event, bounds: bounds))
            XCTAssertEqual(action.point, CGPoint(x: 0.25, y: 0.75))
            XCTAssertEqual(action.kind, expected)
            XCTAssertEqual(action.button, type == .mouseMoved ? "" : "right")
            XCTAssertEqual(action.count, type == .mouseMoved ? 0 : 2)
            event.location = CGPoint(x: bounds.maxX, y: bounds.maxY)
            XCTAssertNil(NativePointer(event, bounds: bounds))
        }
        let key = try XCTUnwrap(CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true))
        key.location = p
        XCTAssertNil(NativePointer(key, bounds: bounds))
    }

    func testViewportSurvivesOnlyMovesOfSameSurface() {
        let app = NSRunningApplication.current, element = AXUIElementCreateApplication(getpid())
        let window = NativeWindow(app: app, application: element, element: element, windowID: 1)
        let rect = CGRect(x: 1, y: 12, width: 300, height: 300)
        let root = window.viewport(rect)
        XCTAssertEqual(root, window.viewport(rect.offsetBy(dx: 800, dy: -200)))
        let sheet = window.viewport(rect, surface: 2)
        XCTAssertNotEqual(root, sheet)
        XCTAssertNotEqual(root, window.viewport(rect))
        let previous = window.viewport(rect)
        window.resetViewport()
        XCTAssertNotEqual(previous, window.viewport(rect))
        let clipped = NativePreviewSurface(id: 1, bounds: CGRect(x: 0, y: 0, width: 94, height: 379), element: element)
        let restored = NativePreviewSurface(id: 1, bounds: rect, element: element)
        XCTAssertFalse(window.admitVisibleSurface(clipped))
        XCTAssertFalse(window.admitVisibleSurface(restored))
        XCTAssertTrue(window.admitVisibleSurface(restored))
        XCTAssertNotEqual(window.viewport(rect), window.viewport(rect.insetBy(dx: 1, dy: 1)))
    }

    func testRejectsIDReuseAndAmbiguousWindowOwners() {
        let bounds = CGRect(x: 40, y: 80, width: 900, height: 512)
        func row(_ pid: Int, _ id: Int, _ visible: Bool = true) -> [String: Any] {
            [kCGWindowOwnerPID as String: pid, kCGWindowNumber as String: id, kCGWindowLayer as String: 0,
             kCGWindowBounds as String: bounds.dictionaryRepresentation, kCGWindowIsOnscreen as String: visible]
        }
        XCTAssertEqual(NativePreviewSurface.visibleID(pid: 8, bounds: bounds, rows: [row(8, 41), row(7, 42)]), 41)
        for rows in [[row(7, 41)], [row(8, 41, false)], [row(8, 41), row(8, 42)]] {
            XCTAssertNil(NativePreviewSurface.visibleID(pid: 8, bounds: bounds, rows: rows))
        }
        let root = NativePreviewSurface(id: 41, bounds: bounds, element: AXUIElementCreateApplication(7))
        XCTAssertFalse(root.matches(NativePreviewSurface(id: 41, bounds: bounds, element: AXUIElementCreateApplication(8))))
    }

    func testDevicePixelsAreNeverUpscaledOrUnbounded() throws {
        guard #available(macOS 14, *) else { throw XCTSkip("ScreenCaptureKit sample buffer requires macOS 14") }
        let source = CGSize(width: 1280, height: 784)
        XCTAssertEqual(NativePreview.dimensions(source: source, limit: CGSize(width: 4096, height: 4096)), source)
        XCTAssertEqual(NativePreview.dimensions(source: source, limit: CGSize(width: 640, height: 440)), CGSize(width: 640, height: 392))
        XCTAssertNil(NativePreview.dimensions(source: source, limit: .zero))
        XCTAssertNil(NativePreview.dimensions(source: source, limit: CGSize(width: 4097, height: 440)))
    }
}
