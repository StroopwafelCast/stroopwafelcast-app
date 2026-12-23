Pod::Spec.new do |s|
  s.name           = 'Downloads'
  s.version        = '1.0.0'
  s.summary        = 'The app\'s own downloader'
  s.description    = 'The app\'s own downloader'
  s.license        = 'GPL-3.0'
  s.author         = 'StroopwafelCast'
  s.homepage       = 'https://github.com/StroopwafelCast/stroopwafelcast-app'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Sources/ needs only Foundation and has its own tests (Package.swift).
  s.source_files = '*.swift', 'Sources/**/*.swift'
  s.exclude_files = 'Package.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
