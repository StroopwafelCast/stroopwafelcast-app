// swift-tools-version:5.9
// Only for the tests of Sources/ (swift test), which need no iPhone. The app builds them through Downloads.podspec.
import PackageDescription

let package = Package(
  name: "DownloadsCore",
  platforms: [.iOS("16.4"), .macOS(.v13)],
  targets: [
    .target(name: "DownloadsCore"),
    .testTarget(name: "DownloadsCoreTests", dependencies: ["DownloadsCore"]),
  ]
)
