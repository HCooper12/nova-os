import SwiftUI
import WatchKit

// The workout on his wrist, as mockup 153 draws it. Pages turn with the crown or a swipe
// (the set, the heart, the body, the lifts); the controls are one swipe right, where
// Apple's Workout app keeps them. Numbers are the mockup's own, on its 198 x 242 screen.

extension View {
    /// A place on the mockup's screen, from its top left.
    func at(_ x: CGFloat, _ y: CGFloat) -> some View { offset(x: x, y: y * Screen.k) }
    /// CSS `line-height: 1`: the text's box is exactly this tall.
    func line(_ h: CGFloat) -> some View { lineLimit(1).fixedSize().frame(height: h) }
}

/// `.bt` as 153 has it: 38 tall, dark glass, or jade for the one that moves him on.
private struct WideButton: View {
    var title: String
    var go = false
    var height: CGFloat = 38
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title).font(.ui(height < 38 ? 15 : 16, .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                .foregroundStyle(go ? RGB(0x03170e).color : .white)
                .frame(maxWidth: .infinity).frame(height: height)
                .background(Capsule().fill(go ? Nova.say.color : RGB(0x7882a0).color.opacity(0.24)))
                .contentShape(Capsule())
        }
        .buttonStyle(PressScale())
    }
}

enum Tone {
    /// `--t2` and `--t3` of this mockup.
    static func t2(_ c: RGB) -> Color { c.mix(0.38, RGB(0xeef1f8)).color }
    static func t3(_ c: RGB) -> Color { c.mix(0.26, RGB(0xa3a9b8)).color }
    static let heart = RGB(0xa493ff)
    static let beads = [RGB(0xff9a5c), RGB(0xffc46b), RGB(0xe8e07a), RGB(0x8fe0a0), RGB(0x5fd0d8)]
    static func effort(_ e: Double) -> RGB { beads[max(0, min(4, Int(10 - e.rounded(.down))))] }
}

/// `.tint`: the screen's colour, falling from the top right.
struct SlantTint: View {
    var c: RGB
    var body: some View {
        ZStack {
            Color.black
            Rectangle().fill(c.color.opacity(0.3)).mask(LinearGradient(stops: [
                .init(color: .black, location: 0), .init(color: .black.opacity(0.28), location: 0.44), .init(color: .clear, location: 0.74),
            ], startPoint: UnitPoint(x: 0.755, y: -0.073), endPoint: UnitPoint(x: 0.245, y: 1.073)))
        }
        .ignoresSafeArea()
    }
}

extension EnvironmentValues {
    /// The wrist is down. Read once at the top: inside a pager watchOS answers for itself.
    @Entry fileprivate var wristDown = false
}

/// The workout, over Nova's own pages.
struct LiveView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.isLuminanceReduced) private var down
    @State private var across = 1
    private var size: CGSize { WKInterfaceDevice.current().screenBounds.size }

    var body: some View {
        ZStack(alignment: .topLeading) {
            SlantTint(c: tint).opacity(down ? 0 : 1).background(.black).animation(.smooth(duration: 0.6), value: tint)
            if let s = model.live {
                // the pages stay as they are underneath, so he comes back to where he was
                pages(s).opacity(covered ? 0 : 1).allowsHitTesting(!covered && model.pace == nil).accessibilityHidden(covered || model.pace != nil)
                if model.gym == .finish {
                    FinishView(s: s).transition(.opacity)
                } else if model.greeting {
                    GreetView(s: s).transition(.opacity)
                } else if model.asking {
                    HealthAskView().transition(.opacity)
                } else if model.idle {
                    StillTrainingView().transition(.opacity)
                } else if takenOver {
                    TakenOverView().transition(.opacity)
                }
                if let p = model.pace, !covered { PaceView(p: p).background { SlantTint(c: Muscle.hue(p.lift.muscle)) }.transition(.opacity) }
                HeartBadge().opacity(showsBadge ? 1 : 0)
            }
        }
        .environment(\.wristDown, down)
        .foregroundStyle(down ? RGB(0xb4b9c6).color : .white)
        .screenFrame()
        .toolbar(.hidden, for: .navigationBar)
        .userActivity("com.haydencooper.novaos.train", isActive: true) { a in a.title = "Workout"; a.isEligibleForHandoff = true }
        .onChange(of: wanted, initial: true) { _, w in Figures.shared.want(w) }
        .onChange(of: model.gymPage) { _, _ in withAnimation(.smooth) { across = 1 } }
        .onDisappear { Figures.shared.drop() }
        #if DEBUG
        .onAppear { if let a = FixtureText.across { across = a } }
        #endif
    }

    private var takenOver: Bool { model.workout.state == .takenOver && !model.tookOverSeen }
    private var covered: Bool { model.gym == .finish || model.greeting || model.asking || model.idle || takenOver }

    private func pages(_ s: LiveSession) -> some View {
        TabView(selection: $across) {
            ControlsPage(s: s) { withAnimation(.smooth) { across = 1 } }.frame(width: size.width, height: size.height).ignoresSafeArea().tag(0)
            PagesUp(s: s, size: size).frame(width: size.width, height: size.height).ignoresSafeArea().tag(1)
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .ignoresSafeArea()
        .scrollDisabled(model.turning != nil)
        .frame(width: size.width, height: size.height)
        .modifier(Crown(model: model, pages: PagesUp.ids(s, heart: model.workout.isRunning), on: !covered && model.pace == nil))
    }

    private var wanted: [String?] { [model.lift?.figure, following?.figure] }
    private var following: Lift? {
        guard let s = model.live, let c = model.cursor, s.lifts.indices.contains(c.lift) else { return nil }
        let after = c.set + 1 < s.lifts[c.lift].sets.count ? c.lift : s.nextLift(after: c.lift + 1)
        return after.map { s.lifts[$0] }
    }

    private var tint: RGB {
        guard model.live != nil else { return Nova.nova }
        if model.gym == .finish { return Nova.say }
        if model.greeting { return Muscle.hue(model.live?.lifts.first?.muscle) }
        if model.asking { return Tone.heart }
        if model.idle { return Nova.gold }
        if takenOver { return Nova.or }
        if across == 0 { return Nova.nova }
        switch model.gymPage {
        case 0: return model.gym == .rest ? Nova.cy : Muscle.hue(model.lift?.muscle)
        case 1 where model.workout.isRunning: return Tone.heart
        case 1, 2: return Muscle.hue("Lats")
        default: return Nova.nova
        }
    }

    private var showsBadge: Bool {
        guard model.workout.isRunning, !model.greeting, !model.asking, model.pace == nil else { return false }
        return !(model.gymPage == 1 && across == 1 && model.gym != .finish && !model.idle)
    }
}

