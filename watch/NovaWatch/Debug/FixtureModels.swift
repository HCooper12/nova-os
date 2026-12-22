#if DEBUG
import SwiftUI

// `-novaFixture <name>` draws one screen with exactly the mockup's content
// (times aside: the simulator's clock is set when it is photographed), so
// it can be photographed beside mockup 119. Debug builds only: this file is
// compiled out of Release, and nothing else reads the launch argument.

extension Fixture {
    static var gallery: AnyView? = nil

    static let ask = "How much protein have I got left?"
    static let answer = "Forty-eight grams. Dinner covers it."

    static func model(named name: String) -> AppModel {
        let m = AppModel(fixture: true)
        let mockToday = Today(at: nil, date: nil,
                              protein: Metric(value: 76, goal: 172), kcal: Metric(value: 1180, goal: 2600),
                              steps: nil, stepsAt: nil, hrv: nil, session: nil,
                              usuals: [
                                Usual(key: "chicken", name: "Chicken rice bowl", macros: Macros(p: 48, c: nil, f: nil, kcal: 610), count: nil, lastDate: nil),
                                Usual(key: "tuna", name: "Tuna wrap", macros: Macros(p: 34, c: nil, f: nil, kcal: 430), count: nil, lastDate: nil),
                              ], usualsError: nil)
        let panel = TalkPanel(number: "48", unit: "g", label: "protein left", progress: 0.72)
        switch name {
        case "talk-rest":
            FixtureText.restLine = "Push at 5:30.\n48 g protein to go."
            // the rest rings: 36.2, 34.6 and 27 of 50.3
            m.today = Today(protein: Metric(value: 36.2, goal: 50.3), kcal: Metric(value: 34.6, goal: 50.3), steps: Metric(value: 27, goal: 50.3))
        case "talk-listening":
            FixtureText.heard = ask
            m.talk = .listening
        case "talk-thinking":
            m.talk = .thinking(heard: ask)
        case "talk-speaking":
            m.talk = .speaking(heard: ask, text: answer, lit: 6)
            m.panel = panel
        case "talk-done":
            m.talk = .done(text: answer)
            m.panel = panel
        case "fuel":
            m.today = mockToday
            m.page = 1
        case "estimate":
            m.today = mockToday
            m.page = 1
            m.estimate = .ready(Estimate(estimateId: "fixture", heard: "Two eggs on toast and a long black", name: nil,
                                         lines: [EstimateLine(name: "2 eggs", kcal: 148), EstimateLine(name: "Toast, 2 slices", kcal: 190), EstimateLine(name: "Long black", kcal: 4)],
                                         macros: Macros(p: 19, c: nil, f: nil, kcal: 342)), dropped: [])
            m.path = [.estimate]
        case "portion":
            m.today = mockToday
            m.page = 1
            portionTimes = 1.5
            m.path = [.portion(Usual(key: "chicken", name: "Chicken rice bowl", macros: Macros(p: 48, c: nil, f: nil, kcal: 610), count: nil, lastDate: nil))]
        case "offline-kept":
            FixtureText.keptSentence = "Your phone is out of reach. I will send this when it is back."
            m.today = mockToday
            m.page = 1
            m.kept = [PendingWrite(idempotencyKey: "fixture-kept-0001", kind: .usual(key: "tuna", times: 1), name: "Tuna wrap",
                                   macros: Macros(p: 34, c: nil, f: nil, kcal: 430), keptAt: .now)]
            m.path = [.kept]
        case "unreachable":
            FixtureText.time = "1:52 pm"
            FixtureText.unreachableNote = "Logging and capture still work here. Questions need the Mac awake."
            m.talk = .unreachable(lastSeen: .now)
        case "w1", "w2", "w3":
            m.today = Mock149.today
            m.page = 1
            if name == "w2" { FixtureText.scrollTo = "say" }
            if name == "w3" { m.path = [.meal(Mock149.today.meals![2])] }
        case "w4":
            m.train = Train(state: "planned", plan: TrainPlan(routineId: "r", name: "Pull A", line: "8 lifts, 16 sets, 75 min", lifts: Mock149.lifts(done: 0)))
            m.page = 2
        case "w5", "w6", "w7", "w8", "w9":
            m.today = Mock149.today
            m.page = 2
            let done = name == "w8" ? 16 : name == "w7" ? 2 : name == "w9" ? 5 : name == "w6" ? 1 : 0
            let s = LiveSession(startedAt: 0, name: "Pull A", lifts: Mock149.lifts(done: done))
            m.live = s
            m.cursor = s.nextLift(after: 0).flatMap { Cursor.at(s, lift: $0) } ?? Cursor.at(s, lift: 7)
            m.gym = name == "w5" ? .set : name == "w6" ? .rest : name == "w7" ? .list : .finish
            if name == "w6" { FixtureText.restLeft = 72; m.restTotal = 90 * 326.7 / (326.7 - 110) * 72 / 90 / 1.0; m.restEnds = .now + 72; m.undoable = m.cursor }
            FixtureText.trained = 71
            m.path = [.live]
        case "w10", "w11":
            m.page = 2
            m.train = name == "w10" ? Train(state: "rest", next: NextSession(name: "Push B", when: "Tomorrow"))
                : Train(state: "done", next: NextSession(name: "Push B", when: "Tomorrow"), done: DoneSession(name: "Pull A", sets: 16))
            if name == "w11" { m.finished = FinishResult(name: "Pull A", sets: 16, minutes: 71, prs: [Best(name: "Lat Pulldown", weight: 62.5, reps: 10, was: 60)]) }
        case "steps":
            m.today = Today(protein: nil, kcal: nil, steps: Metric(value: 6420, goal: 10000))
            m.steps = 6420
            m.stepMetres = 4900
            m.stepHours = [0, 0, 0, 0, 0, 40, 620, 1480, 310, 220, 180, 560, 900, 240, 150, 330, 1390]
            m.stepWeek = StepWeek(goal: 10000, days: zip(["T", "F", "S", "S", "M", "T", "W"], [9100.0, 11200, 7600, nil, 10400, 8800, 6420]).enumerated().map { i, d in StepWeek.Day(date: "d\(i)", letter: d.0, steps: d.1, today: i == 6) })
            m.path = [.steps]
        case "pairing":
            m.paired = false
            pairCode = "482913"
        case "living":
            gallery = AnyView(ZStack { Color.black.ignoresSafeArea(); VStack(spacing: 18) { LivingCore(size: 120, since: LivingCore.minute(of: .now)); LivingCore(size: 44, since: LivingCore.minute(of: .now)) } })
        case "widgets", "widgets-face":
            gallery = AnyView(FaceGallery())
        case "widgets-stack":
            gallery = AnyView(StackGallery())
        default:
            break
        }
        return m
    }
}

