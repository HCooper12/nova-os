import SwiftUI
import WidgetKit

/// Steps (his ask, 23 Dec 2026): what the complication opens. Today's count as the
/// watch counts it, the hours it came from, and the week against his goal.
struct StepsView: View {
    @Environment(AppModel.self) private var model
    private let c = Nova.steps

    private var n: Double? { model.steps ?? model.today?.steps?.value }
    private var goal: Double? { model.stepWeek?.goal ?? model.today?.steps?.goal }

    var body: some View {
        ZStack(alignment: .topLeading) {
            ScreenTint(c: c)
            ScreenTitle(text: "Steps", c: c)
            Page {
                hero
                hours.padding(.top, 9)
                Spacer(minLength: 6)
                week
            }
        }
        .screenFrame()
        .toolbar(.hidden, for: .navigationBar)
        .task { await model.openSteps() }
        .onDisappear { model.closeSteps() }
    }

    private var hero: some View {
        HStack(spacing: 10) {
            Ring(fraction: goal.map { g in g > 0 ? min(1, (n ?? 0) / g) : 0 } ?? 0, color: c, width: 6.5)
                .frame(width: 50, height: 50).padding(3)
                .animation(.smooth(duration: 0.55), value: n)
            VStack(alignment: .leading, spacing: 1) {
                if let n {
                    Text(Fmt.int(n)).font(.ui(30, .bold)).tracking(-0.9).monospacedDigit().foregroundStyle(.white)
                        .contentTransition(.numericText(value: n)).animation(.snappy, value: n).frame(height: 30)
                } else {
                    Bone(width: 84, height: 24)
                }
                Text(under).font(.ui(12.5, .medium)).foregroundStyle(Nova.t2(c)).lineLimit(1).minimumScaleFactor(0.8)
            }
        }
        .frame(height: 56)
    }

    private var under: String {
        var parts: [String] = []
        if let n, let goal { parts.append(n >= goal ? "goal reached" : "\(Fmt.int(goal - n)) to go") }
        if let m = model.stepMetres, m >= 100 { parts.append(String(format: "%.1f km", m / 1000)) }
        return parts.isEmpty ? (StepCounter.available ? " " : "from Apple Health") : parts.joined(separator: " · ")
    }

    /// Each hour a bar, from five in the morning unless he was up before it.
    @ViewBuilder private var hours: some View {
        let from = model.stepHours.firstIndex { $0 > 0 }.map { min($0, 5) } ?? 5
        let top = max(1, model.stepHours.max() ?? 1)
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .bottom, spacing: 2) {
                ForEach(from..<24, id: \.self) { h in
                    let v = h < model.stepHours.count ? model.stepHours[h] : nil
                    Capsule().fill(v == nil ? Nova.segOff.color.opacity(0.6) : h == model.stepHours.count - 1 ? c.color : c.color.opacity(0.62))
                        .frame(maxWidth: .infinity)
                        .frame(height: max(3, 34 * (v ?? 0) / top))
                }
            }
            .frame(height: 34, alignment: .bottom)
            .animation(.smooth(duration: 0.5), value: model.stepHours)
            // the labels stand under their own bars
            GeometryReader { g in
                let w = g.size.width / CGFloat(24 - from)
                Text("\(from == 0 ? 12 : from) am")
                if from < 10 { Text("noon").position(x: w * (CGFloat(12 - from) + 0.5), y: 6) }
                Text("6 pm").position(x: w * (CGFloat(18 - from) + 0.5), y: 6)
            }
            .frame(height: 12)
            .font(.ui(10, .medium)).foregroundStyle(Nova.t3(c))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Steps by the hour. The most was \(Fmt.int(top)) in one hour")
    }

    @ViewBuilder private var week: some View {
        if let w = model.stepWeek {
            let top = max(w.goal ?? 1, w.days.compactMap(\.steps).max() ?? 1, n ?? 0)
            VStack(spacing: 4) {
                ZStack(alignment: .bottom) {
                    HStack(alignment: .bottom, spacing: 6) {
                        ForEach(w.days) { d in
                            let v = d.today == true ? n ?? d.steps : d.steps
                            RoundedRectangle(cornerRadius: 4)
                                .fill(v == nil ? AnyShapeStyle(Nova.segOff.color.opacity(0.6)) : AnyShapeStyle((v! >= (w.goal ?? .infinity) ? Nova.say : c).color.opacity(d.today == true ? 1 : 0.62)))
                                .frame(maxWidth: .infinity).frame(height: max(3, 46 * (v ?? 0) / top))
                        }
                    }
                    if let g = w.goal, g > 0 {
                        Rectangle().fill(.white.opacity(0.55)).frame(height: 1).offset(y: -46 * g / top)
                    }
                }
                .frame(height: 46, alignment: .bottom)
                HStack(spacing: 6) {
                    ForEach(w.days) { d in
                        Text(d.letter).font(.ui(11, .semibold)).foregroundStyle(d.today == true ? c.color : Nova.t3(c)).frame(maxWidth: .infinity)
                    }
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("The last seven days: " + w.days.map { "\($0.letter) \($0.steps.map(Fmt.int) ?? "no reading")" }.joined(separator: ", "))
        } else {
            HStack(alignment: .bottom, spacing: 6) { ForEach(0..<7, id: \.self) { _ in RoundedRectangle(cornerRadius: 4).fill(Nova.row.color).frame(height: 30) } }.frame(height: 62, alignment: .top)
        }
    }
}

extension AppModel {
    /// The watch's own count, on screen and on the face, without waiting for the Mac.
    func countSteps() async {
        guard !isFixture else { return }
        guard let n = await counter.today(today) else { return }
        show(steps: n)
    }

    private func show(steps n: Double) {
        guard n != steps else { return }
        steps = n
        if today?.steps != nil { today?.steps?.value = n } else { today?.steps = Metric(value: n, goal: stepWeek?.goal) }
        WidgetCenter.shared.reloadTimelines(ofKind: "nova.steps")
    }

    func openSteps() async {
        guard !isFixture else { return }
        await countSteps()
        let start = Calendar.current.startOfDay(for: .now)
        counter.watch(from: start) { [weak self] _ in Task { @MainActor in await self?.countSteps() } }
        async let h = counter.hours()
        async let m = counter.metres(from: start)
        let (hours, metres) = await (h, m)
        stepHours = hours
        stepMetres = metres
        if let w = try? await door.steps() { withAnimation(.smooth) { stepWeek = w } }
    }

    func closeSteps() { if !isFixture { counter.stop() } }
}
