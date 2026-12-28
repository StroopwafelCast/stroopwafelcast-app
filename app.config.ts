import type { ConfigContext, ExpoConfig } from 'expo/config';

import { version } from './package.json';

// The build number: CI's run number (android.yml), so each APK installs over the last and TestFlight takes each build;
// 1 for local builds.
const versionCode = Number(process.env.STROOPWAFELCAST_VERSION_CODE ?? 1);

const background = '#0a0a0a';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'StroopwafelCast',
  slug: 'stroopwafelcast',
  version,
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'stroopwafelcast',
  userInterfaceStyle: 'dark',
  backgroundColor: background,
  android: {
    package: 'org.stroopwafelcast.app',
    versionCode,
    adaptiveIcon: {
      backgroundColor: '#1c120a',
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // Expo's template asks to draw over other apps, which the app never does: Google Play asks about that permission.
    blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW'],
  },
  ios: {
    bundleIdentifier: 'org.stroopwafelcast.app',
    buildNumber: String(versionCode),
    // Only HTTPS and the system's own encryption: TestFlight then doesn't ask about it for every build.
    config: { usesNonExemptEncryption: false },
    // The reasons the App Store asks for: the downloads check the free space before they write (modules/downloads/ios).
    privacyManifests: {
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] },
      ],
    },
    infoPlist: {
      NSLocalNetworkUsageDescription: 'Allow $(PRODUCT_NAME) to find and play from your server at home',
      // Downloads go on in the background (modules/downloads/ios/Downloader.swift): each task has a name of its own.
      BGTaskSchedulerPermittedIdentifiers: ['$(PRODUCT_BUNDLE_IDENTIFIER).downloads.*'],
      // Everything the screens may ask for: iOS turns the player to landscape only when it's listed here. The other
      // screens keep themselves upright (src/app/_layout.tsx).
      UISupportedInterfaceOrientations: [
        'UIInterfaceOrientationPortrait',
        'UIInterfaceOrientationLandscapeLeft',
        'UIInterfaceOrientationLandscapeRight',
      ],
    },
  },
  plugins: [
    'expo-router',
    ['expo-splash-screen', { backgroundColor: background, image: './assets/images/splash-icon.png', imageWidth: 96 }],
    ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
    // Music and radio play on with the screen locked. The app never records.
    ['expo-audio', { enableBackgroundPlayback: true, recordAudioAndroid: false, microphonePermission: false }],
    'expo-secure-store',
    // The camera only scans a TV's sign-in QR: no microphone.
    [
      'expo-camera',
      {
        cameraPermission: "Allow $(PRODUCT_NAME) to scan a TV's sign-in code",
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    // Servers at home speak plain HTTP.
    ['expo-build-properties', { android: { usesCleartextTraffic: true } }],
    './plugins/with-release-signing',
    './plugins/with-ios-signing',
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
});
