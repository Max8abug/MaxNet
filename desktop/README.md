# MaxNet Desktop

MaxNet is an Electron desktop client for Linux, Windows, and macOS. It connects
automatically to the self-hosted companion at
`https://moonbat.ddns.net/companion/` starting with version 0.1.1.

## What's included

- A browser-previewable React companion interface, backed by Express/PostgreSQL.
- Existing MaxNet login, public Global chat, site DMs, news, the Network,
  forums, shared YouTube, users, drawings, and profile bio/time-zone settings.
- Companion-only invite rooms, persistent text channels, unread counts,
  mention/invite notifications, and voice channels.
- A sandboxed Electron launcher with automatic connection and persistent
  sign-in cookies. No Node.js access is given to remote web content.
- Automatic update checks, background downloads and install-on-quit on Windows
  and Linux. macOS checks for new releases and opens the download page because
  unsigned macOS builds cannot install updates in-app.
- Packaging configuration for a Linux AppImage, Windows NSIS, and macOS dmg/zip.
- A manually triggered GitHub Actions release workflow that builds on each
  operating system and publishes the installers to GitHub Releases.

## Service requirement

Update the website host before publishing 0.1.1. See
[self-host rollout instructions](../selfhost/COMPANION.md) for deployment order,
backups, build commands and verification steps. The existing site's Node
process serves both the original website and the companion, using separate
paths. New `companion_*` tables store app-only room and voice data.

There is no address form, and old saved server addresses are ignored.
Startup verifies `/companion/api/healthz`, then opens `/companion/`, or offers
Retry and Quit if unavailable. Existing Replit companion room data is not
automatically moved. Original website DMs, Global chat, and profiles remain
on the website.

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

The launcher uses the fixed production address; it does not accept localhost
or an alternate server address. Use the browser for local interface development.
Microphone permission is requested only when joining a voice channel.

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

Packaged Windows and Linux apps check GitHub Releases at startup and every six
hours. Available updates download in the background and install when MaxNet
quits; the update notification also lets you restart and install immediately.
Use **MaxNet → Check for Updates…** to check manually. Release builds include
the platform update manifests and blockmaps required by `electron-updater`.
macOS checks for a newer stable release and offers the official release page
for manual installation until a signed and notarized Mac build is available.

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
