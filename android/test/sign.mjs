// node --experimental-strip-types android/test/sign.mjs <unsigned.apk> <signed.apk> <key.pem> <certificate.pem>
import { readFileSync, writeFileSync } from "node:fs";
import { signApk } from "../../artifacts/api-server/src/lib/apk-signing.ts";
const [from, to, key, certificate] = process.argv.slice(2);
writeFileSync(to, signApk(readFileSync(from), readFileSync(key, "utf8"), readFileSync(certificate, "utf8")));
