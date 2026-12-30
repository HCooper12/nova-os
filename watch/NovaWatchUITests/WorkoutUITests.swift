import XCTest

/// The workout, touched as he touches it: taps, swipes and the crown. Fixtures only, so
/// nothing is sent and nothing is recorded.
@MainActor
final class WorkoutUITests: XCTestCase {
    private func open(_ name: String) -> XCUIApplication {
        let a = XCUIApplication()
        a.launchArguments = ["-novaFixture", "g-\(name)"]
        a.launch()
        return a
    }
    private func shot(_ n: String) {
        let s = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); s.name = n; s.lifetime = .keepAlways; add(s)
    }

    func testTheCrownTurnsThePages() {
        let a = open("set")
        XCTAssert(a.buttons["Done"].waitForExistence(timeout: 20))
        XCUIDevice.shared.rotateDigitalCrown(delta: 1); sleep(2); shot("crown-1")
        XCTAssertFalse(a.buttons["Done"].isHittable, "it leaves the set")
        for _ in 0..<4 { XCUIDevice.shared.rotateDigitalCrown(delta: 1) }
        sleep(2); shot("crown-2")
        XCTAssert(a.buttons.matching(NSPredicate(format: "label CONTAINS 'Hammer Curl'")).firstMatch.isHittable, "and reaches the lifts")
        for _ in 0..<6 { XCUIDevice.shared.rotateDigitalCrown(delta: -1) }
        sleep(2); shot("crown-3")
        XCTAssert(a.buttons["Done"].isHittable, "and back")
    }

    /// Everything he has to press is on the glass, however long the name or big the figure.
    func testNothingRunsOffTheEdge() {
        for f in ["set", "long", "free", "rest-said", "idle", "fig-squat_quads"] {
            let a = open(f)
            XCTAssert(a.buttons.firstMatch.waitForExistence(timeout: 20))
            let glass = a.windows.firstMatch.frame
            for b in a.buttons.allElementsBoundByIndex where b.isHittable { XCTAssert(glass.insetBy(dx: -1, dy: -1).contains(b.frame), "\(f): \(b.label) \(b.frame) in \(glass)") }
        }
    }

    /// For the film: slow turns, and nothing asserted but that he is back.
    func testFilmThePages() {
        let a = open("set")
        XCTAssert(a.buttons["Done"].waitForExistence(timeout: 20))
        for _ in 0..<3 { a.swipeUp(velocity: .slow) }
        for _ in 0..<4 { XCUIDevice.shared.rotateDigitalCrown(delta: -0.8, velocity: 2) }
        for _ in 0..<5 where !a.buttons["Done"].isHittable { a.swipeDown() }
        XCTAssert(a.buttons["Done"].isHittable)
    }

    /// Pages by finger first, as he does, then the numbers: by button and by crown.
    func testANumberOpensAndChanges() {
        let a = open("set")
        XCTAssert(a.buttons["Done"].waitForExistence(timeout: 20))
        a.swipeUp(); sleep(1); a.swipeUp(); sleep(1); a.swipeDown(); sleep(1); a.swipeDown(); sleep(2)
        let kg = a.buttons["kg"], reps = a.buttons["reps"], big = a.descendants(matching: .any)["value"].firstMatch
        XCTAssert(kg.isHittable, "back at the set")
        kg.tap(); XCTAssert(a.buttons["More"].waitForExistence(timeout: 3)); sleep(1)
        a.buttons["More"].tap(); a.buttons["More"].tap(); sleep(1); shot("kg-buttons")
        XCTAssert(big.label.hasPrefix("65"), "two steps up: \(big.label)")
        XCUIDevice.shared.rotateDigitalCrown(delta: 0.5); sleep(1); shot("kg-crown")
        XCTAssertFalse(big.label.hasPrefix("65"), "the crown turns it: \(big.label)")
        let w = big.label
        a.buttons["Reps"].tap(); sleep(1); a.buttons["Less"].tap(); sleep(1); shot("reps")
        XCTAssert(big.label.hasPrefix("9"), big.label)
        a.buttons["OK"].tap(); sleep(1); shot("kept")
        XCTAssert(kg.label.hasPrefix(String(w.prefix { $0 != "," && $0 != " " })), "the set has what he chose")
        XCTAssert(reps.label.hasPrefix("9"))
        XCTAssert(a.buttons["Done"].isHittable)
    }

    func testSwipingRightShowsTheControlsAndUpThePages() {
        let a = open("set")
        XCTAssert(a.buttons["Done"].waitForExistence(timeout: 20))
        a.swipeUp(); sleep(1); shot("swipe-heart")
        a.swipeUp(); sleep(1); shot("swipe-body")
        a.swipeRight(); sleep(1); shot("swipe-controls")
        XCTAssert(a.buttons["Pause"].isHittable)
        a.buttons["Pause"].tap(); sleep(1); shot("paused")
        XCTAssert(a.buttons["Carry on"].exists)
        a.swipeLeft(); sleep(1); shot("swipe-back")
        XCTAssert(a.otherElements["1 of 11 sets done"].exists)
    }

    func testSayingHowItWent() {
        let a = open("rest")
        XCTAssert(a.buttons["2 reps left"].waitForExistence(timeout: 20))
        a.buttons["2 reps left"].tap(); sleep(1)
        XCTAssert(a.buttons["Effort 8 of 10"].exists)
        a.buttons["Effort 8 of 10"].tap(); XCTAssert(a.buttons["More"].waitForExistence(timeout: 3)); sleep(1)
        a.buttons["More"].tap(); shot("effort"); a.buttons["OK"].tap(); sleep(1)
        XCTAssert(a.buttons["Effort 9 of 10"].exists, "it changed")
        a.buttons["next"].tap(); XCTAssert(a.buttons["More"].waitForExistence(timeout: 3)); shot("next-open")
    }
}
