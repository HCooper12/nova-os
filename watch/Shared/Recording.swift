import Foundation

// Recording a workout for Apple Health (mockup 153). The rules live here, away from
// HealthKit and the screens, so they can be tested: when to ask if he is still
// training, when to stop by itself, and whether what was recorded is worth keeping.

enum Recording {
    static let askAfter: TimeInterval = 30 * 60
    static let stopAfter: TimeInterval = 60 * 60

    enum Idle: Equatable { case training, ask, stop(at: Date) }

    /// `active` is the last thing he did: began, logged a set, or said "Still going".
    /// A paused workout is his own choice, so it is never asked about.
    static func idle(active: Date, now: Date, paused: Bool) -> Idle {
        guard !paused else { return .training }
        let quiet = now.timeIntervalSince(active)
        if quiet >= stopAfter { return .stop(at: active) }
        return quiet >= askAfter ? .ask : .training
    }

    enum End: Equatable { case keep(until: Date), drop }

    /// The workout has gone from Nova. `finished` when it was saved there; otherwise it was
    /// put down, and an hour of lifting still happened, but an empty one did not.
    static func end(finished: Bool, ticked: Int, now: Date) -> End {
        finished || ticked > 0 ? .keep(until: now) : .drop
    }

    /// A start named a moment ago by the phone is used as it is. One from long ago is not:
    /// the watch was not recording then, and Health should not say it was.
    static func start(named ms: Double, now: Date) -> Date {
        let at = Date(timeIntervalSince1970: ms / 1000)
        return at <= now && now.timeIntervalSince(at) <= 60 ? at : now
    }
}

/// His heart over the last ten minutes, and the sets logged in it.
struct HeartTrace: Codable, Equatable, Sendable {
    struct Beat: Codable, Equatable, Sendable { var at: Date; var bpm: Double }
    static let window: TimeInterval = 10 * 60
    /// A reading older than this is not his heart now.
    static let fresh: TimeInterval = 30

    private(set) var beats: [Beat] = []
    /// A set, and the muscle it was for.
    struct Mark: Codable, Equatable, Sendable { var at: Date; var muscle: String? }
    private(set) var sets: [Mark] = []

    mutating func add(_ bpm: Double, at: Date) {
        guard (21..<250).contains(bpm), at > (beats.last?.at ?? .distantPast) else { return }
        beats.append(Beat(at: at, bpm: bpm))
        beats.removeAll { at.timeIntervalSince($0.at) > Self.window }
        sets.removeAll { at.timeIntervalSince($0.at) > Self.window }
    }

    mutating func logged(at: Date, muscle: String? = nil) { sets.append(Mark(at: at, muscle: muscle)) }
    mutating func unlogged() { _ = sets.popLast() }

    /// Nil, never an old number, when the sensor has gone quiet.
    func now(_ t: Date) -> Int? {
        guard let b = beats.last, t.timeIntervalSince(b.at) <= Self.fresh else { return nil }
        return Int(b.bpm.rounded())
    }
}
