import SwiftUI
import WatchKit

// The two personal-best moments (Shared/Records.swift has the rules). Everything moves on
// one clock that starts when he can see it, plays once and rests on the final frame.

private typealias K = MomentClock

/// Runs `content` with the seconds since it came up, then stops at the last frame.
private struct Clocked<Content: View>: View {
    var length: Double
    var take = 0
    @ViewBuilder var content: (Double) -> Content
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.isLuminanceReduced) private var down
    @Environment(\.scenePhase) private var phase
    @State private var from: Date?
    @State private var over = false

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 60, paused: over || still || down || from == nil)) { c in
            content(FixtureText.at ?? (still || down || over ? length : from.map { min(length, max(0, c.date.timeIntervalSince($0))) } ?? 0))
        }
        .task(id: "\(take)\(phase == .active)") {
            // put away before it played: it waits for him
            guard phase == .active || FixtureText.at != nil, !over || take > 0 else { return }
            from = .now
            over = false
            try? await Task.sleep(for: .seconds(length))
            if !Task.isCancelled { over = true }
        }
    }
}

/// A burst from one point: thrown up and out, then falling. The same every time, so a
/// photograph can be compared with the last one.
private func sparks(_ g: GraphicsContext, from p: CGPoint, t: Double, c: RGB, n: Int = 42) {
    guard t > 0, t < K.sparks else { return }
    for i in 0..<n {
        func r(_ k: Double) -> Double { let v = sin(Double(i) * 127.1 + k * 311.7) * 43758.5453; return v - v.rounded(.down) }
        let a = -Double.pi / 2 + (r(1) - 0.5) * 4.4, v = 60 + 130 * r(2), life = 0.75 + 0.7 * r(3)
        guard t < life else { continue }
        let drag = (1 - exp(-2.6 * t)) / 2.6
        let x = p.x + cos(a) * v * drag, y = p.y + sin(a) * v * drag + 62 * t * t
        let s = (1.9 + 2.6 * r(4)) * (1 - 0.5 * t / life)
        var h = g
        h.translateBy(x: x, y: y)
        h.rotate(by: .radians(r(5) * 6 + t * (r(6) - 0.5) * 14))
        h.opacity = 1 - pow(t / life, 3)
        h.fill(Path(roundedRect: CGRect(x: -s / 2, y: -s * 0.9, width: s, height: s * 1.8), cornerRadius: s * 0.3), with: .color(r(7) > 0.6 ? c.mix(0.4, RGB(0xffffff)).color : c.color))
    }
}

/// `.nv-rec-up`: how far past.
private struct Rise: View {
    var by: Double
    var c: RGB
    var body: some View {
        Text("+\(GymFmt.kg(by)) kg").font(.ui(13, .bold)).monospacedDigit().foregroundStyle(.white).lineLimit(1).fixedSize()
            .padding(.horizontal, 8).frame(height: 21)
            .background(Capsule().fill(c.color.opacity(0.22))).overlay(Capsule().strokeBorder(c.color.opacity(0.55), lineWidth: 1))
    }
}

// MARK: the set that beats his best

/// "New best pace", in the muscle's own colour. Gold waits for the Mac.
struct PaceView: View {
    @Environment(AppModel.self) private var model
    var p: Pace
    static let length = 0.75 + MomentClock.sparks   // until the last spark is down

