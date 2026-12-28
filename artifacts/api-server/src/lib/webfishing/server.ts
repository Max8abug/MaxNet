import express, { type Router } from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import net from "node:net";
import path from "node:path";
import type { Duplex } from "node:stream";
import { logger } from "../logger";
import { PATCH_VERSION, patchPack, SERVER_ARGUMENT } from "./pack";

const ROUTE = "/ported-games/web-fishing/multiplayer";
const PARTS = 3;
const MAX_PLAYERS = 64;
const MAX_UPLOAD = 1024 * 1024;

/**
 * Web Fishing's multiplayer server: the game itself, run by Godot's program for
 * servers. It starts when someone joins and closes itself once it is empty.
 * Players reach it through this site, by WebSocket or, where a proxy in front
 * of the site does not pass those on, by ordinary requests.
 */
export function createWebfishing(dataDirectory: string) {
  const gameDirectory = path.join(dataDirectory, "ported-games", "web-fishing");
  const workDirectory = path.join(dataDirectory, "webfishing-server");
  const program = path.join(dataDirectory, "tools", "godot-server-3.5");
  let players = 0;

  let building: { key: string; file: Promise<string> } | undefined;
  /** The patched game, made again only when the game or the patch changes. */
  async function patchedPack(): Promise<string> {
    const parts = Array.from({ length: PARTS }, (_, i) => path.join(gameDirectory, `webfishing.pck.part${i + 1}`));
    const info = await Promise.all(parts.map((part) => stat(part)));
    const key = [PATCH_VERSION, ...info.map((part) => `${part.size.toString(36)}${Math.floor(part.mtimeMs).toString(36)}`)].join("-");
    if (building?.key === key) return building.file;
    const file = (async () => {
      const target = path.join(workDirectory, `game-${key}.pck`);
      try { await access(target); return target; } catch { /* not made yet */ }
      await mkdir(workDirectory, { recursive: true });
      const patched = patchPack(Buffer.concat(await Promise.all(parts.map((part) => readFile(part)))));
      const draft = `${target}.${process.pid}`;
      await writeFile(draft, patched);
      await rename(draft, target);
      for (const old of await readdir(workDirectory)) {
        if (/^game-.*\.pck$/.test(old) && old !== path.basename(target)) await rm(path.join(workDirectory, old), { force: true });
      }
      return target;
    })();
    const current = building = { key, file };
    file.catch(() => { if (building === current) building = undefined; });
    return file;
  }

  let running: { child: ChildProcess; port: Promise<number> } | undefined;
  process.once("exit", () => running?.child.kill());
  const freePort = () => new Promise<number>((resolve, reject) => {
    const probe = net.createServer().once("error", reject).listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
  const reach = (port: number) => new Promise<net.Socket>((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1", () => { socket.removeListener("error", reject); resolve(socket); }).once("error", reject);
  });

  let starting: Promise<number> | undefined;
  /** The port the game server listens on, once it does. */
  function serverPort(): Promise<number> {
    if (running) return running.port;
    return starting ??= launch().finally(() => { starting = undefined; });
  }
  async function launch(): Promise<number> {
    const [pack, port] = await Promise.all([patchedPack(), freePort(), access(program)]);
    const home = path.join(workDirectory, "home");
    await mkdir(home, { recursive: true });
    const child = spawn(program, ["--main-pack", pack, `${SERVER_ARGUMENT}${port}`], {
      cwd: workDirectory,
      // Nothing of the site's settings or secrets.
      env: { PATH: process.env["PATH"], HOME: home, XDG_DATA_HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let complaint = "";
    child.stderr!.on("data", (text: Buffer) => { complaint = (complaint + text.toString()).slice(-2000); });
    let ended = false;
    const end = (reason: unknown) => {
      if (ended) return;
      ended = true;
      if (running?.child === child) running = undefined;
      logger.info({ reason, complaint: complaint || undefined }, "Web Fishing server closed");
    };
    child.once("error", (error) => end(error.message));
    child.once("exit", (code, signal) => end(code ?? signal));
    const ready = (async () => {
      for (let tries = 0; tries < 150 && !ended; tries++) {
        try { (await reach(port)).destroy(); logger.info({ port }, "Web Fishing server started"); return port; }
        catch { await new Promise((resolve) => setTimeout(resolve, 100)); }
      }
      child.kill("SIGKILL");
      throw new Error("The Web Fishing server did not start");
    })();
    running = { child, port: ready };
    return ready;
  }

  /** Passes a WebSocket on to the game server. True when the request was for it. */
  function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (request.url?.split("?")[0] !== ROUTE) return false;
    socket.on("error", () => socket.destroy());
    if (players >= MAX_PLAYERS) { socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n"); return true; }
    players++;
    socket.once("close", () => { players--; });
    void serverPort().then(reach).then((game) => {
      if (socket.destroyed) { game.destroy(); return; }
      game.setNoDelay(true);
      game.on("error", () => socket.destroy()).on("close", () => socket.destroy());
      socket.on("close", () => game.destroy());
      const wanted = ["upgrade", "connection", "sec-websocket-key", "sec-websocket-version"];
      game.write(["GET / HTTP/1.1", "Host: 127.0.0.1", ...wanted.map((name) => `${name}: ${request.headers[name] ?? ""}`), "", ""].join("\r\n"));
      if (head.length) game.write(head);
      game.pipe(socket).pipe(game);
    }).catch((error) => {
      logger.warn({ err: error }, "Web Fishing multiplayer is unavailable");
      socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
    });
    return true;
  }

  // By ordinary requests: one long download of what the server says, and an
  // upload for each batch of what the player says. Each message has its length
  // in front of it.
  const links = new Map<string, WebSocket>();
  const router: Router = express.Router();
  const open = (_request: express.Request, response: express.Response, next: express.NextFunction) => {
    response.set({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no", "X-Content-Type-Options": "nosniff" });
    next();
  };
  router.options(`${ROUTE}/:id`, open, (_request, response) => { response.sendStatus(204); });
  router.get(ROUTE, open, async (_request, response) => {
    if (players >= MAX_PLAYERS) { response.sendStatus(503); return; }
    players++;
    let link: WebSocket | undefined;
    const id = randomUUID();
    response.once("close", () => { players--; links.delete(id); link?.close(); });
    try {
      const port = await serverPort();
      if (response.destroyed) return;
      link = new WebSocket(`ws://127.0.0.1:${port}`);
      link.binaryType = "arraybuffer";
      const send = (data: Uint8Array) => {
        const size = Buffer.alloc(4);
        size.writeUInt32LE(data.length);
        response.write(Buffer.concat([size, data]));
      };
      link.onopen = () => { links.set(id, link!); response.type("application/octet-stream"); send(Buffer.from(id)); };
      link.onmessage = (event) => send(new Uint8Array(event.data as ArrayBuffer));
      link.onerror = () => { if (!response.headersSent) response.sendStatus(503); else response.end(); };
      link.onclose = () => { response.end(); };
    } catch (error) {
      logger.warn({ err: error }, "Web Fishing multiplayer is unavailable");
      if (!response.headersSent) response.sendStatus(503);
    }
  });
  router.post(`${ROUTE}/:id`, open, express.raw({ type: () => true, limit: MAX_UPLOAD }), (request, response) => {
    const link = links.get(String(request.params["id"]));
    if (!link || link.readyState !== WebSocket.OPEN) { response.sendStatus(410); return; }
    const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    for (let at = 0; at + 4 <= body.length;) {
      const size = body.readUInt32LE(at);
      if (at + 4 + size > body.length) { response.sendStatus(400); return; }
      link.send(new Uint8Array(body.subarray(at + 4, at + 4 + size)));
      at += 4 + size;
    }
    response.sendStatus(204);
  });

  // The page asks for the game in the parts it was published in.
  router.get("/ported-games/web-fishing/webfishing.pck.part:part", async (request, response, next) => {
    const part = Number(request.params["part"]);
    if (!Number.isInteger(part) || part < 1 || part > PARTS) return next();
    let file: string, size: number;
    try { file = await patchedPack(); ({ size } = await stat(file)); }
    catch (error) {
      // The game as it came still plays offline.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") logger.warn({ err: error }, "Web Fishing multiplayer could not be added");
      return next();
    }
    const start = Math.floor(size * (part - 1) / PARTS), end = Math.floor(size * part / PARTS);
    const tag = `"${path.basename(file, ".pck")}-${part}"`;
    response.set({ "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache", ETag: tag, "Content-Type": "application/octet-stream" });
    if (request.headers["if-none-match"]?.includes(tag)) { response.status(304).end(); return; }
    response.set("Content-Length", String(end - start));
    if (request.method === "HEAD") { response.end(); return; }
    createReadStream(file, { start, end: end - 1 }).on("error", () => response.destroy()).pipe(response);
  });

  return { router, upgrade };
}
