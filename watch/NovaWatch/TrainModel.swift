import SwiftUI
import WatchKit

/// Which of the session's screens is up.
enum GymScreen: Equatable { case set, rest, finish }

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
            // put away between Done and the rest: go on to the set after it
            if let c = cursor, let s = live, s.lifts.indices.contains(c.lift), s.lifts[c.lift].sets.indices.contains(c.set), s.lifts[c.lift].sets[c.set].done { moveOn(from: c.lift) }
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
        if live != nil { stayUp() }
    }

    /// The Mac's copy of the session: the phone's sets come with it.
    private func adopt(_ s: LiveSession?) {
        guard let s else {
            guard live != nil else { return }
            // finished or put down on another device
            let ended = train?.ended?.startedAt == live?.startedAt
            if ended { celebrate(train?.ended?.records) }
            stopRecording(Recording.end(finished: ended, ticked: live?.ticked ?? 0, now: .now))
            closeSession()
            alarm.release()
            path.removeAll { $0 == .live }
            return
        }
        let new = live?.startedAt != s.startedAt
        // he is turning the crown on how the last set felt: that goes first
        if !new, turning == .effort { return }
        let beat = new || flaring || pace != nil ? nil : live.flatMap { s.newPace(since: $0) }
        if !new, let was = live, turning == nil { cursor = cursor?.following(was, s) }
        live = s
        if let beat { show(beat) }
        if new { active = .now; record(s) } else if workout.state == .off { record(s) } else { workout.setPaused(s.paused ?? false) }
        if flaring || paceThen != nil { return } // the muscle is still lit from Done; what comes next follows it
        // he may be turning the crown on this set: it stays his unless it is gone or done
        if !new, let c = cursor, s.lifts.indices.contains(c.lift), s.lifts[c.lift].sets.indices.contains(c.set), !s.lifts[c.lift].sets[c.set].done { return }
        moveOn(from: new ? -1 : cursor?.lift ?? -1)
        if new {
            finished = nil
            gymPage = 0
            greet()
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
        gymPage = 0
        let s = LiveSession(startedAt: at, name: p.name, lifts: p.lifts)
        live = s
        gym = .set
        cursor = s.nextLift(after: -1).flatMap { Cursor.at(s, lift: $0) }
        path = [.live]
        active = .now
        record(s)
        stayUp()
        remember()
        put(.begin(routineId: p.routineId, carryoverId: p.carryoverId, startedAt: at), name: p.name)
    }

    var lift: Lift? {
        guard let live, let c = cursor, live.lifts.indices.contains(c.lift) else { return nil }
        return live.lifts[c.lift]
    }

    func turn(by clicks: Int) {
        guard clicks != 0, let field = turning else { return }
        hold(field)
        if field == .effort {
            guard let s = live, let c = undoable, let was = lastSet else { return }
            live = s.feeling(c.lift, c.set, left: was.left, effort: min(10, max(1, (was.effort ?? 8) + Double(clicks))))
            return
        }
        guard let l = lift, var c = cursor else { return }
        c.field = field
        cursor = c.turned(by: clicks, step: l.step)
    }

    /// Tapped: this number opens, big, to be changed. It closes on OK, or by itself when
    /// he has put his arm down and left it.
    func pick(_ f: Cursor.Field) {
        if f != .effort, cursor == nil || flaring { return }
        if turning == .effort, f != .effort { sendFeeling() }
        hold(f)
    }

    private func hold(_ f: Cursor.Field) {
        turning = f
        turnTask?.cancel()
        guard !isFixture else { return }
        turnTask = Task {
            try? await Task.sleep(for: .seconds(30))
            if !Task.isCancelled { letGo() }
        }
    }

    func letGo() {
        turnTask?.cancel()
        guard let was = turning else { return }
        turning = nil
        if was == .effort { sendFeeling() }
        remember()
    }

    /// The set he has just done, as it stands in the session.
    var lastSet: LiftSet? {
        guard let s = live, let c = undoable, s.lifts.indices.contains(c.lift), s.lifts[c.lift].sets.indices.contains(c.set) else { return nil }
        return s.lifts[c.lift].sets[c.set]
    }

    /// Reps left in him. Effort fills in as ten less that, and stays his to change.
    func say(left: Int) {
        guard let s = live, let c = undoable else { return }
        if !isFixture { WKInterfaceDevice.current().play(.click) }
        turning = nil
        live = s.feeling(c.lift, c.set, left: Double(left), effort: Double(10 - left))
        active = .now
        sendFeeling()
        remember()
    }

    private func sendFeeling() {
        guard let s = live, let c = undoable, let x = lastSet, x.done, s.lifts.indices.contains(c.lift) else { return }
        let l = s.lifts[c.lift]
        put(.set(startedAt: s.startedAt, exerciseId: l.exerciseId, turn: l.turn, set: c.set, weight: c.weight, reps: c.reps, done: true,
                 at: (Date().timeIntervalSince1970 * 1000).rounded(), left: x.left, effort: x.effort), name: "\(l.short), set \(c.set + 1)")
    }

    func done() {
        guard !flaring, pace == nil, let s = live, let c = cursor, let l = lift else { return }
        if !isFixture { WKInterfaceDevice.current().play(.success) }
        letGo()
        active = .now
        workout.logged(l.muscle)
        stayUp()
        if l.bodyweight != true, c.weight != l.sets[c.set].weight, l.sets[c.set].drop != true { carried[l.id] = c.weight }
        let next = s.setting(c.lift, c.set, weight: c.weight, reps: c.reps, done: true)
        live = next
        log(l, c, done: true)
        undoable = c
        remember()
        // the muscle flares first, then the rest, counted from the tap
        guard !isFixture else { return }
        let tapped = Date()
        flaring = true
        advance = Task {
            if !WKAccessibilityIsReduceMotionEnabled() { try? await Task.sleep(for: .milliseconds(850)) }
            guard !Task.isCancelled else { return }
            flaring = false
            if let p = next.pace(c.lift, c.set) { show(p) { self.goOn(from: c, tapped: tapped) } } else { goOn(from: c, tapped: tapped) }
        }
    }

    /// "New best pace", long enough to read, then on to the rest he has already begun.
    private func show(_ p: Pace, then: (() -> Void)? = nil) {
        paceThen = then
        withAnimation(.smooth(duration: 0.25)) { pace = p }
        guard !isFixture else { return }
        advance?.cancel()
        advance = Task {
            try? await Task.sleep(for: .milliseconds(750))
            if Task.isCancelled { return }
            WKInterfaceDevice.current().play(.success)
            try? await Task.sleep(for: .milliseconds(2650))
            if !Task.isCancelled { paceSeen() }
        }
    }

    func paceSeen() {
        guard pace != nil, !isFixture else { return }
        advance?.cancel()
        let then = paceThen
        paceThen = nil
        then?()
        withAnimation(.smooth(duration: 0.3)) { pace = nil }
    }

    /// The Mac's own check: only now is it a record. It plays when he next looks.
    private func celebrate(_ r: [Record]?) {
        guard let r, !r.isEmpty else { return }
        withAnimation(.smooth) { records = r }
    }

    func recordsSeen() {
        guard !isFixture else { return }
        withAnimation(.smooth) { records = [] }
    }

    private func goOn(from c: Cursor, tapped: Date) {
        guard let next = live, next.lifts.indices.contains(c.lift) else { return }
        guard let j = next.nextLift(after: c.lift) else {
            withAnimation(.smooth) { gym = .finish; restEnds = nil }
            remember()
            return
        }
        cursor = Cursor.at(next, lift: j, carried: carried)
        // a drop set follows the one before it at once
        let drop = j == c.lift && (cursor.map { next.lifts[j].sets[$0.set].drop == true } ?? false)
        if drop { withAnimation(.smooth) { gym = .set } } else { startRest(next.lifts[c.lift].rest, from: tapped) }
        remember()
    }

    /// The set just logged, taken back: a tap too many should cost one tap.
    func undoSet() {
        guard let s = live, let at = undoable.map({ (lift: $0.lift, set: $0.set) }) ?? s.lastDone(near: cursor?.lift ?? 0),
              s.lifts.indices.contains(at.lift), s.lifts[at.lift].sets.indices.contains(at.set), s.lifts[at.lift].sets[at.set].done else { return }
        let x = s.lifts[at.lift].sets[at.set]
        let c = Cursor(lift: at.lift, set: at.set, weight: x.weight, reps: x.reps, field: .weight)
        advance?.cancel()
        flaring = false; pace = nil; paceThen = nil
        turning = nil
        if !isFixture { WKInterfaceDevice.current().play(.click) }
        live = s.setting(c.lift, c.set, weight: c.weight, reps: c.reps, done: false)
        log(s.lifts[c.lift], c, done: false)
        workout.unlogged()
        cursor = c
        undoable = nil
        endRest(tap: false)
        withAnimation(.smooth) { gym = .set; gymPage = 0 }
    }

    private func log(_ l: Lift, _ c: Cursor, done: Bool) {
        guard let s = live else { return }
        put(.set(startedAt: s.startedAt, exerciseId: l.exerciseId, turn: l.turn, set: c.set, weight: c.weight, reps: c.reps, done: done,
                 at: (Date().timeIntervalSince1970 * 1000).rounded()), name: "\(l.short), set \(c.set + 1)")
    }

    func startRest(_ seconds: Double, from: Date = .now) {
        restTotal = max(15, seconds)
        restEnds = from.addingTimeInterval(restTotal)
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
        // a number he has open stays open: the rest ends behind it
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
        guard let s = live, !flaring else { return }
        letGo()
        cursor = Cursor.at(s, lift: i, carried: carried)
        endRest(tap: false)
        undoable = nil
        withAnimation(.smooth) { gym = .set; gymPage = 0 }
        remember()
    }

    private func moveOn(from i: Int) {
        guard let s = live else { return }
        if let j = s.nextLift(after: i) { cursor = Cursor.at(s, lift: j, carried: carried) } else if s.ticked > 0 { gym = .finish }
        if cursor == nil { cursor = Cursor.at(s, lift: 0) }
    }

    /// Paused here, paused on the phone, and paused in what is being recorded.
    func pause() {
        guard var s = live else { return }
        let on = !(s.paused ?? false), now = Date()
        s.minutes = Double(s.trained(at: now))
        s.readAt = now
        s.paused = on ? true : nil
        if !isFixture { WKInterfaceDevice.current().play(on ? .stop : .start) }
        withAnimation(.snappy) { live = s }
        active = now
        workout.setPaused(on)
        remember()
        put(.pause(startedAt: s.startedAt, paused: on, at: (now.timeIntervalSince1970 * 1000).rounded()), name: s.name)
    }

    private func closeSession() {
        advance?.cancel()
        flaring = false; pace = nil; paceThen = nil; turning = nil; undoable = nil; idle = false; greeting = false
        live = nil; cursor = nil; restEnds = nil; carried = [:]
    }

    func finish() {
        guard let s = live, s.ticked > 0, !saving, !isFixture else { return }
        WKInterfaceDevice.current().play(.stop)
        let end = Date()
        stopRecording(.keep(until: end))
        let here = FinishResult(saved: nil, already: nil, name: s.name, sets: s.ticked, minutes: s.trained(at: end), prs: [])
        withAnimation(.smooth) {
            finished = here
            finishedLifts = s.lifts
            closeSession()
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

    // MARK: recording it for Apple Health

    /// The phone began a workout and opened the watch. Recording starts at once; the sets
    /// follow a moment later, and if they never come nothing is kept.
    func openedByPhone() {
        guard !isFixture, paired, live == nil else { return }
        page = 2
        Task {
            if workout.access == .allowed { await workout.start(at: .now) }
            for _ in 0..<20 {
                await refreshTrain()
                if live != nil { return }
                try? await Task.sleep(for: .seconds(1))
            }
            stopRecording(.drop)
        }
    }

    /// "Let's go.", for the two seconds after the phone opened it.
    private func greet() {
        guard !isFixture, let s = live, s.ticked == 0, Date().timeIntervalSince1970 * 1000 - s.startedAt < 60_000 else { return }
        greeting = true
        Task {
            try? await Task.sleep(for: .seconds(2))
            withAnimation(.smooth) { greeting = false }
        }
    }

    /// Nova's own question, once ever, so Apple's sheet is not a surprise.
    func answerHealth(_ yes: Bool) {
        UserDefaults.standard.set(true, forKey: Self.askedHealth)
        withAnimation(.smooth) { asking = false }
        if yes { askApple() }
    }
    static let askedHealth = "novaHealthAsked"

    /// Also from "Not in Apple Health", for a no that has become a yes.
    func askApple() {
        guard !isFixture else { return }
        Task {
            guard await workout.ask() == .allowed else { return }
            alarm.release()
            if let s = live { record(s) }
        }
    }

    func recordAgain() {
        withAnimation(.smooth) { tookOverSeen = true }
        guard !isFixture else { return }
        Task { await workout.start(at: .now) }
    }

    private func record(_ s: LiveSession) {
        guard !isFixture else { return }
        tookOverSeen = false
        if workout.access == .unknown, !UserDefaults.standard.bool(forKey: Self.askedHealth) { asking = true }
        Task {
            // one left running by a crash is this same workout: a second would end it
            await workout.recover()
            await workout.start(at: Recording.start(named: s.startedAt, now: .now))
        }
    }

    private func stopRecording(_ how: Recording.End) {
        guard !isFixture else { return }
        pulse?.cancel()
        pulse = nil
        Task { await workout.end(how) }
    }

    /// A recorded workout keeps the app up by itself. Without one, the extended session does,
    /// an hour at a time. Either way the Mac is asked for the phone's sets while it is open.
    func stayUp() {
        if workout.access != .allowed { alarm.hold() }
        guard pulse == nil, !isFixture else { return }
        pulse = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(10))
                guard !Task.isCancelled, let self, self.live != nil else { return }
                await self.refreshTrain()
                self.lookAtIdle()
            }
        }
    }

    private func lookAtIdle() {
        guard let s = live, workout.isRunning else { idle = false; return }
        switch Recording.idle(active: active, now: .now, paused: s.paused ?? false) {
        case .training: idle = false
        case .ask:
            if !idle { WKInterfaceDevice.current().play(.notification) }
            idle = true
        case let .stop(at):
            // the sets stay open in Nova; only the recording ends, where he stopped
            idle = false
            Task { await workout.end(s.ticked > 0 ? .keep(until: at) : .drop) }
        }
    }

    /// Nothing logged means nothing to save: only the recording is let go.
    func idleFinish() {
        idle = false
        if live?.ticked ?? 0 > 0 { withAnimation(.smooth) { gym = .finish } } else { stopRecording(.drop) }
    }

    func stillGoing() {
        active = .now
        idle = false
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
            celebrate(f.records)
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