    var body: some View {
        let hue = Muscle.hue(p.lift.muscle)
        Clocked(length: Self.length) { t in
            let roll = K.out(t, 0.12, 0.75), land = K.span(t, 0.75, 0.9)
            ZStack(alignment: .topLeading) {
                RadialGradient(colors: [hue.color.opacity(0.42), .clear], center: UnitPoint(x: 0.68, y: 0.38), startRadius: 0, endRadius: 120)
                    .opacity(K.keys(t, [(0, 0), (0.75, 0.6), (0.9, 1.2), (1.5, 0.7)]))
                Hero(lift: p.lift, level: 1, moving: false, flare: true)
                Canvas { g, _ in sparks(g, from: CGPoint(x: 128, y: 100 * Screen.k), t: t - 0.75, c: hue) }
                VStack(alignment: .leading, spacing: 5) {
                    Image(systemName: "star.fill").font(.system(size: 19)).foregroundStyle(hue.color)
                        .scaleEffect(K.keys(t, [(0, 0.5), (0.22, 1.2), (0.4, 1)])).rotationEffect(.degrees(K.keys(t, [(0, -60), (0.4, 0)]))).opacity(K.span(t, 0, 0.12))
                    Text("New best pace").font(.ui(18, .bold)).tracking(-0.36).lineHeight(.exact(points: 19)).lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true).frame(width: 86, alignment: .leading)
                        .shadow(color: .black.opacity(0.7), radius: 4, y: 1)
                }
                .at(14, 34)
                HStack(alignment: .firstTextBaseline, spacing: 3) {
                    Text(GymFmt.kg(p.previous + (p.value - p.previous) * roll)).font(.ui(46, .bold)).tracking(-1.6).monospacedDigit()
                        .scaleEffect(1 + 0.1 * sin(.pi * land), anchor: .bottomLeading)
                    Text("kg").font(.ui(15, .semibold)).foregroundStyle(Tone.t2(hue))
                }
                .lineLimit(1).fixedSize().frame(height: 46).shadow(color: .black.opacity(0.75), radius: 7, y: 2).at(14, 106)
                Text(p.heaviest ? "Heaviest yet" : "Est. 1-rep max").font(.ui(13, .semibold)).foregroundStyle(Tone.t2(hue)).line(16).at(15, 152)
                Rise(by: p.rise, c: hue).scaleEffect(K.keys(t, [(0.85, 0.6), (1.02, 1.12), (1.15, 1)]), anchor: .trailing).opacity(K.span(t, 0.85, 0.95))
                    .frame(width: 184, alignment: .trailing).at(0, 149)
                if p.history.isEmpty {
                    Text("Was \(GymFmt.kg(p.previous)) kg").font(.ui(13, .medium)).foregroundStyle(Tone.t3(hue)).line(16).at(15, 178)
                } else {
                    BestLine(points: p.history + [p.value], t: K.out(t, 0.8, 1.3), c: hue).frame(width: 168, height: 26).at(15, 177)
                }
                Text("Counts once you save").font(.ui(12, .medium)).foregroundStyle(Tone.t3(hue)).line(14).frame(maxWidth: .infinity).at(0, 214)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { model.paceSeen() }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("New best pace, \(p.lift.name). \(GymFmt.kg(p.value)) kilograms\(p.heaviest ? "" : ", estimated one-rep max"), \(GymFmt.kg(p.rise)) more than before. Counts once you save.")
        .accessibilityAddTraits(.isButton)
    }
}

/// His last sessions on this lift, and today's point rising off the end.
private struct BestLine: View {
    var points: [Double]
    var t: Double
    var c: RGB
    var body: some View {
        Canvas { g, size in
            let lo = points.min() ?? 0, hi = points.max() ?? 1, n = max(1, points.count - 1)
            func at(_ i: Int) -> CGPoint {
                CGPoint(x: 4 + CGFloat(i) * (size.width - 8) / CGFloat(n), y: size.height - 4 - CGFloat((points[i] - lo) / max(0.1, hi - lo)) * (size.height - 8))
            }
            var old = Path()
            for i in 0..<n { if i == 0 { old.move(to: at(i)) } else { old.addLine(to: at(i)) } }
            g.stroke(old, with: .color(.white.opacity(0.35)), style: StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round))
            let a = at(n - 1), b = at(n), tip = CGPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t)
            var new = Path(); new.move(to: a); new.addLine(to: tip)
            g.stroke(new, with: .color(c.color), style: StrokeStyle(lineWidth: 3, lineCap: .round))
            g.fill(Path(ellipseIn: CGRect(x: tip.x - 4, y: tip.y - 4, width: 8, height: 8)), with: .color(c.color))
        }
    }
}

// MARK: the record, confirmed

