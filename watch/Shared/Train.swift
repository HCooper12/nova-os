import Foundation

// Today's meals and today's workout, as the wrist door sends them (mockup 149).
// The rules that matter are here and not in a view, so they can be tested: which
// set is next, what it is filled in with, and what a wrist's edit does to a session.

// MARK: meals

struct MealOption: Codable, Hashable, Sendable, Identifiable {
    var id: String
    var title: String
    var name: String?
    var macros: Macros?
    var eaten: Bool?
}

struct Meal: Codable, Hashable, Sendable {
    var slot: String
    var letter: String
    var hue: [Double]
    var label: String
    var role: String?
    var id: String?
    var title: String
    var name: String?
    var macros: Macros?
    var eaten: Bool?
    var open: Bool?
    var options: [MealOption]?

    /// One row per dish: a slot can hold two he has eaten.
    var key: String { "\(slot)#\(id ?? "")" }
    var isOpen: Bool { open ?? false }
    var isEaten: Bool { eaten ?? false }
}

/// POST /wrist/meal
struct MealResult: Codable, Equatable, Sendable {
    var meals: [Meal]?
    var protein: Metric?
    var kcal: Metric?
}

enum Meals {
    /// What the plan has him eat next. After a workout its own meal comes first.
    static func next(_ rows: [Meal], afterTraining: Bool) -> Meal? {
        let left = rows.filter { !$0.isOpen && !$0.isEaten && $0.macros != nil && $0.role != "pre" }
        if afterTraining, let post = left.first(where: { $0.role == "post" }) { return post }
        return left.first { $0.role == "meal" } ?? left.first
    }
}

// MARK: the workout

struct LiftSet: Codable, Hashable, Sendable {
    var weight: Double
    var reps: Int
    var done: Bool
    var drop: Bool?
    var left: Double? = nil          // reps he had left, 0 to 6; nil is "he did not say"
    var effort: Double? = nil        // 1 to 10
}

struct LastSet: Codable, Hashable, Sendable {
    var weight: Double
    var reps: Int
}

struct Lift: Codable, Hashable, Sendable, Identifiable {
    var exerciseId: String
    var turn: Int
    var name: String
    var title: String
    var short: String
    var sets: [LiftSet]
    var target: String
    var last: [LastSet]
    var rest: Double
    var step: Double
    var timed: Bool?
    var bodyweight: Bool?
    var up: String?
    var from: String?
    var skipped: Bool?
    var muscle: String? = nil
    var helps: [String]? = nil
    var best: LiftBest? = nil        // the numbers to beat (Records.swift)
    var figure: String? = nil        // the picture of this movement (src/watchFigures.js), when there is a right one

    var id: String { "\(exerciseId)#\(turn)" }
    var isSkipped: Bool { skipped ?? false }
    var isDone: Bool { sets.allSatisfy(\.done) }
    var doneCount: Int { sets.filter(\.done).count }
    var firstOpen: Int? { sets.firstIndex { !$0.done } }
}

struct LiveSession: Codable, Equatable, Sendable {
    var startedAt: Double            // ms, the workout's identity on every device
    var name: String
    var lifts: [Lift]
    var minutes: Double?             // training time when it was read (pauses taken out)
    var paused: Bool?
    var readAt: Date?

    var ticked: Int { lifts.filter { !$0.isSkipped }.reduce(0) { $0 + $1.doneCount } }
    var total: Int { lifts.filter { !$0.isSkipped }.reduce(0) { $0 + $1.sets.count } }

    func trained(at now: Date) -> Int {
        if paused == true, let minutes { return Int(minutes) }
        if let minutes, let readAt { return Int(minutes + max(0, now.timeIntervalSince(readAt)) / 60) }
        return max(0, Int((now.timeIntervalSince1970 * 1000 - startedAt) / 60_000))
    }

    /// The lift to do after `i`: the same one while it has a set left, then the
    /// next with one, then any he passed over. Nil when everything is done.
    func nextLift(after i: Int) -> Int? {
        func open(_ k: Int) -> Bool { !lifts[k].isSkipped && !lifts[k].isDone }
        guard !lifts.isEmpty else { return nil }
        if lifts.indices.contains(i), open(i) { return i }
        return lifts.indices.first { $0 > i && open($0) } ?? lifts.indices.first(where: open)
    }
}

struct TrainPlan: Codable, Equatable, Sendable {
    var routineId: String?
    var carryoverId: String?
    var name: String
    var line: String
    var lifts: [Lift]
}

struct NextSession: Codable, Equatable, Sendable { var name: String; var when: String }
struct DoneSession: Codable, Equatable, Sendable { var name: String; var sets: Int }
struct EndedSession: Codable, Equatable, Sendable { var startedAt: Double; var by: String?; var ticked: Int?; var records: [Record]? }

/// GET /wrist/train
struct Train: Codable, Equatable, Sendable {
    var at: String?
    var date: String?
    var state: String                // planned, done, rest
    var live: LiveSession?
    var plan: TrainPlan?
    var next: NextSession?
    var done: DoneSession?
    var ended: EndedSession?
}

/// POST /wrist/train/begin and /set
struct LiveReply: Codable, Equatable, Sendable {
    var live: LiveSession?
    var late: Bool?
}

struct Best: Codable, Hashable, Sendable {
    var name: String
    var weight: Double
    var reps: Int?
    var was: Double?
}

