import Foundation

/// What the app last heard from /wrist/today, written into the App Group so
/// the complications and Smart Stack can draw without a request.
struct Snapshot: Codable, Equatable, Sendable {
    var today: Today
    var fetchedAt: Date
}

enum SnapshotStore {
    static var url: URL { DoorConfig.sharedDirectory.appending(path: "today-snapshot.json") }
    static var lastSeenURL: URL { DoorConfig.sharedDirectory.appending(path: "last-seen.json") }

    static func read(from url: URL = url) -> Snapshot? {
        guard let d = try? Data(contentsOf: url) else { return nil }
        let dec = JSONDecoder(); dec.dateDecodingStrategy = .iso8601
        return try? dec.decode(Snapshot.self, from: d)
    }

    static func write(_ s: Snapshot, to url: URL = url) {
        let enc = JSONEncoder(); enc.dateEncodingStrategy = .iso8601
        try? enc.encode(s).write(to: url, options: .atomic)
    }

    /// The time of the last call the Mac answered (any endpoint).
    static func lastSeen() -> Date? {
        guard let d = try? Data(contentsOf: lastSeenURL), let t = try? JSONDecoder().decode(Double.self, from: d) else { return nil }
        return Date(timeIntervalSince1970: t)
    }

    static func markSeen(_ date: Date = .now) {
        try? JSONEncoder().encode(date.timeIntervalSince1970).write(to: lastSeenURL, options: .atomic)
    }

    static func clear() {
        try? FileManager.default.removeItem(at: url)
    }
}

/// A write kept on the watch because the Mac could not be reached. It keeps
/// the Idempotency-Key it was first sent with, so sending it again can never
/// log it twice.
struct PendingWrite: Codable, Equatable, Sendable, Identifiable {
    enum Kind: Codable, Equatable, Sendable {
        case usual(key: String, times: Double)
        case estimate(id: String, drop: [Int])
        case meal(slot: String, recipeId: String, eaten: Bool, times: Double)
        case begin(routineId: String?, carryoverId: String?, startedAt: Double)
        case set(startedAt: Double, exerciseId: String, turn: Int, set: Int, weight: Double, reps: Int, done: Bool, at: Double, left: Double? = nil, effort: Double? = nil)
        case pause(startedAt: Double, paused: Bool, at: Double)
        case finish(startedAt: Double, endedAt: Double)
    }
    /// The workout this write belongs to, if it is one of a workout's.
    var session: Double? {
        switch kind {
        case let .begin(_, _, at), let .finish(at, _): at
        case let .set(at, _, _, _, _, _, _, _, _, _): at
        case let .pause(at, _, _): at
        default: nil
        }
    }
    var id: String { idempotencyKey }
    var idempotencyKey: String
    var kind: Kind
    var name: String
    var macros: Macros?
    var keptAt: Date
}

/// What the Mac answered to a kept write.
enum Reply: Sendable, Equatable {
    case food(FoodLogResult)
    case meal(MealResult)
    case live(LiveReply)
    case finish(FinishResult)
}

/// The durable queue: a JSON file in the App Group container, read and
/// written whole (it holds a handful of entries at most).
final class OfflineQueue: @unchecked Sendable {
    // @unchecked: every access to the file goes through `lock`.
    let url: URL
    private let lock = NSLock()

    init(url: URL = DoorConfig.sharedDirectory.appending(path: "offline-queue.json")) {
        self.url = url
    }

    var items: [PendingWrite] {
        lock.lock(); defer { lock.unlock() }
        return load()
    }

    func enqueue(_ w: PendingWrite) {
        lock.lock(); defer { lock.unlock() }
        var all = load()
        guard !all.contains(where: { $0.idempotencyKey == w.idempotencyKey }) else { return }
        all.append(w)
        save(all)
    }

    func remove(_ key: String) {
        lock.lock(); defer { lock.unlock() }
        save(load().filter { $0.idempotencyKey != key })
    }

    enum Outcome: Sendable, Equatable {
        case sent(PendingWrite, Reply)
        case gone(PendingWrite, String)   // 404 (or another refusal): the Mac will never take it; dropped
        case held(PendingWrite, String)   // 423: another workout is open; kept, and asked again
        case stillAway             // unreachable: stop and keep the rest
        case revoked
    }

