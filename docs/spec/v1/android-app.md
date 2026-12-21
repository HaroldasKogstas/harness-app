# Android app

The Android app shows the UI of a PC of the user on his phone. It is a thin shell: one Java Activity with a WebView. The UI comes from the PC as a remote window with `view=window` ([Remote window](remote-window.md)), so most changes need no new app. The phone reaches the PC only through the private Tailscale network of the user. The Devices, the trust, the ticket, and the device listener are in [Devices](devices.md).

## The app

- Java, one Activity, no Gradle, no AndroidX, no library. The source is in `android/`.
- The application ID is `app.harness.phone`. It never changes, so each new build installs over the old app.
- Min SDK 30 (Android 11), target SDK 34.
- Permissions: `INTERNET`, `REQUEST_INSTALL_PACKAGES`, `USE_BIOMETRIC`, and for the Alerts `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `POST_NOTIFICATIONS`. No camera permission: a photo goes through the camera app.
- No cleartext traffic, no backup, no cloud transfer of the app data, no screenshot in the recent apps list (Android 13 and later).

## Pairing

1. On the PC, the Devices page shows a QR code with `https://<PC name>.<tailnet>.ts.net:<port>/phone#<pairing code>`.
2. The camera of the phone opens that page in the browser. The page has two large buttons: **Get the app** and **Open the app**.
3. Get the app downloads the APK from the PC. Android asks one time to allow installs from the browser.
4. Open the app starts the app with an `intent:` link that holds the origin of the PC and the pairing code. When the app is missing, the link comes back to the page with a note.
5. The app makes its Device ID and its key one time, runs `pair/start` and `pair/finish`, checks the proof of the PC, and stores the PC: origin, Device ID, name, public key.

- The setup screen of the app shows the same steps. A field to paste the pairing link is the fallback.
- The app accepts only an origin `https://<name>.ts.net[:port]`. Each other origin is refused.
- The pairing proof and the signed request text are in `Wire.java`, with no `android.*` import. It writes the card by hand with the escapes of `JSON.stringify`, never with the JSON classes of Android (they escape `/`). One file of vectors (`android/test/vectors.json`) is checked by a TypeScript test against the device code of the PC and by a Java test on the JDK of the build tools.
- The app reads a pairing code as the PC does: upper case, no spaces or dashes, I and L as 1, O as 0. It sends a device name that the PC keeps as it is: no control characters, trimmed, at most 64 characters.

## The key of the phone

- EC P-256 in the Android Keystore, signing only, not exportable.
- The key has no user authentication rule and no unlocked-device rule: the Alerts long poll signs requests while the phone is locked. The app lock guards the UI, not the key.

## Main screen

- The app makes the signed `POST /device/ticket` with the body `{"window":"main","hostOrigin":null}` (the window `remote:<own Device ID>:main`), then loads `/device/enter`. The device listener sets the remote session cookie. The app keeps the cookies over a restart of the app.
- When the remote session ends (the socket closes with code 4403), the UI calls `HarnessPhone.reenter()`. The app gets a new ticket and enters again at the same path. A second call within 10 seconds shows the error screen.
- The WebView: JavaScript and DOM storage on, wide viewport and overview mode off, zoom off, text zoom 100, a file chooser with the camera, downloads through the Download Manager.
- The WebView loads pages only from a paired PC. A link to another site opens in the browser of the phone. A request to another origin gets 403.
- The app keeps the last path of each PC and opens it again.
- A thin tab at the right edge opens the menu: Reload, Switch to another PC, Add a PC, Forget this PC, Check for an update, Lock the app, Alerts on this phone, Diagnostics, Copy diagnostics, Open Tailscale. A long press on Back opens the menu too. The tab can be moved up and down.
- An error screen names the address that the app tried, the cause in plain words, and the checks: Tailscale on, the PC on, the device link on, no other VPN.

## Fold

A fold phone has a cover screen (about 360 dp wide) and an inner screen (about 720 dp wide), both at the same density.

- The Activity handles `orientation|screenSize|smallestScreenSize|screenLayout|keyboard|keyboardHidden|navigation` itself. A fold or an unfold only resizes the WebView: no reload, no lost state, no new connection.
- A change of the density, the font size, or the dark mode recreates the Activity. The page loads again from the saved path.
- The UI reads its size from `innerWidth`, not from `screen.*`: `screen.*` changes about 100 ms later.
- On some fold phones, the display settings of the phone must let Harness continue on the cover screen. Else the phone locks when you fold it.

