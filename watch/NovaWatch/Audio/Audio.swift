import AVFoundation
import Foundation

/// Records what he says as AAC in an m4a, mono, 16 kHz, for the Mac to hear.
/// The Mac transcribes; the watch never does.
@MainActor
final class Recorder {
    private var recorder: AVAudioRecorder?
    private(set) var url: URL?

    static func permission() async -> Bool {
        await AVAudioApplication.requestRecordPermission()
    }

    func start() throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [])
        try session.setActive(true)
        let url = FileManager.default.temporaryDirectory.appending(path: "nova-\(UUID().uuidString).m4a")
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: 16_000,
            AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 32_000,
            AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
        ]
        let r = try AVAudioRecorder(url: url, settings: settings)
        r.isMeteringEnabled = true
        guard r.record(forDuration: 60) else { throw CocoaError(.fileWriteUnknown) }
        recorder = r
        self.url = url
    }

    /// 0...1 from the average power, for the core's level.
    var level: Double {
        guard let r = recorder, r.isRecording else { return 0 }
        r.updateMeters()
        let db = Double(r.averagePower(forChannel: 0))
        return max(0, min(1, (db + 50) / 45))
    }

    var isRecording: Bool { recorder?.isRecording ?? false }

    /// Stops and returns the recording (nil if nothing usable was recorded).
    func stop() -> Data? {
        recorder?.stop()
        recorder = nil
        guard let url, let d = try? Data(contentsOf: url), d.count > 1_000, d.count < 6_000_000 else { return nil }
        try? FileManager.default.removeItem(at: url)
        return d
    }

    func cancel() {
        recorder?.stop()
        recorder = nil
        if let url { try? FileManager.default.removeItem(at: url) }
    }
}

/// Speaks Nova's answer in NOVA'S OWN VOICE (23 Dec 2026, his ask: "the voice to
/// be the same as the phone and Mac version"). The Mac makes the sound, a
/// sentence at a time: the first plays as soon as it lands while the next is
/// already on its way, so a long answer starts quickly and never stops dead. The
/// caption lights word by word from how far through its sentence the voice is.
///
/// There is no second voice to fall back on. When the Mac cannot be heard the
/// words are on the screen and Nova stays quiet, because the watch speaking as
/// somebody else is the thing he asked to be rid of.
@MainActor
final class Speaker: NSObject {
    private var player: AVAudioPlayer?
    private var task: Task<Void, Never>?

    var isSpeaking: Bool { task != nil }

    func speak(_ text: String, fetch: @escaping (String) async -> Data?, onWord: @escaping (Int) -> Void, onDone: @escaping () -> Void) {
        stop()
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: [])
        try? AVAudioSession.sharedInstance().setActive(true)
        let parts = Self.sentences(text)
        task = Task { [weak self] in
            var said = 0
            var next: Task<Data?, Never>? = parts.first.map { p in Task { await fetch(p) } }
            for (i, part) in parts.enumerated() {
                let audio = await next?.value ?? nil
                if Task.isCancelled { return }
                next = i + 1 < parts.count ? Task { [p = parts[i + 1]] in await fetch(p) } : nil
                let words = Self.count(part)
                if let audio { await self?.play(audio, words: words) { onWord(said + $0) } }
                if Task.isCancelled { next?.cancel(); return }
                said += words
                onWord(said - 1)
            }
            self?.task = nil
            onDone()
        }
    }

    private func play(_ data: Data, words: Int, onWord: (Int) -> Void) async {
        guard let p = try? AVAudioPlayer(data: data), p.play() else { return }
        player = p
        while p.isPlaying, !Task.isCancelled {
            if p.duration > 0 { onWord(min(words - 1, Int(Double(words) * p.currentTime / p.duration))) }
            try? await Task.sleep(for: .milliseconds(70))
        }
        p.stop()
        player = nil
    }

    /// Silence at once: the sound, the sentence on its way, and everything after it.
    func stop() {
        task?.cancel()
        task = nil
        player?.stop()
        player = nil
    }

    nonisolated static func count(_ s: String) -> Int { max(1, s.split(whereSeparator: \.isWhitespace).count) }

    /// Whole sentences, short ones joined so the voice does not stutter.
    nonisolated static func sentences(_ text: String) -> [String] {
        var out: [String] = []
        text.enumerateSubstrings(in: text.startIndex..., options: .bySentences) { s, _, _, _ in
            guard let t = s?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return }
            if let last = out.last, last.count < 24 { out[out.count - 1] = last + " " + t } else { out.append(t) }
        }
        return out.isEmpty ? [text] : out
    }
}
