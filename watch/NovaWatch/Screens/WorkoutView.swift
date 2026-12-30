import SwiftUI
import WatchKit

// The workout on his wrist: mockup 153's pages, in full colour (Field.swift). They turn
// with the crown or a swipe (the set, the heart, the body, the lifts), on watchOS's own
// pager so they follow the finger and the crown as Apple's do; the controls are one swipe
// right. Places are on a 198 x 242 screen.

extension View {
    /// A place on the mockup's screen, from its top left.
    func at(_ x: CGFloat, _ y: CGFloat) -> some View { offset(x: x, y: y * Screen.k) }
    /// CSS `line-height: 1`: the text's box is exactly this tall.
    func line(_ h: CGFloat) -> some View { lineLimit(1).fixedSize().frame(height: h) }
}

/// 38 tall: white, with the field's colour for its words, for the one that moves him on.
struct WideButton: View {
    @Environment(\.field) private var field
    @Environment(\.wristDown) private var down
    var title: String
    var go = false
    var height: CGFloat = 38
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title).font(height < 38 ? Type.label : .ui(18, .bold)).lineLimit(1).minimumScaleFactor(0.8)
                .padding(.horizontal, 8)
                .foregroundStyle(go && !down ? field.z.mix(0.82, RGB(0)).color : .white)
                .frame(maxWidth: .infinity).frame(height: height)
                .background(Capsule().fill(go && !down ? Color.white : down ? .white.opacity(0.12) : Ink.tile(field)))
                .contentShape(Capsule())
        }
        .buttonStyle(PressScale())
    }
}

enum Tone {
    /// None left to plenty left, as sweets.
    static let beads = [RGB(0xff4d4d), RGB(0xff9425), RGB(0xffd02e), RGB(0x5fe36a), RGB(0x3fe0f0)]
    static func effort(_ e: Double) -> RGB { beads[max(0, min(4, Int(10 - e.rounded(.down))))] }
}

/// The pages' own colours, laid one over the next in the order the pages come: turning down
/// lays the next one on, turning up lifts it off, so there is never a dark gap between two.
/// Each page carries its colour too: turned fast, the pager says which page it is on late.
/// (`containerBackground` is watchOS's own way, but not for a pager inside another one.)
private struct PageFields: View {
    var page: Int
    var set: Field
    var body: some View {
        ZStack {
            FieldView(f: set).id(set.a.color).transition(.opacity).animation(.smooth(duration: 0.4), value: set)
            FieldView(f: .heart).opacity(page >= 1 ? 1 : 0)
            FieldView(f: .bodies).opacity(page >= 2 ? 1 : 0)
            Color.black.ignoresSafeArea().opacity(page >= 3 ? 1 : 0)
        }
        .animation(.easeInOut(duration: 0.28), value: page)
    }
}

private extension View {
    func filled(_ f: Field, _ down: Bool) -> some View {
        background { FieldView(f: f).id(f.a.color).transition(.opacity).opacity(down ? 0 : 1).animation(.smooth(duration: 0.4), value: f) }
    }
}

