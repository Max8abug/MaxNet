# Self-hosted MaxNet desktop companion

The site now serves the companion from **https://moonbat.ddns.net/companion/**
using the existing self-hosted Node process, port, PostgreSQL server and HTTPS
reverse proxy. No second public port, DNS record or companion server address is
needed. This is source for the next desktop release, **0.1.1**; it does not change
already-installed 0.1.0 clients.

## Owner rollout order

1. Review and merge the companion integration PR.
2. Make a fresh **raw PostgreSQL dump plus matching persistent-file backups**.
   Do not rely solely on the website's table-allowlisted Site Backup export:
   it does not currently include companion tables.
3. On the existing website host, run the launcher's Update action or
   `bash selfhost/update.sh`. Setup, Update and Rebuild now build the companion
   UI in addition to the website and API. Keep the same `selfhost/.env`,
   `DATABASE_URL`, `SESSION_SECRET`, uploads and game-data directories.
   Do not run `drizzle-kit push` to replace the site's schema.
4. Verify the website still loads, then open `/companion/`. Its health endpoint
   `/companion/api/healthz` must return `{"status":"ok"}` and response header
   `X-MaxNet-Service: companion`. A normal website HTML fallback is not healthy.
5. Sign in with a MaxNet account and verify Global, DMs, and a test app room.
   Verify voice and screen sharing from installed clients on real devices.
6. Only after these checks, run **Publish MaxNet Desktop release** with version
   **0.1.1**. The workflow publishes unsigned installers to GitHub Releases.
   Existing app users install the new package; an in-app automatic updater is
   not implemented.

The workspace does not have access to your separate host. Merging the PR alone
does not update or restart that host, and it does not publish installers.

## Proxy and service

Keep forwarding all site paths to the existing API process, including
`/companion/` and `/companion/api/`. The existing nginx/Apache catch-all proxy
examples already do this. Do not strip the `/companion` prefix or serve its API
from a static-only directory. Retain HTTPS and the current certificate.

The companion is enabled by `SERVE_STATIC=1`, which the supplied self-host
configuration already sets. Startup initializes only new `companion_*` tables
and indexes, transactionally and idempotently, before listening. A bootstrap
failure aborts startup instead of serving an apparently healthy broken app.
The regular website routes and session middleware remain separate.

The companion calls the existing website API through
`http://127.0.0.1:$PORT/api/` inside the host. This is a server-only local
connection: users still use HTTPS at `moonbat.ddns.net/companion/`, and no
additional port is exposed. It avoids depending on the host reaching its own
public hostname, DNS, TLS route or router hairpin configuration. Trusted local
forwarding preserves the original client IP and HTTPS session-cookie behavior.
Remote/browser requests cannot choose a different bridge destination.

Website authentication and features still use the website's existing APIs.
App-only room/voice data uses `companion_*` tables in the site's PostgreSQL
database. No website tables or existing records are deleted or replaced.
Companion login cookies are HttpOnly and scoped to `/companion`; the website
session cookie is not replaced. Keep `SESSION_SECRET` stable.

## Existing companion data

Existing Replit-hosted app rooms, messages, invitations and notifications are
**not automatically moved** into the website database. Original website DMs,
Global chat, profiles and site content remain on the website as before.
If you have companion room history to retain, arrange a separately reviewed
export/import of only `companion_*` data before switching users. Do not restore
an entire companion database over the website database or expose database
backups publicly. Back up the site's new companion tables with future raw
database dumps too.

## Desktop behavior

Version 0.1.1 connects directly to `/companion/`. It ignores old
`companion.json` address preferences and has no address form or configuration
IPC. Startup first checks the companion-specific health response, then opens
the app. If unavailable, it offers Retry or Quit, not an alternate address.
The MaxNet menu offers Reconnect, which disconnects any current voice call.

The native window is limited to the HTTPS companion path. Other website links
open in the external browser; native media permissions remain restricted.
The earlier screen-share picker and microphone confirmation are retained.
Packages remain unsigned. Voice still has no TURN relay and requires real
network/device testing.

## Development checks

```bash
pnpm run typecheck:libs
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/maxnet-desktop run typecheck
pnpm --filter @workspace/api-server run build
PORT=5000 BASE_PATH=/companion/ pnpm --filter @workspace/maxnet-desktop run build
node --test desktop/connection.test.cjs desktop/launcher.test.cjs selfhost/tests/update.test.mjs
cd artifacts/api-server
node tests/run-companion-tests.mjs
```

The last check needs `initdb`, `pg_ctl` and `psql`. It starts and removes a new
private PostgreSQL cluster and never connects to the configured database.
It verifies route isolation, auth gates, scoped cookies, additive schema
creation and idempotency. It does not sign in to the live site.
