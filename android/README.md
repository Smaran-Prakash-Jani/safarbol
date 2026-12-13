# SafarBol for Android

The Android app is a Trusted Web Activity: a signed APK that opens safarbol.vercel.app full screen in Chrome, so speech recognition, the parser and every fix are the same as on the web. `public/.well-known/assetlinks.json` proves the site and the app belong together, which removes Chrome's address bar.

Build (JDK 17 + Android SDK + `@bubblewrap/cli`):

```sh
cp twa-manifest.json /path/to/build-dir/ && cd /path/to/build-dir
bubblewrap update --skipVersionUpgrade
bubblewrap build --skipPwaValidation     # asks for the keystore passwords
```

The signing key is not in this repository. A new key needs a new fingerprint in `assetlinks.json`.