/// The workout, over Nova's own pages.
struct LiveView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.isLuminanceReduced) private var down
    @State private var across = 1
    private var size: CGSize { WKInterfaceDevice.current().screenBounds.size }

    var body: some View {
        ZStack(alignment: .topLeading) {
            // the pages' colours, then one of its own for whatever covers them
            PageFields(page: model.gymPage, set: model.gym == .rest ? .rest : Muscle.field(model.lift?.muscle))
                .opacity(down || across == 0 ? 0 : 1).background(.black).animation(.smooth(duration: 0.3), value: across)
            if covered, let tone { FieldView(f: tone).id(tone.a.color).transition(.opacity).opacity(down ? 0 : 1) }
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
                if let p = model.pace, !covered { PaceView(p: p).background { FieldView(f: Muscle.field(p.lift.muscle)) }.transition(.opacity) }
                HeartBadge().opacity(showsBadge ? 1 : 0)
            }
        }
        .environment(\.wristDown, down)
        .environment(\.field, field)
        .fullScreenCover(isPresented: Binding { model.turning != nil } set: { if !$0 { model.letGo() } }) { EditView() }
        .foregroundStyle(down ? RGB(0xb4b9c6).color : .white)
        .screenFrame()
        .animation(.smooth(duration: 0.3), value: covered)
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
        @Bindable var model = model
        return TabView(selection: $across) {
            ControlsPage(s: s) { withAnimation(.smooth) { across = 1 } }.tag(0)
            TabView(selection: $model.gymPage) {
                Group { if model.gym == .rest { RestPage(s: s).transition(.opacity) } else { SetPage(here: here).transition(.opacity) } }.screenFrame().filled(model.gym == .rest ? .rest : Muscle.field(model.lift?.muscle), down).tag(0)
                if model.workout.isRunning { HeartPage(s: s).screenFrame().filled(.heart, down).tag(1) }
                BodyPage(s: s).screenFrame().filled(.bodies, down).tag(2)
                LiftsPage(s: s).background(Color.black.ignoresSafeArea()).tag(3)
            }
            .tabViewStyle(.verticalPage)
            .tag(1)
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .ignoresSafeArea()
    }
    /// The figure moves only while its page is the one he sees.
    private var here: Bool { across == 1 && model.gymPage == 0 && !covered && model.turning == nil }

    private var wanted: [String?] { [model.lift?.figure, following?.figure] }
    private var following: Lift? {
        guard let s = model.live, let c = model.cursor, s.lifts.indices.contains(c.lift) else { return nil }
        let after = c.set + 1 < s.lifts[c.lift].sets.count ? c.lift : s.nextLift(after: c.lift + 1)
        return after.map { s.lifts[$0] }
    }

    /// What the screen is filled with. Nil is black: colour is on the tiles there.
    private var tone: Field? {
        guard model.live != nil else { return .rest }
        if model.gym == .finish { return .finish }
        if model.greeting { return Muscle.field(model.live?.lifts.first?.muscle) }
        if model.asking { return .heart }
        if model.idle { return .amber }
        if takenOver { return .orange }
        if across == 0 { return nil }
        switch model.gymPage {
        case 0: return model.gym == .rest ? .rest : Muscle.field(model.lift?.muscle)
        case 1 where model.workout.isRunning: return .heart
        case 1, 2: return .bodies
        default: return nil
        }
    }
    private var field: Field { tone ?? .rest }

    private var showsBadge: Bool {
        guard model.workout.isRunning, !model.greeting, !model.asking, model.pace == nil else { return false }
        return !([1, 3].contains(model.gymPage) && across == 1 && model.gym != .finish && !model.idle)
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
        // laid over nothing, so however big it is drawn it never moves what is beside it
        Color.clear.overlay(alignment: .topTrailing) {
        FigureView(lift: lift, level: level, moving: moving && !down, flare: flare)
            .frame(width: p.w * Screen.k, height: p.w * Screen.k)
            .mask(LinearGradient(stops: [.init(color: legs || tall ? .clear : .black, location: tall ? 0.05 : 0), .init(color: .black, location: legs ? 0.3 : tall ? 0.16 : 0), .init(color: .black, location: 0.6), .init(color: .black.opacity(0.2), location: 0.82), .init(color: .clear, location: 0.96)], startPoint: .top, endPoint: .bottom))
            .saturation(down ? 0.7 : 1)
            .opacity(down ? 0.28 : small ? 0.9 : 1)
            .offset(x: p.r, y: p.y * Screen.k)
        }
            .allowsHitTesting(false)
    }
    /// drawn from the hips down, so its top edge fades as well
    private var legs: Bool { lift.figure?.hasPrefix("calf-raise") == true }
    /// its cable or frame runs up behind the clock: it fades out below it
    private var tall: Bool { ["pulldown_", "pec-deck_"].contains { lift.figure?.hasPrefix($0) == true } }
    private var place: (w: CGFloat, r: CGFloat, y: CGFloat) {
        if small { return (104, -10, 22) }
        switch lift.figure?.split(separator: "_").first {
        case "pulldown": return (146, 6, 18)
        case "pec-deck": return (150, 20, 20)
        case "curl": return (176, 36, 26)
        case "row": return (166, 20, 22)
        case "calf-raise": return (134, 8, 28)
        // the still body: close on the half that is working
        case .none: return ["Quads", "Hamstrings", "Glutes", "Adductors", "Abductors", "Calves"].contains(lift.muscle ?? "") ? (170, 40, 22) : (236, 74, 26)
        default: return (158, 12, 20)
        }
    }
}

func glow(_ l: Lift) -> Double { 0.58 + 0.42 * Double(l.doneCount) / Double(max(1, l.sets.count)) }

