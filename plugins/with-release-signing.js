// Signs release builds with the app's own key when STROOPWAFELCAST_KEYSTORE names its keystore (CI, from the repo's
// secrets; see README), so each APK installs over the last. Without it they're signed with the debug key, as Expo's
// template does.
const { withAppBuildGradle } = require('expo/config-plugins');

const releaseConfig = `
        release {
            def keystore = System.getenv('STROOPWAFELCAST_KEYSTORE')
            if (keystore) {
                storeFile file(keystore)
                storePassword System.getenv('STROOPWAFELCAST_KEYSTORE_PASSWORD')
                keyAlias System.getenv('STROOPWAFELCAST_KEY_ALIAS') ?: 'stroopwafelcast'
                keyPassword System.getenv('STROOPWAFELCAST_KEY_PASSWORD')
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (config) => {
    let gradle = config.modResults.contents;
    if (gradle.includes("System.getenv('STROOPWAFELCAST_KEYSTORE')")) return config;

    const debugConfig = /(signingConfigs \{\s*debug \{[^}]*\})/;
    const releaseBlock = /(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/;
    if (!debugConfig.test(gradle) || !releaseBlock.test(gradle)) {
      throw new Error('with-release-signing: build.gradle no longer looks as expected');
    }
    gradle = gradle.replace(debugConfig, `$1${releaseConfig}`);
    gradle = gradle.replace(
      releaseBlock,
      "$1signingConfig System.getenv('STROOPWAFELCAST_KEYSTORE') ? signingConfigs.release : signingConfigs.debug",
    );
    config.modResults.contents = gradle;
    return config;
  });
};