/// Gold, one lift at a time, and it stays until he moves on.
struct RecordsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var phase
    /// handed in, not read from the model: this is still drawn, fading, after the list is emptied
    var all: [Record]
    @State private var i = 0
    @State private var take = 0
    private let gold = Nova.gold

    var body: some View {
        let r = all[min(i, all.count - 1)], c = MomentClock.of(r.moment)
        ZStack(alignment: .topLeading) {
            SlantTint(c: gold)
            Clocked(length: c.peak + K.sparks, take: take) { t in Moment(r: r, t: t, peak: c.peak) }
                .id(i)
                .contentShape(Rectangle())
                .onTapGesture { take += 1 }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(r.head). \(r.line).\(r.previous.map { " Your old best was \(GymFmt.kg($0)) kilograms." } ?? "")")
                .accessibilityHint("Tap to play it again")
            if all.count > 1 { Text("\(min(i + 1, all.count)) of \(all.count)").font(.ui(13, .semibold)).foregroundStyle(Tone.t2(gold)).line(16).at(20, 13) }
            Button { if i + 1 < all.count { withAnimation(.smooth(duration: 0.3)) { i += 1; take = 0 } } else { model.recordsSeen() } } label: {
                Text(i + 1 < all.count ? "Next" : "Nice").font(.ui(16, .semibold)).foregroundStyle(gold.mix(0.18, RGB(0x05070d)).color)
                    .frame(maxWidth: .infinity).frame(height: 38).background(Capsule().fill(gold.color)).contentShape(Capsule())
            }
            .buttonStyle(PressScale()).padding(10).frame(maxHeight: .infinity, alignment: .bottom)
        }
        .foregroundStyle(.white)
        .screenFrame()
        .task(id: "\(i).\(take).\(phase == .active)") {
            guard phase == .active, !model.isFixture else { return }
            let w = WKInterfaceDevice.current()
            if r.moment == "stack" {   // the pin comes out
                try? await Task.sleep(for: .seconds(0.18))
                if Task.isCancelled { return }
                w.play(.click)
                try? await Task.sleep(for: .seconds(c.peak - 0.18))
            } else { try? await Task.sleep(for: .seconds(c.peak)) }
            if !Task.isCancelled { w.play(.success) }
        }
    }
}

private struct Moment: View {
    var r: Record
    var t: Double
    var peak: Double
    private let gold = Nova.gold
    private let plate = RGB(0x2f3036), plateEdge = RGB(0x4a4b52), metal = RGB(0x6a6d76), metal2 = RGB(0x8e919b)

    var body: some View {
        ZStack(alignment: .topLeading) {
            Canvas { g, _ in
                var h = g
                h.scaleBy(x: 1, y: Screen.k)
                switch r.moment {
                case "stack": stack(h)
                case "barbell": barbell(h)
                default: trophy(h)
                }
                sparks(h, from: r.moment == "barbell" ? CGPoint(x: landing, y: 64) : CGPoint(x: 54, y: 84), t: t - peak, c: gold)
            }
            if r.moment == "barbell" { across.at(0, 98) } else { beside.at(r.moment == "stack" ? 113 : 106, 40) }
            VStack(spacing: 2) {
                Text(r.head).font(.ui(17, .bold)).tracking(-0.3).foregroundStyle(gold.color)
                    .scaleEffect(K.keys(t, [(peak, 1.14), (peak + 0.17, 0.99), (peak + 0.28, 1)])).opacity(K.span(t, peak, peak + 0.15))
                Text(r.line).font(.ui(12.5, .semibold)).monospacedDigit().minimumScaleFactor(0.75)
            }
            .lineLimit(1).frame(width: 178).at(10, 151)
        }
    }

