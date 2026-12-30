import Foundation
import Testing
@testable import Nova

@Suite("The workout on the wrist")
struct TrainTests {
    private func lift(_ id: String, _ done: [Bool], w: Double = 20, drop: Bool = false, skipped: Bool = false) -> Lift {
        Lift(exerciseId: id, turn: 0, name: id, title: id, short: id,
             sets: done.enumerated().map { LiftSet(weight: w, reps: 8, done: $1, drop: drop && $0 > 0 ? true : nil) },
             target: "2 × 6–12", last: [], rest: 90, step: 2.5, skipped: skipped ? true : nil)
    }
    private func session(_ l: [Lift]) -> LiveSession { LiveSession(startedAt: 1, name: "Pull", lifts: l) }

    @Test func `the next set is this lift's, then the next lift's, then one he passed over`() {
        #expect(session([lift("a", [true, false]), lift("b", [false])]).nextLift(after: 0) == 0)
        #expect(session([lift("a", [true]), lift("b", [false])]).nextLift(after: 0) == 1)
        #expect(session([lift("a", [false]), lift("b", [true])]).nextLift(after: 1) == 0)
        #expect(session([lift("a", [true]), lift("s", [false], skipped: true), lift("b", [true])]).nextLift(after: 0) == nil)
    }

    @Test func `a set is filled in, and a weight he moved holds for the rest of the lift but not for a drop`() {
        let s = session([lift("a", [true, false])])
        #expect(Cursor.at(s, lift: 0)?.set == 1)
        #expect(Cursor.at(s, lift: 0, carried: ["a#0": 22.5])?.weight == 22.5)
        #expect(Cursor.at(session([lift("a", [true, false], drop: true)]), lift: 0, carried: ["a#0": 22.5])?.weight == 20)
        #expect(Cursor.at(s, lift: 9) == nil)
    }

    @Test func `a set the phone changes is changed here, and what he turned here holds until it does`() {
        let was = session([lift("a", [true, false])])
        var now = was
        let mine = Cursor(lift: 0, set: 1, weight: 25, reps: 6, field: .weight)
        #expect(mine.following(was, now) == mine)
        now.lifts[0].sets[1].weight = 30
        #expect(mine.following(was, now).weight == 30)
        #expect(mine.following(was, now).reps == 6)
        now.lifts[0].sets[1].done = true
        #expect(mine.following(was, now) == mine)
        #expect(mine.following(was, session([lift("b", [false])])) == mine)
    }

    @Test func `the crown moves the outlined number by the lift's own step, never below nothing`() {
        let c = Cursor(lift: 0, set: 0, weight: 31.5, reps: 8, field: .weight)
        #expect(c.turned(by: 2, step: 2.5).weight == 36.5)
        #expect(c.turned(by: -20, step: 2.5).weight == 0)
        var r = c; r.field = .reps
        #expect(r.turned(by: -1, step: 2.5).reps == 7)
        #expect(r.turned(by: 1, step: 2.5).weight == 31.5)
    }

    @Test func `how a set felt stays with that set, and goes when it is taken back`() {
        let s = session([lift("a", [true, false])])
        let felt = s.feeling(0, 0, left: 0, effort: 9.5)
        #expect(felt.lifts[0].sets[0].left == 0 && felt.lifts[0].sets[0].effort == 9.5)
        #expect(s.feeling(0, 1, left: 2, effort: 8) == s)
        #expect(felt.setting(0, 0, weight: 20, reps: 8, done: false).lifts[0].sets[0].left == nil)
    }

    @Test func `the set taken back is this lift's last, then one before it, then any`() {
        let s = session([lift("a", [true, true]), lift("b", [false]), lift("c", [true])])
        #expect(s.lastDone(near: 1)! == (0, 1))
        #expect(s.lastDone(near: 2)! == (2, 0))
        #expect(session([lift("a", [false])]).lastDone(near: 0) == nil)
    }

    @Test func `a muscle burns with its own sets, and half as much when it only helps`() {
        var a = lift("a", [true, false]), b = lift("b", [true])
        a.muscle = "Lats"; a.helps = ["Biceps"]; b.muscle = "Traps"
        let s = session([a, b])
        #expect(s.light("Lats") == 0.5 && s.light("Biceps") == 0.25 && s.light("Traps") == 1 && s.light("Chest") == 0)
    }

    @Test func `a paused workout's minutes stand still`() {
        var s = session([])
        s.minutes = 30; s.readAt = Date(timeIntervalSince1970: 1_000); s.paused = true
        #expect(s.trained(at: Date(timeIntervalSince1970: 9_000)) == 30)
    }

    @Test func `sets are written the way he reads them`() {
        #expect(GymFmt.sets([LastSet(weight: 20, reps: 8), LastSet(weight: 20, reps: 7)]) == "20 × 8, 7")
        #expect(GymFmt.sets([LastSet(weight: 60, reps: 12), LastSet(weight: 62.5, reps: 9)]) == "60 × 12, 62.5 × 9")
        #expect(GymFmt.sets([LastSet(weight: 0, reps: 12)], bodyweight: true) == "12")
        #expect(GymFmt.clock(71.2) == "1:12")
    }

    @Test func `paused minutes stay out of the training time`() {
        var s = session([])
        s.minutes = 30; s.readAt = Date(timeIntervalSince1970: 1_000)
        #expect(s.trained(at: Date(timeIntervalSince1970: 1_600)) == 40)
    }

