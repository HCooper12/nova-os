import XCTest

/// A whole workout, for real, against the scratch server, on a watch already paired with
/// it (watch/README.md). Skipped unless TEST_RUNNER_NOVA_LIVE=1, because it logs sets.
@MainActor
final class LiveWalk: XCTestCase {
    private func shot(_ n: String) {
        let s = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); s.name = n; s.lifetime = .keepAlways; add(s)
    }

    func testBeginSetsPauseFinishSave() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["NOVA_LIVE"] == "1")
        let a = XCUIApplication()
        a.launch()
        // begun on the phone while this was shut, or begun here
        let begin = a.buttons["Begin"]
        if !a.buttons["Yes"].waitForExistence(timeout: 8), !a.buttons["Done"].exists {
            for _ in 0..<4 where !begin.exists || !begin.isHittable { a.swipeUp(); sleep(1) }
            begin.tap()
        }
        if a.buttons["Yes"].waitForExistence(timeout: 4) {
            shot("a-ask"); a.buttons["Yes"].tap(); sleep(3); shot("b-apple")
            // Apple's own sheets, write then read. They belong to the system's app: pressed
            // through ours, the test tool takes them for an interruption and swipes them back.
            let os = XCUIApplication(bundleIdentifier: "com.apple.Carousel"), sheet = os.alerts.firstMatch
            func at(_ x: Double, _ y: Double) { sheet.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap(); sleep(1) }
            at(0.5, 0.92); sleep(1); shot("b-write0")
            at(0.84, 0.86); shot("b-write")
            for _ in 0..<3 { sheet.swipeUp() }
            at(0.5, 0.785); sleep(1); shot("b-read0")
            at(0.84, 0.86); shot("b-read")
            for _ in 0..<4 { sheet.swipeUp() }
            shot("b-read-end"); at(0.5, 0.785); sleep(2)
            // how far back to share: the first choice will do, a workout reads only itself
            at(0.5, 0.86); shot("b-history")
            for _ in 0..<4 where sheet.exists { sheet.swipeUp() }
            shot("b-history-end")
            if sheet.exists { at(0.5, 0.785); sleep(2) }
            if sheet.exists { print("SHEET \(sheet.debugDescription)") }
            shot("c-allowed")
        }
        XCTAssert(a.buttons["Done"].waitForExistence(timeout: 10))
        sleep(4); shot("d-set")
        // NOVA_BEST=1: heavier than ever, so both personal-best moments are played
        let best = ProcessInfo.processInfo.environment["NOVA_BEST"] == "1"
        if best { a.buttons["kg"].tap(); sleep(1); for _ in 0..<10 { a.buttons["More"].tap() }; shot("d2-heavier"); a.buttons["OK"].tap(); sleep(1) }
        a.buttons["Done"].tap(); usleep(350_000); shot("e-flare")
        if best { usleep(1_300_000); shot("e1-pace") }
        XCTAssert(a.buttons["2 reps left"].waitForExistence(timeout: 6))
        sleep(1); shot("e2-rest")
        a.buttons["2 reps left"].tap(); sleep(1); shot("f-rest")
        a.buttons["Skip"].tap(); sleep(1); shot("g-second")
        a.swipeRight(); sleep(1); a.buttons["Pause"].tap(); sleep(8); shot("h-paused"); a.buttons["Carry on"].tap(); sleep(1)
        a.swipeLeft(); sleep(1); a.swipeUp(); sleep(12); shot("i-heart")
        a.swipeRight(); sleep(1); a.buttons["Finish"].tap(); sleep(1); shot("j-finish")
        a.buttons["Save"].tap()
        if best { let on = a.buttons["Nice"]; XCTAssert(on.waitForExistence(timeout: 15)); sleep(2); shot("k0-record"); on.tap(); XCTAssert(on.waitForNonExistence(timeout: 4)) }
        sleep(6); shot("k-saved"); sleep(4); shot("l-saved")
    }
}
