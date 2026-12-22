import SwiftUI

// Train (mockup 149): today's session, the set in front of him, the rest, all the
// lifts, and the finish. The crown changes the outlined number; Done logs the set.

/// The third page: what today asks for.
struct TrainPage: View {
    @Environment(AppModel.self) private var model
    private var c: RGB { model.finished != nil || model.train?.done != nil ? Nova.say : Nova.steps }

    var body: some View {
        ZStack(alignment: .topLeading) {
            ScreenTint(c: c)
            ScreenTitle(text: "Train", c: c)
            Page { content }
        }
        .screenFrame()
    }

    @ViewBuilder private var content: some View {
        if let s = model.live {
            say("\(s.name) is open.")
            sub("\(s.ticked) of \(s.total) sets done")
            Spacer(minLength: 4)
            PillButton(title: "Carry on", kind: .go) { model.path = [.live] }
        } else if let t = model.train {
            if model.finished != nil || t.done != nil { done(t) } else if let p = t.plan { plan(p) } else { rest(t) }
        } else if let why = model.trainSay {
            Text(why).font(.serif(17, .medium)).foregroundStyle(.white).fixedSize(horizontal: false, vertical: true).padding(.top, 2)
            Spacer(minLength: 4)
            PillButton(title: "Try again", kind: .neutral) { Task { await model.refreshTrain() } }
        } else {
            Bone(width: 120, height: 20).padding(.top, 4)
            Bone(width: 150, height: 11).padding(.top, 8)
            ForEach(0..<2, id: \.self) { _ in RoundedRectangle(cornerRadius: 15).fill(Nova.row.color).frame(height: 40).padding(.top, 5) }
        }
    }

    @ViewBuilder private func plan(_ p: TrainPlan) -> some View {
        say("\(p.name) today.")
        sub(p.line).padding(.bottom, 8)
        ForEach(p.lifts.filter { !$0.isSkipped }.prefix(Screen.small ? 1 : 2)) { l in
            VStack(alignment: .leading, spacing: 0) {
                Text(l.title).font(.ui(14, .semibold)).lineLimit(1).minimumScaleFactor(0.85).foregroundStyle(.white)
                Text(l.last.first.map { "\(l.target) · last \(GymFmt.one($0.weight, $0.reps, l))" } ?? l.target)
                    .font(.ui(11.5, .medium)).foregroundStyle(Nova.t3(c)).lineLimit(1).minimumScaleFactor(0.85)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 9)
            .frame(height: 40)
            .background(RoundedRectangle(cornerRadius: 15).fill(Nova.row.color))
            .padding(.bottom, 4)
        }
        if let why = model.trainSay { Text(why).font(.ui(11.5, .medium)).foregroundStyle(Nova.or.color).lineLimit(2) }
        Spacer(minLength: 4)
        PillButton(title: "Begin", kind: .go) { model.begin() }
    }

    @ViewBuilder private func done(_ t: Train) -> some View {
        let f = model.finished
        say("\(f?.name ?? t.done?.name ?? "Today's workout") is done.")
        if let n = f?.sets ?? t.done?.sets {
            sub((f?.minutes).map { $0 > 0 ? "\(n) sets in \($0) minutes" : "\(n) sets" } ?? "\(n) sets")
        }
        Spacer(minLength: 4)
        if model.kept.contains(where: { $0.session != nil }) {
            StatusLine(text: "Kept here until the Mac answers", c: Nova.or)
        } else if let b = f?.prs?.first {
            // gold only for a record the Mac itself has just confirmed
            VStack(alignment: .leading, spacing: 1) {
                Text("Heaviest yet").font(.ui(11.5, .medium)).foregroundStyle(Nova.t3(Nova.gold))
                Text("\(b.name) \(GymFmt.kg(b.weight)) kg\(b.reps.map { " × \($0)" } ?? "")").font(.ui(15, .semibold)).foregroundStyle(Nova.gold.color)
                    .lineLimit(1).minimumScaleFactor(0.75)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 9).padding(.horizontal, 11)
            .background(RoundedRectangle(cornerRadius: 16).fill(Nova.plate(Nova.gold)))
        }
        Spacer(minLength: 4)
        if let p = t.plan { PillButton(title: "Begin \(p.name)", kind: .tinted(Nova.steps)) { model.begin() } } else { nextUp(t) }
    }

    @ViewBuilder private func rest(_ t: Train) -> some View {
        say("Rest today.")
        Spacer(minLength: 4)
        nextUp(t)
    }

    @ViewBuilder private func nextUp(_ t: Train) -> some View {
        if let n = t.next {
            VStack(alignment: .leading, spacing: 1) {
                Text("Next").font(.ui(11.5, .medium)).foregroundStyle(Nova.t3(c))
                Text("\(n.name), \(n.when == "Tomorrow" ? "tomorrow" : n.when)").font(.ui(15, .semibold)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 9).padding(.horizontal, 11)
            .background(RoundedRectangle(cornerRadius: 16).fill(Nova.plate(c)))
        }
    }

    private func say(_ s: String) -> some View {
        Text(s).font(.serif(20, .medium)).foregroundStyle(.white).lineLimit(2).minimumScaleFactor(0.8)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.leading, 4)
    }
    private func sub(_ s: String) -> some View {
        Text(s).font(.ui(12.5, .medium)).foregroundStyle(Nova.t2(c)).lineLimit(1).minimumScaleFactor(0.85).padding(.leading, 4).padding(.top, 2)
    }
}

/// The session itself, over the pages, so the crown belongs to the set.
struct LiveView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Group {
            switch model.gym {
            case .set: SetView()
            case .rest: RestView()
            case .list: LiftsView()
            case .finish: FinishView()
            }
        }
        .transition(.opacity)
        .toolbar(.hidden, for: .navigationBar)
        .userActivity("com.haydencooper.novaos.train", isActive: true) { a in a.title = "Workout"; a.isEligibleForHandoff = true }
    }
}

