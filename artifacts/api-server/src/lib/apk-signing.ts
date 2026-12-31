import { createHash, createPublicKey, sign } from "node:crypto";

// Signs an Android app the way phones since Android 7 check it: "APK Signature Scheme v2",
// https://source.android.com/docs/security/features/apksigning/v2
const CHUNK = 1024 * 1024;
const RSA_SHA256 = 0x0103;
const SCHEME_V2 = 0x7109871a;
const PADDING = 0x42726577;
const MAGIC = "APK Sig Block 42";

const u32 = (value: number) => { const out = Buffer.alloc(4); out.writeUInt32LE(value); return out; };
const u64 = (value: number) => { const out = Buffer.alloc(8); out.writeBigUInt64LE(BigInt(value)); return out; };
const sized = (...parts: Buffer[]) => { const all = Buffer.concat(parts); return Buffer.concat([u32(all.length), all]); };

function zipParts(apk: Buffer) {
  let end = apk.length - 22;
  while (end >= 0 && !(apk.readUInt32LE(end) === 0x06054b50 && end + 22 + apk.readUInt16LE(end + 20) === apk.length)) end--;
  if (end < 0) throw new Error("This is not an Android app file.");
  const start = apk.readUInt32LE(end + 16);
  if (start + apk.readUInt32LE(end + 12) !== end) throw new Error("The app file is damaged.");
  if (start >= 16 && apk.toString("latin1", start - 16, start) === MAGIC) throw new Error("The app is already signed.");
  return { entries: apk.subarray(0, start), directory: apk.subarray(start, end), end: apk.subarray(end) };
}

export function signApk(apk: Buffer, privateKey: string, certificate: string): Buffer {
  const { entries, directory, end } = zipParts(apk);

  const chunks: Buffer[] = [];
  for (const part of [entries, directory, end])
    for (let at = 0; at < part.length; at += CHUNK) {
      const chunk = part.subarray(at, at + CHUNK);
      chunks.push(createHash("sha256").update("\xa5", "latin1").update(u32(chunk.length)).update(chunk).digest());
    }
  const digest = createHash("sha256").update("\x5a", "latin1").update(u32(chunks.length)).update(Buffer.concat(chunks)).digest();

  const der = Buffer.from(certificate.replace(/-----[^-]+-----|\s/g, ""), "base64");
  const signed = Buffer.concat([
    sized(sized(u32(RSA_SHA256), sized(digest))),
    sized(sized(der)),
    sized(), // no further attributes
  ]);
  const signature = sign("sha256", signed, privateKey);
  const publicKey = createPublicKey(certificate).export({ type: "spki", format: "der" });
  const signer = sized(sized(signed), sized(sized(u32(RSA_SHA256), sized(signature))), sized(publicKey));
  const pair = (id: number, value: Buffer) => Buffer.concat([u64(value.length + 4), u32(id), value]);

  let pairs = pair(SCHEME_V2, sized(signer));
  // The whole block fills full pages of 4096 bytes, as Android's own tool makes it.
  const spare = (4096 - ((pairs.length + 32 + 12) % 4096)) % 4096;
  pairs = Buffer.concat([pairs, pair(PADDING, Buffer.alloc(spare))]);
  const size = u64(pairs.length + 24);
  const block = Buffer.concat([size, pairs, size, Buffer.from(MAGIC, "latin1")]);

  const newEnd = Buffer.from(end);
  newEnd.writeUInt32LE(entries.length + block.length, 16);
  return Buffer.concat([entries, block, directory, newEnd]);
}