/// The four pages, one above the other.
private struct PagesUp: View {
    @Environment(AppModel.self) private var model
    var s: LiveSession
    var size: CGSize
    @State private var up: Int? = 0

    private var chunks: [[Int]] { Self.chunks(s) }
    private var ids: [Int] { Self.ids(s, heart: model.workout.isRunning) }

    /// The lifts, four to a page.
    static func chunks(_ s: LiveSession) -> [[Int]] {
        let all = Array(s.lifts.indices), n = Screen.small ? 3 : 4
        return stride(from: 0, to: all.count, by: n).map { Array(all[$0..<min($0 + n, all.count)]) }
    }
    static func ids(_ s: LiveSession, heart: Bool) -> [Int] { [0] + (heart ? [1] : []) + [2] + chunks(s).indices.map { 3 + $0 } }

    var body: some View {
        ScrollView(.vertical) {
            VStack(spacing: 0) {
                ForEach(ids, id: \.self) { i in page(i).frame(width: size.width, height: size.height, alignment: .topLeading).clipped().id(i) }
            }
            .scrollTargetLayout()
        }
        .ignoresSafeArea() // the pager hands the clock's margin back to what it holds
        .scrollTargetBehavior(.paging)
        .scrollIndicators(.hidden)
        .scrollPosition(id: $up)
        .scrollDisabled(model.turning != nil)
        .overlay(alignment: .trailing) { pips }
        .onChange(of: up) { _, i in if let i, i != model.gymPage { model.gymPage = i } }
        .onChange(of: model.gymPage, initial: true) { _, i in if up != i { withAnimation(.smooth) { up = i } } }
    }

    @ViewBuilder private func page(_ i: Int) -> some View {
        switch i {
        case 0: if model.gym == .rest { RestPage(s: s).transition(.opacity) } else { SetPage().transition(.opacity) }
        case 1: HeartPage(s: s)
        case 2: BodyPage(s: s)
        default: LiftsPage(s: s, rows: chunks.indices.contains(i - 3) ? chunks[i - 3] : [])
        }
    }

    private var pips: some View {
        let hidden = model.turning != nil || (model.gymPage == 0 && model.gym == .rest)
        return VStack(spacing: 4) {
            ForEach(ids, id: \.self) { i in
                Capsule().fill(.white.opacity(i == model.gymPage ? 1 : 0.34)).frame(width: 4.5, height: i == model.gymPage ? 13 : 4.5)
            }
        }
        .animation(.smooth(duration: 0.4), value: model.gymPage)
        .padding(.trailing, 4)
        .opacity(hidden ? 0 : 1)
        .animation(.easeInOut(duration: 0.3), value: hidden)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

// MARK: the figure's place

struct Hero: View {
    @Environment(\.wristDown) private var down
    var lift: Lift
    var level: Double
    var moving = true
    var flare = false
    var small = false

    var body: some View {
        let p = place
        FigureView(lift: lift, level: level, moving: moving && !down, flare: flare)
            .frame(width: p.w * Screen.k, height: p.w * Screen.k)
            .mask(LinearGradient(stops: [.init(color: legs ? .clear : .black, location: 0), .init(color: .black, location: legs ? 0.3 : 0), .init(color: .black, location: 0.6), .init(color: .black.opacity(0.2), location: 0.82), .init(color: .clear, location: 0.96)], startPoint: .top, endPoint: .bottom))
            .saturation(down ? 0.7 : 1)
            .opacity(down ? 0.28 : small ? 0.9 : 1)
            .frame(maxWidth: .infinity, alignment: .trailing)
            .offset(x: p.r, y: p.y * Screen.k)
            .allowsHitTesting(false)
    }
    /// drawn from the hips down, so its top edge fades as well
    private var legs: Bool { lift.figure?.hasPrefix("calf-raise") == true }
    private var place: (w: CGFloat, r: CGFloat, y: CGFloat) {
        if small { return (104, -10, 22) }
        switch lift.figure?.split(separator: "_").first {
        case "pulldown": return (146, 6, 18)
        case "curl": return (176, 36, 26)
        case "row": return (166, 20, 22)
        case "calf-raise": return (134, 8, 28)
        // the still body: close on the half that is working
        case .none: return ["Quads", "Hamstrings", "Glutes", "Adductors", "Abductors", "Calves"].contains(lift.muscle ?? "") ? (170, 40, 22) : (236, 74, 14)
        default: return (158, 12, 20)
        }
    }
}

private func glow(_ l: Lift) -> Double { 0.58 + 0.42 * Double(l.doneCount) / Double(max(1, l.sets.count)) }

/// `.segs`: a bar for every set, the muscle's hue when done, white for this one.
private struct Bars: View {
    var lift: Lift
    var at: Int?
    var w: CGFloat = 15
    var h: CGFloat = 5
    var body: some View {
        HStack(spacing: 3) {
            ForEach(Array(lift.sets.enumerated()), id: \.offset) { i, x in
                Capsule().fill(x.done ? Muscle.hue(lift.muscle).color : i == at ? .white : RGB(0xc8d6ff).color.opacity(0.2))
                    .frame(width: lift.sets.count > 5 ? w * 0.6 : w, height: h)
            }
        }
        .animation(.easeInOut(duration: 0.4), value: lift.sets)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(lift.doneCount) of \(lift.sets.count) sets done")
    }
}

// MARK: 1, the set

private struct SetPage: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        if let l = model.lift, let c = model.cursor {
            let hue = Muscle.hue(l.muscle)
            ZStack(alignment: .topLeading) {
                Hero(lift: l, level: glow(l), moving: model.live?.paused != true, flare: model.flaring)
                VStack(alignment: .leading, spacing: 8) {
                    Text(l.short).font(.ui(18, .bold)).tracking(-0.36).lineHeight(.exact(points: 19)).lineLimit(3).minimumScaleFactor(0.75)
                        .fixedSize(horizontal: false, vertical: true).frame(width: 86, alignment: .leading)
                        .shadow(color: .black.opacity(0.7), radius: 4, y: 1)
                    Bars(lift: l, at: model.flaring ? nil : c.set)
                }
                .at(14, 36)
                numbers(l, c, hue).at(14, 126)
                under(l, c).font(.ui(12.5, .medium)).foregroundStyle(l.up != nil && l.doneCount == 0 ? Nova.gold.color : Tone.t2(hue))
                    .lineLimit(1).minimumScaleFactor(0.8).frame(width: 169, height: 16, alignment: .leading).at(15, 172)
                WideButton(title: "Done", go: true) { model.done() }
                    .disabled(model.flaring)
                    .padding(10).frame(maxHeight: .infinity, alignment: .bottom)
            }
        }
    }