    // the old best drops away and the new one is stamped; the trophy counts up to it
    private var counts: Bool { r.moment == "trophy" }
    private func number(_ size: Double, _ a: Alignment) -> some View {
        let up = K.out(t, 0, 0.65), shown = counts ? (r.previous.map { $0 + (r.value - $0) * up } ?? r.value) : r.value
        let bump = K.keys(t, [(peak, 1), (peak + 0.1, 1.08), (peak + 0.26, 1)]), stamp = K.keys(t, [(peak, 1.45), (peak + 0.17, 0.96), (peak + 0.3, 1)])
        return ZStack(alignment: a) {
            if !counts, let was = r.previous {
                let gone = K.span(t, peak - 0.1, peak + 0.08)
                Text(GymFmt.kg(was)).opacity(1 - gone).offset(y: 12 * gone).foregroundStyle(.white.opacity(0.6))
            }
            Text(GymFmt.kg(shown)).scaleEffect(counts ? bump : stamp, anchor: a == .center ? .center : .leading).opacity(counts ? 1 : K.span(t, peak, peak + 0.12))
        }
        .font(.ui(size, .bold)).tracking(size * -0.035).monospacedDigit().lineLimit(1).fixedSize().frame(height: size)
    }
    private func size(_ short: Double) -> Double { GymFmt.kg(r.value).count > 4 ? short * 0.74 : GymFmt.kg(r.value).count > 3 ? short * 0.88 : short }
    private var unit: String { r.estimated ? "est. 1-rep max" : r.reps.map { "kg × \($0)" } ?? "kg" }
    @ViewBuilder private var was: some View {
        if let p = r.previous { Text("was \(GymFmt.kg(p))").font(.ui(12.5, .medium)).foregroundStyle(Tone.t2(gold)).monospacedDigit() }
    }
    @ViewBuilder private var rise: some View {
        if let d = r.rise, d > 0 { Rise(by: d, c: gold).opacity(K.span(t, peak + 0.12, peak + 0.3)).offset(y: 6 * (1 - K.out(t, peak + 0.12, peak + 0.38))) }
    }
    private var beside: some View {
        VStack(alignment: .leading, spacing: 3) {
            was
            number(size(42), .leading)
            Text(unit).font(.ui(r.estimated ? 11.5 : 14, .semibold)).foregroundStyle(Tone.t2(gold)).lineLimit(1).fixedSize()
            rise.padding(.top, 3)
        }
        .frame(width: 88, height: 104, alignment: .leading)
    }
    private var across: some View {
        VStack(spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                number(34, .center)
                Text(unit).font(.ui(14, .semibold)).foregroundStyle(Tone.t2(gold))
            }
            .frame(height: 30)
            HStack(spacing: 7) { was; rise }.frame(height: 20)
        }
        .frame(width: 198)
    }

    // MARK: the pin in the stack

    /// The window follows the pin down, so the plates it passes are seen going by.
    private func stack(_ g: GraphicsContext) {
        let drop = Double(max(1, r.drop ?? 1)), labels = r.plates ?? [], pitch = 21.0, high = 18.0, mid = 86.0
        let pin = 4.0, at = K.keys(t, [(0.19, pin - drop), (0.49, pin)]), out = K.keys(t, [(0, 0), (0.19, 9), (0.49, 9), (0.75, 0)])
        let lit = K.span(t, peak, peak + 0.26), rep = K.keys(t, [(1.0, 0), (1.27, -9), (1.6, 0)])
        func y(_ i: Double) -> Double { mid + (i - at) * pitch - high / 2 }
        var w = g
        w.clipToLayer { m in m.fill(Path(CGRect(x: 0, y: 30, width: 104, height: 116)), with: .linearGradient(Gradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.16), .init(color: .black, location: 0.84), .init(color: .clear, location: 1)]), startPoint: CGPoint(x: 0, y: 30), endPoint: CGPoint(x: 0, y: 146))) }
        for x in [14.0, 90] { w.fill(Path(roundedRect: CGRect(x: x, y: 24, width: 3, height: 128), cornerRadius: 1.5), with: .color(.white.opacity(0.18))) }
        for i in -3...11 {
            let lifted = Double(i) <= pin, new = lifted && Double(i) > pin - drop
            let box = CGRect(x: 19, y: y(Double(i)) + (lifted ? rep : 0), width: 69, height: high), path = Path(roundedRect: box, cornerRadius: 3.5)
            w.fill(path, with: .color(plate.color))
            w.stroke(path, with: .color(plateEdge.color), lineWidth: 0.8)
            if lifted {
                var l = w
                l.opacity = lit * (new ? 1 : 0.34)
                if new { l.addFilter(.shadow(color: gold.color.opacity(0.7), radius: 5)) }
                l.fill(path, with: .color(gold.color))
            }
            w.fill(Path(ellipseIn: CGRect(x: 77, y: box.midY - 2.3, width: 4.6, height: 4.6)), with: .color(.black.opacity(0.7)))
            if labels.indices.contains(i), !labels[i].isEmpty {
                let ink: Color = new && lit > 0.5 ? gold.mix(0.18, RGB(0x05070d)).color : .white.opacity(0.72)
                w.draw(Text(labels[i]).font(.ui(12, .bold)).foregroundStyle(ink), at: CGPoint(x: 26, y: box.midY), anchor: .leading)
            }
        }
        // the pin, over the plates and never faded
        let py = y(at) + high / 2 + rep
        g.fill(Path(roundedRect: CGRect(x: 68 + out, y: py - 1.6, width: 25, height: 3.2), cornerRadius: 1.6), with: .color(.white))
        g.fill(Path(ellipseIn: CGRect(x: 89 + out, y: py - 5, width: 10, height: 10)), with: .color(.white))
    }

    // MARK: the plate on the sleeve

    private static let sizes: [Double: (Double, Double)] = [25: (14, 68), 20: (13, 68), 15: (12, 60), 10: (11, 52), 5: (8, 39), 2.5: (6, 30), 1.25: (5, 25)]
    /// Where the new plate comes to rest.
    private var landing: Double { 53 + (r.old ?? [20]).reduce(0) { $0 + (Self.sizes[$1]?.0 ?? 13) + 1.5 } + 4 }

    private func barbell(_ g: GraphicsContext) {
        let cy = 64.0, draw = Self.sizes
        func box(_ x: Double, _ w: Double, _ h: Double, _ r: Double = 2) -> Path { Path(roundedRect: CGRect(x: x, y: cy - h / 2, width: w, height: h), cornerRadius: r) }
        g.fill(box(-4, 50, 5, 1), with: .color(.white.opacity(0.3)))
        g.fill(box(44, 8, 18), with: .color(metal2.color))
        g.fill(box(51, 132, 8, 1.5), with: .color(metal.color))
        var x = 53.0
        let knock = K.keys(t, [(0.52, 0), (0.57, -2.5), (0.68, 0)])
        var last = 68.0
        for w in r.old ?? [20] {
            let (pw, ph) = draw[w] ?? (13, 68), p = box(x + knock, pw, ph, 2.5)
            g.fill(p, with: .color(plate.color)); g.stroke(p, with: .color(plateEdge.color), lineWidth: 0.8)
            x += pw + 1.5; last = ph
        }
        let big = (r.side ?? 0) >= 5, nw = big ? 9.0 : 7, nh = big ? 42.0 : 34
        let on = K.keys(t, [(0, 120), (0.46, -1.5), (0.52, 0)])
        var n = g
        n.opacity = K.span(t, 0, 0.14)
        n.addFilter(.shadow(color: gold.color.opacity(0.75), radius: 6))
        n.fill(box(x + on, nw, nh, 2.5), with: .color(gold.color))
        g.draw(Text(r.sideLabel ?? "").font(.ui(12.5, .bold)).foregroundStyle(gold.color.opacity(K.span(t, 0.3, 0.52))), at: CGPoint(x: x + nw / 2 + on, y: cy - max(nh, last) / 2 - 2), anchor: .bottom)
        let c = x + nw + 1.5 + K.keys(t, [(0.6, 90), (0.8, -1), (0.88, 0)])
        g.fill(box(c, 11, 17), with: .color(metal2.color))
        g.fill(Path(roundedRect: CGRect(x: c + 4, y: cy - 16, width: 3.4, height: 10), cornerRadius: 1.5), with: .color(metal2.color))
    }

    // MARK: the trophy

    private func trophy(_ g: GraphicsContext) {
        let at = CGPoint(x: 54, y: 84), glow = K.keys(t, [(0.48, 0), (0.75, 1), (1.23, 0.55)])
        g.fill(Path(ellipseIn: CGRect(x: at.x - 60, y: at.y - 60, width: 120, height: 120)), with: .radialGradient(Gradient(colors: [gold.color.opacity(0.5 * glow), .clear]), center: at, startRadius: 0, endRadius: 60))
        let b = K.span(t, 0.56, 1.18)
        if b > 0, b < 1 {
            for i in 0..<12 {
                let a = (Double(i) * 30 + 15) * .pi / 180, e = 0.72 + 0.44 * (1 - pow(1 - b, 3)), r0 = 42 * e, r1 = (i % 2 == 0 ? 56 : 51) * e
                var p = Path()
                p.move(to: CGPoint(x: at.x + r0 * cos(a), y: at.y + r0 * sin(a))); p.addLine(to: CGPoint(x: at.x + r1 * cos(a), y: at.y + r1 * sin(a)))
                g.stroke(p, with: .color(gold.color.opacity(b < 0.25 ? b * 4 : 1 - (b - 0.25) / 0.75)), style: StrokeStyle(lineWidth: 2.4, lineCap: .round))
            }
        }
        var c = g
        let s = 1.12 * K.keys(t, [(0.06, 0.86), (0.53, 1.03), (0.66, 1)])
        c.opacity = K.span(t, 0.06, 0.33)
        c.translateBy(x: at.x, y: at.y + K.keys(t, [(0.06, 70), (0.53, -4), (0.66, 0)]))
        c.scaleBy(x: s, y: s)
        c.translateBy(x: -32, y: -38)
        let metal = GraphicsContext.Shading.linearGradient(Gradient(stops: [.init(color: gold.mix(0.5, RGB(0xffffff)).color, location: 0), .init(color: gold.color, location: 0.42), .init(color: gold.mix(0.48, RGB(0)).color, location: 1)]), startPoint: CGPoint(x: 12, y: 0), endPoint: CGPoint(x: 52, y: 0))
        func pt(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: x, y: y) }
        var ears = Path()
        ears.move(to: pt(12, 11)); ears.addLine(to: pt(6.5, 11)); ears.addCurve(to: pt(3.5, 15.5), control1: pt(4.6, 11), control2: pt(3.5, 12.6)); ears.addCurve(to: pt(15, 30), control1: pt(3.5, 23), control2: pt(8, 28.5))
        ears.move(to: pt(52, 11)); ears.addLine(to: pt(57.5, 11)); ears.addCurve(to: pt(60.5, 15.5), control1: pt(59.4, 11), control2: pt(60.5, 12.6)); ears.addCurve(to: pt(49, 30), control1: pt(60.5, 23), control2: pt(56, 28.5))
        c.stroke(ears, with: metal, style: StrokeStyle(lineWidth: 4, lineCap: .round))
        var cup = Path()
        cup.move(to: pt(12, 6)); cup.addLine(to: pt(52, 6)); cup.addLine(to: pt(52, 18)); cup.addCurve(to: pt(32, 45), control1: pt(52, 33), control2: pt(44, 43)); cup.addCurve(to: pt(12, 18), control1: pt(20, 43), control2: pt(12, 33)); cup.closeSubpath()
        c.fill(cup, with: metal)
        c.fill(Path(roundedRect: CGRect(x: 11, y: 4.5, width: 42, height: 4), cornerRadius: 2), with: .color(gold.mix(0.4, RGB(0xffffff)).color))
        var shine = Path()
        shine.move(to: pt(17, 11)); shine.addCurve(to: pt(26, 38.5), control1: pt(17, 25), control2: pt(20.5, 33)); shine.addCurve(to: pt(20.5, 11), control1: pt(22.5, 32.5), control2: pt(20.5, 25)); shine.closeSubpath()
        c.fill(shine, with: .color(.white.opacity(0.42)))
        var bell = Path()
        for (x, a, b) in [(24.5, 21.5, 26.5), (27.5, 19.5, 28.5), (36.5, 19.5, 28.5), (39.5, 21.5, 26.5)] { bell.move(to: pt(x, a)); bell.addLine(to: pt(x, b)) }
        bell.move(to: pt(27.5, 24)); bell.addLine(to: pt(36.5, 24))
        c.stroke(bell, with: .color(gold.mix(0.3, RGB(0x05070d)).color), style: StrokeStyle(lineWidth: 2.2, lineCap: .round))
        var stem = Path()
        stem.move(to: pt(28.5, 45)); stem.addLine(to: pt(35.5, 45)); stem.addLine(to: pt(34.5, 55)); stem.addLine(to: pt(29.5, 55)); stem.closeSubpath()
        c.fill(stem, with: metal)
        c.fill(Path(roundedRect: CGRect(x: 20, y: 55, width: 24, height: 7), cornerRadius: 2), with: metal)
        c.fill(Path(roundedRect: CGRect(x: 15, y: 62, width: 34, height: 10), cornerRadius: 2.5), with: .color(gold.mix(0.35, RGB(0x10131f)).color))
    }
}
