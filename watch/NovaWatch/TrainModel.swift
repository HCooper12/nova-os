import SwiftUI
import WatchKit

/// Which of the session's screens is up.
enum GymScreen: Equatable { case set, rest, list, finish }

/// Today's meals and today's workout. One principle: what he taps happens on the watch
/// first and is sent second, through the queue on disk, so no signal in the gym, a dead
/// Mac or a closed app costs him a set.
extension AppModel {

    // MARK: meals

    func tapMeal(_ m: Meal) {
        guard !isFixture else { return }
        guard !m.isOpen, let id = m.id else { startEstimate(); return }
        eat(m, id: id, eaten: !m.isEaten, times: 1)
    }

    func eat(_ m: Meal, id: String, eaten: Bool, times: Double) {
        guard !isFixture, var t = today, var rows = t.meals, let i = rows.firstIndex(where: { $0.key == m.key }) else { return }
        let dish = m.options?.first { $0.id == id }
        let was = rows[i]
        let macros = (id == m.id && !(was.isEaten && eaten) ? m.macros : dish?.macros ?? m.macros)?.scaled(eaten ? times : 1)
        WKInterfaceDevice.current().play(eaten ? .success : .click)
        withAnimation(.smooth(duration: 0.55)) {
            // the totals move by exactly what the row says, until the Mac's own arrive
            if was.isEaten { shift(&t, was.macros, -1) }
            rows[i].id = id
            rows[i].title = dish?.title ?? m.title
            rows[i].name = dish?.name ?? m.name
            rows[i].macros = macros
            rows[i].eaten = eaten
            if eaten { shift(&t, macros, 1) }
            t.meals = rows
            today = t
            mealSay[m.slot] = nil
        }
        persistToday()
        put(.meal(slot: m.slot, recipeId: id, eaten: eaten, times: times), name: rows[i].title, macros: macros)
    }

    private func shift(_ t: inout Today, _ m: Macros?, _ by: Double) {
        if let v = t.protein?.value, let p = m?.p { t.protein?.value = max(0, v + by * p) }
        if let v = t.kcal?.value, let k = m?.kcal { t.kcal?.value = max(0, v + by * k) }
    }

    /// Meals he ticked with the Mac away: each shows its tick, and one line says they wait.
    var waitingFood: Int { kept.filter { $0.session == nil }.count }

    // MARK: the workout, arriving

    func recallTrain() {
        guard let s = TrainStore.read() else { return }
        train = s.train
        live = s.live
        cursor = s.cursor
        carried = s.carried
        restEnds = s.restEnds
        restTotal = s.restTotal ?? 90
        if live != nil {
            gym = restEnds.map { $0 > .now } == true ? .rest : .set
            if gym == .set { restEnds = nil }
            page = 2
            path = [.live]
        }
    }

    private func remember() {
        guard !isFixture else { return }
        TrainStore.write(TrainSnapshot(train: train, live: live, cursor: cursor, restEnds: restEnds, restTotal: restTotal, carried: carried))
    }

    func refreshTrain() async {
        guard !isFixture, paired else { return }
        do {
            var t = try await door.train()
            seen()
            let waiting = queue.items.contains { $0.session != nil }
            t.live?.readAt = .now
            withAnimation(.smooth) {
                train = t
                trainSay = waiting ? trainSay : nil
                // with sets still to send, the watch's own copy is the newer one
                if !waiting { adopt(t.live) }
            }
            remember()
        } catch {
            handle(error)
            if train == nil, error != .revoked { trainSay = error.sentence }
        }
        if live != nil { alarm.hold() }
    }

    /// The Mac's copy of the session: the phone's sets come with it.
    private func adopt(_ s: LiveSession?) {
        guard let s else {
            guard live != nil else { return }
            // finished or put down on another device
            live = nil; cursor = nil; restEnds = nil; carried = [:]
            alarm.release()
            path.removeAll { $0 == .live }
            return
        }
        let new = live?.startedAt != s.startedAt
        live = s
        // he may be turning the crown on this set: it stays his unless it is gone or done
        if !new, let c = cursor, s.lifts.indices.contains(c.lift), s.lifts[c.lift].sets.indices.contains(c.set), !s.lifts[c.lift].sets[c.set].done { return }
        if gym != .list { moveOn(from: new ? -1 : cursor?.lift ?? -1) }
        if new {
            gym = s.nextLift(after: -1) == nil ? .finish : .set
            page = 2
            if path.isEmpty { path = [.live] }
        }
    }