    private func numbers(_ l: Lift, _ c: Cursor, _ hue: RGB) -> some View {
        // 60, 62.5, 136.4: the wider the weight, the smaller the line, clear of the page dots
        let size: Double = l.bodyweight == true ? 46 : [4: 38, 5: 32][GymFmt.kg(c.weight).count] ?? (GymFmt.kg(c.weight).count > 5 ? 28 : 46)
        return HStack(alignment: .firstTextBaseline, spacing: size < 46 ? 6 : 9) {
            if l.bodyweight != true {
                number(GymFmt.kg(c.weight), "kg", c.weight, .weight, size, hue)
                Text("×").font(.ui(24, .medium)).foregroundStyle(Tone.t3(hue))
            }
            number("\(c.reps)", l.timed == true ? "s" : l.bodyweight == true ? "reps" : nil, Double(c.reps), .reps, size, hue)
        }
        .lineLimit(1).fixedSize()
        .frame(height: 46)
        .shadow(color: .black.opacity(0.75), radius: 7, y: 2)
    }

    private func number(_ t: String, _ unit: String?, _ v: Double, _ f: Cursor.Field, _ size: Double, _ hue: RGB) -> some View {
        let on = model.turning == f
        return HStack(alignment: .firstTextBaseline, spacing: 2) {
            Text(t).font(.ui(size, .bold)).tracking(size * -0.035).monospacedDigit().contentTransition(.numericText(value: v))
            if let unit { Text(unit).font(.ui(15, .semibold)).foregroundStyle(Tone.t2(hue)) }
        }
        .background { RoundedRectangle(cornerRadius: 15).stroke(Nova.say.color, lineWidth: 2).padding(.horizontal, -6).padding(.vertical, size < 46 ? -1 : 3).opacity(on ? 1 : 0) }
        .contentShape(Rectangle().inset(by: -5))
        .onTapGesture { withAnimation(.snappy(duration: 0.2)) { model.pick(f) } }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
        .accessibilityHint("Tap, then turn the crown")
        .accessibilityIdentifier(f == .weight ? "kg" : "reps")
    }

    /// The set before this one, else Coach's step, else last time, else what the program asks.
    private func under(_ l: Lift, _ c: Cursor) -> Text {
        let unit = l.timed == true ? "s" : "reps"
        func b(_ s: String) -> Text { Text(s).font(.ui(12.5, .semibold)).foregroundStyle(.white) }
        if let k = l.sets.lastIndex(where: \.done) {
            let p = l.sets[k]
            let left = p.left.map { Text(", \(b("\(GymFmt.kg($0)) left"))") } ?? Text("")
            return Text("Set \(k + 1): \(b("\(p.reps) \(unit)"))\(left)")
        }
        if let up = l.up { return Text(up) }
        if let x = l.last.first {
            return Text("Last time \(b(l.bodyweight == true ? "\(x.reps) \(unit)" : "\(GymFmt.kg(x.weight)) × \(x.reps)"))")
        }
        return Text("First time. Aim for \(b(l.target.components(separatedBy: "× ").last ?? l.target))")
    }
}

