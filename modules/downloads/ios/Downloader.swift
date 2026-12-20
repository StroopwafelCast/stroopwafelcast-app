import BackgroundTasks
import Foundation
import Network
import UIKit

/// The network as it is now.
final class NetworkState: @unchecked Sendable {
  private let monitor = NWPathMonitor()
  private let lock = NSLock()
  private var path: NWPath

  init() {
    path = monitor.currentPath
    monitor.pathUpdateHandler = { [weak self] path in
      guard let self else { return }
      self.lock.lock()
      self.path = path
      self.lock.unlock()
    }
    monitor.start(queue: DispatchQueue(label: "downloads.network"))
  }

  private var now: NWPath {
    lock.lock()
    defer { lock.unlock() }
    return path
  }

  var connected: Bool { now.status == .satisfied }
  /// Mobile data, or another phone's hotspot.
  var metered: Bool { now.status == .satisfied && now.isExpensive }
}

/**
 * Keeps the transfers going: one `TransferRunner` at a time, under a continued processing task (iOS 26 and later), which
 * goes on with the app in the background and the phone locked, and shows its progress on the Lock Screen. iOS takes one
 * only with the app in front. When iOS or the person stops it, the transfers wait until the app is opened. Before iOS 26
 * they go on for the half minute iOS gives any app.
 */
final class Downloader: @unchecked Sendable {
  static let shared = Downloader()

  let folder: URL
  let store: TransferStore
  let network = NetworkState()

  @MainActor private var runner: TransferRunner?
  @MainActor private var watching = false
  @MainActor private var grace = UIBackgroundTaskIdentifier.invalid
  @MainActor private var task: BGTask?
  /// Asked for and not started yet.
  @MainActor private var requested: String?
  /// The transfers the task's progress counts: those there since it was asked for.
  @MainActor private var counted: [String] = []

  private init() {
    // Not Application Support: the space in its name has to be escaped wherever a path becomes an address.
    let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
    folder = library.appendingPathComponent("downloads", isDirectory: true)
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    Self.keepOutOfBackup(folder)
    store = TransferStore(file: folder.appendingPathComponent("transfers.json"))
  }

  static func keepOutOfBackup(_ url: URL) {
    var url = url
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? url.setResourceValues(values)
  }

  /// Once, at the start: carries on, now and each time the app comes back to the front.
  func watchApp() {
    Task { @MainActor in
      guard !watching else { return }
      watching = true
      let center = NotificationCenter.default
      center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
        self?.schedule()
      }
      center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.leftFront() }
      }
      if UIApplication.shared.applicationState == .active { schedule() }
    }
  }

  /// Makes sure the transfers run (the app is in front).
  func schedule() {
    Task { @MainActor in
      guard store.hasWork() else { return }
      if runner == nil { run() }
      if #available(iOS 26, *), task == nil, requested == nil, UIApplication.shared.applicationState == .active { request() }
    }
  }

  @MainActor private func run() {
    let network = network
    let runner = TransferRunner(store: store, folder: folder, onMetered: { network.metered }) { [weak self] in
      Task { @MainActor in self?.progress() }
    }
    self.runner = runner
    Task.detached(priority: .utility) {
      await runner.run()
      await MainActor.run {
        self.runner = nil
        // One added just as it ended, or the app came back while it stopped.
        if self.store.hasWork(), UIApplication.shared.applicationState == .active { return self.schedule() }
        self.endTask(success: !self.store.hasWork())
        self.endGrace()
      }
    }
  }

  /// Without a task: what iOS gives any app, then a clean stop.
  @MainActor private func leftFront() {
    guard runner != nil, task == nil, grace == .invalid else { return }
    grace = UIApplication.shared.beginBackgroundTask(withName: "downloads") { [weak self] in
      // iOS calls this on the main thread, and ends the app when it does not return with the time given back.
      MainActor.assumeIsolated {
        guard let self else { return }
        if self.task == nil { self.runner?.stop() }
        self.endGrace()
      }
    }
  }

  @MainActor private func endGrace() {
    guard grace != .invalid else { return }
    UIApplication.shared.endBackgroundTask(grace)
    grace = .invalid
  }

  // MARK: The continued processing task

  @available(iOS 26, *)
  @MainActor private func request() {
    // Each needs a name of its own: iOS ends an app that registers one twice. Info.plist allows "….downloads.*".
    let id = "\(Bundle.main.bundleIdentifier ?? "").downloads.\(UUID().uuidString)"
    let registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: .main) { [weak self] launched in
      guard let self, let task = launched as? BGContinuedProcessingTask else { return launched.setTaskCompleted(success: false) }
      MainActor.assumeIsolated { self.started(task) }
    }
    guard registered else { return }
    requested = id
    counted = store.all().filter(\.active).map(\.key)
    let (title, subtitle, _) = summary()
    do {
      try BGTaskScheduler.shared.submit(BGContinuedProcessingTaskRequest(identifier: id, title: title, subtitle: subtitle))
    } catch {
      requested = nil // goes on without one, as before iOS 26
    }
  }

  @available(iOS 26, *)
  @MainActor private func started(_ task: BGContinuedProcessingTask) {
    requested = nil
    guard runner != nil || store.hasWork() else { return task.setTaskCompleted(success: true) }
    self.task = task
    task.expirationHandler = { [weak self] in
      Task { @MainActor in
        guard let self else { return }
        // The person or iOS stopped it. With the app in front the transfers go on without it.
        if UIApplication.shared.applicationState != .active { self.runner?.stop() }
        self.endTask(success: false)
      }
    }
    if runner == nil { run() }
    progress()
    endGrace()
  }

  @MainActor private func endTask(success: Bool) {
    task?.setTaskCompleted(success: success)
    task = nil
  }

  @MainActor private func progress() {
    guard #available(iOS 26, *), let task = task as? BGContinuedProcessingTask else { return }
    for t in store.all() where t.active && !counted.contains(t.key) { counted.append(t.key) }
    let (title, subtitle, fraction) = summary()
    task.progress.totalUnitCount = 10_000
    task.progress.completedUnitCount = Int64(fraction * 10_000)
    task.updateTitle(title, subtitle: subtitle)
  }

  /// The film under way, "45% · 2 of 5", and how far they all are.
  @MainActor private func summary() -> (String, String, Double) {
    let all = store.all()
    // One that is gone from the list is finished (the app took its file) or cancelled.
    let parts = counted.map { key in all.first { $0.key == key } }
    let fraction = parts.reduce(0) { $0 + ($1?.fraction ?? 1) } / Double(max(1, parts.count))
    guard let i = parts.firstIndex(where: { $0?.status == .running }) ?? parts.firstIndex(where: { $0?.active == true }), let t = parts[i] else {
      return ("Downloads", "", fraction)
    }
    let percent = "\(Int(t.fraction * 100))%"
    let place = parts.count > 1 ? " · \(i + 1) of \(parts.count)" : ""
    return (t.title, (t.waiting == "server" && t.fraction == 0 ? "Waiting for the server" : percent) + place, fraction)
  }
}
