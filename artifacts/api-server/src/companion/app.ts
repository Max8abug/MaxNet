import express, { type Express } from "express";
import cors from "cors";
import { trustProxy } from "../lib/client-address";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "../lib/logger";
import { HttpError } from "./lib/maxnet";
import path from "node:path";
import { inBackground, useLocalSite } from "./lib/site-connection";

export function createCompanionApp(staticDir: string, options: { siteOrigin?: string } = {}): Express {
const app: Express = express();
app.set("trust proxy", trustProxy);
if (options.siteOrigin) app.use(useLocalSite(options.siteOrigin));

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors({ origin: false }));
app.use("/api/desktop/action", express.json({ limit: "9mb" }));
app.use("/api/desktop/site", express.json({ limit: "9mb" })); // site news with pictures
app.use(express.json({ limit: "6mb" }));
app.use(express.urlencoded({ extended: true }));

const authAttempts = new Map<string, { count: number; until: number }>();
app.use("/api/desktop", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  // The app for old Macs looking for news with nobody at the computer.
  if (req.method === "GET" && req.get("x-maxnet-background")) inBackground();
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    const origin = req.get("origin");
    const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host");
    if (origin && new URL(origin).host !== host) {
      res.status(403).json({ error: "Cross-site requests are not permitted." });
      return;
    }
    if (!req.is("application/json")) {
      res.status(415).json({ error: "JSON requests are required." });
      return;
    }
  }
  if (req.body?.action === "login") {
    const ip = req.ip || "unknown";
    const now = Date.now();
    const previous = authAttempts.get(ip);
    const attempt = previous && previous.until > now ? previous : { count: 0, until: now + 15 * 60_000 };
    if (++attempt.count > 20) {
      res.status(429).json({ error: "Too many sign-in attempts. Please wait 15 minutes." });
      return;
    }
    authAttempts.set(ip, attempt);
    if (authAttempts.size > 10000) for (const [key, value] of authAttempts) if (value.until < now) authAttempts.delete(key);
  }
  next();
});
app.use("/api", router);

// Unknown companion APIs must not fall through to either website SPA.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Companion API endpoint not found." });
});
app.use(express.static(staticDir, { index: false }));
app.get("/", (_req, res) => res.sendFile(path.join(staticDir, "index.html")));
app.use((_req, res) => {
  res.status(404).send("Companion page not found.");
});

app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: "The request could not be read." });
    return;
  }
  req.log.error({ errorType: err instanceof Error ? err.name : "Unknown" }, "Companion request failed");
  res.status(500).json({ error: "The companion server encountered an error. Please try again." });
});

return app;
}
