# MaxNet for Android

Social as a phone app, for Android 8 and later. It shows `/companion/` from the
live site, so changes to Social reach it with the site's own updates. A new app
version is only needed when something in this folder changes.

What the app adds to the web page:

- **Voice in the background.** A call goes on with the screen off or another app
  open, with a notification that has a Leave button.
- **Notifications** for direct messages, mentions, invitations and news. The app
  asks the site about every 15 minutes while it is closed; Android can make that
  longer to save battery. Nothing goes through Google or anyone else. Instant
  notifications would need a push service.
- Photo and video uploads, full-screen YouTube, and the Back button.

Only Social and the account page open inside. Other links open in the browser.
Android does not let web pages share the phone's screen, but the app can show
someone else's.

## Publishing it

1. **Once:** make the signing key on your own computer and follow what it says.

   ```bash
   bash android/make-key.sh
   ```

2. Update the live site first (`bash selfhost/update.sh`). The app needs its
   `/companion/api/desktop/alerts`.
3. On GitHub: **Actions > Publish Android app > Run workflow**, with a version
   higher than the last, such as `0.1.0`.

The app is then always at this address, which can be shared or linked:
`https://github.com/Max8abug/MaxNet/releases/download/android/MaxNet.apk`

People open it on their phone and allow installing from their browser when asked.
The app looks for a newer version once a day and offers it.

If the key is lost, everyone has to uninstall the app before they can install a
version signed with a new one.

## Working on it

With Android Studio, open this folder. Or, with the Android SDK installed:

```bash
cd android && ./gradlew assembleDebug
```

That makes "MaxNet Test", which installs next to the real app. Add
`-Psite=http://localhost:3000` to use the laptop copy of the site (`local/`),
together with `adb reverse tcp:3000 tcp:3000`.

`android/test/run.mjs` tries the app on an emulator against a fresh laptop copy.
GitHub runs it for every change here and keeps the test app and screenshots
(**Actions > Check Android app**).
