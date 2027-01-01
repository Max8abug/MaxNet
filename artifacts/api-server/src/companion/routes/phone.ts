import { Router, type IRouter } from "express";
import { HttpError, requireIdentity } from "../lib/maxnet";
import { addPhone, browserToken, phonePushReady, removePhone } from "../../lib/phone-push";
import { getPublicKey } from "../../lib/vapid";

const router: IRouter = Router();

router.get("/desktop/phone", async (_req, res): Promise<void> => { res.json({ ready: await phonePushReady() }); });

// The Android app says where it can be woken, and that nobody is signed in on it any more.
router.post("/desktop/phone", async (req, res): Promise<void> => {
  const { token, on } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof token !== "string" || !/^[\w:.-]{20,4096}$/.test(token) || typeof on !== "boolean") throw new HttpError(400, "Invalid phone.");
  if (on) await addPhone((await requireIdentity(req)).id, token); else await removePhone(token);
  res.json({ ok: true });
});

// The same for MaxNet Social on a Home Screen, which is woken through its browser.
router.get("/desktop/phone/browser", async (_req, res): Promise<void> => { res.json({ key: await getPublicKey() }); });
router.post("/desktop/phone/browser", async (req, res): Promise<void> => {
  const { subscription, on } = (req.body ?? {}) as Record<string, unknown>, token = browserToken(subscription);
  if (!token || typeof on !== "boolean") throw new HttpError(400, "This browser can't be told about messages.");
  if (on) await addPhone((await requireIdentity(req)).id, token); else await removePhone(token);
  res.json({ ok: true });
});

export default router;