    // MARK: the workout, in hand

    func begin() {
        guard !isFixture, let p = train?.plan else { return }
        let at = (Date().timeIntervalSince1970 * 1000).rounded()
        WKInterfaceDevice.current().play(.start)
        finished = nil
        carried = [:]
        restEnds = nil
        let s = LiveSession(startedAt: at, name: p.name, lifts: p.lifts)
        live = s
        gym = .set
        cursor = s.nextLift(after: -1).flatMap { Cursor.at(s, lift: $0) }
        path = [.live]
        alarm.hold()
        remember()
        put(.begin(routineId: p.routineId, carryoverId: p.carryoverId, startedAt: at), name: p.name)
    }

    var lift: Lift? {
        guard let live, let c = cursor, live.lifts.indices.contains(c.lift) else { return nil }
        return live.lifts[c.lift]
    }

    func turn(by clicks: Int) {
        guard clicks != 0, let l = lift, let c = cursor else { return }
        cursor = c.turned(by: clicks, step: l.step)
    }

    func done() {
        guard let s = live, let c = cursor, let l = lift else { return }
        if !isFixture { WKInterfaceDevice.current().play(.success) }
        alarm.hold()
        if l.bodyweight != true, c.weight != l.sets[c.set].weight, l.sets[c.set].drop != true { carried[l.id] = c.weight }
        let next = s.setting(c.lift, c.set, weight: c.weight, reps: c.reps, done: true)
        live = next
        log(l, c, done: true)
        guard let j = next.nextLift(after: c.lift) else {
            withAnimation(.smooth) { gym = .finish; restEnds = nil }
            remember()
            return
        }
        undoable = c
        cursor = Cursor.at(next, lift: j, carried: carried)
        // a drop set follows the one before it at once
        let drop = j == c.lift && (cursor.map { next.lifts[j].sets[$0.set].drop == true } ?? false)
        if drop { withAnimation(.smooth) { gym = .set } } else { startRest(l.rest) }
        remember()
    }

    /// The set just logged, taken back: a tap too many should cost one tap.
    func undoSet() {
        guard let s = live, let c = undoable, s.lifts.indices.contains(c.lift), s.lifts[c.lift].sets.indices.contains(c.set) else { return }
        if !isFixture { WKInterfaceDevice.current().play(.click) }
        live = s.setting(c.lift, c.set, weight: c.weight, reps: c.reps, done: false)
        log(s.lifts[c.lift], c, done: false)
        cursor = c
        undoable = nil
        endRest(tap: false)
    }

    private func log(_ l: Lift, _ c: Cursor, done: Bool) {
        guard let s = live else { return }
        put(.set(startedAt: s.startedAt, exerciseId: l.exerciseId, turn: l.turn, set: c.set, weight: c.weight, reps: c.reps, done: done,
                 at: (Date().timeIntervalSince1970 * 1000).rounded()), name: "\(l.short), set \(c.set + 1)")
    }

    func startRest(_ seconds: Double) {
        restTotal = max(15, seconds)
        restEnds = Date().addingTimeInterval(restTotal)
        if !isFixture { watchRest() }
        withAnimation(.smooth) { gym = .rest }
    }

    /// The tap at zero, from the app while it is up and from the notice if it is not.
    private func watchRest() {
        restTask?.cancel()
        guard let e = restEnds else { return }
        alarm.set(at: e, line: nextLine)
        restTask = Task {
            try? await Task.sleep(for: .seconds(max(0, e.timeIntervalSinceNow)))
            if !Task.isCancelled, restEnds == e { endRest(tap: true) }
        }
    }

    /// Back on screen: a rest that ran out while the watch was asleep is over.
    func lookAtRest() {
        guard let e = restEnds else { return }
        if e <= .now { endRest(tap: false) } else if restTask == nil { watchRest() }
    }

