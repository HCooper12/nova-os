import SwiftUI

// Train (mockup 149): what today asks for. The workout itself is WorkoutView.swift,
// and the page just after one is SavedView there (mockup 153).

/// The third page: what today asks for.
struct TrainPage: View {
    @Environment(AppModel.self) private var model
    private var c: RGB { model.finished != nil || model.train?.done != nil ? Nova.say : Nova.steps }

    var body: some View {
        if let f = model.finished, model.live == nil, model.train?.plan == nil {
            SavedView(f: f, next: model.train?.next)
        } else {
            ZStack(alignment: .topLeading) {
                ScreenTint(c: c)
                ScreenTitle(text: "Train", c: c)
                Page { content }
            }
            .screenFrame()
        }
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
