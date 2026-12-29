import Foundation

// Personal bests on the wrist (his ask, 29 Dec 2026), the phone's two moments: a set that
// beats his best says so as he finishes it ("New best pace", src/motion/RecordBanner.jsx),
// and once the Mac has checked it the gold moment plays (src/RecordMoment.jsx, mockup 65).
// The rules are here, away from the drawing, so they can be tested.

/// The numbers to beat, as they stood before today.
struct LiftBest: Codable, Hashable, Sendable {
    var weight: Double
    var e1rm: Double? = nil          // his best estimated 1-rep max
    var history: [Double]? = nil     // that estimate over his last six sessions, oldest first
}

/// A record the Mac has confirmed, with the picture it chose for the lift.
struct Record: Codable, Hashable, Sendable {
    var name: String
    var kind: String                 // "weight", or "e1rm" for an estimate
    var value: Double
    var previous: Double?
    var weight: Double?
    var reps: Int?
    var moment: String               // "stack", "barbell" or "trophy"
    var drop: Int?                   // stack: how many plates the pin moves down
    var plates: [String]?            // stack: what each plate reads, top first
    var old: [Double]?               // barbell: last time's plates on one side
    var side: Double?                // barbell: what went on, each side
    var sideLabel: String?

    var estimated: Bool { kind != "weight" }
    var rise: Double? { previous.map { ((value - $0) * 10).rounded() / 10 } }
    var head: String { previous == nil ? "First on record" : "New personal best" }
    var line: String {
        guard let w = weight, let r = reps else { return name }
        return "\(name), \(GymFmt.kg(w)) kg × \(r)"
    }
}

/// A set that beats his best before today. It counts once the workout is saved.
struct Pace: Equatable, Sendable {
    var lift: Lift
    var heaviest: Bool               // the weight itself, or else the estimate
    var value: Double
    var previous: Double
    var weight: Double
    var reps: Int
    var history: [Double]
    var rise: Double { ((value - previous) * 10).rounded() / 10 }
}

extension LiftSet {
    /// The phone's estimate (`liveE1rm`): the weight as shown, twelve reps at most, one decimal.
    var e1rm: Double? {
        let w = (weight * 10).rounded() / 10
        guard w > 0, (1...12).contains(reps) else { return nil }
        return (w * (1 + Double(reps) / 30) * 10).rounded() / 10
    }
}

extension LiveSession {
    /// What this set beat, or nil. A lift says it once: a later set only speaks again if it
    /// is the first to be heavier than he has ever lifted.
    func pace(_ i: Int, _ k: Int) -> Pace? {
        guard lifts.indices.contains(i), lifts[i].sets.indices.contains(k) else { return nil }
        let l = lifts[i], x = l.sets[k]
        guard x.done, x.reps > 0, l.timed != true, l.bodyweight != true, let best = l.best, best.weight > 0 else { return nil }
        let others = lifts.indices.filter { lifts[$0].exerciseId == l.exerciseId }
            .flatMap { a in lifts[a].sets.indices.filter { a != i || $0 != k }.map { lifts[a].sets[$0] } }.filter { $0.done && $0.reps > 0 }
        let w = (x.weight * 10).rounded() / 10
        if w > best.weight {
            if others.contains(where: { $0.weight > best.weight }) { return nil }
            return Pace(lift: l, heaviest: true, value: w, previous: best.weight, weight: w, reps: x.reps, history: [])
        }
        guard let was = best.e1rm, let now = x.e1rm, now > was,
              !others.contains(where: { $0.weight > best.weight || ($0.e1rm ?? 0) > was }) else { return nil }
        return Pace(lift: l, heaviest: false, value: now, previous: was, weight: w, reps: x.reps, history: best.history ?? [])
    }

    /// Sets ticked since `old` (on the phone, say) that beat a best.
    func newPace(since old: LiveSession) -> Pace? {
        guard old.startedAt == startedAt else { return nil }
        for (i, l) in lifts.enumerated() {
            guard let was = old.lifts.first(where: { $0.id == l.id }) else { continue }
            for k in l.sets.indices where l.sets[k].done && was.sets.indices.contains(k) && !was.sets[k].done {
                if let p = pace(i, k) { return p }
            }
        }
        return nil
    }
}

/// One moment's clock, in seconds: the phone's REC_TIMELINE. Everything drawn is worked
/// out from the time alone, so a frame can be photographed and a tap plays it again.
struct MomentClock: Equatable, Sendable {
    var total: Double
    var peak: Double
    static func of(_ moment: String) -> MomentClock {
        switch moment {
        case "stack": MomentClock(total: 1.6, peak: 0.75)
        case "barbell": MomentClock(total: 1.0, peak: 0.52)
        default: MomentClock(total: 1.3, peak: 0.6)
        }
    }
    /// the sparks fall for this long after the peak
    static let sparks = 1.5

    /// 0 to 1 between two times, eased out.
    static func out(_ t: Double, _ a: Double, _ b: Double) -> Double { 1 - pow(1 - span(t, a, b), 3) }
    static func span(_ t: Double, _ a: Double, _ b: Double) -> Double { min(1, max(0, (t - a) / (b - a))) }
    /// Through (time, value) stops, each leg eased in and out.
    static func keys(_ t: Double, _ k: [(Double, Double)]) -> Double {
        guard let first = k.first, let last = k.last else { return 0 }
        if t <= first.0 { return first.1 }
        for (a, b) in zip(k, k.dropFirst()) where t < b.0 {
            let p = span(t, a.0, b.0), e = p < 0.5 ? 4 * p * p * p : 1 - pow(-2 * p + 2, 3) / 2
            return a.1 + (b.1 - a.1) * e
        }
        return last.1
    }
}
