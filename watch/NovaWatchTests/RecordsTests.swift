import Foundation
import Testing
@testable import Nova

@Suite("A personal best on the wrist")
struct RecordsTests {
    private func benched(_ sets: [(Double, Int, Bool)], best: LiftBest? = LiftBest(weight: 60, e1rm: 76, history: [70, 76])) -> LiveSession {
        let l = Lift(exerciseId: "a", turn: 0, name: "a", title: "a", short: "a", sets: sets.map { LiftSet(weight: $0.0, reps: $0.1, done: $0.2) },
                     target: "", last: [], rest: 90, step: 2.5, best: best)
        return LiveSession(startedAt: 1, name: "Pull", lifts: [l])
    }

    @Test func `a set speaks up only when it beats his best, by the phone's own estimate`() {
        // 60 x 8 is exactly 76: the same number shown is not a best
        #expect(benched([(60, 8, true)]).pace(0, 0) == nil)
        let p = benched([(60, 9, true)]).pace(0, 0)
        #expect(p?.value == 78 && p?.previous == 76 && p?.rise == 2 && p?.heaviest == false)
        #expect(benched([(60, 9, false)]).pace(0, 0) == nil)
        #expect(benched([(50, 20, true)]).pace(0, 0) == nil)     // past twelve reps nothing is estimated
        #expect(benched([(60, 9, true)], best: nil).pace(0, 0) == nil)
        #expect(benched([(62.5, 1, true)]).pace(0, 0)?.heaviest == true)
    }

    @Test func `a lift says it once, and again only for a heavier weight than ever`() {
        #expect(benched([(60, 9, true), (60, 10, true)]).pace(0, 1) == nil)
        #expect(benched([(60, 9, true), (62.5, 6, true)]).pace(0, 1)?.heaviest == true)
        #expect(benched([(62.5, 6, true), (65, 5, true)]).pace(0, 1) == nil)
    }

    @Test func `a best ticked on the phone is noticed here, once`() {
        let before = benched([(60, 9, false)]), after = benched([(60, 9, true)])
        #expect(after.newPace(since: before)?.value == 78)
        #expect(after.newPace(since: after) == nil)
    }

    @Test func `what the Mac sends for a record can be read, and an older Mac's answer still can`() throws {
        let j = #"{"saved":true,"prs":[],"records":[{"name":"Lat Pulldown","kind":"weight","value":65,"previous":62.5,"weight":65,"reps":8,"moment":"stack","drop":1,"plates":["","57.5"]},{"name":"Curl","kind":"e1rm","value":19.6,"previous":null,"weight":15,"reps":9,"moment":"trophy"}]}"#
        let f = try JSONDecoder().decode(FinishResult.self, from: Data(j.utf8))
        #expect(f.records?.first?.rise == 2.5 && f.records?.first?.head == "New personal best")
        #expect(f.records?.last?.head == "First on record" && f.records?.last?.rise == nil)
        #expect(try JSONDecoder().decode(FinishResult.self, from: Data(#"{"saved":true,"prs":[]}"#.utf8)).records == nil)
    }
}
