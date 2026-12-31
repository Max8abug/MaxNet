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

It publishes itself. When something in this folder changes on `main`, GitHub
builds a new version (**Actions > Publish Android app**). The site notices within
about ten minutes of someone looking, signs it and offers it under **Start > Get
the MaxNet apps**, at `https://moonbat.ddns.net/api/android/MaxNet.apk`.

People open it on their phone and allow installing from their browser when asked.
The app looks for a newer version once a day and offers it.

The site makes the signing key the first time and keeps it in
`~/.local/share/photo-desktop/android/key` (or `ANDROID_APP_DIR`). It is not in the
site's own backups, so copy that folder somewhere safe, and take it along when the
site moves to another computer. If it is lost, everyone has to uninstall the app
before they can install a version signed with a new key. Never share it.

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

## Pictures and updates

- The picture button offers the phone's camera, its photos, and files. The camera app takes the photo (`Photos.java`), so
  MaxNet needs no camera permission. Social shrinks photos over 3 MB before it sends them.
- The app asks the site for a newer version when it opens, once an hour at most, and in the background while someone is
  signed in (`Updates.java`). It installs the update itself. Android asks before the first one.
- After someone allows notifications, the app asks once to be exempt from Android's battery saving. Otherwise Android checks
  for messages ever more rarely in apps that are seldom opened.
- Calls ring while MaxNet is open. While it is closed, a missed call is announced with the next check.