/// The crown, in one place for the whole workout: it changes the number he has picked,
/// and turns the pages the rest of the time. watchOS does not hand the crown to a scroll
/// view inside another one, so the pages are turned here.
private struct Crown: ViewModifier {
    var model: AppModel
    var pages: [Int]
    var on: Bool
    @State private var crown = 0.0
    @State private var clicked = 0
    @State private var toward = 0
    @State private var last = Date.distantPast
    @FocusState private var held: Bool
    func body(content: Content) -> some View {
        content
            .focusable()
            .focused($held)
            .focusEffectDisabled()
            .digitalCrownRotation($crown, from: -100_000, through: 100_000, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
            .digitalCrownAccessory(.hidden)
            .onChange(of: crown) { _, v in
                let n = Int(v.rounded()), by = n - clicked
                guard by != 0 else { return }
                clicked = n
                guard on else { return }
                if model.turning != nil { withAnimation(.snappy(duration: 0.18)) { model.turn(by: by) } } else { turnPage(by) }
            }
            .onAppear { held = true }
            // asked for while the screen is still arriving, watchOS leaves the last screen's page
            // dots on the crown: ask again once it has landed
            .task { try? await Task.sleep(for: .seconds(0.8)); held = false }
            .onChange(of: held) { _, h in if !h { held = true } }
    }

    /// Two clicks to a page, so brushing the crown does not leave the set.
    private func turnPage(_ by: Int) {
        if Date.now.timeIntervalSince(last) > 0.7 || toward.signum() != by.signum() { toward = 0 }
        last = .now
        toward += by
        guard abs(toward) >= 2, let i = pages.firstIndex(of: model.gymPage) else { return }
        // the crown turned towards his hand goes down the pages, as it does everywhere on the watch
        let to = min(pages.count - 1, max(0, i + toward.signum()))
        toward = 0
        if to != i { model.gymPage = pages[to] }
    }
}

// MARK: 2, the rest

/// The edge of the watch itself, from the top middle, clockwise.
private struct Edge: Shape {
    func path(in r: CGRect) -> Path {
        let b = r.insetBy(dx: 4, dy: 4), c = 44 * r.width / 198
        var p = Path()
        p.move(to: CGPoint(x: b.midX, y: b.minY))
        p.addLine(to: CGPoint(x: b.maxX - c, y: b.minY))
        p.addArc(center: CGPoint(x: b.maxX - c, y: b.minY + c), radius: c, startAngle: .degrees(-90), endAngle: .degrees(0), clockwise: false)
        p.addLine(to: CGPoint(x: b.maxX, y: b.maxY - c))
        p.addArc(center: CGPoint(x: b.maxX - c, y: b.maxY - c), radius: c, startAngle: .degrees(0), endAngle: .degrees(90), clockwise: false)
        p.addLine(to: CGPoint(x: b.minX + c, y: b.maxY))
        p.addArc(center: CGPoint(x: b.minX + c, y: b.maxY - c), radius: c, startAngle: .degrees(90), endAngle: .degrees(180), clockwise: false)
        p.addLine(to: CGPoint(x: b.minX, y: b.minY + c))
        p.addArc(center: CGPoint(x: b.minX + c, y: b.minY + c), radius: c, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
        p.closeSubpath()
        return p
    }
}

private struct RestPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.wristDown) private var down
    var s: LiveSession
    /// what the clock last read, so a rest he skips fades out on its own number, not on 0:00
    @State private var ends: Date?

    var body: some View {
        ZStack(alignment: .topLeading) {
            if let l = model.lift { Hero(lift: l, level: glow(l), small: true) }
            TimelineView(.periodic(from: .now, by: down ? 1 : 0.25)) { t in
                let left = FixtureText.restLeft ?? max(0, (model.restEnds ?? ends ?? t.date).timeIntervalSince(t.date))
                ZStack(alignment: .topLeading) {
                    Group {
                    Edge().stroke(Nova.cy.color.opacity(0.16), lineWidth: 5)
                    Edge().trim(from: 0, to: left / max(1, model.restTotal)).stroke(Nova.cy.color, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                        .animation(.linear(duration: 0.25), value: left)
                    }
                    // watchOS puts the time where the ring turns: the ring breaks around it
                    .mask { ZStack(alignment: .topTrailing) { Rectangle(); Capsule().frame(width: 44, height: 21).offset(x: -8, y: 12.5).blendMode(.destinationOut) }.compositingGroup() }
                    .opacity(down ? 0.5 : 1)
                    Text(GymFmt.clock(left)).font(.ui(47, .bold)).tracking(-2.1).monospacedDigit().line(47).at(17, 35)
                }
            }
            .allowsHitTesting(false)
            Text(next).font(.ui(12.5, .medium)).foregroundStyle(Tone.t2(Nova.cy)).lineLimit(1).minimumScaleFactor(0.7).frame(width: 84, height: 16, alignment: .leading).at(19, 85)
            if let x = model.lastSet, x.done {
                Text("Reps left in you?").font(.ui(14, .semibold)).line(17).at(18, 111)
                beads(x).frame(maxWidth: .infinity).padding(.horizontal, 14).at(0, 132)
                effort(x).padding(.horizontal, 13).at(0, 169)
            }
            if !down {
                HStack(spacing: 6) {
                    WideButton(title: "+30 s", height: 34) { model.addRest() }
                    WideButton(title: "Skip", height: 34) { model.endRest(tap: false) }
                }
                .padding(.horizontal, 17).padding(.bottom, 14)
                .frame(maxHeight: .infinity, alignment: .bottom)
            }
        }
        .onChange(of: model.restEnds, initial: true) { _, e in if let e { ends = e } }
    }

    private var next: String {
        guard let l = model.lift, let c = model.cursor else { return "" }
        return model.undoable?.lift == c.lift ? "then set \(c.set + 1)" : "then \(l.short.split(separator: " ").last.map(String.init) ?? l.short)"
    }

    private func beads(_ x: LiftSet) -> some View {
        HStack(spacing: 0) {
            ForEach(0..<5, id: \.self) { i in
                let k = Tone.beads[i], on = x.left.map { Int($0) == i } ?? false
                Button { withAnimation(.bouncy(duration: 0.5)) { model.say(left: i) } } label: {
                    Text("\(i)").font(.ui(16, .bold)).foregroundStyle(on ? RGB(0x0a0d14).color : k.mix(0.72, RGB(0xffffff)).color)
                        .frame(width: 31, height: 31)
                        .background(Circle().fill(on ? k.color : k.mix(0.26, RGB(0x0b0d14)).color))
                        .scaleEffect(on ? 1.14 : 1)
                        .opacity(x.left == nil || on ? 1 : 0.5)
                        .contentShape(Rectangle().inset(by: -5))
                }
                .buttonStyle(PressScale())
                .accessibilityLabel("\(i) reps left")
                .accessibilityAddTraits(on ? .isSelected : [])
                if i < 4 { Spacer(minLength: 0) }
            }
        }
    }

    private func tick(_ i: Int, _ e: Double?) -> Color {
        guard let e, Double(i) <= e else { return RGB(0xc8d6ff).color.opacity(0.16) }
        return Tone.effort(e).color
    }

    private func effort(_ x: LiftSet) -> some View {
        Button { withAnimation(.snappy(duration: 0.2)) { model.pick(.effort) } } label: {
            HStack(spacing: 8) {
                Text("Effort").font(.ui(12.5, .semibold))
                HStack(spacing: 2.5) {
                    ForEach(1...10, id: \.self) { i in
                        RoundedRectangle(cornerRadius: 2).fill(tick(i, x.effort)).frame(height: 7)
                    }
                }
                Text(x.effort.map(GymFmt.kg) ?? "").font(.ui(15, .bold)).monospacedDigit().frame(minWidth: 20, alignment: .trailing).contentTransition(.numericText(value: x.effort ?? 0))
            }
            .padding(.horizontal, 5).frame(height: 22)
            .background { RoundedRectangle(cornerRadius: 11).stroke(Nova.say.color, lineWidth: 2).opacity(model.turning == .effort ? 1 : 0) }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .opacity(x.effort == nil ? 0 : 1)
        .offset(y: x.effort == nil ? -5 : 0)
        .disabled(x.effort == nil)
        .accessibilityLabel("Effort \(x.effort.map(GymFmt.kg) ?? "not set") of 10")
        .accessibilityHint("Tap, then turn the crown")
    }
}

// MARK: 3, the heart

private struct HeartShape: Shape {
    func path(in r: CGRect) -> Path {
        let s = r.width / 24
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: r.minX + x * s, y: r.minY + y * s) }
        var a = Path()
        a.move(to: p(12, 20.5))
        a.addCurve(to: p(2.8, 9), control1: p(5.5, 16.2), control2: p(2.8, 12.7))
        a.addCurve(to: p(12, 6.4), control1: p(2.8, 3.8), control2: p(9.4, 2))
        a.addCurve(to: p(21.2, 9), control1: p(14.6, 2), control2: p(21.2, 3.8))
        a.addCurve(to: p(12, 20.5), control1: p(21.2, 12.7), control2: p(18.5, 16.2))
        a.closeSubpath()
        return a
    }
}

