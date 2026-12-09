# Third-party materials

FarView's license applies to its original work. Dependencies and bundled
third-party assets retain their own copyright notices and licenses.
Do not replace those licenses with the FarView license.

## JavaScript packages

The direct application dependencies currently declare MIT licenses, including
React, React Native, Expo and its modules, Supabase JS, React Native WebRTC,
Nitro Modules and Nitro Google Sign-In. The server's direct runtime dependency,
`jose`, also declares MIT. These declarations do not cover every native SDK
or transitive dependency. Preserve upstream copyright and permission notices
when redistributing their code.

Exact package versions are recorded in `package-lock.json` and
`server/package-lock.json`. Installed packages include their own license files.

## Native libraries

- React Native WebRTC links `org.jitsi:webrtc`, whose WebRTC engine and bundled
  components have their own licenses and notices. Include the notices for the
  actual native artifact used by a release; the wrapper's MIT license alone
  is insufficient.
- Nitro Google Sign-In links Google Play services Auth and Google Identity
  libraries, plus AndroidX credentials libraries. Their upstream terms remain
  applicable. FarView grants a limited additional linking permission in
  [LICENSES/Google-Play-Services-exception.txt](LICENSES/Google-Play-Services-exception.txt).

## Fonts

The self-hosted Inter and Manrope fonts remain under the SIL Open Font
License 1.1. Preserve the accompanying license files:

- [Inter license](site/assets/inter-OFL.txt)
- [Manrope license](site/assets/manrope-OFL.txt)

## Release verification

This file is an inventory and release guidance, not a complete collection of
dependency notices or a certification of license compatibility. Before
distributing an APK/AAB or another binary:

1. Inventory the actual JavaScript and native dependencies in that build,
   including transitive dependencies and bundled native components.
2. Collect and ship the required copyright, license and NOTICE texts for
   those components; verify any source provision requirements.
3. Provide the matching FarView Corresponding Source, including modifications,
   lockfiles, configuration templates, build and installation scripts. Use a
   release tag or commit and an accessible source archive for each binary.
4. Include `COPYING`, `LICENSE` and the additional linking permission with source
   distributions. The app includes offline copies via `npm run licenses:generate`.
5. Keep signing keys, service credentials and user data out of source archives.
   Document how to supply independent credentials and build a modified version.

The Google linking exception does not remove obligations for other dependencies.
