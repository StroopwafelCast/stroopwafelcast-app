import ExpoModulesCore

/// A tap on the download's progress (Lock Screen, Dynamic Island), kept until the app's pages can answer it.
final class TaskTap: @unchecked Sendable {
  static let shared = TaskTap()
  static let notification = Notification.Name("downloads.taskTap")

  private let lock = NSLock()
  private var tapped = false

  func happened() {
    lock.lock()
    tapped = true
    lock.unlock()
    NotificationCenter.default.post(name: Self.notification, object: nil)
  }

  /// Whether there was one since the last time this was asked.
  func take() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    defer { tapped = false }
    return tapped
  }
}

/**
 * iOS draws a continued processing task's progress as a Live Activity, and gives no way to add a link to it. It opens the
 * app with a user activity instead, also when the tap starts the app. The app has no user activities of its own, so each
 * one that is not a web link is such a tap.
 */
public final class TaskTapSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication, continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    guard userActivity.activityType != NSUserActivityTypeBrowsingWeb else { return false }
    TaskTap.shared.happened()
    return true
  }
}
