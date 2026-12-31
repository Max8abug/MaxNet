// Runs MaxNet on this computer for working on it: a private database, the
// server and the live-reloading site. Double-click a "Start MaxNet" file, or:
//
//   node local/maxnet.mjs [--no-open]
//
// The first start downloads what it needs. After that it works offline.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, watch } from "node:fs";
import { chmod, mkdir, open, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const data = path.join(here, "data");
const windows = process.platform === "win32";
const inRoot = (...parts) => path.join(root, ...parts);
const say = (text) => console.log(`  ${text}`);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

class Problem extends Error {}

/** Runs something to the end. Its output goes to a log, shown only if it fails. */
async function run(command, args, { cwd = root, env = {}, log = "setup.log", shell = false } = {}) {
  const file = path.join(data, "logs", log);
  const handle = await open(file, "w");
  const code = await new Promise((done) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, shell, stdio: ["ignore", handle.fd, handle.fd], windowsHide: true });
    child.on("error", async (error) => { await handle.write(String(error)); done(1); });
    child.on("exit", (status) => done(status ?? 1));
  });
  await handle.close();
  if (code === 0) return;
  const tail = (await readFile(file, "utf8")).trim().split("\n").slice(-15).join("\n");
  throw new Problem(`${tail}\n\nThe full message is in ${file}`);
}
const node = (args, options) => run(process.execPath, args, options);

async function freePort(first) {
  for (let port = first; port < first + 50; port++) {
    const free = await new Promise((done) => {
      const probe = net.createServer().once("error", () => done(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)));
    });
    if (free) return port;
  }
  throw new Problem(`No free port near ${first}.`);
}

async function settings() {
  const file = path.join(data, "settings.json");
  if (!existsSync(file)) {
    await writeFile(file, JSON.stringify({ sessionSecret: randomBytes(32).toString("hex"), databasePassword: randomBytes(16).toString("hex") }, null, 2), { mode: 0o600 });
  }
  return JSON.parse(await readFile(file, "utf8"));
}

// ---------------------------------------------------------------- installing

// Only the parts that run here, with the libraries they use, to keep the download small.
const PARTS = ["@workspace/api-server...", "@workspace/photo-desktop...", "@workspace/maxnet-desktop..."];

/** Installs only when a lock file changed, so later starts need no internet. */
async function install() {
  const hash = createHash("sha256").update(`${process.platform} ${process.arch}`);
  for (const file of [path.join(here, "package-lock.json"), inRoot("pnpm-lock.yaml"), inRoot("pnpm-workspace.yaml")]) {
    hash.update((await readFile(file, "utf8")).replaceAll("\r\n", "\n"));
  }
  const wanted = hash.digest("hex");
  const stamp = path.join(data, "installed");
  const complete = existsSync(path.join(here, "node_modules", "pnpm")) && existsSync(inRoot("node_modules")) && existsSync(inRoot("artifacts", "photo-desktop", "node_modules", "vite"));
  if (complete && existsSync(stamp) && (await readFile(stamp, "utf8")) === wanted) return;
  say("Downloading what the site needs (once, a few minutes)...");
  try {
    // npm is a .cmd file on Windows, which only a shell can start.
    await run("npm ci --ignore-scripts --no-audit --no-fund", [], { cwd: here, shell: true });
    await node([path.join(here, "node_modules", "pnpm", "bin", "pnpm.cjs"), "install", "--frozen-lockfile", "--ignore-scripts", ...PARTS.map((part) => `--filter=${part}`)], { env: { CI: "true", npm_config_user_agent: "pnpm" } });
  } catch (error) {
    throw new Problem(`${error.message}\n\nThis step needs the internet. Connect (a phone hotspot is fine) and start again.`);
  }
  await writeFile(stamp, wanted);
}

// ---------------------------------------------------------------- database

const cluster = path.join(data, "database");
async function postgres() {
  const name = `@embedded-postgres/${windows ? "windows" : process.platform}-${process.arch}`;
  const home = path.join(here, "node_modules", ...name.split("/"));
  if (!existsSync(home)) throw new Problem(`There is no database for this kind of computer (${process.platform} ${process.arch}).`);
  const { hydrateSymlinks } = await import(pathToFileURL(path.join(home, "scripts", "hydrate-symlinks.js")).href);
  await hydrateSymlinks();
  const tool = (file) => path.join(home, "native", "bin", windows ? `${file}.exe` : file);
  if (!windows) for (const file of ["initdb", "pg_ctl", "postgres"]) await chmod(tool(file), 0o755);
  return tool;
}

