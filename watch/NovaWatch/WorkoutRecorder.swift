import Foundation
import HealthKit
import Observation

/// The watch's own workout, recorded beside Nova's sets and saved to Apple Health.
///
/// It never decides anything about his sets: those live in Nova whether this runs,
/// fails or is refused. The watch allows one recorded workout at a time, so another
/// app starting one ends this; what was recorded up to then is saved.
@MainActor @Observable
final class WorkoutRecorder: NSObject {
    enum State: Equatable {
        case off
        case starting
        case recording
        case paused
        case takenOver
        case saving
        case saved(Summary)
        case failed(String)
    }
    struct Summary: Equatable, Sendable { var average: Int?; var kcal: Int? }
    enum Access { case unknown, allowed, refused }

    fileprivate(set) var state: State = .off
    fileprivate(set) var trace = HeartTrace()
    fileprivate(set) var kcal: Double?

    @ObservationIgnored private let store = HKHealthStore()
    @ObservationIgnored private var session: HKWorkoutSession?
    @ObservationIgnored private var builder: HKLiveWorkoutBuilder?
    /// Each start is its own run, so an answer from an earlier one changes nothing.
    @ObservationIgnored private var run = 0

    private static let share: Set<HKSampleType> = [.workoutType()]
    private static let read: Set<HKObjectType> = [HKQuantityType(.heartRate), HKQuantityType(.activeEnergyBurned), .workoutType()]
    private static let perMinute = HKUnit.count().unitDivided(by: .minute())

    private var wantsPaused = false

    var isRunning: Bool { state == .starting || state == .recording || state == .paused }

    /// Health says whether Nova may save, and never whether it may read.
    var access: Access {
        guard HKHealthStore.isHealthDataAvailable() else { return .refused }
        return switch store.authorizationStatus(for: .workoutType()) {
        case .sharingAuthorized: .allowed
        case .sharingDenied: .refused
        default: .unknown
        }
    }

    func ask() async -> Access {
        try? await store.requestAuthorization(toShare: Self.share, read: Self.read)
        return access
    }

    static var configuration: HKWorkoutConfiguration {
        let c = HKWorkoutConfiguration()
        c.activityType = .traditionalStrengthTraining
        c.locationType = .indoor
        return c
    }

    func start(at: Date) async {
        guard !isRunning, access == .allowed else { return }
        run += 1
        let mine = run
        trace = HeartTrace()
        kcal = nil
        state = .starting
        wantsPaused = false
        do {
            let s = try HKWorkoutSession(healthStore: store, configuration: Self.configuration)
            let b = s.associatedWorkoutBuilder()
            hold(s, b)
            s.startActivity(with: at)
            try await b.beginCollection(at: at)
            if mine == run, state == .starting { state = .recording }
            if mine == run, wantsPaused { s.pause() }
        } catch {
            guard mine == run, state == .starting else { return }
            session?.end()
            clear()
            state = .failed(error.localizedDescription)
        }
    }

    /// watchOS puts Nova back after a crash with the workout still recording.
    func recover() async {
        guard !isRunning, access == .allowed, let s = try? await store.recoverActiveWorkoutSession(), !isRunning else { return }
        run += 1
        hold(s, s.associatedWorkoutBuilder())
        wantsPaused = s.state == .paused
        state = wantsPaused ? .paused : .recording
    }

    private func hold(_ s: HKWorkoutSession, _ b: HKLiveWorkoutBuilder) {
        s.delegate = self
        b.delegate = self
        b.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: s.workoutConfiguration)
        session = s
        builder = b
    }

    private func clear() {
        session = nil
        builder = nil
    }

    func setPaused(_ on: Bool) {
        // what he asked for is held here: watchOS answers later, and a quick pause and
        // carry on must not leave the recording paused
        guard isRunning, on != wantsPaused else { return }
        wantsPaused = on
        if state != .starting { on ? session?.pause() : session?.resume() }
    }

    func logged(_ muscle: String?, at: Date = .now) { if isRunning { trace.logged(at: at, muscle: muscle) } }
    func unlogged() { trace.unlogged() }
    /// The screens have said it; the next workout starts clean.
    func settle() { if !isRunning, state != .saving { state = .off } }

    func end(_ how: Recording.End) async {
        guard isRunning, let s = session, let b = builder else { return }
        run += 1
        clear()
        switch how {
        case .drop:
            s.end()
            b.discardWorkout()
            state = .off
        case let .keep(until):
            state = .saving
            s.stopActivity(with: until)
            await save(b, until: until, then: { .saved($0) })
            s.end()
        }
    }

    private func save(_ b: HKLiveWorkoutBuilder, until: Date, then done: (Summary) -> State) async {
        let mine = run // a workout begun while this one saves has the state to itself
        do {
            try await b.endCollection(at: until)
            #if DEBUG
            NSLog("NOVAREC events %d, %.0f s", b.workoutEvents.count, b.elapsedTime)
            #endif
            guard try await b.finishWorkout() != nil else { throw HKError(.errorNoData) }
            let beats = b.statistics(for: HKQuantityType(.heartRate))?.averageQuantity()?.doubleValue(for: Self.perMinute)
            let energy = b.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
            let sum = Summary(average: beats.map { Int($0.rounded()) }, kcal: energy.map { Int($0.rounded()) })
            if mine == run { state = done(sum) }
        } catch {
            if mine == run { state = .failed(error.localizedDescription) }
        }
    }

    // MARK: what HealthKit says

    fileprivate func moved(_ s: HKWorkoutSession, to: HKWorkoutSessionState) {
        guard s === session else { return }
        #if DEBUG
        NSLog("NOVAREC moved to %d", to.rawValue)
        #endif
        if to == .paused { state = .paused }
        if to == .running, state == .paused || state == .starting { state = .recording }
    }

    fileprivate func broke(_ s: HKWorkoutSession, _ error: any Error) async {
        guard s === session, let b = builder else { return }
        run += 1
        clear()
        guard (error as? HKError)?.code == .errorAnotherWorkoutSessionStarted else {
            b.discardWorkout()
            state = .failed(error.localizedDescription)
            return
        }
        state = .takenOver
        await save(b, until: .now, then: { _ in .takenOver })
    }

    fileprivate func collected(_ b: HKLiveWorkoutBuilder) {
        guard b === builder else { return }
        if let h = b.statistics(for: HKQuantityType(.heartRate)), let q = h.mostRecentQuantity() {
            trace.add(q.doubleValue(for: Self.perMinute), at: h.mostRecentQuantityDateInterval()?.end ?? .now)
        }
        if let e = b.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity() { kcal = e.doubleValue(for: .kilocalorie()) }
    }
}

#if DEBUG
extension WorkoutRecorder {
    /// A proof fixture's heart. Compiled out of Release.
    func pose(_ s: State, trace t: HeartTrace = HeartTrace(), kcal k: Double? = nil) { state = s; trace = t; kcal = k }
}
#endif

extension WorkoutRecorder: HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutSession(_ s: HKWorkoutSession, didChangeTo to: HKWorkoutSessionState, from: HKWorkoutSessionState, date: Date) {
        Task { @MainActor in self.moved(s, to: to) }
    }
    nonisolated func workoutSession(_ s: HKWorkoutSession, didFailWithError error: any Error) {
        Task { @MainActor in await self.broke(s, error) }
    }
    nonisolated func workoutBuilderDidCollectEvent(_ b: HKLiveWorkoutBuilder) {}
    nonisolated func workoutBuilder(_ b: HKLiveWorkoutBuilder, didCollectDataOf types: Set<HKSampleType>) {
        Task { @MainActor in self.collected(b) }
    }
}