/// A bar for every set: filled when done, outlined for this one.
private struct Bars: View {
    var lift: Lift
    var at: Int?
    var w: CGFloat = 15
    var h: CGFloat = 6
    var body: some View {
        HStack(spacing: 3) {
            ForEach(Array(lift.sets.enumerated()), id: \.offset) { i, x in
                Capsule().fill(.white.opacity(x.done ? 1 : 0.28))
                    .overlay { if i == at { Capsule().strokeBorder(.white, lineWidth: 1.5) } }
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
    var here: Bool
    var body: some View {
        if let l = model.lift, let c = model.cursor {
            ZStack(alignment: .topLeading) {
                Hero(lift: l, level: glow(l), moving: here && model.live?.paused != true, flare: model.flaring)
                VStack(alignment: .leading, spacing: 8) {
                    Text(l.short).font(Type.title).tracking(-0.4).lineHeight(.exact(points: 21)).lineLimit(3).minimumScaleFactor(0.75)
                        .fixedSize(horizontal: false, vertical: true).frame(width: 90, alignment: .leading)
                    Bars(lift: l, at: model.flaring ? nil : c.set, w: 20, h: 7)
                }
                .at(14, 36)
                HStack(spacing: 6) {
                    if l.bodyweight != true { NumberTile(f: .weight, value: c.weight, unit: "kg") }
                    NumberTile(f: .reps, value: Double(c.reps), unit: l.timed == true ? "sec" : "reps").frame(maxWidth: l.bodyweight == true ? .infinity : 82)
                }
                .disabled(model.flaring)
                .padding(.horizontal, 10).at(0, 118)
                HStack(spacing: 6) {
                    Text("Set \(c.set + 1) of \(l.sets.count)").fixedSize()
                    Spacer(minLength: 0)
                    Text(before(l)).minimumScaleFactor(0.8)
                }
                .font(Type.small).monospacedDigit().lineLimit(1).frame(height: 16).padding(.horizontal, 15).at(0, 171)
                WideButton(title: "Done", go: true) { model.done() }
                    .disabled(model.flaring)
                    .padding(10).frame(maxHeight: .infinity, alignment: .bottom)
            }
        }
    }

    /// What to measure this set by: the one before it, else Coach's step, else last time,
    /// else what the program asks.
    private func before(_ l: Lift) -> String {
        if let k = l.sets.lastIndex(where: \.done) { return "Last: \(GymFmt.one(l.sets[k].weight, l.sets[k].reps, l))" }
        if let up = l.up { return up.replacingOccurrences(of: " from last time", with: "") }
        if let x = l.last.first { return "Before: \(GymFmt.one(x.weight, x.reps, l))" }
        return "Aim \(l.target.components(separatedBy: "× ").last ?? l.target)"
    }
}

/// A number he can change, and it looks it: a tile to press, with the arrows of a dial.
private struct NumberTile: View {
    @Environment(AppModel.self) private var model
    @Environment(\.field) private var field
    @Environment(\.wristDown) private var down
    var f: Cursor.Field
    var value: Double
    var unit: String
    var body: some View {
        Button { model.pick(f) } label: {
            // the number may give way to a long weight, its unit never does
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(GymFmt.kg(value)).font(Type.number).tracking(-1.4).monospacedDigit().contentTransition(.numericText(value: value)).minimumScaleFactor(0.6)
                Text(unit).font(Type.small).fixedSize()
            }
            .lineLimit(1)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 6)
            .frame(height: 48)
            .background { RoundedRectangle(cornerRadius: 16).fill(down ? Color.white.opacity(0.1) : Ink.tile(field)) }
            .overlay(alignment: .top) { Dial(up: true) }.overlay(alignment: .bottom) { Dial(up: false) }
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScale())
        .animation(.snappy(duration: 0.2), value: value)
        .accessibilityLabel("\(GymFmt.kg(value)) \(unit)")
        .accessibilityHint("Opens it to change")
        .accessibilityIdentifier(f == .weight ? "kg" : "reps")
    }
}

/// The small arrows above and below a number that turns.
private struct Dial: View {
    var up: Bool
    var body: some View {
        Image(systemName: up ? "chevron.compact.up" : "chevron.compact.down").font(.system(size: 11, weight: .heavy)).padding(.vertical, 1).accessibilityHidden(true)
    }
}

/// One number, as big as the screen allows: minus, plus and the crown all turn it. It is a
/// screen of its own, so the pager underneath has no claim on the crown.
struct EditView: View {
    @Environment(AppModel.self) private var model
    @State private var crown = 0.0
    @State private var clicked = 0
    @FocusState private var held: Bool