/// POST /wrist/train/finish
struct FinishResult: Codable, Equatable, Sendable {
    var saved: Bool?
    var already: Bool?
    var name: String?
    var sets: Int?
    var minutes: Int?
    var prs: [Best]?
    var records: [Record]? = nil
}

/// Where he is in the session, and what the crown is changing.
struct Cursor: Codable, Equatable, Sendable {
    enum Field: String, Codable, Sendable { case weight, reps, effort }
    var lift: Int
    var set: Int
    var weight: Double
    var reps: Int
    var field: Field

    /// Filled in for a set: its own numbers, or the weight he has moved this lift to
    /// today (a crown turned once should not have to be turned every set).
    static func at(_ s: LiveSession, lift i: Int, carried: [String: Double] = [:]) -> Cursor? {
        guard s.lifts.indices.contains(i) else { return nil }
        let l = s.lifts[i]
        guard !l.sets.isEmpty else { return nil }
        let k = l.firstOpen ?? l.sets.count - 1
        let set = l.sets[k]
        let moved = set.done || set.drop == true ? nil : carried[l.id]
        return Cursor(lift: i, set: k, weight: moved ?? set.weight, reps: set.reps, field: l.bodyweight == true ? .reps : .weight)
    }

    /// The phone changed this set's weight or reps while it was still to do: the watch
    /// follows. What he has turned here stays his until the phone says something new.
    func following(_ was: LiveSession, _ now: LiveSession) -> Cursor {
        func at(_ s: LiveSession) -> LiftSet? { s.lifts.indices.contains(lift) && s.lifts[lift].sets.indices.contains(set) ? s.lifts[lift].sets[set] : nil }
        guard let a = at(was), let b = at(now), was.lifts[lift].id == now.lifts[lift].id, !b.done else { return self }
        var c = self
        if a.weight != b.weight { c.weight = b.weight }
        if a.reps != b.reps { c.reps = b.reps }
        return c
    }

    /// One click of the crown.
    func turned(by clicks: Int, step: Double) -> Cursor {
        var c = self
        switch field {
        case .weight: c.weight = max(0, ((weight + Double(clicks) * step) * 10).rounded() / 10)
        case .reps: c.reps = max(0, reps + clicks)
        case .effort: break // it belongs to the set before this one
        }
        return c
    }
}

extension LiveSession {
    /// A set as he did it, or taken back.
    func setting(_ i: Int, _ k: Int, weight: Double, reps: Int, done: Bool) -> LiveSession {
        guard lifts.indices.contains(i), lifts[i].sets.indices.contains(k) else { return self }
        var s = self
        s.lifts[i].sets[k].weight = weight
        s.lifts[i].sets[k].reps = reps
        s.lifts[i].sets[k].done = done
        if !done { s.lifts[i].sets[k].left = nil; s.lifts[i].sets[k].effort = nil }
        return s
    }

    /// How a set felt, said while he rests.
    func feeling(_ i: Int, _ k: Int, left: Double?, effort: Double?) -> LiveSession {
        guard lifts.indices.contains(i), lifts[i].sets.indices.contains(k), lifts[i].sets[k].done else { return self }
        var s = self
        s.lifts[i].sets[k].left = left
        s.lifts[i].sets[k].effort = effort
        return s
    }

    /// The last set logged: this lift's, or the nearest one before it, or any.
    func lastDone(near i: Int) -> (lift: Int, set: Int)? {
        let order = Array(lifts.indices.filter { $0 <= i }.reversed()) + lifts.indices.filter { $0 > i }.reversed()
        for l in order { if let k = lifts[l].sets.lastIndex(where: \.done) { return (l, k) } }
        return nil
    }

    /// How brightly a muscle burns on the body: its own lifts by the sets done, and half
    /// as much from the lifts it only helps with.
    func light(_ muscle: String) -> Double {
        func share(_ on: (Lift) -> Bool) -> Double {
            let x = lifts.filter { !$0.isSkipped && on($0) }, all = x.reduce(0) { $0 + $1.sets.count }
            return all == 0 ? 0 : Double(x.reduce(0) { $0 + $1.doneCount }) / Double(all)
        }
        return max(share { $0.muscle == muscle }, 0.5 * share { $0.helps?.contains(muscle) == true })
    }
}

enum GymFmt {
    static func kg(_ v: Double) -> String {
        let r = (v * 10).rounded() / 10
        return r == r.rounded() ? String(Int(r)) : String(format: "%.1f", r)
    }

    /// "15 × 10, 10" while the weight holds, "60 × 12, 62.5 × 9" when it moves.
    static func sets(_ xs: [LastSet], bodyweight: Bool = false, timed: Bool = false) -> String {
        let unit = timed ? " s" : ""
        if bodyweight { return xs.map { "\($0.reps)\(unit)" }.joined(separator: ", ") }
        var out: [String] = []
        var at: Double?
        for x in xs {
            out.append(at == x.weight ? "\(x.reps)\(unit)" : "\(kg(x.weight)) × \(x.reps)\(unit)")
            at = x.weight
        }
        return out.joined(separator: ", ")
    }

    static func one(_ w: Double, _ r: Int, _ l: Lift) -> String {
        let reps = l.timed == true ? "\(r) s" : "\(r)"
        return l.bodyweight == true ? (l.timed == true ? reps : "\(r) reps") : "\(kg(w)) kg × \(reps)"
    }

    static func clock(_ seconds: Double) -> String {
        let s = max(0, Int(seconds.rounded(.up)))
        return "\(s / 60):\(String(format: "%02d", s % 60))"
    }
}