/// `.segs`: a bar for every set, jade when done, white for this one.
struct SetBars: View {
    var sets: [LiftSet]
    var at: Int?
    var width: CGFloat = 18
    var body: some View {
        HStack(spacing: 3) {
            ForEach(Array(sets.enumerated()), id: \.offset) { i, s in
                RoundedRectangle(cornerRadius: 2.5)
                    .fill(s.done ? Nova.say.color : i == at ? .white : Nova.segOff.color)
                    .frame(width: width, height: 5)
            }
        }
        .animation(.snappy, value: sets)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(sets.filter(\.done).count) of \(sets.count) sets done")
    }
}

struct SetView: View {
    @Environment(AppModel.self) private var model
    @State private var crown = 0.0
    @State private var clicked = 0
    @FocusState private var held: Bool
    private let c = Nova.nova

    var body: some View {
        ZStack(alignment: .topLeading) {
            ScreenTint(c: c)
            ScreenTitle(text: "Train", c: c)
            if let l = model.lift, let cur = model.cursor {
                CrownTicks(on: 3 + max(-3, min(3, clicked % 4)), c: c, count: 7)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    .padding(.trailing, 5).padding(.top, 46)
                Page {
                    Text(l.short).font(.ui(17, .semibold)).tracking(-0.17).lineLimit(l.short.count > 22 ? 2 : 1).minimumScaleFactor(0.8).foregroundStyle(.white)
                        .padding(.trailing, 10)
                    HStack(spacing: 8) {
                        SetBars(sets: l.sets, at: cur.set, width: l.sets.count > 5 ? 10 : 18)
                        Text(l.sets.indices.contains(cur.set) && l.sets[cur.set].drop == true ? "Drop \(cur.set + 1) of \(l.sets.count)" : "Set \(cur.set + 1) of \(l.sets.count)")
                            .font(.ui(11.5, .medium)).foregroundStyle(Nova.t3(c)).lineLimit(1)
                    }
                    .padding(.top, 5)
                    Spacer(minLength: 4)
                    numbers(l, cur)
                    Text(under(l, cur)).font(.ui(12.5, .medium)).foregroundStyle(l.up != nil ? Nova.gold.color : Nova.t2(c))
                        .lineLimit(1).minimumScaleFactor(0.8).padding(.top, 7)
                    Spacer(minLength: 4)
                    HStack(spacing: 6) {
                        RoundButton(glyph: .list, label: "All lifts") { withAnimation(.smooth) { model.gym = .list } }
                        PillButton(title: "Done", kind: .go) { model.done() }
                    }
                }
            }
        }
        .screenFrame()
        .focusable()
        .focused($held)
        .digitalCrownRotation($crown, from: -2000, through: 2000, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
        .onChange(of: crown) { _, v in
            let n = Int(v.rounded())
            guard n != clicked else { return }
            withAnimation(.snappy(duration: 0.25)) { model.turn(by: n - clicked) }
            clicked = n
        }
        .onAppear { held = true }
    }

    /// Coach's step when there is one, else last time, else what the program asks for.
    private func under(_ l: Lift, _ cur: Cursor) -> String {
        if let up = l.up { return up }
        if !l.last.isEmpty { return "Last time \(GymFmt.sets(l.last, bodyweight: l.bodyweight == true, timed: l.timed == true))" }
        return "First time. Aim for \(l.target.components(separatedBy: "× ").last ?? l.target)"
    }

    private func numbers(_ l: Lift, _ cur: Cursor) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 7) {
            if l.bodyweight != true {
                number(GymFmt.kg(cur.weight), unit: "kg", value: cur.weight, on: cur.field == .weight) { model.cursor?.field = .weight }
                Text("×").font(.ui(26, .medium)).foregroundStyle(Nova.t3(c))
            }
            number("\(cur.reps)", unit: l.timed == true ? "s" : l.bodyweight == true ? "reps" : nil, value: Double(cur.reps), on: cur.field == .reps) { model.cursor?.field = .reps }
        }
        .minimumScaleFactor(0.7)
        .padding(.leading, cur.field == .weight || l.bodyweight == true ? -7 : 0)
    }

    private func number(_ s: String, unit: String?, value: Double, on: Bool, pick: @escaping () -> Void) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 3) {
            Text(s).font(.ui(44, .bold)).tracking(-1.3).monospacedDigit().foregroundStyle(.white).contentTransition(.numericText(value: value))
            if let unit { Text(unit).font(.ui(16, .semibold)).foregroundStyle(Nova.t2(c)) }
        }
        .lineLimit(1)
        .frame(height: 44)
        .padding(.horizontal, on ? 7 : 0).padding(.vertical, 2)
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Nova.say.color, lineWidth: 2).opacity(on ? 1 : 0))
        .contentShape(Rectangle())
        .onTapGesture { withAnimation(.snappy(duration: 0.25)) { pick() } }
        .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
        .accessibilityHint("Turn the crown to change it")
    }
}

