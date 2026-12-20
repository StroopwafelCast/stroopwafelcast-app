import AVFoundation
import ExpoModulesCore

struct StartOptions: Record {
  @Field var key = ""
  @Field var url = ""
  @Field var headers: [String: String] = [:]
  /// The finished file's name in the downloads folder; it downloads as "<name>.part".
  @Field var fileName = ""
  @Field var title = ""
  /// A server conversion fetched while it is written (made a normal MP4 at the end), or a file as it is.
  @Field var growing = false
  /// Seconds of film, for the percentage.
  @Field var duration = 0.0
  /// Whether it may use mobile data (otherwise it waits for Wi-Fi); none: as it was (a retry).
  @Field var metered: Bool?
}

/// Where a transfer is (modules/downloads/index.ts; no address or headers: the token stays here).
struct TransferInfo: Record {
  @Field var key = ""
  @Field var status = ""
  @Field var waiting: String?
  @Field var metered = false
  @Field var bytes = 0.0
  @Field var total = -1.0
  @Field var seconds = 0.0
  @Field var code: String?
  @Field var error: String?
  @Field var path: String?
}

/// The phone's own downloader (src/lib/downloads.ts), with the same functions as Android's DownloadsModule.kt.
public final class DownloadsModule: Module {
  private let downloader = Downloader.shared
  private var tapObserver: NSObjectProtocol?

  private func safeName(_ name: String) throws -> String {
    if name.isEmpty || name.contains("/") || name.contains("..") {
      throw Exception(name: "BadFileName", description: "Bad file name: \(name)")
    }
    return name
  }

  private func delete(_ name: String) -> Bool {
    (try? FileManager.default.removeItem(at: downloader.folder.appendingPathComponent(name))) != nil
  }

  public func definition() -> ModuleDefinition {
    Name("Downloads")

    Events("onTaskTap")

    OnStartObserving("onTaskTap") {
      self.tapObserver = NotificationCenter.default.addObserver(forName: TaskTap.notification, object: nil, queue: nil) { [weak self] _ in
        self?.sendEvent("onTaskTap")
      }
    }

    OnStopObserving("onTaskTap") {
      if let observer = self.tapObserver { NotificationCenter.default.removeObserver(observer) }
      self.tapObserver = nil
    }

    Function("takeTaskTap") { TaskTap.shared.take() }

    OnCreate {
      // Carry on with what was going when the app was closed.
      self.downloader.watchApp()
    }

    Function("folder") { self.downloader.folder.path }

    Function("freeSpace") { () -> Double in
      // A new URL each time: one keeps the values it read before.
      let values = try? URL(fileURLWithPath: self.downloader.folder.path).resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
      return Double(values?.volumeAvailableCapacityForImportantUsage ?? 0)
    }

    Function("start") { (options: StartOptions) -> Void in
      let transfer = Transfer(
        key: options.key, url: options.url, headers: options.headers, fileName: try self.safeName(options.fileName),
        title: options.title, growing: options.growing, duration: options.duration)
      self.downloader.store.put(transfer, metered: options.metered)
      self.downloader.schedule()
    }

    Function("query") { (keys: [String]) -> [TransferInfo] in
      let network = self.downloader.network
      return self.downloader.store.all().filter { keys.contains($0.key) }.map { t in
        let info = TransferInfo()
        info.key = t.key
        info.status = t.status.rawValue
        info.waiting = t.waiting
        if t.active {
          if !network.connected { info.waiting = "network" } else if network.metered && !t.metered { info.waiting = "wifi" }
        }
        info.metered = t.metered
        info.bytes = Double(t.bytes)
        info.total = Double(t.total)
        info.seconds = t.seconds
        info.code = t.code
        info.error = t.error
        if t.status == .done { info.path = self.downloader.folder.appendingPathComponent(t.fileName).path }
        return info
      }
    }

    Function("cancel") { (key: String) -> Bool in
      guard let t = self.downloader.store.remove(key) else { return false }
      _ = self.delete(try self.safeName(t.fileName) + ".part")
      return true
    }

    Function("forget") { (key: String) -> Bool in self.downloader.store.remove(key) != nil }

    Function("onMetered") { self.downloader.network.metered }

    Function("setMetered") { (key: String, on: Bool) -> Void in
      if self.downloader.store.update(key, { $0.metered = on }) { self.downloader.schedule() }
    }

    // Android only: downloads of an earlier version there.
    Function("cancelLegacy") { (_: [Double]) -> Int in 0 }

    Function("delete") { (fileName: String) -> Bool in self.delete(try self.safeName(fileName)) }

    /// Plays one of a file's audio tracks, by its place among them. expo-video finds a track by its name and language:
    /// of two in one language it only ever plays the first.
    AsyncFunction("selectAudio") { (player: SharedRef<AVPlayer>, place: Int) -> Bool in
      guard let item = player.ref.currentItem,
        let group = try? await item.asset.loadMediaSelectionGroup(for: .audible),
        group.options.indices.contains(place)
      else { return false }
      await MainActor.run { item.select(group.options[place], in: group) }
      return true
    }

    /// Leaves a folder (a plain path) and what is in it out of the phone's backup.
    Function("keepOutOfBackup") { (path: String) in Downloader.keepOutOfBackup(URL(fileURLWithPath: path)) }
  }
}
