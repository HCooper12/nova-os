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

    func testTheCrownTurnsThePagesAndAPickedNumberTakesIt() {
        let a = open("set")
        XCTAssert(a.buttons["Done"].waitForExistence(timeout: 20))
        XCUIDevice.shared.rotateDigitalCrown(delta: 0.6)
        sleep(1); shot("crown-1")
        XCTAssertFalse(a.buttons["Done"].isHittable, "one turn leaves the set")
        XCUIDevice.shared.rotateDigitalCrown(delta: -1.5)
        sleep(1); shot("crown-2")
        let kg = a.descendants(matching: .any)["kg"].firstMatch
        XCTAssert(kg.isHittable, "back at the set")
        kg.tap()
        sleep(1)
        XCUIDevice.shared.rotateDigitalCrown(delta: 0.5)
        sleep(1); shot("crown-kg")
        XCTAssertFalse(kg.label.hasPrefix("60"), "the weight moved: \(kg.label)")
        XCTAssert(a.buttons["Done"].isHittable, "and the page did not")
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
        a.buttons["Effort 8 of 10"].tap(); sleep(1)
        XCUIDevice.shared.rotateDigitalCrown(delta: 0.5); sleep(1); shot("effort")
        XCTAssertFalse(a.buttons["Effort 8 of 10"].exists, "the crown changed it")
    }
}
