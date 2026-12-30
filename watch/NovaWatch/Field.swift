import SwiftUI

/// The colour a whole screen is filled with: two neighbours, edge to edge, and `lit`, the
/// light on a working muscle, bright enough to stand off both. A muscle keeps its own part
/// of the wheel (Shared/Muscles.swift), only at full strength. White has to read on every
/// one of them, watchOS's own clock included: FieldTests holds them to it.
struct Field: Equatable, Sendable {
    var a: RGB, z: RGB, lit: RGB
    init(_ a: UInt32, _ z: UInt32, _ lit: UInt32) { self.a = RGB(a); self.z = RGB(z); self.lit = RGB(lit) }

    static let rest = Field(0x0a84e0, 0x6a35ea, 0x9df1ff)
    static let heart = Field(0xff2d55, 0x9c1fd0, 0xffd1dc)
    static let bodies = Field(0x5b3df0, 0x0078d8, 0xffffff)
    static let finish = Field(0x0f9f58, 0x0070c8, 0xd2ff7a)
    static let record = Field(0x6a2be0, 0xc4166a, 0xffd66b)
    static let amber = Field(0xdd6b00, 0xd6322a, 0xfff07a)
    static let orange = Field(0xe8590c, 0xc2185b, 0xffe14d)
    static let red = Field(0xff3b30, 0xc4125e, 0xffffff)
    static let blue = Field(0x1f7dff, 0x5a2be0, 0xffffff)
    static let grey = Field(0x5b6478, 0x363c4d, 0xffffff)
}

extension Muscle {
    static let fields: [String: Field] = [
        "Chest": Field(0xff4436, 0xc8128a, 0xffe08a),
        "Front Delts": Field(0xd97400, 0xd42a22, 0xfff07a),
        "Side Delts": Field(0xf06000, 0xe0205a, 0xffe14d),
        "Rear Delts": Field(0xe0407f, 0x8a2be2, 0xffd9a0),
        "Lats": Field(0x00a08c, 0x0068e0, 0x7dffe9),
        "Upper Back": Field(0x0091d0, 0x3a3fe0, 0x8dffea),
        "Traps": Field(0x3a9a2c, 0x007f7a, 0xe6ff7a),
        "Lower Back": Field(0x0f9470, 0x2857c8, 0xc9ff9a),
        "Biceps": Field(0x0fa050, 0x00808c, 0xb8ff7a),
        "Triceps": Field(0x8a4dff, 0xd31fb0, 0xffd0f7),
        "Forearms": Field(0xbf7600, 0xb8321f, 0xffec80),
        "Quads": Field(0x1f7dff, 0x5a2be0, 0x8df0ff),
        "Hamstrings": Field(0x2b62ff, 0x8a22d8, 0x9fe8ff),
        "Glutes": Field(0xb03cff, 0xe0246e, 0xffe0a8),
        "Adductors": Field(0x5b5cff, 0xa32be0, 0xb8f3ff),
        "Abductors": Field(0xe0389a, 0x7a2be0, 0xffe0a8),
        "Calves": Field(0x008fd8, 0x2b4be0, 0xb0fff0),
        "Abs": Field(0xd07800, 0xd6246a, 0xfff07a),
        "Full Body": Field(0x0094c8, 0x6a35ea, 0xb0fff0),
        "Grip": Field(0x858a1c, 0x2f7f3f, 0xf4ff8a),
        "Mobility": Field(0x009a84, 0x5a52e0, 0xd2ff9a),
    ]
    static func field(_ name: String?) -> Field { name.flatMap { fields[$0] } ?? .rest }
}

/// The field, with a light behind the figure so its dark edge stands off it.
struct FieldView: View {
    var f: Field
    var body: some View {
        ZStack {
            LinearGradient(colors: [f.a.color, f.z.color], startPoint: UnitPoint(x: 0.2, y: 0), endPoint: UnitPoint(x: 0.75, y: 1))
            RadialGradient(colors: [.white.opacity(0.26), .clear], center: UnitPoint(x: 0.86, y: 0.42), startRadius: 0, endRadius: 110)
        }
        .ignoresSafeArea()
    }
}

/// The type on the workout: one rounded face and six sizes, each plainly bigger than the
/// one below it, so rank is seen at arm's length and not worked out. Numbers and titles are
/// heavy, what names or presses is bold. Nothing is smaller than `small`.
enum Type {
    static let giant = Font.ui(60, .heavy)
    static let clock = Font.ui(47, .heavy)
    static let number = Font.ui(37, .heavy)
    static let head = Font.ui(27, .heavy)
    static let title = Font.ui(20, .heavy)
    static let label = Font.ui(15.5, .bold)
    static let small = Font.ui(13.5, .semibold)
}

/// What things stand on. A tile is solid, a deep shade of the field: the figure goes
/// behind it, not through it, and white on it is far past what small type needs.
enum Ink {
    static func tile(_ f: Field) -> Color { f.z.mix(0.5, RGB(0x05060c)).color }
    static let glass = Color.black.opacity(0.3)
    static let press = Color.white.opacity(0.22)
}

extension EnvironmentValues {
    /// The field a button stands on: its words are cut out in this colour.
    @Entry var field = Field.rest
    /// The wrist is down. Read once at the top: inside a pager watchOS answers for itself.
    @Entry var wristDown = false
}
