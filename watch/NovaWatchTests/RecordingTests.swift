import Foundation
import Testing
@testable import Nova

@Suite("Recording a workout for Apple Health")
struct RecordingTests {
    private let t0 = Date(timeIntervalSince1970: 1_000_000)

    @Test func `he is asked after thirty quiet minutes, and it stops back at his last set after sixty`() {
        #expect(Recording.idle(active: t0, now: t0 + 29 * 60, paused: false) == .training)
        #expect(Recording.idle(active: t0, now: t0 + 30 * 60, paused: false) == .ask)
        #expect(Recording.idle(active: t0, now: t0 + 60 * 60, paused: false) == .stop(at: t0))
        #expect(Recording.idle(active: t0, now: t0 + 90 * 60, paused: true) == .training)
    }

    @Test func `a workout put down with nothing logged is not kept, and any other is`() {
        #expect(Recording.end(finished: false, ticked: 0, now: t0) == .drop)
        #expect(Recording.end(finished: false, ticked: 3, now: t0) == .keep(until: t0))
        #expect(Recording.end(finished: true, ticked: 0, now: t0) == .keep(until: t0))
    }

    @Test func `it starts when the phone said, unless that was a while ago or is still to come`() {
        let ms = t0.timeIntervalSince1970 * 1000
        #expect(Recording.start(named: ms, now: t0 + 5) == t0)
        #expect(Recording.start(named: ms, now: t0 + 600) == t0 + 600)
        #expect(Recording.start(named: ms + 9_000, now: t0) == t0)
    }

    @Test func `an old heart rate is not shown as now, and the trace keeps ten minutes`() {
        var h = HeartTrace()
        h.add(120, at: t0)
        h.logged(at: t0)
        #expect(h.now(t0 + 30) == 120)
        #expect(h.now(t0 + 31) == nil)
        h.add(0, at: t0 + 40)
        h.add(99, at: t0 - 5)
        #expect(h.beats.count == 1)
        h.add(110, at: t0 + 601)
        #expect(h.beats.map(\.bpm) == [110])
        #expect(h.sets.isEmpty)
    }
}