/// Beats at his own rate, and stands still when there is none to show.
private struct Beating: View {
    var bpm: Int?
    var size: CGFloat
    @Environment(\.wristDown) private var down
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: bpm == nil || down || reduceMotion)) { t in
            let period = 60 / Double(max(30, bpm ?? 60))
            let f = bpm == nil || down || reduceMotion ? 1 : t.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: period) / period
            let up = f < 0.22 ? f / 0.22 : f < 0.55 ? 1 - (f - 0.22) / 0.33 : 0
            HeartShape().fill(Tone.heart.color).frame(width: size, height: size).scaleEffect(1 + 0.2 * up * up * (3 - 2 * up), anchor: UnitPoint(x: 0.5, y: 0.6))
        }
        .accessibilityHidden(true)
    }
}

/// `.sb`: his heart, small, at the top of every page but its own.
private struct HeartBadge: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        TimelineView(.periodic(from: .now, by: 5)) { t in
            let hr = model.workout.trace.now(t.date)
            HStack(spacing: 5) {
                Beating(bpm: hr, size: 14)
                Text(hr.map(String.init) ?? "--").font(.ui(15, .semibold)).monospacedDigit().contentTransition(.numericText(value: Double(hr ?? 0)))
            }
            .foregroundStyle(Tone.heart.color)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(hr.map { "Heart rate \($0)" } ?? "Heart rate, waiting")
        }
        .frame(height: 20)
        .offset(x: 24, y: 10)
        .allowsHitTesting(false)
    }
}

private struct HeartPage: View {
    @Environment(AppModel.self) private var model
    var s: LiveSession
    var body: some View {
        TimelineView(.periodic(from: .now, by: 5)) { t in
            let w = model.workout, hr = w.trace.now(t.date)
            ZStack(alignment: .topLeading) {
                HStack(spacing: 8) {
                    Beating(bpm: hr, size: 38).shadow(color: Tone.heart.color.opacity(0.6), radius: 5)
                    Text(hr.map(String.init) ?? "--").font(.ui(62, .bold)).tracking(-2.8).monospacedDigit().contentTransition(.numericText(value: Double(hr ?? 0))).line(62)
                }
                .at(16, 35)
                HStack(alignment: .top, spacing: 22) {
                    let m = FixtureText.trained ?? s.trained(at: t.date)
                    fact("\(m) min", s.paused == true ? "paused" : "training", .white)
                    if let k = w.kcal { fact(Fmt.int(k), "active kcal", Nova.kcal.color) }
                }
                .at(18, 103)
                Trace(trace: w.trace, now: t.date).frame(height: 100 * Screen.k).frame(maxHeight: .infinity, alignment: .bottom)
            }
        }
    }
    private func fact(_ a: String, _ b: String, _ c: Color) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(a).font(.ui(19, .bold)).tracking(-0.38).monospacedDigit().foregroundStyle(c).line(21)
            Text(b).font(.ui(11.5, .medium)).foregroundStyle(Tone.t3(Tone.heart)).line(25)
        }
        .accessibilityElement(children: .combine)
    }
}

