#!/usr/bin/env swift
// 生成 AI 翻译扩展图标：蓝紫渐变圆角方块 + 白色「译」+ AI 星芒
import AppKit

let masterSize = 1024

func drawMaster() -> CGImage {
    let size = CGFloat(masterSize)
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: masterSize,
        pixelsHigh: masterSize,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    let gctx = NSGraphicsContext(bitmapImageRep: rep)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = gctx
    let ctx = gctx.cgContext
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)

    // 圆角方块裁剪
    let radius = size * 0.235
    let rect = CGRect(x: 0, y: 0, width: size, height: size)
    let path = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
    ctx.addPath(path)
    ctx.clip()

    // 蓝 → 靛 → 紫 对角渐变
    let cs = CGColorSpaceCreateDeviceRGB()
    let colors = [
        CGColor(colorSpace: cs, components: [0.38, 0.66, 1.00, 1])!,
        CGColor(colorSpace: cs, components: [0.24, 0.40, 0.96, 1])!,
        CGColor(colorSpace: cs, components: [0.44, 0.26, 0.90, 1])!,
    ] as CFArray
    let grad = CGGradient(colorsSpace: cs, colors: colors, locations: [0, 0.52, 1])!
    ctx.drawLinearGradient(
        grad,
        start: CGPoint(x: size * 0.12, y: size * 0.96),
        end: CGPoint(x: size * 0.9, y: size * 0.04),
        options: []
    )

    // 左上柔光
    let glowColors = [
        CGColor(colorSpace: cs, components: [1, 1, 1, 0.30])!,
        CGColor(colorSpace: cs, components: [1, 1, 1, 0.0])!,
    ] as CFArray
    let glow = CGGradient(colorsSpace: cs, colors: glowColors, locations: [0, 1])!
    ctx.drawRadialGradient(
        glow,
        startCenter: CGPoint(x: size * 0.22, y: size * 0.88),
        startRadius: 0,
        endCenter: CGPoint(x: size * 0.22, y: size * 0.88),
        endRadius: size * 0.72,
        options: []
    )

    // 内描边，增加立体感
    let inset = size * 0.011
    let borderRect = rect.insetBy(dx: inset, dy: inset)
    let borderPath = CGPath(
        roundedRect: borderRect,
        cornerWidth: radius - inset,
        cornerHeight: radius - inset,
        transform: nil
    )
    ctx.addPath(borderPath)
    ctx.setStrokeColor(CGColor(colorSpace: cs, components: [1, 1, 1, 0.24])!)
    ctx.setLineWidth(size * 0.014)
    ctx.strokePath()

    // 主字形「译」
    let fontName = "PingFangSC-Semibold"
    let fontSize = size * 0.52
    let font = NSFont(name: fontName, size: fontSize)
        ?? NSFont.systemFont(ofSize: fontSize, weight: .heavy)
    let shadow = NSShadow()
    shadow.shadowColor = NSColor(calibratedRed: 0.08, green: 0.1, blue: 0.4, alpha: 0.28)
    shadow.shadowOffset = NSSize(width: 0, height: -size * 0.012)
    shadow.shadowBlurRadius = size * 0.025
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: NSColor.white,
        .shadow: shadow,
    ]
    let str = "译" as NSString
    let sz = str.size(withAttributes: attrs)
    str.draw(
        at: NSPoint(x: (size - sz.width) / 2 - size * 0.006,
                    y: (size - sz.height) / 2 - size * 0.01),
        withAttributes: attrs
    )

    // 右上四角星芒（AI 点缀）
    func sparkle(center: CGPoint, radius r: CGFloat, alpha: CGFloat) {
        let p = CGMutablePath()
        let top = CGPoint(x: center.x, y: center.y + r)
        let right = CGPoint(x: center.x + r, y: center.y)
        let bottom = CGPoint(x: center.x, y: center.y - r)
        let left = CGPoint(x: center.x - r, y: center.y)
        p.move(to: top)
        p.addQuadCurve(to: right, control: center)
        p.addQuadCurve(to: bottom, control: center)
        p.addQuadCurve(to: left, control: center)
        p.addQuadCurve(to: top, control: center)
        p.closeSubpath()
        ctx.addPath(p)
        ctx.setFillColor(CGColor(colorSpace: cs, components: [1, 1, 1, alpha])!)
        ctx.fillPath()
    }
    sparkle(center: CGPoint(x: size * 0.78, y: size * 0.775), radius: size * 0.088, alpha: 1.0)
    sparkle(center: CGPoint(x: size * 0.875, y: size * 0.645), radius: size * 0.035, alpha: 0.92)

    NSGraphicsContext.restoreGraphicsState()
    return rep.cgImage!
}

func writePNG(_ image: CGImage, px: Int, to path: String) {
    let cs = CGColorSpaceCreateDeviceRGB()
    let ctx = CGContext(
        data: nil,
        width: px,
        height: px,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    ctx.interpolationQuality = .high
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: px, height: px))
    let out = ctx.makeImage()!
    let rep = NSBitmapImageRep(cgImage: out)
    guard let png = rep.representation(using: .png, properties: [:]) else {
        FileHandle.standardError.write("生成失败\n".data(using: .utf8)!)
        exit(1)
    }
    try! png.write(to: URL(fileURLWithPath: path))
    print("已生成 \(path) (\(px)x\(px))")
}

let dir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "."
let master = drawMaster()
for px in [16, 32, 48, 128] {
    writePNG(master, px: px, to: "\(dir)/icon\(px).png")
}
