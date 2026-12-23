import XCTest

@testable import DownloadsCore

final class WorkMeterTests: XCTestCase {
  private func film(_ key: String, _ fraction: Double, _ status: Transfer.Status = .running) -> Transfer {
    var t = Transfer(key: key, url: "", headers: [:], fileName: "", title: "", growing: true, duration: 1000)
    t.seconds = 1000 * fraction
    t.status = status
    return t
  }

  func testNeverFallsWhenDownloadsAreAdded() {
    var meter = WorkMeter()
    meter.update([film("a", 0)])
    XCTAssertEqual(meter.total, 1_000_000)
    meter.update([film("a", 0.89)])
    XCTAssertEqual(meter.completed, 890_000)
    let added = (1...14).map { film("\($0)", 0, .waiting) }
    meter.update([film("a", 0.89)] + added)
    XCTAssertEqual(meter.completed, 890_000)
    XCTAssertEqual(meter.total, 15_000_000)
    meter.update([film("a", 0.8905)] + added)
    XCTAssertEqual(meter.completed, 890_500)
  }

  func testGoesOnRisingWhenOneStartsOver() {
    var meter = WorkMeter()
    meter.update([film("a", 0)])
    meter.update([film("a", 0.5)])
    meter.update([film("a", 0)])
    XCTAssertEqual(meter.completed, 500_000)
    XCTAssertEqual(meter.total, 1_500_000)
    meter.update([film("a", 0.1)])
    XCTAssertEqual(meter.completed, 600_000)
  }

  func testCountsOneThatIsTakenAwayAndLeavesOutOneThatFailed() {
    var meter = WorkMeter()
    meter.update([film("old", 1, .done), film("a", 0.2), film("b", 0, .waiting), film("c", 0, .waiting)])
    XCTAssertEqual(meter.completed, 0) // what was there before the task
    XCTAssertEqual(meter.total, 2_800_000)
    meter.update([film("b", 0), film("c", 0.5, .failed)])
    XCTAssertEqual(meter.completed, 1_300_000)
    XCTAssertEqual(meter.total, 2_300_000)
    meter.update([film("b", 1, .done)])
    XCTAssertEqual(meter.completed, 2_800_000)
    XCTAssertEqual(meter.total, 2_800_000)
  }
}