    var body: some View {
        let f = model.turning ?? shown, l = lift(f), field = f == .effort ? Field.rest : Muscle.field(l?.muscle)
        ZStack(alignment: .topLeading) {
            FieldView(f: field).animation(.smooth, value: field)
            Text(l?.short ?? "").font(Type.label).lineLimit(1).minimumScaleFactor(0.75).frame(width: 106, height: 20, alignment: .leading).at(20, Screen.clock - 10)
            Group {
                if f == .effort || l?.bodyweight == true {
                    Text(f == .effort ? "Effort, out of 10" : l?.timed == true ? "Seconds" : "Reps").font(Type.label)
                } else {
                    HStack(spacing: 4) { side("Weight", .weight, f, field); side(l?.timed == true ? "Seconds" : "Reps", .reps, f, field) }
                        .padding(3).background(Capsule().fill(Ink.tile(field))).padding(.horizontal, 12)
                }
            }
            .frame(maxWidth: .infinity).frame(height: 34).at(0, 36)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(GymFmt.kg(value(f))).font(Type.giant).tracking(-2.2).monospacedDigit().contentTransition(.numericText(value: value(f)))
                if f == .weight { Text("kg").font(Type.title) }
            }
            .lineLimit(1).fixedSize().frame(maxWidth: .infinity).frame(height: 60).at(0, 73)
            .accessibilityElement(children: .combine).accessibilityIdentifier("value")
            HStack(spacing: 8) {
                step("minus", -1, "Less"); step("plus", 1, "More")
            }
            .padding(.horizontal, 12).at(0, 138)
            WideButton(title: "OK", go: true) { model.letGo() }.padding(10).frame(maxHeight: .infinity, alignment: .bottom)
        }
        .environment(\.field, field)
        .foregroundStyle(.white)
        .screenFrame()
        .toolbar(.hidden, for: .navigationBar)
        .focusable()
        .focused($held)
        .focusEffectDisabled()
        .digitalCrownRotation($crown, from: -100_000, through: 100_000, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
        .digitalCrownAccessory(.hidden)
        .onChange(of: crown) { _, v in
            let n = Int(v.rounded()), by = n - clicked
            guard by != 0 else { return }
            clicked = n
            withAnimation(.snappy(duration: 0.18)) { model.turn(by: by) }
        }
        .onAppear { held = true; if let f = model.turning { shown = f } }
        .onChange(of: model.turning) { _, f in if let f { shown = f } }
        .onChange(of: held) { _, h in if !h { held = true } }
    }

    /// what it last showed, so it slides away still holding its number
    @State private var shown = Cursor.Field.weight