/// The last ten minutes, filled to the bottom of the glass, a dot at each set.
private struct Trace: View {
    var trace: HeartTrace
    var now: Date
    var body: some View {
        Canvas { ctx, size in
            let pts = points(size)
            guard pts.count > 1 else { return }
            var line = Path()
            line.move(to: pts[0])
            for i in 1..<pts.count {
                let a = i > 1 ? pts[i - 2] : pts[i - 1], b = pts[i - 1], c = pts[i], e = i + 1 < pts.count ? pts[i + 1] : c
                line.addCurve(to: c, control1: CGPoint(x: b.x + (c.x - a.x) / 6, y: b.y + (c.y - a.y) / 6), control2: CGPoint(x: c.x - (e.x - b.x) / 6, y: c.y - (e.y - b.y) / 6))
            }
            var fill = line
            fill.addLine(to: CGPoint(x: size.width, y: size.height)); fill.addLine(to: CGPoint(x: 0, y: size.height)); fill.closeSubpath()
            ctx.fill(fill, with: .linearGradient(Gradient(colors: [Tone.heart.color.opacity(0.62), Tone.heart.color.opacity(0.03)]), startPoint: CGPoint(x: 0, y: line.boundingRect.minY), endPoint: CGPoint(x: 0, y: size.height)))
            ctx.stroke(line, with: .color(RGB(0xc3b8ff).color), style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
            for m in trace.sets {
                guard let p = on(m.at, pts, size) else { continue }
                let dot = Path(ellipseIn: CGRect(x: p.x - 5, y: p.y - 5, width: 10, height: 10))
                ctx.fill(dot, with: .color(Muscle.hue(m.muscle).color))
                ctx.stroke(dot, with: .color(RGB(0x0b0a16).color), lineWidth: 2)
            }
        }
        .accessibilityElement()
        .accessibilityLabel("Heart rate over the last ten minutes, with a dot at each set")
    }

    private var span: (from: Date, to: Date)? {
        guard let a = trace.beats.first?.at, let b = trace.beats.last?.at, b > a else { return nil }
        return (a, b)
    }

    /// One point for each sixth of an inch or so: the shape of ten minutes, without the jitter.
    private func points(_ z: CGSize) -> [CGPoint] {
        guard let s = span else { return [] }
        let n = min(34, trace.beats.count - 1), whole = s.to.timeIntervalSince(s.from)
        var sums = Array(repeating: (t: 0.0, v: 0.0, n: 0.0), count: n + 1)
        for b in trace.beats {
            let f = b.at.timeIntervalSince(s.from) / whole, i = Int((f * Double(n)).rounded())
            sums[i].t += f; sums[i].v += b.bpm; sums[i].n += 1
        }
        let got = sums.filter { $0.n > 0 }.map { (t: $0.t / $0.n, v: $0.v / $0.n) }
        let lo = min(85, (got.map(\.v).min() ?? 85) - 4), hi = max(150, (got.map(\.v).max() ?? 150) + 4)
        return got.enumerated().map { i, g in
            CGPoint(x: (i == 0 ? 0 : i == got.count - 1 ? 1 : g.t) * z.width, y: (94 - (g.v - lo) / (hi - lo) * 84) / 100 * z.height)
        }
    }

    private func on(_ d: Date, _ pts: [CGPoint], _ z: CGSize) -> CGPoint? {
        guard let s = span, d >= s.from else { return nil }
        let x = min(1, d.timeIntervalSince(s.from) / s.to.timeIntervalSince(s.from)) * z.width
        guard let j = pts.firstIndex(where: { $0.x >= x }) else { return pts.last }
        guard j > 0 else { return pts[0] }
        let a = pts[j - 1], b = pts[j]
        return CGPoint(x: x, y: a.y + (b.y - a.y) * (x - a.x) / max(0.001, b.x - a.x))
    }
}

// MARK: 4, the body

private struct Bodies: View {
    var s: LiveSession
    var finish = false
    var body: some View {
        let w: CGFloat = (finish ? 166 : 184) * Screen.k
        ZStack(alignment: .topLeading) {
            BodySide(side: "back", session: s).frame(width: w, height: w).at(finish ? -26 : -40, finish ? 28 : 29)
            BodySide(side: "front", session: s).frame(width: w, height: w).frame(maxWidth: .infinity, alignment: .trailing).at(finish ? 26 : 34, finish ? 28 : 29)
        }
    }
}

private func shade(_ h: CGFloat) -> some View {
    LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.56)], startPoint: .top, endPoint: .bottom)
        .frame(height: h).frame(maxHeight: .infinity, alignment: .bottom).allowsHitTesting(false)
}

private struct BodyPage: View {
    var s: LiveSession
    private let c = Muscle.hue("Lats")
    var body: some View {
        let on = s.lifts.filter { !$0.isSkipped }
        ZStack(alignment: .topLeading) {
            Bodies(s: s)
            shade(96)
            VStack(alignment: .leading, spacing: 7) {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text("\(s.ticked)").font(.ui(25, .bold)).tracking(-0.75).monospacedDigit()
                    Text("of \(s.total) sets").font(.ui(13, .semibold)).foregroundStyle(Tone.t3(c))
                }
                .line(25)
                HStack(spacing: on.count > 5 ? 4 : 6) {
                    ForEach(on) { l in
                        HStack(spacing: on.count > 5 ? 1.5 : 2) {
                            ForEach(Array(l.sets.enumerated()), id: \.offset) { _, x in
                                Capsule().fill(x.done ? Muscle.hue(l.muscle).color : RGB(0xc8d6ff).color.opacity(0.18)).frame(height: 6)
                            }
                        }
                    }
                }
            }
            .padding(.horizontal, 16).padding(.bottom, 12)
            .frame(maxHeight: .infinity, alignment: .bottom)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(s.ticked) of \(s.total) sets done")
    }
}

// MARK: 5, the lifts

private struct LiftsPage: View {
    @Environment(AppModel.self) private var model
    var s: LiveSession
    var rows: [Int]
    var body: some View {
        VStack(spacing: 5) { ForEach(rows, id: \.self) { row($0, s.lifts[$0]) } }
            .padding(.leading, 8).padding(.trailing, 12)
            .at(0, 36)
    }

    private func row(_ i: Int, _ l: Lift) -> some View {
        let here = model.cursor?.lift == i, hue = Muscle.hue(l.muscle)
        return Button { model.go(to: i) } label: {
            HStack(spacing: 0) {
                thumb(l).frame(width: 52, height: 52).padding(.trailing, 2)
                VStack(alignment: .leading, spacing: 5) {
                    Text(l.short).font(.ui(14.5, .semibold)).lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(.white)
                    Bars(lift: l, at: here ? model.cursor?.set : nil, w: 12, h: 4)
                }
                Spacer(minLength: 0)
            }
            .padding(.trailing, 10)
            .frame(height: 45)
            .background(here ? hue.mix(0.26, RGB(0x0e1016)).color : RGB(0x14161e).color)
            .clipShape(RoundedRectangle(cornerRadius: 17))
            .opacity(l.isSkipped ? 0.5 : 1)
        }
        .buttonStyle(PressScale())
    }

