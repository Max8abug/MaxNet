// The DB uses timestamp-without-time-zone columns for legacy compatibility.
// Set the process timezone before importing the DB/app modules so node-postgres
// parses and serializes those values consistently on every host.
process.env.TZ = "UTC";

export {};

const { default: app, webfishing } = await import("./app");
const { logger } = await import("./lib/logger");
const { ensureSchema } = await import("./lib/ensure-schema");
const { startStorageCleanup } = await import("./lib/storage-mutations");
const { startPlannerReminders } = await import("./lib/planner-reminders");
const { startNetworkBot } = await import("./lib/network-bot");
const { startModerationWatch } = await import("./lib/moderation-watch");
const { ensureCompanionSchema } = await import("./companion/schema");

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Run idempotent schema bootstrap BEFORE we start serving traffic.
// This makes deploys self-healing: if the production DB is missing a
// table or column the current code expects (very common when shipping
// schema changes via a "push to GitHub then deploy" flow with no
// migration step), the gap is closed automatically before the first
// request lands. See lib/ensure-schema.ts for the full rationale.
async function start() {
  try {
    await ensureSchema();
    if (process.env.SERVE_STATIC === "1") await ensureCompanionSchema();
    startStorageCleanup();
    startPlannerReminders();
    startNetworkBot();
    startModerationWatch();
  } catch (err) {
    logger.error({ err }, "Aborting startup — schema bootstrap failed");
    process.exit(1);
  }

  // The copy that runs on a laptop (local/) only answers that laptop.
  const host = process.env["BIND_HOST"] || "0.0.0.0";
  const server = app.listen(port, host, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }
    logger.info({ port, host }, "Server listening");
  });
  if (webfishing) {
    server.on("upgrade", (request, socket, head) => {
      if (!webfishing.upgrade(request, socket, head)) socket.destroy();
    });
  }
}

void start();
