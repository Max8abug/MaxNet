import webpush from "web-push";
import { pool } from "@workspace/db";
import { SITE_URL } from "../companion/lib/maxnet";
import { logger } from "./logger";

// Who browsers' push services may turn to about what this site sends. Apple refuses made-up addresses, so it is the site's own.
const site = process.env["PUBLIC_SITE_URL"];
const VAPID_SUBJECT = process.env["VAPID_SUBJECT"] || (site?.startsWith("https://") ? site : SITE_URL);

let initPromise: Promise<{ publicKey: string; privateKey: string } | null> | null = null;

// Lazily initialise web-push the first time anything needs the keys. We
// store the keypair in the existing site_settings singleton so it survives
// restarts without requiring the operator to set env vars by hand. If the
// row is empty we generate a fresh keypair and persist it.
export async function ensureVapid(): Promise<{ publicKey: string; privateKey: string } | null> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const settings = async () => (await pool.query(`SELECT id,vapid_public_key AS "vapidPublicKey",vapid_private_key AS "vapidPrivateKey" FROM site_settings LIMIT 1`)).rows[0];
      let row = await settings();
      if (!row) {
        await pool.query("INSERT INTO site_settings DEFAULT VALUES");
        row = await settings();
      }
      let publicKey = row?.vapidPublicKey || "";
      let privateKey = row?.vapidPrivateKey || "";
      if (!publicKey || !privateKey) {
        const keys = webpush.generateVAPIDKeys();
        publicKey = keys.publicKey;
        privateKey = keys.privateKey;
        await pool.query("UPDATE site_settings SET vapid_public_key=$1,vapid_private_key=$2 WHERE id=$3", [publicKey, privateKey, row.id]);
        logger.info("Generated and persisted new VAPID keys for web push");
      }
      webpush.setVapidDetails(VAPID_SUBJECT, publicKey, privateKey);
      return { publicKey, privateKey };
    } catch (e) {
      logger.error({ err: e }, "Failed to initialise web push (VAPID)");
      initPromise = null; // allow retry on next call
      return null;
    }
  })();
  return initPromise;
}

export async function getPublicKey(): Promise<string> {
  const k = await ensureVapid();
  return k?.publicKey || "";
}