## Lock

- "Lock the app" is on by default: a lost phone must not control the PCs.
- The app asks for the fingerprint or the screen lock of the phone (`BiometricPrompt`) at the start and after 5 minutes in the background.
- To turn the lock off, the app asks for the fingerprint or the screen lock first.

## Update

- The app reads `/phone/latest.json` of its PC at the start and from the menu.
- With a newer `versionCode` and the same signer, it asks. Later skips that version.
- It downloads the APK with a progress bar, checks the size and the SHA-256, and starts the Android installer. Android asks one time to allow installs from the app.
- So the phone needs only its first APK: after that, each good `npm run build` and each apply or update also makes the next release APK when `android\` changed. This happens only in a data folder with `android\harness.keystore` (a PC that ran `npm run android` once) and with a complete toolchain. With no key store, nothing happens. A missing toolchain or a failed app build prints one line and the Harness build still succeeds. The build never fetches tools and never makes the debug app.

## Alerts

- The menu switch "Alerts on this phone" is off by default. On Android 13 and later, turning it on asks for the notification permission.
- While the switch is on and Android blocks the notifications of the app (the permission is refused, or the notifications of the app or of its Alerts channel are off), the menu shows the line "Android blocks the notifications of this app, so you see no Alerts." and a Notification settings button that opens the notification settings of the app. The menu checks it each time it opens, and when you come back from that settings page, a short message says whether Android shows the Alerts now.
- While it is on, a foreground service (type `dataSync`) asks each paired PC with the signed long poll `GET /device/alerts?cursor=<c>`. The first call has no cursor and gets only the newest cursor, so old Alerts never show. The app keeps the cursor of each PC.
- Each Alert is a notification: the Session name and what it needs, with the PC name. A newer Alert of the same Session replaces the older one. On the lock screen it shows only "A Session needs you".
- A tap on the notification opens the app at that PC with `&session=<id>` added to the path of the remote window.
- When a PC refuses (401 or 403), the app asks again after 5 minutes. After a network fault it waits 5 seconds, then twice as long each time, at most 5 minutes. The service notification names each problem.
- After a restart of the phone, the alerts start again when you open the app.

## The phone paths of the PC

`server/src/devices/phone.ts` serves these paths of the device listener with no proof. They give nothing but the app and its version.

| Path | What it gives |
|---|---|
| `GET /phone` | The page with Get the app and Open the app. Its script reads the pairing code from the fragment, so the code never reaches the server. |
| `GET /phone/phone.js` | The script of the page. The CSP of the page allows no inline script. |
| `GET /phone/latest.json` | `{versionCode, versionName, sha256, size, signer}` of the release build. |
| `GET /phone/app.apk` | The release APK. |

- The files come from `android\` of the data folder. The APK name must be `harness-<n>.apk`. The debug build is never served.

## Build

`npm run android` builds and signs the APK with no Gradle: aapt2, javac, d8, zipalign, apksigner.

- `-- --fetch-tools` downloads the JDK, the build tools, and the platform into `android-tools\` of the data folder, each checked by a pinned SHA-256. `HARNESS_ANDROID_TOOLS` names another folder.
- Each build raises `versionCode` by one. `versionName` is the version of the root `package.json`. A build with no change in `android/` is skipped; `-- --force` builds again.
- The first build makes the key store `android\harness.keystore` with a random password in `android\keystore.password`. Only the user can read the two files. Keep a copy of both: an app with another key cannot install over the old app.
- The build writes `android\harness-<n>.apk` and `android\latest.json`, and keeps the APK before it.
- The build runs the Java vector test first, and `apksigner verify` after it.

## Debug variant

`npm run android -- --debug` builds `app.harness.phone.debug` with its own key in `android\debug\`. It is for tests on a phone with adb only.

- One build constant, `BuildFlags.DEBUG`, turns on each debug behavior: a start from adb with a `http://127.0.0.1:<port>` page and a cookie, the window above the lock screen, the screen kept on, no app lock by default, and the size lines in the log.
- Only the debug manifest allows cleartext traffic, and it has no pairing link.
- The release check: a release build fails and keeps no APK when the APK has an application ID that is not `app.harness.phone`, `debuggable`, `usesCleartextTraffic`, `networkSecurityConfig`, `showWhenLocked`, or `turnScreenOn` in its manifest, or `BuildFlags.DEBUG` that is not false in its code.
