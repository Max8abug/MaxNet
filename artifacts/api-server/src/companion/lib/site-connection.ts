import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestHandler } from "express";

type SiteConnection = { origin: string; clientIp: string; background?: boolean };
const connections = new AsyncLocalStorage<SiteConnection>();

export function loopbackSiteOrigin(port: string | undefined): string {
  if (!port || !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("A valid PORT is required for the self-hosted companion bridge.");
  }
  return `http://127.0.0.1:${Number(port)}`;
}

export function useLocalSite(origin: string): RequestHandler {
  const url = new URL(origin);
  // Server configuration only. Never take a bridge destination from a request.
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("The self-hosted site bridge must use the local server.");
  }
  return (req, _res, next) => {
    // req.ip is resolved by Express's existing trust-proxy policy. Do not copy
    // arbitrary incoming X-Forwarded-For chains into the trusted local hop.
    connections.run({ origin: url.origin, clientIp: req.ip || req.socket.remoteAddress || "" }, next);
  };
}

/** Marks this request as made by an app on its own, so nobody appears online because of it. */
export function inBackground() {
  const connection = connections.getStore();
  if (connection) connection.background = true;
}

export function siteConnection() { return connections.getStore(); }
