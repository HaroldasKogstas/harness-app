# Android app

The Android app shows the UI of a PC of the user on his phone. It is a thin shell: one Java Activity with a WebView. The UI comes from the PC as a remote window with `view=window` ([Remote window](remote-window.md)), so most changes need no new app. The phone reaches the PC only through the private Tailscale network of the user. The Devices, the trust, the ticket, and the device listener are in [Devices](devices.md).

## The app

- Java, one Activity, no Gradle, no AndroidX, no library. The source is in `android/`.
- The application ID is `app.harness.phone`. It never changes, so each new build installs over the old app.
- Min SDK 30 (Android 11), target SDK 34.
- Permissions: `INTERNET`, `REQUEST_INSTALL_PACKAGES`, `USE_BIOMETRIC`, and for the Alerts and the files `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `POST_NOTIFICATIONS`, `ACCESS_NETWORK_STATE` (ask again as soon as the network is back), and `WAKE_LOCK` (only while a file job runs). `MANAGE_EXTERNAL_STORAGE` is for [Files for my PCs](#files-for-my-pcs): the user gives it on a page of Android, never at the install. No camera permission: a photo goes through the camera app.
- No cleartext traffic, no backup, no cloud transfer of the app data, no screenshot in the recent apps list (Android 13 and later).
- The screens that the app draws itself (the setup, the PC screen, the menu, and the dialogs) have the [style](window.md#style) of the window: its colors, corners of 3 dp, and the accent gradient on the main button.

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
- After the first entry, the app loads the page of that PC directly with the cookie, and one short `GET /device/hello` beside it says fast when the PC does not answer. A 401 or 403 for the page gets one new ticket.
- **A wrong clock of the phone or of the PC:** the 401 of the PC gives its time with its signature ([Signed requests](devices.md#signed-requests)). The app checks the signature, signs the request again with the time of the PC, and uses the difference for each next request to that PC and for the time of a notification. So the phone connects and gets its Alerts. An older Harness gives no time: then the app says that the clocks are more than two minutes apart.
- When the remote session ends (the socket closes with code 4403), the UI calls `HarnessPhone.reenter()`. The app gets a new ticket and enters again at the same path. When the PC gives no ticket, the PC screen says the reason of the PC. When the PC gives a ticket and ends the session again two times in 30 seconds, the app waits on the PC screen.
- The WebView: JavaScript and DOM storage on, wide viewport and overview mode off, zoom off, downloads through the Download Manager, each with the name that the file has on the PC. A page that asks for files opens one screen of Android with no chooser before it: Camera the camera app, Photos the photo picker (Android 13 and later), Files the files of the phone. The text follows the font size of the phone, from 85% to 130%.
- The WebView loads pages only from a paired PC. A link to another site opens in the browser of the phone. A request to another origin gets 403.
- The app keeps the last path of each PC and opens it again.
- **One picture at the start:** the mark of the Harness stays until the page is drawn. The app draws the same mark at the same place, so the start picture of Android goes with no blink, and the mark also shows when Android opens the app with an empty start picture (from an Alert, or from the list of open apps). The page calls `HarnessPhone.drawn(<origin>)` when the Session list with the Sessions of each online PC, or the open chat, stands complete. After 2 seconds the words "Connecting to <PC>" come under the mark, and after 12 seconds a Menu button. A page of an older PC that does not know the call shows when it is loaded.
- **The same screen again:** a start within 12 hours opens the screen that was open (the Session list or the view), with the same place and the same Draft, also after Android ended the process or the page process. After a swipe out of the recent apps, or after 12 hours, the app starts at the Session list. `HarnessPhone.again()` gives this rule to the page.
- When the page process ends, the app makes a new WebView and opens the same screen. When this happens three times in one minute, a screen says that the phone has too little memory.
- **Back** is one step in the page, and at the Session list it puts the app into the background. The page puts its Back entry into the history only after the app said that it shows the page (`harnessPage.shown()`). Back on the screen of a PC that does not answer returns to the PC that was open before.
- A thin tab at the right edge opens the menu: Reload, Switch to another PC, Add a PC, Forget this PC, Check for an update, Lock the app, Alerts on this phone, Files for my PCs, Diagnostics, Copy diagnostics, Open Tailscale. A long press on Back opens the menu too. The tab can be moved up and down.
- **The PC screen** shows when a PC does not answer (after about 4 seconds), or does not let the phone in. When the PC answers and only its page is slow, the app waits for the page for up to 10 seconds. It says the name of the PC, what is wrong in plain words, and what to do: the phone is offline, the phone does not find the PC, the PC does not answer, the Harness does not run there, the phone is not trusted (with Pair again), or the share Sessions is off. Its buttons are Open for each other PC (in the accent color when that PC answers), Open Tailscale, and Menu. The app tries again each 1.5 seconds, at each return to the app, and at each change of the network (after a refusal each 10 seconds), and it opens the same screen by itself when the PC answers. While the page opens, another change of the network starts no second load. The addresses and the technical causes are only in Copy diagnostics.

## Fold

A fold phone has a cover screen (about 360 dp wide) and an inner screen (about 720 dp wide), both at the same density.

- **A still picture:** when the page loads again by itself (a new build, or a login that is too old), the app first lays a picture of the page over it. It keeps its place when the keyboard closes in that time. The picture goes when the new page has drawn, after 6 seconds at the latest.
- The Activity handles each change of the configuration itself: the size, the density, the font size, the dark mode, the language, and the keyboard. So a fold, an unfold, or a change in the settings of the phone never loads the page again: no lost state, no new connection.
- When the width goes over 600 dp in one or the other direction, the app covers the page with its background until the page drew its new layout (`HarnessPhone.resized()`), at most 800 ms. Else the old picture shows in the corner of the new screen.
- The UI reads its size from `innerWidth`, not from `screen.*`: `screen.*` changes about 100 ms later.
- On some fold phones, the display settings of the phone must let Harness continue on the cover screen. Else the phone locks when you fold it.

## Lock

- "Lock the app" is on by default: a lost phone must not control the PCs.
- The app asks for the fingerprint or the screen lock of the phone (`BiometricPrompt`) at the start and after 5 minutes in the background.
- The page loads under the lock and stays invisible, so it is there at once after the unlock.
- To turn the lock off, the app asks for the fingerprint or the screen lock first.

## Update

- The app reads `/phone/latest.json` of the PC that it shows at the start and from the menu. When that PC has no newer app for this phone, it reads the file of its other PCs. So the update also comes when the phone shows a PC that builds no phone app.
- With a newer `versionCode` and the same signer, it asks. Later skips that version.
- It downloads the APK with a progress bar, checks the size and the SHA-256, and starts the Android installer. Android asks one time to allow installs from the app.
- So the phone needs only its first APK: after that, each good `npm run build` and each apply or update also makes the next release APK when `android\` changed. This happens only in a data folder with `android\harness.keystore` (a PC that ran `npm run android` once) and with a complete toolchain. With no key store, nothing happens. A missing toolchain or a failed app build prints one line and the Harness build still succeeds. The build never fetches tools and never makes the debug app.

## Alerts

- The menu switch "Alerts on this phone" is off by default. On Android 13 and later, turning it on asks for the notification permission.
- While the switch is on and Android blocks the notifications of the app (the permission is refused, or the notifications of the app or of its Alerts channel are off), the menu shows the line "Android blocks the notifications of this app, so you see no Alerts." and a Notification settings button that opens the notification settings of the app. The menu checks it each time it opens, and when you come back from that settings page, a short message says whether Android shows the Alerts now.
- While it is on, a foreground service (type `dataSync`) asks each paired PC with the signed long poll `GET /device/alerts?cursor=<c>`. The first call has no cursor and gets only the newest cursor, so old Alerts never show. The app keeps the cursor of each PC.
- Each Alert is a notification: the title is the Session name, and the line below it says what the Session needs and the name of the PC, such as "Asks you a question · desk-pc". A newer Alert of the same Session replaces the older one. On the lock screen it shows only "A Session needs you".
- A tap on the notification opens the app at that PC with `&session=<id>` added to the path of the remote window. The UI opens that Session at once, in front of the Session list, and takes the ID out of its address, so a later start of the app does not open it again. When a page is open already, the app first calls `harnessPage.open(<id>, <Device ID of the PC>)`: the page opens the Session with no new load, also a Session of another PC that is online. When the page says no, or gives no answer in 4 seconds, the app opens at that PC. An Alert with no Session, such as a usage limit, opens the Inbox in the same way.
- Two or more Alerts stand in one group. A tap on the closed group opens the Inbox (`harnessPage.inbox()`, else `&page=inbox` in the path), and the Alerts stay.
- When a PC refuses (401 or 403), the app asks again after 5 minutes. After a network fault it waits 5 seconds, then twice as long each time, at most 5 minutes. The service notification names each problem.
- After a restart of the phone, and after an update of the app, the Alerts and the files start again by themselves.
- A Session that shows on the screen of the phone gives no notification. A notification goes away by itself when you open its Session on the phone or on a PC, answer it, or mark it as read ([Alerts for a phone](device-link.md#alerts-for-a-phone)).
- When the network comes back, and when you open the app, the service asks each PC at once, with no wait.

## Files for my PCs

Each paired PC can open the shared storage of the phone, read and write, while its switch is on. The job protocol is in [Files of a phone](devices.md#files-of-a-phone).

- **The question:** after the first page of a PC shows, the app asks one time: "Let your PCs open the files of this phone?" Allow turns on the switch of each paired PC and opens the page "All files access" of Android. Not now leaves the switches off. An app that updates to this version asks at its next start.
- **The menu:** "Files for my PCs" has one switch for each paired PC. The menu line says on, off, or "not allowed by Android". When Android does not allow it yet, the list has the button "Open the Android setting". A new PC starts with its switch off, except a PC that you add from [Other PCs](#other-pcs). A PC that pairs again with another key starts with its switch off.
- **The switch counts for each job.** The app reads it, and the permission of Android, before each job, not only when it asks for jobs.
- **Service:** the foreground service of the Alerts also carries the files, with one long poll for both. When the Alerts are off and a switch is on, it runs for the files only. Its notification says which PCs can open the files.
- **In the background:** the service works while the app is closed, while the screen is off, and in the sleep mode of Android. While a job runs, the app keeps the processor awake.
- **The PC proves itself:** the app does a job only when the answer has a good signature of the key of that PC ([Signed answers](devices.md#signed-answers)).

### Path rule of the phone

The PC sends paths, but the phone decides. `Paths.java` has no `android.*` import, and `PathsTest.java` tests it on the JDK of the build tools. It refuses each path that breaks one of these rules:

1. The path starts with `/` and has at most 4096 characters. It has no empty part, no `.`, no `..`, and no control character.
2. It is a storage of the phone (`StorageManager`: the internal storage, an SD card, or a USB drive), or it is inside one.
3. Its canonical path is inside the same storage. So a symbolic link never leaves the storage.
4. It is not in the own folder of the app (`Android/<data, obb, or media>/app.harness.phone`), in any case and with any hidden character.

- A rename and a delete also refuse a storage itself, the folder `Android`, and the folders directly in it.
- A new name is 1 to 255 bytes, with no `/` and no control character. It is not `.` or `..`.
- Android itself opens the data folders of other apps (`Android/data`, `Android/obb`) to no app. The page says so.
- After each change, the app tells the media index of Android, so a photo shows in the gallery.

## Other PCs

Each time you open the app, it asks the PC that it shows for its other PCs one time ([Other PCs for a phone](devices.md#other-pcs-for-a-phone)).

- For each PC that the app does not know, it asks: "desk-pc knows your other PC travel-laptop. Add it to this phone?" with Add and Not now. Not now asks again only when the card of that PC changes.
- **Rules for a card:** the kind `pc`, a Device ID, a key, and an origin `https://<name>.<tailnet>.ts.net` in the same tailnet as the PC that told it. Another card is ignored.
- **A known PC never changes** through this way: the app ignores another key or another origin for it, and it names it in the diagnostics.
- **Add** checks the other PC first: its hello has the Device ID of the card, and it gives a ticket to the phone. Then the app stores it, and the menu has "Switch to travel-laptop". The new PC gets the files switch of the PC that told it, and the question says so.
- When the other PC does not trust the phone yet, the app says: "Approve this phone on travel-laptop: Devices page, card of this phone, Approve." It asks again when you open the app the next time, also when Android kept the app in the background.

- **The page asks the app:** `HarnessPhone.knows(origin)` tells the page if the app knows a PC. When it does not, a remote Tab of that PC says how to add it ([Devices](devices.md#what-a-device-with-no-devices-share-sees)).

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
- The build runs the Java tests of the wire code and of the path rule first, and `apksigner verify` after it.

## Debug variant

`npm run android -- --debug` builds `app.harness.phone.debug` with its own key in `android\debug\`. It is for tests on a phone with adb only.

- One build constant, `BuildFlags.DEBUG`, turns on each debug behavior: a start from adb with a `http://127.0.0.1:<port>` page and a cookie, a pairing with a `http://127.0.0.1:<port>` PC (for an emulator with `adb reverse`), the window above the lock screen, the screen kept on, no app lock by default, and the size lines in the log.
- Only the debug manifest allows cleartext traffic, and it has no pairing link.
- The release check: a release build fails and keeps no APK when the APK has an application ID that is not `app.harness.phone`, `debuggable`, `usesCleartextTraffic`, `networkSecurityConfig`, `showWhenLocked`, or `turnScreenOn` in its manifest, or `BuildFlags.DEBUG` that is not false in its code.
