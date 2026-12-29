import HealthKit
import SwiftUI
import WatchKit

/// watchOS's own calls: the phone began a workout, or a recording outlived a crash.
@MainActor
final class NovaWatchDelegate: NSObject, WKApplicationDelegate {
    let model: AppModel = {
        #if DEBUG
        if let name = UserDefaults.standard.string(forKey: "novaFixture") { return Fixture.model(named: name) }
        #endif
        return AppModel()
    }()

    func handle(_ workoutConfiguration: HKWorkoutConfiguration) { model.openedByPhone() }
    func handleActiveWorkoutRecovery() { Task { await model.workout.recover() } }
}

@main
struct NovaWatchApp: App {
    @WKApplicationDelegateAdaptor(NovaWatchDelegate.self) private var delegate
    private var model: AppModel { delegate.model }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        @Bindable var model = model
        Group {
            #if DEBUG
            if let gallery = Fixture.gallery { gallery } else { main }
            #else
            main
            #endif
        }
        .onChange(of: scenePhase, initial: true) { _, p in
            if p == .active { model.becameActive() }
        }
    }

    @ViewBuilder private var main: some View {
        @Bindable var model = model
        if !model.paired {
            PairingView(fixtureCode: Fixture.pairCode)
        } else if !model.records.isEmpty, model.live == nil {
            // a record waits for him to see it, but never over a workout. In place of the pages,
            // because their dots and the crown would sit on top of it
            RecordsView(all: model.records).transition(.opacity)
        } else {
            NavigationStack(path: $model.path) {
                // Talk, Fuel, Train, a swipe apart (mockup 149)
                TabView(selection: $model.page) {
                    TalkView()
                        .tag(0)
                        .userActivity("com.haydencooper.novaos.talk", isActive: model.page == 0) { a in
                            a.title = "Talk to Nova"
                            a.isEligibleForHandoff = true
                        }
                    FuelView()
                        .tag(1)
                        .userActivity("com.haydencooper.novaos.fuel", isActive: model.page == 1) { a in
                            a.title = "Fuel"
                            a.isEligibleForHandoff = true
                        }
                    TrainPage()
                        .tag(2)
                }
                .tabViewStyle(.verticalPage)
                .toolbar(.hidden, for: .navigationBar)
                .navigationDestination(for: Route.self) { r in
                    switch r {
                    case .live:
                        #if DEBUG
                        // `g-down`: the wrist-down drawing, which the simulator cannot be asked for
                        if UserDefaults.standard.string(forKey: "novaFixture")?.hasPrefix("g-down") == true { LiveView().environment(\.isLuminanceReduced, true) } else { LiveView() }
                        #else
                        LiveView()
                        #endif
                    case .steps: StepsView()
                    case let .meal(m): MealView(meal: m)
                    case .estimate: EstimateView()
                    case let .portion(u): PortionView(usual: u, times: Fixture.portionTimes ?? 1)
                    case .kept: KeptView()
                    }
                }
            }
            .onOpenURL { url in
                // novawatch://talk from the core complication and the stack card
                if url.host() == "talk" { model.path = []; model.page = 0; model.tapTalk() }
                if url.host() == "fuel" { model.path = []; model.page = 1 }
                if url.host() == "steps" { model.path = [.steps] }
                if url.host() == "train" { model.page = 2; model.path = model.live == nil ? [] : [.live] }
            }
        }
    }
}