    func addRest() {
        guard let e = restEnds else { return }
        if isFixture { return }
        withAnimation(.smooth) { restTotal += 30; restEnds = e.addingTimeInterval(30) }
        watchRest()
        remember()
    }

    func endRest(tap: Bool) {
        restTask?.cancel()
        restTask = nil
        alarm.cancel()
        if tap { WKInterfaceDevice.current().play(.notification) }
        withAnimation(.smooth) { restEnds = nil; if gym == .rest { gym = .set } }
        remember()
    }

    /// "20 kg × 8", or the lift's name when it is a new one.
    var nextLine: String {
        guard let c = cursor, let l = lift else { return "" }
        let what = GymFmt.one(c.weight, c.reps, l)
        return c.set == 0 && l.doneCount == 0 ? "\(l.short), \(what)" : what
    }

    func go(to i: Int) {
        guard let s = live else { return }
        cursor = Cursor.at(s, lift: i, carried: carried)
        undoable = nil
        endRest(tap: false)
        withAnimation(.smooth) { gym = .set }
        remember()
    }

    private func moveOn(from i: Int) {
        guard let s = live else { return }
        if let j = s.nextLift(after: i) { cursor = Cursor.at(s, lift: j, carried: carried) } else if s.ticked > 0 { gym = .finish }
        if cursor == nil { cursor = Cursor.at(s, lift: 0) }
    }

    func finish() {
        guard let s = live, s.ticked > 0, !saving, !isFixture else { return }
        WKInterfaceDevice.current().play(.stop)
        let end = Date()
        let here = FinishResult(saved: nil, already: nil, name: s.name, sets: s.ticked, minutes: s.trained(at: end), prs: [])
        withAnimation(.smooth) {
            finished = here
            live = nil; cursor = nil; restEnds = nil; carried = [:]
            train?.live = nil
            train?.state = "done"
            train?.plan = nil
            train?.done = DoneSession(name: s.name, sets: s.ticked)
            path.removeAll { $0 == .live }
            page = 2
        }
        alarm.release()
        remember()
        put(.finish(startedAt: s.startedAt, endedAt: (end.timeIntervalSince1970 * 1000).rounded()), name: s.name)
    }

    // MARK: sending

    private func put(_ kind: PendingWrite.Kind, name: String, macros: Macros? = nil) {
        guard !isFixture else { return }
        queue.enqueue(PendingWrite(idempotencyKey: IdempotencyKey.make(), kind: kind, name: name, macros: macros, keptAt: .now))
        kept = queue.items
        Task { await drain() }
    }

    /// What the Mac said to something kept.
    func took(_ r: Reply, for w: PendingWrite) {
        let more = queue.items
        switch r {
        case let .food(f): applyLog(f)
        case let .meal(m):
            // a later tap is still on its way: its own answer is the one to draw
            guard !more.contains(where: { if case .meal = $0.kind { true } else { false } }) else { return }
            withAnimation(.smooth(duration: 0.55)) {
                if let rows = m.meals { today?.meals = rows }
                if let p = m.protein { today?.protein = p }
                if let k = m.kcal { today?.kcal = k }
            }
            persistToday()
        case let .live(l):
            trainSay = nil
            guard !more.contains(where: { $0.session != nil }), var s = l.live, s.startedAt == live?.startedAt || live == nil else { return }
            s.readAt = .now
            withAnimation(.smooth) { adopt(s) }
            remember()
        case let .finish(f):
            trainSay = nil
            withAnimation(.smooth) { finished = f }
            Task { await refresh() }
        }
    }

    /// The Mac will not take it. Said where he will see it, and never half a workout.
    func refused(_ w: PendingWrite, _ say: String) {
        if let at = w.session {
            trainSay = say
            if case .set = w.kind, live?.startedAt == at { Task { await refreshTrain() }; return }
            queue.removeSession(at)
            if live?.startedAt == at { withAnimation(.smooth) { adopt(nil) } }
            Task { await refreshTrain() }
        } else if case let .meal(slot, _, _, _) = w.kind {
            mealSay[slot] = say
            Task { await refresh() }
        }
    }
}
