import { Router, type IRouter } from "express";
import { androidApp, androidAppFile } from "../lib/android-app";

const router: IRouter = Router();

router.get("/android", async (_req, res) => {
  const app = await androidApp();
  res.setHeader("Cache-Control", "no-store");
  res.json({ app: app && { code: app.code, version: app.version, size: app.size } });
});

router.get("/android/MaxNet.apk", async (_req, res) => {
  const app = await androidApp();
  if (!app) { res.status(404).type("text").send("The Android app isn't ready yet. Try again in a few minutes."); return; }
  res.download(androidAppFile(app), "MaxNet.apk", {
    dotfiles: "allow", // it is kept under ~/.local
    headers: { "Content-Type": "application/vnd.android.package-archive", "Cache-Control": "no-store" },
  });
});

export default router;