    @Test func `the door's workout decodes, with what is unknown left out`() throws {
        let t = try DoorJSON.decode(Train.self, from: Data(#"{"at":"x","date":"2026-12-23","state":"planned","live":null,"plan":{"routineId":"r","name":"Pull A","line":"1 lift, 1 set, 10 min","lifts":[{"exerciseId":"a","turn":0,"name":"Face Pull","title":"Face Pull","short":"Face Pull","sets":[{"weight":31.5,"reps":10,"done":false}],"target":"1 × 10","last":[],"rest":90,"step":2.5}]},"next":{"name":"Push","when":"Friday"},"done":null}"#.utf8))
        #expect(t.plan?.lifts.first?.sets.first?.weight == 31.5)
        #expect(t.live == nil && t.next?.when == "Friday")
    }

    @Test func `after training its own meal is next, then the day's`() {
        func m(_ s: String, _ role: String, eaten: Bool = false) -> Meal {
            Meal(slot: s, letter: "1", hue: [1, 2, 3], label: s, role: role, id: s, title: s, macros: Macros(p: 1), eaten: eaten)
        }
        let rows = [m("pre", "pre"), m("lunch", "meal"), m("shake", "post")]
        #expect(Meals.next(rows, afterTraining: true)?.slot == "shake")
        #expect(Meals.next(rows, afterTraining: false)?.slot == "lunch")
        #expect(Meals.next([m("lunch", "meal", eaten: true)], afterTraining: true) == nil)
    }
}

@Suite("A workout's writes, kept")
struct TrainQueueTests {
    let q = OfflineQueue(url: FileManager.default.temporaryDirectory.appending(path: "tq-\(UUID().uuidString).json"))
    private func set(_ n: Int, at: Double = 5) -> PendingWrite {
        PendingWrite(idempotencyKey: "set-\(n)-000000", kind: .set(startedAt: at, exerciseId: "a", turn: 0, set: n, weight: 20, reps: 8, done: true, at: 1), name: "a", macros: nil, keptAt: .now)
    }

    @Test func `a set kept by the version before this one still sends`() throws {
        let old = Data(#"{"set":{"startedAt":5,"exerciseId":"a","turn":0,"set":1,"weight":20,"reps":8,"done":true,"at":1}}"#.utf8)
        #expect(try JSONDecoder().decode(PendingWrite.Kind.self, from: old) == .set(startedAt: 5, exerciseId: "a", turn: 0, set: 1, weight: 20, reps: 8, done: true, at: 1))
    }

    @Test func `the Mac having trouble is not a refusal: the set waits`() async {
        q.enqueue(set(0)); q.enqueue(set(1))
        let out = await q.drain { _ throws(DoorError) in throw .server(status: 500, message: "disk", retryAfter: nil) }
        #expect(out == [.stillAway])
        #expect(q.items.count == 2)
    }

    @Test func `another workout being open holds this one, whole`() async {
        q.enqueue(set(0)); q.enqueue(set(1))
        let out = await q.drain { _ throws(DoorError) in throw .server(status: 423, message: "Push is still open with 3 sets logged.", retryAfter: nil) }
        if case let .held(_, say) = out.first { #expect(say.hasPrefix("Push is still open")) } else { Issue.record("not held") }
        #expect(q.items.count == 2)
    }

    @Test func `a set logged while another is being sent goes in the same pass`() async {
        q.enqueue(set(0))
        var sent = 0
        _ = await q.drain { _ throws(DoorError) in
            sent += 1
            if sent == 1 { q.enqueue(set(1)) }
            return .live(LiveReply(live: nil, late: nil))
        }
        #expect(sent == 2 && q.items.isEmpty)
    }

    @Test func `letting a workout go leaves the food that waits beside it`() {
        q.enqueue(set(0)); q.enqueue(set(1, at: 9))
        q.enqueue(PendingWrite(idempotencyKey: "food-0000000", kind: .meal(slot: "lunch", recipeId: "r", eaten: true, times: 1), name: "Lunch", macros: nil, keptAt: .now))
        q.removeSession(5)
        #expect(q.items.map(\.idempotencyKey) == ["set-1-000000", "food-0000000"])
    }
}

@Suite("Steps, from the watch itself")
struct StepsTests {
    @Test func `Health's figure is the base and the watch adds what it has counted since`() {
        #expect(Steps.live(mac: 4000, today: 3500, since: 250) == 4250)
        #expect(Steps.live(mac: 167, today: 900, since: 20) == 900) // Health is behind: the watch knows better
        #expect(Steps.live(mac: nil, today: 900, since: nil) == 900)
        #expect(Steps.live(mac: 4000, today: nil, since: nil) == 4000)
        #expect(Steps.live(mac: nil, today: nil, since: nil) == nil)
    }
    @Test func `yesterday's reading is no base for today`() {
        let now = ISO8601DateFormatter().date(from: "2026-12-23T01:00:00Z")!
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "Australia/Melbourne")!
        #expect(Steps.readAt("2026-12-22T23:12:52.199Z", now: now, calendar: cal) != nil)
        #expect(Steps.readAt("2026-12-22T10:00:00Z", now: now, calendar: cal) == nil)
        #expect(Steps.readAt(nil, now: now, calendar: cal) == nil)
    }
}