async function startDatabase(tool, password) {
  if (!existsSync(path.join(cluster, "PG_VERSION"))) {
    say("Making an empty database...");
    // Built next to its final place, so an interrupted first start is not mistaken for a finished one.
    await rm(cluster, { recursive: true, force: true });
    const secret = path.join(data, "password.tmp");
    await writeFile(secret, password, { mode: 0o600 });
    try {
      await run(tool("initdb"), ["-D", cluster, "-U", "maxnet", "-A", "scram-sha-256", `--pwfile=${secret}`, "--encoding=UTF8", "--locale=C"], { log: "database-setup.log" });
    } catch (error) {
      await rm(cluster, { recursive: true, force: true });
      throw error;
    } finally { await rm(secret, { force: true }); }
  }
  // Left running if the window was closed abruptly: carry on with it.
  const running = spawnSync(tool("pg_ctl"), ["status", "-D", cluster], { windowsHide: true }).status === 0;
  if (running) return Number((await readFile(path.join(cluster, "postmaster.pid"), "utf8")).split("\n")[3]);
  const port = await freePort(55432);
  const log = path.join(data, "logs", "database.log");
  const options = `-p ${port} -c listen_addresses=127.0.0.1${windows ? "" : " -c unix_socket_directories="}`;
  // The database keeps these pipes open for as long as it runs, so they cannot be waited on.
  const code = await new Promise((done) => {
    spawn(tool("pg_ctl"), ["start", "-w", "-t", "60", "-D", cluster, "-l", log, "-o", options], { stdio: "ignore", windowsHide: true }).on("error", () => done(1)).on("exit", done);
  });
  if (code !== 0) throw new Problem(`The database did not start. See ${log}`);
  return port;
}
const stopDatabase = (tool) => spawnSync(tool("pg_ctl"), ["stop", "-m", "fast", "-w", "-t", "20", "-D", cluster], { stdio: "ignore", windowsHide: true });

// ---------------------------------------------------------------- site

const SERVER = ["artifacts/api-server/src", "lib"];
const SOCIAL = ["artifacts/maxnet-desktop/src", "artifacts/maxnet-desktop/public", "artifacts/maxnet-desktop/index.html"];
const skipped = /(^|[\\/])(node_modules|dist|\.git)([\\/]|$)|\.tsbuildinfo$/;

async function newest(target) {
  const info = await stat(target).catch(() => null);
  if (!info) return 0;
  if (!info.isDirectory()) return info.mtimeMs;
  let latest = 0;
  for (const entry of await readdir(target)) if (!skipped.test(entry)) latest = Math.max(latest, await newest(path.join(target, entry)));
  return latest;
}
async function stale(output, sources) {
  const built = await stat(output).catch(() => null);
  if (!built) return true;
  for (const source of sources) if ((await newest(inRoot(source))) > built.mtimeMs) return true;
  return false;
}
const buildServer = () => node(["build.mjs"], { cwd: inRoot("artifacts", "api-server"), log: "server-build.log" });
const buildSocial = () => node([path.join("node_modules", "vite", "bin", "vite.js"), "build"], {
  cwd: inRoot("artifacts", "maxnet-desktop"), env: { PORT: "5000", BASE_PATH: "/companion/", NODE_ENV: "production" }, log: "social-build.log",
});

const children = new Set();
let stopping = false;
/** Starts something that keeps running, writing to its own log. */
async function serve(name, args, options) {
  const handle = await open(path.join(data, "logs", `${name}.log`), "w");
  const child = spawn(process.execPath, args, { ...options, env: { ...process.env, ...options.env }, stdio: ["ignore", handle.fd, handle.fd], windowsHide: true });
  await handle.close();
  children.add(child);
  child.once("exit", () => {
    children.delete(child);
    if (!stopping && !child.replaced) say(`! The ${name} stopped. See ${path.join(data, "logs", `${name}.log`)}`);
  });
  return child;
}
async function end(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.replaced = true;
  const gone = new Promise((done) => child.once("exit", done));
  child.kill();
  await Promise.race([gone, wait(5000).then(() => child.kill("SIGKILL"))]);
}
async function answers(url, child, log) {
  for (let tries = 0; tries < 240; tries++) {
    if (child.exitCode !== null || child.signalCode !== null) break;
    if (await fetch(url, { signal: AbortSignal.timeout(5000) }).then((reply) => reply.ok, () => false)) return;
    await wait(250);
  }
  const text = await readFile(path.join(data, "logs", log), "utf8").catch(() => "");
  throw new Problem(`${text.trim().split("\n").slice(-12).join("\n")}\n\nIt did not start. The full message is in ${path.join(data, "logs", log)}`);
}

