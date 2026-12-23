/**
 * The work of a continued processing task, in thousandths of seconds of film. iOS ends a task whose completed count
 * does not rise, so this one never falls: a download that is added, or one that starts over, raises the total instead.
 */
struct WorkMeter {
  private(set) var completed: Int64 = 0
  private(set) var total: Int64 = 1
  /// Each transfer it has seen: its length and how much of it was done.
  private var seen: [String: (length: Double, fraction: Double)] = [:]

  /// Takes the transfers as they are now. One that is gone is finished (the app took its file) or cancelled.
  mutating func update(_ transfers: [Transfer]) {
    var gone = seen
    for t in transfers where t.active || seen[t.key] != nil {
      gone[t.key] = nil
      // One first seen halfway counts from there. Without a length, as an hour.
      let before = seen[t.key]?.fraction ?? t.fraction
      let length = t.duration > 0 ? t.duration * 1000 : 3_600_000
      completed += Int64((max(0, t.fraction - before) * length).rounded())
      // Less than before (it starts over): what it does again is new work.
      seen[t.key] = (length, t.fraction)
    }
    for (key, last) in gone where last.fraction < 1 {
      completed += Int64(((1 - last.fraction) * last.length).rounded())
      seen[key]?.fraction = 1
    }
    let failed = Set(transfers.filter { $0.status == .failed }.map(\.key))
    let left = seen.filter { !failed.contains($0.key) }.reduce(0.0) { $0 + (1 - $1.value.fraction) * $1.value.length }
    total = max(1, completed + Int64(left.rounded()))
  }
}
