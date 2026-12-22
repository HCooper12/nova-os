import Foundation
import UserNotifications
import WatchKit

/// Keeps Nova on his wrist through a workout and taps it when a rest is over.
///
/// Two ways, because one is not enough. While the extended session runs, the app stays
/// up with the wrist down and plays the tap itself. If watchOS has put it away anyway,
/// a notice he set by starting the rest arrives in its place. Never both: the app
/// takes the notice back the moment it plays its own.
@MainActor
final class RestAlarm: NSObject, WKExtendedRuntimeSessionDelegate, UNUserNotificationCenterDelegate {
    private var session: WKExtendedRuntimeSession?
    private static let id = "nova-rest"

    func hold() {
        guard session == nil || session?.state == .invalid else { return }
        let s = WKExtendedRuntimeSession()
        s.delegate = self
        session = s
        s.start()
        UNUserNotificationCenter.current().delegate = self
    }

    /// Asked at the first rest, when there is a minute to answer and the reason is on screen.
    private func ask() {
        #if DEBUG
        // a proof run cannot answer the question, and it would cover the screen
        if !UserDefaults.standard.bool(forKey: "novaAsk") { return }
        #endif
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    func release() {
        cancel()
        session?.invalidate()
        session = nil
    }

    func set(at end: Date, line: String) {
        cancel()
        ask()
        let left = end.timeIntervalSinceNow + 1.5 // the app's own tap goes first
        guard left > 1 else { return }
        let n = UNMutableNotificationContent()
        n.title = "Next set"
        n.body = line
        n.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: Self.id, content: n,
                                                                     trigger: UNTimeIntervalNotificationTrigger(timeInterval: left, repeats: false)))
    }

    func cancel() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [Self.id])
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Self.id])
    }

    nonisolated func extendedRuntimeSessionDidStart(_ s: WKExtendedRuntimeSession) {}
    nonisolated func extendedRuntimeSessionWillExpire(_ s: WKExtendedRuntimeSession) {}
    nonisolated func extendedRuntimeSession(_ s: WKExtendedRuntimeSession, didInvalidateWith reason: WKExtendedRuntimeSessionInvalidationReason, error: (any Error)?) {
        // an hour is the most watchOS gives; the next Done or the next look starts another
        Task { @MainActor in self.session = nil }
    }
    nonisolated func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions { [] }
}
