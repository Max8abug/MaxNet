# MaxNet for old Macs

A small app that turns an old Mac into a MaxNet screen: chat, rooms, direct messages, news, The Network, forums and
the Pinboard, with a big clock and pop-up notifications.

**Needs** Mac OS X 10.6 Snow Leopard or newer (10.6.8 is best) and a 64-bit Intel processor: Core 2 Duo, Xeon, or
Core i. The first Intel Macs from early 2006 ("Core Duo") are 32-bit and can't run it. Apple menu > About This Mac says which.

## Putting it on the Mac

1. On a newer computer, open the MaxNet site, choose **Get the MaxNet apps** and download the one for old Macs.
2. Copy the zip to the old Mac with a USB stick, double-click it there, and drag **MaxNet** into Applications.
3. Check the date and time in System Preferences. With a wrong date, no secure connection works.
4. Open MaxNet and sign in.

To use the Mac as a permanent screen: **View > Full Screen**, **View > Keep the Screen On**, and hold the Dock icon,
then **Options > Open at Login**. The app remembers all of it. Closing the window leaves it running for notifications.

Voice, videos, the Globe, the drawing pad and the monitor room need a newer computer.

## How it works

- Nothing on 10.6 can make a secure connection that today's sites accept, so the app brings its own
  (`src/bridge.c`, with [Mbed TLS](https://github.com/Mbed-TLS/mbedtls)). It checks the site's certificate against a
  list inside the app, and only passes on requests from its own page.
- The page is `artifacts/photo-desktop/public/legacy`, served by the site at `/legacy/`. Changes to it reach the app
  without installing anything. It is written for browsers of about 2010.
- 10.6 has no notifications of its own. `src/main.m` draws them. It also reads chosen pictures and makes them small
  enough to send, which the pages can't do in an engine this old.
- GitHub builds and publishes it when this folder changes on `main` (`legacy-mac-release.yml`).

## Building and testing

`build.mjs` runs on Linux and says what it needs. `test/bridge.test.mjs` checks the connection, `test/pages.mjs` uses the
page in an engine from 2011, and `test/app.mjs` uses the app on a newer Intel Mac. None of them is a real 10.6.