    @ViewBuilder private func thumb(_ l: Lift) -> some View {
        if let id = l.figure, let b = Figures.shared.still("\(id)-still-base"), let g = Figures.shared.still("\(id)-still-glow") {
            ZStack { Image(decorative: b, scale: 1).resizable(); Glow(image: g, hue: Muscle.hue(l.muscle), level: glow(l)) }
        } else { StillBody(muscle: l.muscle, level: glow(l)) }
    }
}

// MARK: sideways, the controls

private struct ControlsPage: View {
    @Environment(AppModel.self) private var model
    var s: LiveSession
    var back: () -> Void
    var body: some View {
        let p = s.paused == true, none = s.ticked == 0
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                tile(p ? "Carry on" : "Pause", p ? .play : .pause, Nova.gold) { model.pause() }
                tile("Finish", .flag, Nova.contest) { withAnimation(.smooth) { model.gym = .finish } }.disabled(none).opacity(none ? 0.45 : 1)
            }
            tile("Take the last set back", .undo, Nova.nova) { model.undoSet(); back() }.disabled(none).opacity(none ? 0.45 : 1)
        }
        .padding(.horizontal, 12)
        .padding(.top, 36 * Screen.k)
        .frame(maxHeight: .infinity, alignment: .top)
    }
    private func tile(_ t: String, _ g: Glyph, _ k: RGB, _ act: @escaping () -> Void) -> some View {
        Button(action: act) {
            VStack(spacing: 8) {
                GlyphView(glyph: g, size: 30, lineWidth: 2.6)
                Text(t).font(.ui(14, .semibold)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(k.mix(0.7, RGB(0xffffff)).color)
            .frame(maxWidth: .infinity).frame(height: 86 * Screen.k)
            .background(RoundedRectangle(cornerRadius: 26).fill(k.mix(0.24, RGB(0x0d0f15)).color))
        }
        .buttonStyle(PressScale())
    }
}

// MARK: starting

private struct GreetView: View {
    var s: LiveSession
    var body: some View {
        let n = s.lifts.filter { !$0.isSkipped }.count
        ZStack(alignment: .topLeading) {
            if let l = s.lifts.first { Hero(lift: l, level: 0.28) }
            Text(s.name).font(.ui(27, .bold)).tracking(-0.54).lineLimit(2).minimumScaleFactor(0.7).frame(width: 120, alignment: .leading).at(14, 42)
            VStack(alignment: .leading, spacing: 5) {
                Text("Let’s go.").font(.serif(21))
                Text("\(n) lift\(n == 1 ? "" : "s"), from your phone").font(.ui(12.5, .medium)).foregroundStyle(Tone.t2(Muscle.hue(s.lifts.first?.muscle)))
            }
            .padding(.horizontal, 16).padding(.bottom, 16)
            .frame(maxHeight: .infinity, alignment: .bottom)
        }
    }
}

private struct HealthAskView: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        ZStack(alignment: .topLeading) {
            HeartShape().fill(Tone.heart.color).frame(width: 41, height: 41).at(14, 40)
            Balanced { Text("Record your heart, and save to Apple Health?").font(.serif(19)).lineHeight(.exact(points: 21.7)) }
                .frame(width: 169, alignment: .leading).at(15, 92)
            Text("Apple asks you next.").font(.ui(12.5, .medium)).foregroundStyle(Tone.t2(Tone.heart)).line(16).at(15, 166)
            HStack(spacing: 6) {
                WideButton(title: "Not now") { model.answerHealth(false) }
                WideButton(title: "Yes", go: true) { model.answerHealth(true) }
            }
            .padding(10).frame(maxHeight: .infinity, alignment: .bottom)
        }
    }
}

// MARK: finishing

private struct FinishView: View {
    @Environment(AppModel.self) private var model
    var s: LiveSession
    var body: some View {
        let left = s.total - s.ticked
        ZStack(alignment: .topLeading) {
            Bodies(s: s, finish: true)
            shade(134)
            VStack(alignment: .leading, spacing: 7) {
                Text(left > 0 ? "\(s.name), so far." : "\(s.name) is done.").font(.serif(21)).lineLimit(1).minimumScaleFactor(0.7)
                TimelineView(.everyMinute) { t in
                    let m = FixtureText.trained ?? s.trained(at: t.date)
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text("\(s.ticked)").font(.ui(34, .bold)).tracking(-1.2)
                        Text(left > 0 ? "of \(s.total) sets in \(m) minute\(m == 1 ? "" : "s")" : "set\(s.ticked == 1 ? "" : "s") in \(m) minute\(m == 1 ? "" : "s")")
                            .font(.ui(12.5, .medium)).foregroundStyle(Tone.t2(Nova.say))
                    }
                    .line(34)
                }
            }
            .padding(.horizontal, 16).padding(.bottom, 58)
            .frame(maxHeight: .infinity, alignment: .bottom)
            HStack(spacing: 6) {
                if left > 0 { WideButton(title: "Go back") { model.go(to: s.nextLift(after: model.cursor?.lift ?? -1) ?? 0) } }
                WideButton(title: "Save", go: true) { model.finish() }
            }
            .padding(10).frame(maxHeight: .infinity, alignment: .bottom)
        }
    }
}

/// `.pl`: a plate in its own colour.
private struct Plate<C: View>: View {
    var c: RGB
    @ViewBuilder var content: C
    var body: some View {
        HStack(spacing: 9) { content; Spacer(minLength: 0) }
            .padding(.vertical, 8).padding(.horizontal, 12)
            .background(RoundedRectangle(cornerRadius: 17).fill(c.mix(0.18, RGB(0x0c0e14)).color))
    }
}

