import CoreMotion
import Foundation

// STEPS, FROM THE WATCH ITSELF (23 Dec 2026, his report: "the steps complication
// doesn't seem to update as properly and quickly as the phone").
//
// The number used to come the long way round: the watch counts, Apple Health on the
// phone collects, Nova on the phone sends it to the Mac, and the watch asked the Mac.
// Every leg waits for something to be opened. The watch's own motion chip has the
// count now, so it is read here, and the Mac's figure is only the base it adds to:
// that one is Health's, with the steps his phone counted while the watch was off.

enum Steps {
    /// Health's figure at the moment it was read, plus what the watch has counted
    /// since; never less than the watch's own count for the day. Nil when neither is known.
    static func live(mac: Double?, today watch: Double?, since: Double?) -> Double? {
        guard let mac else { return watch }
        return max(mac + (since ?? 0), watch ?? 0)
    }

    /// When the Mac's figure was read, if that was today; yesterday's is no base for today.
    static func readAt(_ iso: String?, now: Date = .now, calendar: Calendar = .current) -> Date? {
        guard let iso else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let d = f.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return nil }
        return calendar.isDate(d, inSameDayAs: now) && d <= now ? d : nil
    }
}

/// The motion chip. Every answer is optional: no permission, no chip, no number.
final class StepCounter: @unchecked Sendable {
    // @unchecked: CMPedometer is thread-safe for queries; nothing here is mutated after init
    private let chip = CMPedometer()
    static var available: Bool { CMPedometer.isStepCountingAvailable() }
    /// true once he has said yes; the widget may read then, but can never ask
    static var allowed: Bool { available && CMPedometer.authorizationStatus() == .authorized }

    func count(from: Date, to: Date = .now) async -> Double? {
        guard Self.available, to > from else { return nil }
        return await withCheckedContinuation { c in
            chip.queryPedometerData(from: from, to: to) { d, e in c.resume(returning: e == nil ? d?.numberOfSteps.doubleValue : nil) }
        }
    }

    /// Today's steps by the clock's hour, and how far they went.
    func hours(of day: Date = .now) async -> [Double] {
        let start = Calendar.current.startOfDay(for: day)
        var out: [Double] = []
        for h in 0..<24 {
            let a = start.addingTimeInterval(Double(h) * 3600)
            guard a < .now else { break }
            out.append(await count(from: a, to: min(.now, a.addingTimeInterval(3600))) ?? 0)
        }
        return out
    }

    func metres(from: Date, to: Date = .now) async -> Double? {
        guard Self.available, to > from else { return nil }
        return await withCheckedContinuation { c in
            chip.queryPedometerData(from: from, to: to) { d, _ in c.resume(returning: d?.distance?.doubleValue) }
        }
    }

    func watch(from: Date, _ tell: @escaping @Sendable (Double) -> Void) {
        guard Self.available else { return }
        chip.startUpdates(from: from) { d, _ in if let n = d?.numberOfSteps.doubleValue { tell(n) } }
    }
    func stop() { chip.stopUpdates() }

    /// Today, with the Mac's figure as the base.
    func today(_ t: Today?) async -> Double? {
        let start = Calendar.current.startOfDay(for: .now)
        let at = Steps.readAt(t?.stepsAt)
        let own = await count(from: start)
        let since = at == nil ? nil : await count(from: at!)
        return Steps.live(mac: at == nil ? nil : t?.steps?.value, today: own, since: since)
    }
}

/// GET /wrist/steps: the week as Apple Health has it, with his goal.
struct StepWeek: Codable, Equatable, Sendable {
    struct Day: Codable, Equatable, Sendable, Identifiable {
        var date: String
        var letter: String
        var steps: Double?
        var today: Bool?
        var id: String { date }
    }
    var goal: Double?
    var days: [Day]
}
