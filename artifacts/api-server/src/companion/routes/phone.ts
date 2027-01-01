import { Router, type IRouter } from "express";
import { HttpError, requireIdentity } from "../lib/maxnet";
import { addPhone, phonePushReady, removePhone } from "../../lib/phone-push";

const router: IRouter = Router();

router.get("/desktop/phone", async (_req, res): Promise<void> => { res.json({ ready: await phonePushReady() }); });

// The Android app says where it can be woken, and that nobody is signed in on it any more.
router.post("/desktop/phone", async (req, res): Promise<void> => {
  const { token, on } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof token !== "string" || !/^[\w:.-]{20,4096}$/.test(token) || typeof on !== "boolean") throw new HttpError(400, "Invalid phone.");
  if (on) await addPhone((await requireIdentity(req)).id, token); else await removePhone(token);
  res.json({ ok: true });
});

export default router;