struct RestView: View {
    @Environment(AppModel.self) private var model
    /// what the clock last read, so a rest he skips fades out on its own number, not on 0:00
    @State private var ends: Date?
    private let c = Nova.cy

    var body: some View {
        ZStack(alignment: .topLeading) {
            ScreenTint(c: c)
            ScreenTitle(text: "Rest", c: c)
            VStack(spacing: 0) {
                TimelineView(.periodic(from: .now, by: 0.25)) { t in
                    let left = FixtureText.restLeft ?? max(0, (model.restEnds ?? ends ?? t.date).timeIntervalSince(t.date))
                    ZStack {
                        Ring(fraction: left / max(1, model.restTotal), color: c, width: 7 * 112 / 120)
                            .frame(width: 104 * 112 / 120, height: 104 * 112 / 120)
                            .animation(.linear(duration: 0.25), value: left)
                        Text(GymFmt.clock(left)).font(.ui(34, .bold)).tracking(-0.85).monospacedDigit().foregroundStyle(.white)
                    }
                    .frame(width: 112 * Screen.k, height: 112 * Screen.k)
                }
                .padding(.bottom, 5)
                Text("Next \(model.nextLine)").font(.ui(12.5, .medium)).foregroundStyle(Nova.t2(c)).lineLimit(1).minimumScaleFactor(0.75)
                Spacer(minLength: 4)
                HStack(spacing: 6) {
                    if model.undoable != nil { RoundButton(glyph: .undo, label: "Take that set back") { model.undoSet() } }
                    PillButton(title: "+30 s", kind: .neutral) { model.addRest() }
                    PillButton(title: "Skip", kind: .neutral) { model.endRest(tap: false) }
                }
            }
            .frame(maxWidth: .infinity)
            .padding(EdgeInsets(top: 34, leading: 10, bottom: 10, trailing: 10))
        }
        .screenFrame()
        .onChange(of: model.restEnds, initial: true) { _, e in if let e { ends = e } }
    }
}

struct LiftsView: View {
    @Environment(AppModel.self) private var model
    private let c = Nova.steps

    var body: some View {
        ZStack(alignment: .topLeading) {
            ScreenTint(c: c)
            ScreenTitle(text: model.live?.name ?? "Train", c: c)
            VStack(spacing: 5) {
                ScrollViewReader { r in
                    ScrollView {
                        LazyVStack(spacing: 3) {
                            ForEach(Array((model.live?.lifts ?? []).enumerated()), id: \.offset) { i, l in row(i, l).id(i) }
                        }
                    }
                    .scrollIndicators(.hidden)
                    .onAppear { if let i = model.cursor?.lift, i > 2 { r.scrollTo(i, anchor: .center) } }
                }
                PillButton(title: open ? "Finish early" : "Finish", kind: open ? .stop : .go, height: 32, size: 14) { withAnimation(.smooth) { model.gym = .finish } }
                    .disabled((model.live?.ticked ?? 0) == 0)
                    .opacity((model.live?.ticked ?? 0) == 0 ? 0.45 : 1)
            }
            .padding(EdgeInsets(top: 34, leading: 10, bottom: 10, trailing: 10))
        }
        .screenFrame()
    }

