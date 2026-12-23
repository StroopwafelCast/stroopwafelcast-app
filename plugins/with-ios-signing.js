// Signs the iPhone app for TestFlight when STROOPWAFELCAST_IOS_PROFILE names its provisioning profile and
// STROOPWAFELCAST_IOS_TEAM its team (CI, from the repo's secrets; see README). Set on the app's target only: on
// xcodebuild's command line the profile would go to every pod too, and those refuse one.
const { IOSConfig, withXcodeProject } = require('expo/config-plugins');

module.exports = function withIosSigning(config) {
  const profile = process.env.STROOPWAFELCAST_IOS_PROFILE;
  const team = process.env.STROOPWAFELCAST_IOS_TEAM;
  if (!profile || !team) return config;

  return withXcodeProject(config, (config) => {
    const project = config.modResults;
    const [, target] = IOSConfig.Target.findFirstNativeTarget(project);
    const release = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(project, target.buildConfigurationList).filter(
      ([, item]) => item.name.replace(/"/g, '') === 'Release',
    );
    if (!release.length) throw new Error('with-ios-signing: the app has no Release configuration');
    for (const [, { buildSettings }] of release) {
      buildSettings.CODE_SIGN_STYLE = 'Manual';
      buildSettings.CODE_SIGN_IDENTITY = '"Apple Distribution"';
      buildSettings['"CODE_SIGN_IDENTITY[sdk=iphoneos*]"'] = '"Apple Distribution"';
      buildSettings.DEVELOPMENT_TEAM = `"${team}"`;
      buildSettings.PROVISIONING_PROFILE_SPECIFIER = `"${profile}"`;
    }
    return config;
  });
};
