// Starts a private PostgreSQL cluster. Never connects to DATABASE_URL.
// Runs rename.integration.ts, or <name>.integration.ts when given a name.
import { build } from "esbuild";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import net from "node:net";

const dir = await mkdtemp(path.join(tmpdir(), "rename-postgres-"));
const bundleDir = await mkdtemp(fileURLToPath(new URL("../.rename-tests-", import.meta.url)));
const data = path.join(dir, "db");
let started = false;
function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.error?.message || result.stderr || result.stdout}`);
}
try {
  const listener = net.createServer();
  await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  run("initdb", ["-D", data, "-A", "trust", "-U", "rename_test", "--no-locale", "-E", "UTF8"]);
  run("pg_ctl", ["-D", data, "-l", path.join(dir, "postgres.log"), "-o", `-F -h 127.0.0.1 -p ${port} -k ${dir}`, "-w", "start"]);
  started = true;
  const outfile = path.join(bundleDir, "test.mjs");
  await build({
    entryPoints: [fileURLToPath(new URL(`./${process.argv[2] ?? "rename"}.integration.ts`, import.meta.url))],
    outfile, bundle: true, platform: "node", format: "esm",
    external: ["@replit/object-storage", "pg-native", "pino", "pino-http", "bcryptjs", "connect-pg-simple", "express-session", "web-push"],
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const result = spawnSync(process.execPath, [outfile], {
    stdio: "inherit",
    env: {
      ...process.env,
      TZ: "UTC", NODE_ENV: "production", LOG_LEVEL: "silent", SERVE_STATIC: "0", COOKIE_SECURE: "false",
      STORAGE_BACKEND: "local", UPLOAD_STORAGE_DIR: path.join(dir, "uploads"),
      SESSION_SECRET: "disposable-rename-test-secret",
      DATABASE_URL: `postgresql://rename_test@127.0.0.1:${port}/postgres`,
    },
  });
  process.exitCode = result.status ?? 1;
  if (process.exitCode) console.error((await readFile(path.join(dir, "postgres.log"), "utf8")).slice(-4000));
} finally {
  if (started) run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
  await rm(dir, { recursive: true, force: true });
  await rm(bundleDir, { recursive: true, force: true });
}
