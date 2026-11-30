// Deliberately fixed: existing companion.json preferences are no longer read.
const COMPANION_URL = "https://moonbat.ddns.net/companion/";

function isCompanionOrigin(raw) {
  try { return new URL(raw).origin === new URL(COMPANION_URL).origin; }
  catch { return false; }
}

function isCompanionUrl(raw) {
  try {
    const url = new URL(raw);
    return isCompanionOrigin(raw) && !url.username && !url.password &&
      (url.pathname === "/companion" || url.pathname.startsWith("/companion/"));
  } catch { return false; }
}

async function checkCompanion(fetcher = fetch) {
  const response = await fetcher(new URL("api/healthz", COMPANION_URL), {
    signal: AbortSignal.timeout(20000), redirect: "error", cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`The companion health check returned HTTP ${response.status}.`);
  }
  if (!response.ok || response.headers.get("x-maxnet-service") !== "companion" ||
      (await response.json()).status !== "ok") {
    throw new Error("The MaxNet companion service is not ready on the website.");
  }
}

function connectionFailureReason(error) {
  const code = error?.cause?.code || error?.code;
  if (code) return `Connection error: ${code}.`;
  if (error?.name === "TimeoutError" || error?.name === "AbortError") {
    return "The connection timed out.";
  }
  return error instanceof Error ? error.message : "The network request failed.";
}

module.exports = { COMPANION_URL, isCompanionOrigin, isCompanionUrl, checkCompanion, connectionFailureReason };