    /// Sends the kept writes oldest first, each with its own key. Stops at
    /// the first that cannot reach the Mac so order is kept.
    func drain(_ send: (PendingWrite) async throws(DoorError) -> Reply) async -> [Outcome] {
        var out: [Outcome] = []
        var tried: Set<String> = []
        while let w = items.first, tried.insert(w.idempotencyKey).inserted {
            do {
                let r = try await send(w)
                remove(w.idempotencyKey)
                out.append(.sent(w, r))
            } catch {
                switch error {
                case .unreachable, .server(status: 0, _, _), .server(status: 429, _, _):
                    out.append(.stillAway); return out
                case .revoked:
                    out.append(.revoked); return out
                case let .server(423, message, _):
                    out.append(.held(w, message ?? "Another workout is open.")); return out
                // the Mac had trouble, which is not a refusal: a set he lifted waits (for
                // two days at most, so one bad write can never hold the rest for ever)
                case let .server(status, _, _) where status >= 500 && w.keptAt > Date(timeIntervalSinceNow: -2 * 86_400):
                    out.append(.stillAway); return out
                case let .server(_, message, _):
                    remove(w.idempotencyKey)
                    out.append(.gone(w, message ?? "The Mac refused \(w.name)."))
                case .badReply:
                    // the Mac answered; the key makes a later retry safe, so keep it
                    out.append(.stillAway); return out
                }
            }
        }
        return out
    }

    /// A workout the Mac will not take is let go whole, never half of it.
    func removeSession(_ startedAt: Double) {
        lock.lock(); defer { lock.unlock() }
        save(load().filter { $0.session != startedAt })
    }

    private func load() -> [PendingWrite] {
        guard let d = try? Data(contentsOf: url) else { return [] }
        let dec = JSONDecoder(); dec.dateDecodingStrategy = .iso8601
        return (try? dec.decode([PendingWrite].self, from: d)) ?? []
    }

    private func save(_ all: [PendingWrite]) {
        let enc = JSONEncoder(); enc.dateEncodingStrategy = .iso8601
        try? enc.encode(all).write(to: url, options: .atomic)
    }
}

extension DoorClient {
    /// Sends one kept write with its original key.
    func send(_ w: PendingWrite) async throws(DoorError) -> Reply {
        let k = w.idempotencyKey
        switch w.kind {
        case let .usual(key, times): return .food(try await logFood(key: key, times: times, idempotencyKey: k))
        case let .estimate(id, drop): return .food(try await logEstimate(id: id, drop: drop, idempotencyKey: k))
        case let .meal(slot, recipeId, eaten, times): return .meal(try await meal(slot: slot, recipeId: recipeId, eaten: eaten, times: times, idempotencyKey: k))
        case let .begin(routineId, carryoverId, at): return .live(try await begin(routineId: routineId, carryoverId: carryoverId, startedAt: at, idempotencyKey: k))
        case let .pause(at, paused, when): return .live(try await pause(startedAt: at, paused: paused, at: when, idempotencyKey: k))
        case let .set(at, ex, turn, index, weight, reps, done, when, left, effort):
            return .live(try await set(startedAt: at, exerciseId: ex, turn: turn, set: index, weight: weight, reps: reps, done: done, at: when, left: left, effort: effort, idempotencyKey: k))
        case let .finish(at, end): return .finish(try await finish(startedAt: at, endedAt: end, idempotencyKey: k))
        }
    }
}

/// The workout page's last read and the session in hand, so a workout can begin, go on
/// and finish with no signal, and is still there after a relaunch.
struct TrainSnapshot: Codable, Equatable, Sendable {
    var train: Train?
    var live: LiveSession?
    var cursor: Cursor?
    var restEnds: Date?
    var restTotal: Double?
    var carried: [String: Double] = [:]
}

enum TrainStore {
    static var url: URL { DoorConfig.sharedDirectory.appending(path: "train.json") }
    static func read(from url: URL = url) -> TrainSnapshot? {
        guard let d = try? Data(contentsOf: url) else { return nil }
        let dec = JSONDecoder(); dec.dateDecodingStrategy = .iso8601
        return try? dec.decode(TrainSnapshot.self, from: d)
    }
    static func write(_ s: TrainSnapshot, to url: URL = url) {
        let enc = JSONEncoder(); enc.dateEncodingStrategy = .iso8601
        try? enc.encode(s).write(to: url, options: .atomic)
    }
    static func clear() { try? FileManager.default.removeItem(at: url) }
}
