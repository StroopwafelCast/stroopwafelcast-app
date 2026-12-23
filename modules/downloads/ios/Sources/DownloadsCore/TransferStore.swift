import Foundation

/**
 * One download the phone's downloader carries out (src/lib/downloads.ts asks for them), as on Android
 * (TransferStore.kt).
 *
 * - `growing`: a server conversion, fetched while ffmpeg writes it (`?from=N`), made a normal MP4 at the end (`Mp4Walker`).
 * - otherwise a file as it is (the original), with `Range` requests.
 */
struct Transfer: Codable, Equatable {
  enum Status: String, Codable { case waiting, running, done, failed }

  var key: String
  var url: String
  var headers: [String: String]
  var fileName: String
  var title: String
  var growing: Bool
  /// Seconds of film, for the percentage.
  var duration: Double
  /// Whether it may use mobile data; otherwise it waits for Wi-Fi.
  var metered = false
  var status = Status.waiting
  /// Why it does not move: server (its queue) or network.
  var waiting: String?
  /// Bytes of the server's file on the phone as of the last save (a growing one drops anything after them).
  var bytes: Int64 = 0
  /// The server's file's size, once known.
  var total: Int64 = -1
  /// Seconds of the film on the phone (growing ones).
  var seconds: Double = 0
  /// The conversion's attempt the bytes belong to.
  var attempt: String?
  /// gone (ask the server for it again), auth, space, failed (with `error`).
  var code: String?
  var error: String?

  var active: Bool { status == .waiting || status == .running }

  /// How much of it is on the phone, 0 to 1.
  var fraction: Double {
    if status == .done { return 1 }
    let part = growing ? (duration > 0 ? seconds / duration : 0) : (total > 0 ? Double(bytes) / Double(total) : 0)
    return min(1, max(0, part))
  }
}

/**
 * The transfers, in the order asked, in a file: they outlive the app. Every method holds the lock, and callers get
 * copies.
 */
final class TransferStore: @unchecked Sendable {
  private let file: URL
  private let lock = NSLock()
  private var transfers: [Transfer]

  init(file: URL) {
    self.file = file
    transfers = (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode([Transfer].self, from: $0) } ?? []
  }

  func all() -> [Transfer] { locked { transfers } }

  func get(_ key: String) -> Transfer? { locked { transfers.first { $0.key == key } } }

  func hasWork() -> Bool { locked { transfers.contains { $0.active } } }

  /// The next one to carry out; on mobile data, the first that may use it.
  func next(onMetered: Bool) -> Transfer? { locked { transfers.first { $0.active && ($0.metered || !onMetered) } } }

  /**
   * Adds a transfer. For a key already there, takes its URL, headers and title and lets it go on (a retry), with its
   * mobile data choice when `metered` is given.
   */
  func put(_ transfer: Transfer, metered: Bool?) {
    locked {
      if let i = transfers.firstIndex(where: { $0.key == transfer.key }) {
        transfers[i].url = transfer.url
        transfers[i].headers = transfer.headers
        transfers[i].title = transfer.title
        transfers[i].duration = transfer.duration
        if let metered { transfers[i].metered = metered }
        if transfers[i].status != .done {
          transfers[i].status = .waiting
          transfers[i].waiting = nil
          transfers[i].code = nil
          transfers[i].error = nil
        }
      } else {
        var added = transfer
        added.metered = metered ?? false
        transfers.append(added)
      }
      save()
    }
  }

  /// Changes a transfer if it is still there (the app may have cancelled it meanwhile); false when it is not.
  @discardableResult
  func update(_ key: String, _ change: (inout Transfer) -> Void) -> Bool {
    locked {
      guard let i = transfers.firstIndex(where: { $0.key == key }) else { return false }
      change(&transfers[i])
      save()
      return true
    }
  }

  @discardableResult
  func remove(_ key: String) -> Transfer? {
    locked {
      guard let i = transfers.firstIndex(where: { $0.key == key }) else { return nil }
      let removed = transfers.remove(at: i)
      save()
      return removed
    }
  }

  private func save() {
    // A full phone: the list in memory still works, and the next change writes it.
    try? JSONEncoder().encode(transfers).write(to: file, options: .atomic)
  }

  private func locked<T>(_ body: () -> T) -> T {
    lock.lock()
    defer { lock.unlock() }
    return body()
  }
}