/// Mockup 149's meals and lifts.
enum Mock149 {
    static func meal(_ slot: String, _ l: String, _ hue: [Double], _ label: String, _ t: String, _ name: String?, _ p: Double, _ k: Double, eaten: Bool = false, open: Bool = false, role: String = "meal") -> Meal {
        Meal(slot: slot, letter: l, hue: hue, label: label, role: role, id: open ? nil : slot, title: t, name: name, macros: open ? nil : Macros(p: p, c: nil, f: nil, kcal: k), eaten: eaten, open: open, options: nil)
    }
    static let today: Today = {
        var t = Today(protein: Metric(value: 60, goal: 165), kcal: Metric(value: 600, goal: 2200), steps: nil)
        var two = meal("lunch", "2", [90, 150, 224], "Meal 2", "Boy-kibble", "Beef mince boy-kibble", 70, 900)
        two.options = [MealOption(id: "lunch", title: "Boy-kibble", name: "Beef mince boy-kibble", macros: two.macros), MealOption(id: "wb", title: "Works Burger", name: "Works Burger", macros: Macros(p: 55, c: nil, f: nil, kcal: 600))]
        t.meals = [meal("preworkout", "P", [199, 120, 158], "Pre-workout", "Rice cakes", "Rice cakes with banana and honey", 3, 160, role: "pre"),
                   meal("breakfast", "1", [214, 142, 74], "Meal 1", "Baked Omelette", "High Protein Baked Omelette", 60, 600, eaten: true),
                   two,
                   meal("snack", "S", [86, 178, 132], "Snack", "YoPRO pouch", nil, 15, 130, role: "extra"),
                   meal("dinner", "3", [95, 105, 190], "Meal 3", "Dinner", nil, 0, 0, open: true)]
        t.usuals = [Usual(key: "tuna", name: "Tuna wrap", macros: Macros(p: 34, c: nil, f: nil, kcal: 430), count: nil, lastDate: nil)]
        return t
    }()
    static func lifts(done: Int) -> [Lift] {
        let rows: [(String, String, [LastSet])] = [("Incline Dumbbell Curl", "Incline Curl", [LastSet(weight: 15, reps: 10), LastSet(weight: 15, reps: 10)]), ("Wide-Grip Lat Pulldown", "Lat Pulldown", []), ("Cable Hammer Curls", "Hammer Curls", []),
            ("T Bar Close Grip Row", "T Bar Row", [LastSet(weight: 60, reps: 12), LastSet(weight: 60, reps: 10)]), ("Face Pull", "Face Pull", []), ("Reverse Pec Deck", "Reverse Pec Deck", []), ("Seated Cable Row", "Cable Row", []), ("Chest-Supported Row", "Chest-Supported Row", [])]
        var n = done
        return rows.enumerated().map { i, r in
            let sets = (0..<2).map { k in
                defer { n -= 1 }
                return LiftSet(weight: r.2.first?.weight ?? 40, reps: r.2.isEmpty ? 10 : r.2[k].reps, done: n > 0)
            }
            return Lift(exerciseId: "e\(i)", turn: 0, name: r.0, title: r.0, short: r.1, sets: sets, target: "2 × 6–12", last: r.2, rest: 90, step: 2.5)
        }
    }
}

