import CoreGraphics
import Foundation
import ImageIO
import Observation
import SwiftUI

// The figure that performs the lift (mockup 153). The pictures are Nova's own 3D figure,
// photographed by tools/wrist/render.mjs: a grid of poses, and the order that plays them
// as one rep at 30 a second. Two layers, because the muscle's light rises set by set.

/// One lift's poses, decoded. `order` is a pose for every thirtieth of a second.
struct Reel: @unchecked Sendable {
    var base: [CGImage]
    var glow: [CGImage]
    var order: [Int]
}

private struct FigureEntry: Decodable, Sendable { var frames: Int?; var order: [Int]? }

@MainActor @Observable
final class Figures {
    static let shared = Figures()
    static let perSecond = 30.0

    private(set) var reels: [String: Reel] = [:]
    @ObservationIgnored private var asked: Set<String> = []
    @ObservationIgnored private var small: [String: CGImage] = [:]
    @ObservationIgnored private let book: [String: FigureEntry] = {
        guard let u = Bundle.main.url(forResource: "figures", withExtension: "json"), let d = try? Data(contentsOf: u) else { return [:] }
        return (try? JSONDecoder().decode([String: FigureEntry].self, from: d)) ?? [:]
    }()

    func has(_ id: String?) -> Bool { id.map { book[$0] != nil } ?? false }

    /// This lift's and the next one's, and no more: a lift is about 20 MB once decoded.
    func want(_ ids: [String?]) {
        let keep = Set(ids.compactMap { $0 }.filter { book[$0]?.order != nil })
        for id in reels.keys where !keep.contains(id) { reels[id] = nil }
        asked = asked.intersection(keep)
        for id in keep where reels[id] == nil && !asked.contains(id) {
            asked.insert(id)
            let e = book[id]!
            Task {
                let r = await Self.load(id, frames: e.frames ?? 0, order: e.order ?? [])
                if asked.contains(id), let r { reels[id] = r }
            }
        }
    }

    func drop() { reels = [:]; asked = [] }

    /// A single small picture, kept once read.
    func still(_ name: String) -> CGImage? {
        if let i = small[name] { return i }
        guard let i = Self.read(name) else { return nil }
        small[name] = i
        return i
    }

    private nonisolated static func read(_ name: String) -> CGImage? {
        guard let u = Bundle.main.url(forResource: name, withExtension: "heic"), let s = CGImageSourceCreateWithURL(u as CFURL, nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(s, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
    }

    @concurrent private nonisolated static func load(_ id: String, frames: Int, order: [Int]) async -> Reel? {
        guard frames > 0, order.allSatisfy({ (0..<frames).contains($0) }), let b = read("\(id)-base"), let g = read("\(id)-glow") else { return nil }
        let base = cells(b, frames), glow = cells(g, frames)
        return base.count == frames && glow.count == frames ? Reel(base: base, glow: glow, order: order) : nil
    }

    /// Each pose in its own bitmap, so drawing one never touches the whole sheet.
    private nonisolated static func cells(_ sheet: CGImage, _ n: Int) -> [CGImage] {
        let side = sheet.width / 5
        return (0..<n).compactMap { i in
            guard let part = sheet.cropping(to: CGRect(x: i % 5 * side, y: i / 5 * side, width: side, height: side)),
                  let c = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                    bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return nil }
            c.draw(part, in: CGRect(x: 0, y: 0, width: side, height: side))
            return c.makeImage()
        }
    }
}

/// `.fig`: the body, and the light of the muscle it is working.
struct FigureView: View {
    var lift: Lift
    var level: Double
    var moving = true
    var flare = false
    @State private var began = Date.now
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private var hue: RGB { Muscle.field(lift.muscle).lit }

    var body: some View {
        Group {
            if let id = lift.figure, Figures.shared.has(id) {
                if let r = Figures.shared.reels[id] {
                    let on = moving && !reduceMotion && r.order.count > 1
                    TimelineView(.animation(minimumInterval: 1 / Figures.perSecond, paused: !on)) { t in
                        let n = r.order.count
                        let f = r.order[on ? Int(max(0, t.date.timeIntervalSince(began)) * Figures.perSecond) % n : n * 42 / 100]
                        layers(r.base[f], r.glow[f])
                    }
                } else {
                    layers(Figures.shared.still("\(id)-still-base"), Figures.shared.still("\(id)-still-glow"))
                }
            } else {
                // no right picture of this movement: the body, still, with the muscle lit
                StillBody(muscle: lift.muscle, level: level, flare: flare)
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .allowsHitTesting(false)
        .accessibilityElement()
        .accessibilityLabel("A figure doing a \(lift.title.lowercased())")
    }

    private func layers(_ b: CGImage?, _ g: CGImage?) -> some View {
        ZStack {
            if let b { Image(decorative: b, scale: 1).resizable() }
            if let g { Glow(image: g, hue: hue, level: level, flare: flare) }
        }
    }
}

/// The white mask of a muscle, in its hue, as bright as the sets done.
struct Glow: View {
    var image: CGImage
    var hue: RGB
    var level: Double
    var flare = false
    var body: some View {
        Image(decorative: image, scale: 1).resizable()
            .colorMultiply(hue.color)
            .brightness(flare ? 0.28 : 0)
            .shadow(color: hue.color.opacity(flare ? 1 : 0), radius: flare ? 9 : 0)
            .opacity(flare ? 1 : level)
            .animation(flare ? .easeOut(duration: 0.27) : .easeInOut(duration: 0.6), value: flare)
            .animation(.smooth(duration: 0.9), value: level)
    }
}

/// The standing body from whichever side shows this muscle.
struct StillBody: View {
    var muscle: String?
    var level: Double
    var flare = false
    var body: some View {
        let slug = Muscle.slug(muscle ?? "")
        let side = Figures.shared.has("body-front_\(slug)") && !(["triceps", "calves", "traps"].contains(slug)) ? "front" : Figures.shared.has("body-back_\(slug)") ? "back" : "front"
        ZStack {
            if let b = Figures.shared.still("body-\(side)") { Image(decorative: b, scale: 1).resizable() }
            if Figures.shared.has("body-\(side)_\(slug)"), let g = Figures.shared.still("body-\(side)_\(slug)") {
                Glow(image: g, hue: Muscle.field(muscle).lit, level: level, flare: flare)
            }
        }
    }
}

/// `.bod`: one side of the body, every muscle he has trained lit by its own sets.
struct BodySide: View {
    var side: String
    var session: LiveSession
    var body: some View {
        ZStack {
            if let b = Figures.shared.still("body-\(side)") { Image(decorative: b, scale: 1).resizable() }
            ForEach(Muscle.hue.keys.sorted(), id: \.self) { m in
                let id = "body-\(side)_\(Muscle.slug(m))", v = session.light(m)
                if v > 0, Figures.shared.has(id), let g = Figures.shared.still(id) { Glow(image: g, hue: Muscle.hue(m), level: 0.5 + 0.5 * min(1, v)) }
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}