/** Calls `changed` a moment after files stop changing, never twice at once. */
function onChange(sources, changed) {
  let timer, busy = false, again = false;
  const go = async () => {
    if (stopping) return;
    if (busy) { again = true; return; }
    busy = true;
    try { await changed(); } catch (error) { say(`! ${error.message}\n`); }
    busy = false;
    if (again) { again = false; void go(); }
  };
  for (const source of sources) {
    if (!existsSync(inRoot(source))) continue;
    watch(inRoot(source), { recursive: true }, (_event, file) => {
      if (file && skipped.test(String(file))) return;
      clearTimeout(timer); timer = setTimeout(go, 400);
    }).on("error", () => {});
  }
}

function openBrowser(url) {
  const [command, args] = windows ? ["cmd", ["/c", "start", "", url]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(command, args, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => {}).unref();
}

async function main() {
  console.log("\n  MaxNet on this computer\n");
  if (!windows && process.getuid() === 0) throw new Problem("Start this as your normal user, not with sudo.");
  await mkdir(path.join(data, "logs"), { recursive: true, mode: 0o700 });

  // Two copies would fight over the same database.
  const lock = path.join(data, "running.json");
  const other = await readFile(lock, "utf8").then(JSON.parse, () => null);
  if (other && await fetch(`${other.url}/api/healthz`, { signal: AbortSignal.timeout(2000) }).then((reply) => reply.ok, () => false)) {
    say(`It is already running at ${other.url}`);
    if (!process.argv.includes("--no-open")) openBrowser(other.url);
    return;
  }

  const { sessionSecret, databasePassword } = await settings();
  await install();
  const tool = await postgres();
  const databasePort = await startDatabase(tool, databasePassword);

  let server;
  const stop = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    console.log("\n  Stopping...");
    await Promise.all([...children].map(end));
    stopDatabase(tool);
    await rm(lock, { force: true });
    say("Stopped. Everything you made is kept in local/data.");
    process.exit(code);
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => void stop());

  try {
    const [serverPort, sitePort] = [await freePort(8090), await freePort(3000)];
    const url = `http://localhost:${sitePort}`;
    const startServer = async () => {
      server = await serve("server", ["--enable-source-maps", inRoot("artifacts", "api-server", "dist", "index.mjs")], {
        cwd: root,
        env: {
          DATABASE_URL: `postgresql://maxnet:${databasePassword}@127.0.0.1:${databasePort}/postgres`,
          SESSION_SECRET: sessionSecret, PORT: String(serverPort), BIND_HOST: "127.0.0.1", NODE_ENV: "production",
          SERVE_STATIC: "1", ANDROID_APP: "off", STORAGE_BACKEND: "local", COOKIE_SECURE: "false",
          UPLOAD_STORAGE_DIR: path.join(data, "uploads"), GAME_PORT_DATA_DIR: path.join(data, "game-files"), GAME_SAVE_DATA_DIR: path.join(data, "game-saves"),
        },
      });
      await answers(`http://127.0.0.1:${serverPort}/api/healthz`, server, "server.log");
    };

    say("Building...");
    await Promise.all([
      stale(inRoot("artifacts/api-server/dist/index.mjs"), SERVER).then((needed) => needed && buildServer()),
      stale(inRoot("artifacts/maxnet-desktop/dist/public/index.html"), SOCIAL).then((needed) => needed && buildSocial()),
    ]);
    say("Starting...");
    await startServer();
    const site = await serve("site", [path.join("node_modules", "vite", "bin", "vite.js"), "--host", "localhost"], {
      cwd: inRoot("artifacts", "photo-desktop"),
      env: { PORT: String(sitePort), BASE_PATH: "/", NODE_ENV: "development", API_ORIGIN: `http://127.0.0.1:${serverPort}` },
    });
    await answers(url, site, "site.log");
    await writeFile(lock, JSON.stringify({ url }));

    onChange(SERVER, async () => {
      say("Server code changed, restarting it...");
      await buildServer();
      await end(server);
      await startServer();
      say("Ready. Refresh the page.");
    });
    onChange(SOCIAL, async () => {
      say("Social changed, rebuilding it...");
      await buildSocial();
      say("Ready. Refresh the page.");
    });

    console.log(`\n  Ready:  ${url}\n`);
    say("Edit the code and the page updates by itself.");
    say("Only this computer can open it, and nothing here touches the real site.");
    say("To stop, press Q and then Enter.\n");
    if (!process.argv.includes("--no-open")) openBrowser(url);
    readline.createInterface({ input: process.stdin }).on("line", (line) => { if (line.trim().toLowerCase() === "q") void stop(); });
  } catch (error) {
    console.error(`\n${error.message}\n`);
    await stop(1);
  }
}

main().catch((error) => {
  console.error(`\n${error instanceof Problem ? error.message : error.stack}\n`);
  process.exit(1);
});
