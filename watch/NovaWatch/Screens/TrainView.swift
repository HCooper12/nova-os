import SwiftUI

// Train (mockup 149): what today asks for. The workout itself is WorkoutView.swift,
// and the page just after one is SavedView there (mockup 153).

/// The third page: what today asks for.
struct TrainPage: View {
    @Environment(AppModel.self) private var model
    private var first: Lift? { model.train?.plan?.lifts.first { !$0.isSkipped } }
    private var f: Field {
        if model.live != nil { return Muscle.field(model.lift?.muscle) }
        if model.finished != nil || model.train?.done != nil { return .finish }
        return first.map { Muscle.field($0.muscle) } ?? .rest
    }

    var body: some View {
        if let f = model.finished, model.live == nil, model.train?.plan == nil {
            SavedView(f: f, next: model.train?.next)
        } else {
            ZStack(alignment: .topLeading) {
                FieldView(f: f)
                if model.live == nil, let l = first, model.finished == nil, model.train?.done == nil { Color.clear.overlay(alignment: .topTrailing) { Hero(lift: l, level: 0.9, moving: model.page == 2) }.screenFrame() }
                ScreenTitle(text: "Train", c: RGB(0xffffff)).offset(y: Screen.clock - 20)
                Page { content }
            }
            .environment(\.field, f)
            .screenFrame()
        }
    }

    @ViewBuilder private var content: some View {
        if let s = model.live {
            say("\(s.name) is open.")
            sub("\(s.ticked) of \(s.total) sets done")
            Spacer(minLength: 4)
            WideButton(title: "Carry on", go: true) { model.path = [.live] }
        } else if let t = model.train {
            if model.finished != nil || t.done != nil { done(t) } else if let p = t.plan { plan(p) } else { rest(t) }
        } else if let why = model.trainSay {
            Text(why).font(Type.title).foregroundStyle(.white).fixedSize(horizontal: false, vertical: true).padding(.top, 2)
            Spacer(minLength: 4)
            WideButton(title: "Try again", go: true) { Task { await model.refreshTrain() } }
        } else {
            Bone(width: 120, height: 20).padding(.top, 4)
            Bone(width: 150, height: 11).padding(.top, 8)
            ForEach(0..<2, id: \.self) { _ in RoundedRectangle(cornerRadius: 15).fill(Nova.row.color).frame(height: 40).padding(.top, 5) }
        }
    }

    @ViewBuilder private func plan(_ p: TrainPlan) -> some View {
        Text(p.name).font(Type.head).tracking(-0.6).lineLimit(2).minimumScaleFactor(0.7).frame(width: 110, alignment: .leading).padding(.leading, 4).padding(.top, 4)
        Spacer(minLength: 4)
        if let l = first {
            VStack(alignment: .leading, spacing: 1) {
                Text(l.short).font(Type.label).lineLimit(1).minimumScaleFactor(0.8)
                Text(l.last.first.map { "First up. Last time \(GymFmt.one($0.weight, $0.reps, l))" } ?? "First up. \(l.target)").font(Type.small).lineLimit(1).minimumScaleFactor(0.75)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 7).padding(.horizontal, 11)
            .background(RoundedRectangle(cornerRadius: 16).fill(Ink.tile(self.f)))
        }
        sub(p.line).padding(.bottom, 7).padding(.top, 3)
        if let why = model.trainSay { Text(why).font(Type.small).foregroundStyle(.white).lineLimit(2) }
        WideButton(title: "Begin", go: true) { model.begin() }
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
                Text("Heaviest yet").font(Type.small)
                Text("\(b.name) \(GymFmt.kg(b.weight)) kg\(b.reps.map { " × \($0)" } ?? "")").font(Type.label).foregroundStyle(Field.record.lit.color)
                    .lineLimit(1).minimumScaleFactor(0.75)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 9).padding(.horizontal, 11)
            .background(RoundedRectangle(cornerRadius: 16).fill(Ink.tile(self.f)))
        }
        Spacer(minLength: 4)
        if let p = t.plan { WideButton(title: "Begin \(p.name)", go: true) { model.begin() } } else { nextUp(t) }
    }

    @ViewBuilder private func rest(_ t: Train) -> some View {
        say("Rest today.")
        Spacer(minLength: 4)
        nextUp(t)
    }

    @ViewBuilder private func nextUp(_ t: Train) -> some View {
        if let n = t.next {
            VStack(alignment: .leading, spacing: 1) {
                Text("Next").font(Type.small)
                Text("\(n.name), \(n.when == "Tomorrow" ? "tomorrow" : n.when)").font(Type.label).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 9).padding(.horizontal, 11)
            .background(RoundedRectangle(cornerRadius: 16).fill(Ink.tile(self.f)))
        }
    }

    private func say(_ s: String) -> some View {
        Text(s).font(Type.head).tracking(-0.6).foregroundStyle(.white).lineLimit(2).minimumScaleFactor(0.8)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.leading, 4)
    }
    private func sub(_ s: String) -> some View {
        Text(s).font(Type.small).lineLimit(1).minimumScaleFactor(0.85).padding(.leading, 4).padding(.top, 2)
    }
}