/// The page after a finish: a real best in gold, what Apple Health has, and what is next.
struct SavedView: View {
    @Environment(AppModel.self) private var model
    var f: FinishResult
    var next: NextSession?
    @State private var landed = false

    var body: some View {
        let best = f.prs?.first
        let lift = best.flatMap { b in model.finishedLifts.first { $0.short == b.name || $0.name == b.name } } ?? model.finishedLifts.first
        let c = best == nil ? Nova.say : Nova.gold
        ZStack(alignment: .topLeading) {
            SlantTint(c: c)
            if let lift { Hero(lift: lift, level: 1) }
            Text(best == nil ? "\(f.name ?? "Workout") saved" : "Heaviest yet").font(.ui(18, .bold)).tracking(-0.36).foregroundStyle(c.color)
                .lineLimit(2).minimumScaleFactor(0.8).fixedSize(horizontal: false, vertical: true).frame(width: 86, alignment: .leading)
                .shadow(color: .black.opacity(0.7), radius: 4, y: 1).at(14, 36)
            Text(best.map { "\(GymFmt.kg($0.weight))\($0.reps.map { r in " × \(r)" } ?? " kg")" } ?? "\(f.sets ?? 0) set\(f.sets == 1 ? "" : "s")").font(.ui(25, .bold)).tracking(-0.87).monospacedDigit()
                .shadow(color: .black.opacity(0.7), radius: 4, y: 1).line(25).at(14, 82)
            VStack(spacing: 6) {
                if model.kept.contains(where: { $0.session != nil }) {
                    Plate(c: Nova.or) { two("Kept on your watch", "It goes to your Mac when it answers") }
                }
                health
                if let n = next {
                    Plate(c: Muscle.hue("Lats")) {
                        VStack(alignment: .leading, spacing: 0) {
                            Text("Next").font(.ui(11.5, .medium)).foregroundStyle(Tone.t3(Muscle.hue("Lats")))
                            Text("\(n.name), \(n.when == "Tomorrow" ? "tomorrow" : n.when)").font(.ui(14.5, .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                        }
                    }
                }
            }
            .padding(10).frame(maxHeight: .infinity, alignment: .bottom)
        }
        .foregroundStyle(.white)
        .screenFrame()
        .onAppear { Figures.shared.want([lift?.figure]) }
    }

    /// The tick waits for Health's own answer.
    @ViewBuilder private var health: some View {
        switch model.workout.state {
        case let .saved(x):
            Plate(c: Tone.heart) {
                GlyphView(glyph: .tick, size: 15, lineWidth: 3.2).foregroundStyle(RGB(0x03170e).color)
                    .frame(width: 25, height: 25).background(Circle().fill(Nova.say.color))
                    .scaleEffect(landed ? 1 : 0.5).opacity(landed ? 1 : 0)
                    .onAppear { withAnimation(.bouncy(duration: 0.6).delay(0.35)) { landed = true } }
                two("In Apple Health", [x.average.map { "\($0) average" }, x.kcal.map { "\($0) kcal" }].compactMap { $0 }.joined(separator: ", "))
            }
        case .saving: Plate(c: Tone.heart) { two("Saving to Apple Health", "") }
        case .takenOver: Plate(c: Nova.or) { two("Part is in Apple Health", "Another app recorded the rest") }
        case let .failed(why): Plate(c: Nova.or) { two("Not in Apple Health", why) }
        default:
            Button { model.askApple() } label: { Plate(c: Nova.grey) { two("Not in Apple Health", model.workout.access == .unknown ? "Tap to turn it on" : "Nova has no access to it") } }.buttonStyle(PressScale())
        }
    }

    private func two(_ a: String, _ b: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(a).font(.ui(14.5, .semibold)).lineLimit(1).minimumScaleFactor(0.8)
            if !b.isEmpty { Text(b).font(.ui(11.5, .medium)).foregroundStyle(Tone.t3(Tone.heart)).lineLimit(1).minimumScaleFactor(0.75) }
        }
    }
}

// MARK: when something gets in the way

private struct TakenOverView: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        ZStack(alignment: .topLeading) {
            if let l = model.lift { Hero(lift: l, level: 0.2, moving: false).opacity(0.5) }
            shade(200)
            VStack(alignment: .leading, spacing: 7) {
                Balanced { Text("Another app is recording now.").font(.serif(19)).lineHeight(.exact(points: 21.7)) }
                Text("Your sets are safe here.").font(.ui(12.5, .medium)).foregroundStyle(Tone.t2(Nova.or))
            }
            .frame(width: 169, alignment: .leading).at(15, 78)
            WideButton(title: "Record here again", go: true) { model.recordAgain() }
                .padding(10).frame(maxHeight: .infinity, alignment: .bottom)
        }
        // a tap anywhere else goes on with the sets and leaves the other app recording
        .contentShape(Rectangle())
        .onTapGesture { withAnimation(.smooth) { model.tookOverSeen = true } }
        .task { try? await Task.sleep(for: .seconds(10)); if !Task.isCancelled, !model.isFixture { withAnimation(.smooth) { model.tookOverSeen = true } } }
    }
}

private struct StillTrainingView: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        ZStack(alignment: .topLeading) {
            if let l = model.lift { Hero(lift: l, level: 0.4, moving: false).opacity(0.5) }
            shade(200)
            VStack(alignment: .leading, spacing: 7) {
                Text("Still training?").font(.serif(21))
                Text("No set for 30 minutes. In another 30 I stop, back at your last set.").font(.ui(12.5, .medium)).lineHeight(.exact(points: 16.3)).foregroundStyle(Tone.t2(Nova.gold)).fixedSize(horizontal: false, vertical: true)
            }
            .frame(width: 169, alignment: .leading).at(15, 62)
            HStack(spacing: 6) {
                WideButton(title: "Finish") { model.idleFinish() }
                WideButton(title: "Still going", go: true) { model.stillGoing() }
            }
            .padding(10).frame(maxHeight: .infinity, alignment: .bottom)
        }
    }
}
