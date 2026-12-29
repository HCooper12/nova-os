/// Each muscle owns its hue, on the watch as in Train. The same values as MUSCLE_HEX in
/// src/muscleHue.js; server/test/wristTrain.test.js fails if the two ever differ.
enum Muscle {
    static let hue: [String: RGB] = [
        "Chest": RGB(0xff8a7a),
        "Front Delts": RGB(0xffc46b),
        "Side Delts": RGB(0xffa772),
        "Rear Delts": RGB(0xddabae),
        "Lats": RGB(0x4fd1c5),
        "Upper Back": RGB(0x62c6df),
        "Traps": RGB(0xa7d498),
        "Lower Back": RGB(0x95b5a7),
        "Biceps": RGB(0x5fe8a8),
        "Triceps": RGB(0xb48cff),
        "Forearms": RGB(0xe0b26a),
        "Quads": RGB(0x7ab8ff),
        "Hamstrings": RGB(0x5aa0ff),
        "Glutes": RGB(0xc98bff),
        "Adductors": RGB(0x9ea4ff),
        "Abductors": RGB(0xe18bc3),
        "Calves": RGB(0x8fd3ff),
        "Abs": RGB(0xffd66b),
        "Full Body": RGB(0x59e6ff),
        "Grip": RGB(0xc0c294),
        "Mobility": RGB(0x9ad5c8),
    ]
    static func hue(_ name: String?) -> RGB { name.flatMap { hue[$0] } ?? Nova.cy }

    /// As the picture files spell it: "Upper Back" is "upper-back".
    static func slug(_ name: String) -> String { name.lowercased().split(whereSeparator: { !$0.isLetter }).joined(separator: "-") }
}