extension Today {
    init(protein: Metric?, kcal: Metric?, steps: Metric?) {
        self.init(at: nil, date: nil, protein: protein, kcal: kcal, steps: steps, stepsAt: nil, hrv: nil, session: nil, usuals: nil, usualsError: nil)
    }
}

/// w15: the complications as he would compose them on a face. Apple draws
/// the face and its clock; this draws the clock where the mockup sketches
/// it, and leaves the job slot empty (that kind waits for a jobs endpoint).
struct FaceGallery: View {
    private let today = Today(at: nil, date: nil, protein: Metric(value: 40, goal: 172), kcal: nil, steps: Metric(value: 3200, goal: 10000),
                              stepsAt: nil, hrv: nil, session: "Push at 5:30 pm", usuals: nil, usualsError: nil)
    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.black.ignoresSafeArea()
            HStack {
                LivingCore(size: 44, since: LivingCore.minute(of: .now))
                Spacer()
                Text("10:09").font(.ui(40, .semibold)).tracking(-1.2).monospacedDigit().foregroundStyle(.white)
            }
            .padding(.horizontal, 18).padding(.top, 22)
            NextRectangular(today: today, paired: true)
                .padding(.horizontal, 18).padding(.top, 86)
            VStack {
                Spacer()
                HStack {
                    MetricCircular(value: today.protein?.value, progress: today.protein?.progress, c: Nova.protein, text: { Fmt.int($0) })
                    Spacer()
                    MetricCircular(value: today.steps?.value, progress: today.steps?.progress, c: Nova.steps, text: { Fmt.compact($0) }, fontSize: 13)
                    Spacer()
                    FuelCircular(progress: 0.62)
                }
                .padding(.horizontal, 16).padding(.bottom, 18)
            }
        }
        .screenFrame()
        .toolbar(.hidden, for: .navigationBar)
    }
}

/// w16: the Smart Stack cards. The Forge card waits for a jobs endpoint, so
/// the Fuel card is the top one here.
struct StackGallery: View {
    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.black.ignoresSafeArea()
            VStack(spacing: 6) {
                StackPlate(c: Nova.protein) {
                    StackFuelContent(left: 132, usualName: "Oats and whey", paired: true) { PlusDisc() }
                }
                StackPlate(c: nil) { StackTalkContent() }
                Spacer(minLength: 0)
            }
            .padding(EdgeInsets(top: 34, leading: 8, bottom: 0, trailing: 8))
        }
        .screenFrame()
    }
}
#endif
