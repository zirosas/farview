const fs = require('node:fs');
const path = require('node:path');

const { withDangerousMod } = require('@expo/config-plugins');

/**
 * Persist release-only Android settings across `expo prebuild`.
 *
 * The generated `android/` directory is gitignored, so editing it by hand is
 * lost on the next prebuild. This plugin:
 *
 *  - never signs release builds with the debug key,
 *  - reads upload-key settings from `keystore.properties` (repository root),
 *    `android/keystore.properties` or `FARVIEW_UPLOAD_*` environment variables,
 *  - disables cleartext traffic in release builds while leaving the debug
 *    build able to reach a LAN Metro/signaling server over HTTP.
 */

const MARKER = 'FARVIEW_RELEASE_CONFIG';

const SIGNING_HELPERS = `
// ${MARKER} — release signing is read from android/keystore.properties or
// FARVIEW_UPLOAD_* environment variables. Never from the debug keystore.
def farviewKeystoreProperties = new java.util.Properties()
def farviewKeystorePropertiesFile = rootProject.file('keystore.properties')
if (farviewKeystorePropertiesFile.exists()) {
    farviewKeystorePropertiesFile.withInputStream { stream ->
        farviewKeystoreProperties.load(stream)
    }
}
def farviewStoreFile = farviewKeystoreProperties.getProperty('storeFile') ?: System.getenv('FARVIEW_UPLOAD_STORE_FILE')
def farviewStorePassword = farviewKeystoreProperties.getProperty('storePassword') ?: System.getenv('FARVIEW_UPLOAD_STORE_PASSWORD')
def farviewKeyAlias = farviewKeystoreProperties.getProperty('keyAlias') ?: System.getenv('FARVIEW_UPLOAD_KEY_ALIAS')
def farviewKeyPassword = farviewKeystoreProperties.getProperty('keyPassword') ?: System.getenv('FARVIEW_UPLOAD_KEY_PASSWORD')
def farviewReleaseSigningReady = farviewStoreFile && farviewStorePassword && farviewKeyAlias && farviewKeyPassword

if (gradle.startParameter.taskNames.any { it.toLowerCase().contains('release') } && !farviewReleaseSigningReady) {
    logger.warn('FarView: release upload key is not configured. The release build will be unsigned. See docs/RELEASE_BUILD.md.')
}
`;

const RELEASE_SIGNING = `        release {
            if (farviewReleaseSigningReady) {
                storeFile file(farviewStoreFile)
                storePassword farviewStorePassword
                keyAlias farviewKeyAlias
                keyPassword farviewKeyPassword
            }
        }`;

function patchBuildGradle(text) {
  if (text.includes(MARKER)) return text;

  const projectRootLine = /def projectRoot = .*\n/.exec(text);
  if (!projectRootLine) {
    throw new Error('with-release-config: could not find projectRoot in build.gradle');
  }

  text = text.replace(
    projectRootLine[0],
    `${projectRootLine[0]}${SIGNING_HELPERS}`,
  );

  const debugSigning = `        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }`;
  if (!text.includes(debugSigning)) {
    throw new Error('with-release-config: could not find debug signingConfig');
  }
  text = text.replace(
    debugSigning,
    `${debugSigning}\n${RELEASE_SIGNING}`,
  );

  const releaseBlockPattern =
    /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)            signingConfig signingConfigs\.debug/;
  if (!releaseBlockPattern.test(text)) {
    throw new Error('with-release-config: could not find release signingConfig');
  }
  text = text.replace(
    releaseBlockPattern,
    '$1            if (farviewReleaseSigningReady) {\n                signingConfig signingConfigs.release\n            }',
  );

  return text;
}

function writeReleaseManifest(projectRoot) {
  const manifestDir = path.join(
    projectRoot,
    'android',
    'app',
    'src',
    'release',
  );
  fs.mkdirSync(manifestDir, { recursive: true });
  fs.writeFileSync(
    path.join(manifestDir, 'AndroidManifest.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
  <!-- Release builds must not allow cleartext HTTP/WS. Debug builds keep the
       manifest default so LAN development still works. -->
  <application
      android:usesCleartextTraffic="false"
      tools:replace="android:usesCleartextTraffic" />
</manifest>
`,
    'utf8',
  );
}

module.exports = function withReleaseConfig(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const projectRoot = config.modRequest.projectRoot;
      const gradlePath = path.join(
        projectRoot,
        'android',
        'app',
        'build.gradle',
      );
      if (!fs.existsSync(gradlePath)) {
        throw new Error(
          'with-release-config: android/app/build.gradle is missing. Run expo prebuild first.',
        );
      }

      // Keep the upload-key properties outside the generated android/ tree so
      // `expo prebuild --clean` cannot delete them. Copy them into place for
      // the Gradle build.
      const rootProperties = path.join(projectRoot, 'keystore.properties');
      const androidProperties = path.join(
        projectRoot,
        'android',
        'keystore.properties',
      );
      if (fs.existsSync(rootProperties)) {
        fs.copyFileSync(rootProperties, androidProperties);
      }

      const original = fs.readFileSync(gradlePath, 'utf8');
      fs.writeFileSync(gradlePath, patchBuildGradle(original), 'utf8');

      writeReleaseManifest(projectRoot);
      return config;
    },
  ]);
};

module.exports.patchBuildGradle = patchBuildGradle;