    private var open: Bool { model.live?.nextLift(after: -1) != nil }

    private func row(_ i: Int, _ l: Lift) -> some View {
        let here = model.cursor?.lift == i
        return Button { model.go(to: i) } label: {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(l.short).font(.ui(14, .semibold)).lineLimit(1).truncationMode(.tail).foregroundStyle(.white)
                    Text(sub(l)).font(.ui(11.5, .medium)).foregroundStyle(Nova.t3(c)).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                SetBars(sets: l.sets, at: nil, width: l.sets.count > 3 ? 7 : 12)
            }
            .padding(.leading, 9).padding(.trailing, 9)
            .frame(height: 35)
            .background(RoundedRectangle(cornerRadius: 13).fill(here ? Nova.cy.mix(0.2, Nova.btnBase).color : Nova.row.color))
            .opacity(l.isSkipped ? 0.5 : 1)
        }
        .buttonStyle(PressScale())
    }

    private func sub(_ l: Lift) -> String {
        let bw = l.bodyweight == true, timed = l.timed == true
        if l.isSkipped { return "skipped" }
        if l.doneCount > 0 { return GymFmt.sets(l.sets.filter(\.done).map { LastSet(weight: $0.weight, reps: $0.reps) }, bodyweight: bw, timed: timed) }
        return l.last.isEmpty ? l.target : "last \(GymFmt.sets(l.last, bodyweight: bw, timed: timed))"
    }
}

struct FinishView: View {
    @Environment(AppModel.self) private var model
    private let c = Nova.say

    var body: some View {
        let s = model.live
        let left = (s?.total ?? 0) - (s?.ticked ?? 0)
        ZStack(alignment: .topLeading) {
            ScreenTint(c: c)
            ScreenTitle(text: "Train", c: c)
            VStack(spacing: 0) {
                Text(left > 0 ? "\(s?.name ?? ""), so far." : "\(s?.name ?? "") is done.")
                    .font(.serif(20, .medium)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.75).padding(.top, 4)
                Spacer(minLength: 2)
                Text("\(s?.ticked ?? 0)").font(.ui(52 * Screen.k, .heavy)).tracking(-1.5).foregroundStyle(.white).frame(height: 52 * Screen.k)
                TimelineView(.everyMinute) { t in
                    let m = FixtureText.trained ?? s?.trained(at: t.date) ?? 0
                    Text("set\(s?.ticked == 1 ? "" : "s") in \(m) minute\(m == 1 ? "" : "s")").font(.ui(12.5, .medium)).foregroundStyle(Nova.t2(c)).padding(.top, 4)
                }
                Spacer(minLength: 2)
                if left == 0, let eat = Meals.next(model.today?.meals ?? [], afterTraining: true) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text("Next to eat").font(.ui(11.5, .medium)).foregroundStyle(Nova.t3(c))
                        Text("\(eat.title)\((eat.macros?.p).map { ", \(Fmt.int($0)) g" } ?? "")").font(.ui(15, .semibold)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.75)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 7).padding(.horizontal, 11)
                    .background(RoundedRectangle(cornerRadius: 16).fill(Nova.plate(c)))
                } else if left > 0 {
                    let untouched = s?.lifts.filter { !$0.isSkipped && $0.from == nil && $0.doneCount == 0 }.count ?? 0
                    Text(untouched > 0 ? "\(untouched) lift\(untouched == 1 ? "" : "s") not done. Your phone will offer to move \(untouched == 1 ? "it" : "them")." : "\(left) set\(left == 1 ? "" : "s") not done.").font(.ui(12.5, .medium)).foregroundStyle(Nova.t2(c)).multilineTextAlignment(.center)
                }
                Spacer(minLength: 2)
                HStack(spacing: 6) {
                    if left > 0 { RoundButton(glyph: .x, label: "Keep going") { model.go(to: model.live?.nextLift(after: model.cursor?.lift ?? -1) ?? 0) } }
                    PillButton(title: "Save", kind: .go) { model.finish() }
                }
            }
            .frame(maxWidth: .infinity)
            .padding(EdgeInsets(top: 34, leading: 10, bottom: 10, trailing: 10))
        }
        .screenFrame()
    }
}
