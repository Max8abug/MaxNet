# MaxNet Desktop

MaxNet is an Electron desktop client for Linux, Windows, and macOS. It connects
to the **MaxNet companion service**, which is hosted separately from the
existing site at `https://moonbat.ddns.net`.

## What's included

- A browser-previewable React companion interface, backed by Express/PostgreSQL.
- Existing MaxNet login, public Global chat, site DMs, news, the Network,
  forums, shared YouTube, users, drawings, and profile bio/time-zone settings.
- Companion-only invite rooms, persistent text channels, unread counts,
  mention/invite notifications, and voice channels.
- A sandboxed Electron launcher with an address setup screen and persistent
  sign-in cookies. No Node.js access is given to remote web content.
- Packaging configuration for a Linux AppImage, Windows NSIS, and macOS dmg/zip.
- A manually triggered GitHub Actions release workflow that builds on each
  operating system and publishes the installers to GitHub Releases.

## Service requirement

The companion backend must be running and reachable by all app members at a
stable HTTPS address. This address is **different from the original website**.
The existing MaxNet server does not have to be modified or replaced.

Once the companion is published or hosted, enter its address on the Electron
setup screen. Do not enter `moonbat.ddns.net`: that is the original website, not
the new companion service. A temporary development preview address works for
development but should not be shipped as a permanent server address.

Companion room data lives in the companion PostgreSQL database; website chat,
DMs, site posts, drawings and profiles remain stored by MaxNet itself. User
actions on those features really do affect the existing site.

Authentication is delegated to MaxNet's existing login API, not a second account
system. The password is forwarded once over HTTPS, never saved. The upstream
session cookie is encrypted using `SESSION_SECRET` in an HttpOnly companion
cookie. Keep `SESSION_SECRET` stable across restarts and replicas. Logging out
invalidates that upstream session.

## Run the desktop launcher locally

Use Node.js 24 and pnpm 10 on a normal desktop:

```sh
cd desktop
pnpm install --ignore-workspace --frozen-lockfile
node node_modules/electron/install.js
pnpm start
```

For local development only, setup also accepts `http://localhost:<port>/`.
The URL must serve both the frontend and `/api` routes. Microphone permission
is requested only when the user joins a voice channel.

## Produce installers

Run on the operating system being packaged:

```sh
cd desktop
pnpm install --ignore-workspace --frozen-lockfile
node node_modules/electron/install.js
pnpm run package
```

Outputs go in `generated-artifacts/desktop/` and are excluded from Git and
deployment images. On Linux the installer is an AppImage. To publish a version
for the website download menu, run **Publish MaxNet Desktop release** from the
GitHub Actions tab and enter a release version. The workflow builds on Windows,
macOS, and Linux, then attaches the installers to a GitHub Release.

Installers are **unsigned**. Windows may show SmartScreen warnings and macOS
may block an unsigned/unnotarized app. Signing and notarization require the
owner's certificates and a separate release setup. No signed installer is
claimed or distributed here.

## Voice behavior and current limits

Voice uses WebRTC audio mesh with authenticated, membership-checked signaling
through the companion service. It supports up to **8 people per voice channel**
and one active voice session per MaxNet account. Switching channels stops the
old microphone stream. Mute, deafen, disconnect, expired-presence cleanup, and
connection-error handling are implemented.

The initial build uses public Google STUN services and **does not include a TURN
relay**. Some NATs, firewalls and school/work networks will therefore fail to
connect. The client reports this instead of claiming working audio. A relay
service and real multi-device testing are needed before calling voice
production-ready. Nothing records microphone audio on the companion server.

Voice in native Windows/macOS/Linux applications, signed-in site actions, and
multi-person audio were not interactively verified in the initial build.

## Other initial limits

- Global messages and app channels poll rather than use a push socket.
- The global list displays the latest 60 messages; text search searches loaded
  history, not all historical site messages.
- The notification inbox refreshes while the app runs; this is not an OS-level
  closed-app push-notification service.
- Room owners create channels and invites. Non-owners can leave; ownership
  transfer, room deletion, role management, and moderation are not included.
- Named invites require the recipient to have signed in to the companion at
  least once. Shareable invite codes expire after seven days.
- The website's existing moderation, cooldowns, content rules, and permissions
  continue to govern site actions.
