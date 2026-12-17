import AppKit
import CoreImage
import CoreMedia
import Metal
import ScreenCaptureKit

// Exactly one authorized, desktop-independent window per request. A pull is
// deliberately one-shot: no capture continues behind a hidden or blocked UI.
@available(macOS 14.0, *)
final class NativePreview {
    static let shared = NativePreview()
    private let queue: MTLCommandQueue
    private let context: CIContext
    private let rgb = CGColorSpace(name: CGColorSpace.sRGB)!
    private init?() {
        guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue() else { return nil }
        self.queue = queue
        context = CIContext(mtlCommandQueue: queue, options: [.cacheIntermediates: false, .useSoftwareRenderer: false])
    }
    struct Frame {
        let bytes: Data
        let width, height: Int
        let gpuMS: Double
    }
    static func dimensions(source: CGSize, limit: CGSize) -> CGSize? {
        guard source.width.isFinite, source.height.isFinite, source.width >= 1, source.height >= 1,
              (1...4096).contains(limit.width), (1...4096).contains(limit.height) else { return nil }
        let factor = min(limit.width / source.width, limit.height / source.height, 1)
        return CGSize(width: max(1, floor(source.width * factor)), height: max(1, floor(source.height * factor)))
    }
    private final class Result: @unchecked Sendable {
        let done = DispatchSemaphore(value: 0)
        let deadline = DispatchTime.now() + 1
        var expired: Bool { DispatchTime.now() >= deadline }
        var image: CVPixelBuffer?
        var expected = CGSize.zero
    }
    func frame(window: NativeWindow, surface: NativePreviewSurface, limit: CGSize) throws -> Frame? {
        let pid = window.app.processIdentifier, id = surface.id, bounds = surface.bounds
        guard pid != getpid(), pid != (try NativeScreenCapture.excludedOwner(environment: ProcessInfo.processInfo.environment)),
              CGPreflightScreenCaptureAccess(), AXIsProcessTrusted() else { throw NativeInput.unavailable() }
        let result = Result()
        SCShareableContent.getExcludingDesktopWindows(true, onScreenWindowsOnly: true) { content, _ in
            guard let surface = content?.windows.first(where: { $0.windowID == id && $0.owningApplication?.processID == pid }),
                  surface.frame.equalTo(bounds), !result.expired else { result.done.signal(); return }
            let filter = SCContentFilter(desktopIndependentWindow: surface)
            let scale = CGFloat(filter.pointPixelScale)
            let pixels = CGSize(width: bounds.width * scale, height: bounds.height * scale)
            guard let size = Self.dimensions(source: pixels, limit: limit) else { result.done.signal(); return }
            result.expected = size
            let config = SCStreamConfiguration()
            config.width = Int(size.width); config.height = Int(size.height)
            config.showsCursor = false; config.ignoreShadowsSingleWindow = true
            config.pixelFormat = kCVPixelFormatType_32BGRA
            if #available(macOS 14.2, *) { config.includeChildWindows = false }
            SCScreenshotManager.captureSampleBuffer(contentFilter: filter, configuration: config) { buffer, _ in
                if let buffer { result.image = CMSampleBufferGetImageBuffer(buffer) }
                result.done.signal()
            }
        }
        guard result.done.wait(timeout: result.deadline) == .success else {
            throw HostFailure(code: "FRAME_UNAVAILABLE", message: "Window capture timed out.")
        }
        try execution.check(); try window.validate()
        guard let buffer = result.image else { return nil }
        let width = CVPixelBufferGetWidth(buffer), height = CVPixelBufferGetHeight(buffer)
        guard abs(width - Int(result.expected.width)) <= 1, abs(height - Int(result.expected.height)) <= 1 else {
            throw HostFailure(code: "FRAME_UNAVAILABLE", message: "Window capture size changed.")
        }
        guard width <= Int(limit.width), height <= Int(limit.height), CVPixelBufferGetIOSurface(buffer) != nil else { return nil }
        let descriptor = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: width, height: height, mipmapped: false)
        descriptor.storageMode = .private; descriptor.usage = [.shaderWrite, .shaderRead, .renderTarget]
        guard let texture = queue.device.makeTexture(descriptor: descriptor), let command = queue.makeCommandBuffer() else { return nil }
        // Flatten transparency against the viewer matte on Metal. Keep raw
        // pixels out of the CPU and the JSON control channel.
        let source = CIImage(cvPixelBuffer: buffer)
        let matte = CIImage(color: CIColor(red: 0.09, green: 0.11, blue: 0.14)).cropped(to: source.extent)
        context.render(source.composited(over: matte), to: texture, commandBuffer: command, bounds: source.extent, colorSpace: rgb)
        command.commit(); command.waitUntilCompleted()
        guard command.status == .completed, let image = CIImage(mtlTexture: texture, options: [.colorSpace: rgb]),
              let data = context.jpegRepresentation(of: image, colorSpace: rgb, options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.86]),
              !data.isEmpty, data.count <= 10 << 20 else { return nil }
        return Frame(bytes: data, width: width, height: height, gpuMS: max(0, command.gpuEndTime - command.gpuStartTime) * 1000)
    }
}