    private func lift(_ f: Cursor.Field) -> Lift? {
        guard f == .effort else { return model.lift }
        return model.undoable.flatMap { c in model.live?.lifts.indices.contains(c.lift) == true ? model.live?.lifts[c.lift] : nil }
    }
    private func value(_ f: Cursor.Field) -> Double {
        switch f {
        case .weight: model.cursor?.weight ?? 0
        case .reps: Double(model.cursor?.reps ?? 0)
        case .effort: model.lastSet?.effort ?? 8
        }
    }
    private func side(_ t: String, _ me: Cursor.Field, _ f: Cursor.Field, _ c: Field) -> some View {
        Button { withAnimation(.snappy(duration: 0.22)) { model.pick(me) } } label: {
            Text(t).font(Type.label).foregroundStyle(f == me ? c.z.mix(0.82, RGB(0)).color : .white)
                .frame(maxWidth: .infinity).frame(height: 28)
                .background { if f == me { Capsule().fill(.white).matchedGeometryEffect(id: "side", in: sides) } }
                .contentShape(Rectangle().inset(by: -4))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(f == me ? .isSelected : [])
    }
    @Namespace private var sides

    private func step(_ i: String, _ by: Int, _ say: String) -> some View {
        Button {
            if !model.isFixture { WKInterfaceDevice.current().play(.click) }
            withAnimation(.snappy(duration: 0.18)) { model.turn(by: by) }
        } label: {
            Image(systemName: i).font(.system(size: 22, weight: .heavy))
                .frame(maxWidth: .infinity).frame(height: 48)
                .background(RoundedRectangle(cornerRadius: 18).fill(Ink.press))
                .contentShape(Rectangle())
        }
        .buttonStyle(PressScale())
        .buttonRepeatBehavior(.enabled)
        .accessibilityLabel(say)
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
            if let l = model.lift { Hero(lift: l, level: glow(l), moving: model.gymPage == 0 && model.turning == nil, small: true) }
            TimelineView(.periodic(from: .now, by: down ? 1 : 0.25)) { t in
                let left = FixtureText.restLeft ?? max(0, (model.restEnds ?? ends ?? t.date).timeIntervalSince(t.date))
                ZStack(alignment: .topLeading) {
                    Group {
                    Edge().stroke(Color.white.opacity(0.26), lineWidth: 6)
                    Edge().trim(from: 0, to: left / max(1, model.restTotal)).stroke(.white, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                        .animation(.linear(duration: 0.25), value: left)
                    }
                    // watchOS puts the time where the ring turns: the ring breaks around it
                    .mask { ZStack(alignment: .topTrailing) { Rectangle(); Capsule().frame(width: 44, height: 21).offset(x: -8, y: 12.5).blendMode(.destinationOut) }.compositingGroup() }
                    .opacity(down ? 0.5 : 1)
                    Text(GymFmt.clock(left)).font(Type.clock).tracking(-2.1).monospacedDigit().line(47).at(17, 35)
                }
            }
            .allowsHitTesting(false)
            // what comes after, open to change while there is time to load it
            if model.cursor != nil {
                Button { model.pick(model.lift?.bodyweight == true ? .reps : .weight) } label: {
                    HStack(spacing: 4) {
                        Text(next).font(Type.small).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
                        Image(systemName: "chevron.up.chevron.down").font(.system(size: 8, weight: .heavy))
                    }
                    .padding(.horizontal, 9).frame(height: 24).background(Capsule().fill(down ? .white.opacity(0.1) : Ink.tile(.rest))).contentShape(Rectangle().inset(by: -5))
                }
                .buttonStyle(PressScale()).frame(maxWidth: 140, alignment: .leading).at(15, 82)
                .accessibilityIdentifier("next")
            }
            if let x = model.lastSet, x.done {
                Text("Reps left in you?").font(Type.label).line(18).at(18, 110)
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
        let what = GymFmt.one(c.weight, c.reps, l)
        return model.undoable?.lift == c.lift ? "Next \(what)" : "\(l.short.split(separator: " ").last.map(String.init) ?? l.short) \(what)"
    }

    private func beads(_ x: LiftSet) -> some View {
        HStack(spacing: 0) {
            ForEach(0..<5, id: \.self) { i in
                let k = Tone.beads[i], on = x.left.map { Int($0) == i } ?? false
                Button { withAnimation(.bouncy(duration: 0.5)) { model.say(left: i) } } label: {
                    Text("\(i)").font(.ui(17, .heavy)).foregroundStyle(RGB(0x1a1038).color)
                        .frame(width: 31, height: 31)
                        .background(Circle().fill(k.color)).overlay { if on { Circle().strokeBorder(.white, lineWidth: 2.5) } }
                        .scaleEffect(on ? 1.16 : x.left == nil ? 1 : 0.88)
                        .opacity(x.left == nil || on ? 1 : 0.62)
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
        guard let e, Double(i) <= e else { return .white.opacity(0.26) }
        return Tone.effort(e).color
    }

    private func effort(_ x: LiftSet) -> some View {
        Button { withAnimation(.snappy(duration: 0.2)) { model.pick(.effort) } } label: {
            HStack(spacing: 8) {
                Text("Effort").font(Type.small)
                HStack(spacing: 2.5) {
                    ForEach(1...10, id: \.self) { i in
                        RoundedRectangle(cornerRadius: 2).fill(tick(i, x.effort)).frame(height: 7)
                    }
                }
                Text(x.effort.map(GymFmt.kg) ?? "").font(Type.label).monospacedDigit().frame(minWidth: 18, alignment: .trailing).contentTransition(.numericText(value: x.effort ?? 0))
                Image(systemName: "chevron.up.chevron.down").font(.system(size: 8, weight: .heavy))
            }
            .padding(.horizontal, 5).frame(height: 22)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .opacity(x.effort == nil ? 0 : 1)
        .offset(y: x.effort == nil ? -5 : 0)
        .disabled(x.effort == nil)
        .accessibilityLabel("Effort \(x.effort.map(GymFmt.kg) ?? "not set") of 10")
        .accessibilityHint("Opens it to change")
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
            HeartShape().fill(.white).frame(width: size, height: size).scaleEffect(1 + 0.2 * up * up * (3 - 2 * up), anchor: UnitPoint(x: 0.5, y: 0.6))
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
                Text(hr.map(String.init) ?? "--").font(Type.label).monospacedDigit().contentTransition(.numericText(value: Double(hr ?? 0)))
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(hr.map { "Heart rate \($0)" } ?? "Heart rate, waiting")
        }
        .frame(height: 20)
        .offset(x: 20, y: Screen.clock - 10)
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
                    Beating(bpm: hr, size: 38)
                    Text(hr.map(String.init) ?? "--").font(Type.giant).tracking(-2.8).monospacedDigit().contentTransition(.numericText(value: Double(hr ?? 0))).line(62)
                }
                .at(16, 35)
                HStack(alignment: .top, spacing: 22) {
                    let m = FixtureText.trained ?? s.trained(at: t.date)
                    fact("\(m) min", s.paused == true ? "paused" : "training", .white)
                    if let k = w.kcal { fact(Fmt.int(k), "active kcal", .white) }
                }
                .at(18, 103)
                Trace(trace: w.trace, now: t.date).frame(height: 100 * Screen.k).frame(maxHeight: .infinity, alignment: .bottom)
            }
        }
    }
    private func fact(_ a: String, _ b: String, _ c: Color) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(a).font(Type.title).tracking(-0.4).monospacedDigit().foregroundStyle(c).line(21)
            Text(b).font(Type.small).line(20)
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
            ctx.fill(fill, with: .linearGradient(Gradient(colors: [.white.opacity(0.55), .white.opacity(0.04)]), startPoint: CGPoint(x: 0, y: line.boundingRect.minY), endPoint: CGPoint(x: 0, y: size.height)))
            ctx.stroke(line, with: .color(.white), style: StrokeStyle(lineWidth: 3.5, lineCap: .round, lineJoin: .round))
            for m in trace.sets {
                guard let p = on(m.at, pts, size) else { continue }
                let dot = Path(ellipseIn: CGRect(x: p.x - 5, y: p.y - 5, width: 10, height: 10))
                ctx.fill(dot, with: .color(Muscle.field(m.muscle).a.color))
                ctx.stroke(dot, with: .color(.white), lineWidth: 2.5)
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
        .screenFrame()
        .drawingGroup() // a dozen pictures, flattened to one, so the page slides as one
    }
}

/// The field rises over the feet, so the words below them read.
private func shade(_ h: CGFloat, _ f: Field) -> some View {
    LinearGradient(stops: [.init(color: f.z.color.opacity(0), location: 0), .init(color: f.z.color, location: 0.56)], startPoint: .top, endPoint: .bottom)
        .frame(height: h).frame(maxHeight: .infinity, alignment: .bottom).allowsHitTesting(false)
}

private struct BodyPage: View {
    var s: LiveSession
    var body: some View {
        let on = s.lifts.filter { !$0.isSkipped }
        ZStack(alignment: .topLeading) {
            Bodies(s: s)
            shade(96, .bodies)
            VStack(alignment: .leading, spacing: 7) {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text("\(s.ticked)").font(Type.head).tracking(-0.8).monospacedDigit()
                    Text("of \(s.total) sets").font(Type.label)
                }
                .line(25)
                HStack(spacing: on.count > 5 ? 4 : 6) {
                    ForEach(on) { l in
                        HStack(spacing: on.count > 5 ? 1.5 : 2) {
                            ForEach(Array(l.sets.enumerated()), id: \.offset) { _, x in
                                Capsule().fill(x.done ? Muscle.hue(l.muscle).color : .white.opacity(0.28)).frame(height: 6)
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
    var body: some View {
        // one list, however many: the crown runs down it, then off its end to the page before
        ScrollView {
            VStack(spacing: 5) { ForEach(Array(s.lifts.enumerated()), id: \.offset) { i, l in row(i, l) } }
                .padding(.leading, 8).padding(.trailing, 12).padding(.top, 36 * Screen.k).padding(.bottom, 24)
        }
        .scrollIndicators(.hidden)
        // it fades out under the clock
        .mask(LinearGradient(stops: [.init(color: .clear, location: 0.03), .init(color: .black, location: 0.15)], startPoint: .top, endPoint: .bottom))
        .ignoresSafeArea()
    }

    private func row(_ i: Int, _ l: Lift) -> some View {
        let here = model.cursor?.lift == i, f = Muscle.field(l.muscle)
        return Button { model.go(to: i) } label: {
            HStack(spacing: 0) {
                thumb(l).frame(width: 54, height: 54).padding(.trailing, 2)
                VStack(alignment: .leading, spacing: 5) {
                    Text(l.short).font(Type.label).lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(.white)
                    Bars(lift: l, at: here ? model.cursor?.set : nil, w: 12, h: 5)
                }
                Spacer(minLength: 0)
            }
            .padding(.trailing, 10)
            .frame(height: 48)
            .background(LinearGradient(colors: [f.a.color, f.z.color], startPoint: .leading, endPoint: .trailing))
            .clipShape(RoundedRectangle(cornerRadius: 18))
            .overlay { if here { RoundedRectangle(cornerRadius: 18).strokeBorder(.white, lineWidth: 2.5) } }
            .opacity(l.isSkipped ? 0.45 : 1)
        }
        .buttonStyle(PressScale())
    }

    @ViewBuilder private func thumb(_ l: Lift) -> some View {
        if let id = l.figure, let b = Figures.shared.still("\(id)-still-base"), let g = Figures.shared.still("\(id)-still-glow") {
            ZStack { Image(decorative: b, scale: 1).resizable(); Glow(image: g, hue: Muscle.field(l.muscle).lit, level: glow(l)) }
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
                tile(p ? "Carry on" : "Pause", p ? .play : .pause, .amber) { model.pause() }
                tile("Finish", .flag, .red) { withAnimation(.smooth) { model.gym = .finish } }.disabled(none).opacity(none ? 0.45 : 1)
            }
            tile("Take the last set back", .undo, .blue) { model.undoSet(); back() }.disabled(none).opacity(none ? 0.45 : 1)
        }
        .padding(.horizontal, 12)
        .padding(.top, 36 * Screen.k)
        .frame(maxHeight: .infinity, alignment: .top)
        .screenFrame()
    }
    private func tile(_ t: String, _ g: Glyph, _ k: Field, _ act: @escaping () -> Void) -> some View {
        Button(action: act) {
            VStack(spacing: 8) {
                GlyphView(glyph: g, size: 30, lineWidth: 2.6)
                Text(t).font(Type.label).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity).frame(height: 86 * Screen.k)
            .background(RoundedRectangle(cornerRadius: 26).fill(LinearGradient(colors: [k.a.color, k.z.color], startPoint: .topLeading, endPoint: .bottomTrailing)))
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
            Text(s.name).font(Type.head).tracking(-0.6).lineLimit(2).minimumScaleFactor(0.7).frame(width: 120, alignment: .leading).at(14, 42)
            VStack(alignment: .leading, spacing: 5) {
                Text("Let’s go.").font(Type.title)
                Text("\(n) lift\(n == 1 ? "" : "s"), from your phone").font(Type.small)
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
            HeartShape().fill(.white).frame(width: 41, height: 41).at(14, 40)
            Balanced { Text("Record your heart, and save to Apple Health?").font(Type.title).tracking(-0.3).lineHeight(.exact(points: 22)) }
                .frame(width: 169, alignment: .leading).at(15, 92)
            Text("Apple asks you next.").font(Type.small).line(16).at(15, 166)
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
            shade(160, .finish)
            VStack(alignment: .leading, spacing: 7) {
                Text(left > 0 ? "\(s.name), so far." : "\(s.name) is done.").font(Type.title).tracking(-0.3).lineLimit(1).minimumScaleFactor(0.7)
                TimelineView(.everyMinute) { t in
                    let m = FixtureText.trained ?? s.trained(at: t.date)
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text("\(s.ticked)").font(Type.number).tracking(-1.4)
                        Text(left > 0 ? "of \(s.total) sets in \(m) minute\(m == 1 ? "" : "s")" : "set\(s.ticked == 1 ? "" : "s") in \(m) minute\(m == 1 ? "" : "s")")
                            .font(Type.small)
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

/// A solid tile on the field.
private struct Plate<C: View>: View {
    @Environment(\.field) private var field
    @ViewBuilder var content: C
    var body: some View {
        HStack(spacing: 9) { content; Spacer(minLength: 0) }
            .padding(.vertical, 8).padding(.horizontal, 12)
            .background(RoundedRectangle(cornerRadius: 17).fill(Ink.tile(field)))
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
        let f1 = best == nil ? Field.finish : .record
        ZStack(alignment: .topLeading) {
            FieldView(f: f1)
            if let lift { Hero(lift: lift, level: 1) }
            Text(best == nil ? "\(f.name ?? "Workout") saved" : "Heaviest yet").font(Type.title).tracking(-0.4).lineHeight(.exact(points: 21)).foregroundStyle(f1.lit.color)
                .lineLimit(2).minimumScaleFactor(0.8).fixedSize(horizontal: false, vertical: true).frame(width: 86, alignment: .leading)
                .at(14, 36)
            Text(best.map { "\(GymFmt.kg($0.weight))\($0.reps.map { r in " × \(r)" } ?? " kg")" } ?? "\(f.sets ?? 0) set\(f.sets == 1 ? "" : "s")").font(Type.head).tracking(-0.9).monospacedDigit()
                .line(27).at(14, 84)
            VStack(spacing: 6) {
                if model.kept.contains(where: { $0.session != nil }) {
                    Plate { two("Kept on your watch", "It goes to your Mac when it answers") }
                }
                health
                if let n = next {
                    Plate {
                        VStack(alignment: .leading, spacing: 0) {
                            Text("Next").font(Type.small)
                            Text("\(n.name), \(n.when == "Tomorrow" ? "tomorrow" : n.when)").font(Type.label).lineLimit(1).minimumScaleFactor(0.8)
                        }
                    }
                }
            }
            .padding(10).frame(maxHeight: .infinity, alignment: .bottom)
        }
        .environment(\.field, f1)
        .foregroundStyle(.white)
        .screenFrame()
        .onAppear { Figures.shared.want([lift?.figure]) }
    }

    /// The tick waits for Health's own answer.
    @ViewBuilder private var health: some View {
        switch model.workout.state {
        case let .saved(x):
            Plate {
                GlyphView(glyph: .tick, size: 15, lineWidth: 3.2).foregroundStyle(RGB(0x0f7a45).color)
                    .frame(width: 25, height: 25).background(Circle().fill(.white))
                    .scaleEffect(landed ? 1 : 0.5).opacity(landed ? 1 : 0)
                    .onAppear { withAnimation(.bouncy(duration: 0.6).delay(0.35)) { landed = true } }
                two("In Apple Health", [x.average.map { "\($0) average" }, x.kcal.map { "\($0) kcal" }].compactMap { $0 }.joined(separator: ", "))
            }
        case .saving: Plate { two("Saving to Apple Health", "") }
        case .takenOver: Plate { two("Part is in Apple Health", "Another app recorded the rest") }
        case let .failed(why): Plate { two("Not in Apple Health", why) }
        default:
            Button { model.askApple() } label: { Plate { two("Not in Apple Health", model.workout.access == .unknown ? "Tap to turn it on" : "Nova has no access to it") } }.buttonStyle(PressScale())
        }
    }

    private func two(_ a: String, _ b: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(a).font(Type.label).lineLimit(1).minimumScaleFactor(0.8)
            if !b.isEmpty { Text(b).font(Type.small).lineLimit(1).minimumScaleFactor(0.75) }
        }
    }
}

// MARK: when something gets in the way

private struct TakenOverView: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        ZStack(alignment: .topLeading) {
            if let l = model.lift { Hero(lift: l, level: 0.2, moving: false).opacity(0.5) }
            shade(200, .orange)
            VStack(alignment: .leading, spacing: 7) {
                Balanced { Text("Another app is recording now.").font(Type.title).tracking(-0.3).lineHeight(.exact(points: 22)) }
                Text("Your sets are safe here.").font(Type.small)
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
            shade(200, .amber)
            VStack(alignment: .leading, spacing: 7) {
                Text("Still training?").font(Type.title).tracking(-0.3)
                Text("No set for 30 minutes. In another 30 I stop, back at your last set.").font(Type.small).lineHeight(.exact(points: 17)).fixedSize(horizontal: false, vertical: true)
            }
            .frame(width: 169, alignment: .leading).at(15, 62)
            HStack(spacing: 6) {
                WideButton(title: "Finish", height: 37) { model.idleFinish() }
                WideButton(title: "Still going", go: true, height: 37) { model.stillGoing() }
            }
            .padding(10).frame(maxHeight: .infinity, alignment: .bottom)
        }
    }
}
