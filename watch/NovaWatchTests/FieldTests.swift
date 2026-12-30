import Foundation
import Testing
@testable import Nova

@Suite("Full colour")
struct FieldTests {
    private func light(_ c: RGB) -> Double {
        func l(_ v: Double) -> Double { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        return 0.2126 * l(c.r) + 0.7152 * l(c.g) + 0.0722 * l(c.b)
    }
    private func contrast(_ a: RGB, _ b: RGB) -> Double { let x = light(a), y = light(b); return (max(x, y) + 0.05) / (min(x, y) + 0.05) }

    @Test func `every muscle with a hue has a field`() { #expect(Set(Muscle.fields.keys) == Set(Muscle.hue.keys)) }

    /// 3 to 1 is the floor for large bold type, which is all that is written straight on one.
    @Test func `white reads on every field, at both ends`() {
        var all = Muscle.fields
        let screens: [String: Field] = ["rest": .rest, "heart": .heart, "bodies": .bodies, "finish": .finish, "record": .record, "amber": .amber, "orange": .orange, "red": .red, "blue": .blue, "grey": .grey]
        all.merge(screens) { a, _ in a }
        for (n, f) in all { for c in [f.a, f.z] { #expect(contrast(RGB(0xffffff), c) >= 3, "\(n) \(contrast(RGB(0xffffff), c))") } }
    }

    /// A tile carries small type: 4.5 to 1, and well past it.
    @Test func `small white type reads on every tile`() {
        for (n, f) in Muscle.fields { let c = f.z.mix(0.5, RGB(0x05060c)); #expect(contrast(RGB(0xffffff), c) >= 7, "\(n)") }
    }
}
