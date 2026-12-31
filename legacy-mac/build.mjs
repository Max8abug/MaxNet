// Builds MaxNet for old Macs, on Linux, with clang and lld (apt install clang lld zip).
//   node legacy-mac/build.mjs [--version 1.0.0]   the app, zipped, in legacy-mac/out
//   node legacy-mac/build.mjs --test              the app as test/app.mjs drives it
//   node legacy-mac/build.mjs --bridge            only the connection, for this computer (test/bridge.test.mjs)
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import path from "node:path";
import { rootCertificates } from "node:tls";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const here = path.dirname(fileURLToPath(import.meta.url));
const work = path.join(here, ".build"), out = path.join(here, "out"), src = (name) => path.join(here, "src", name);
const flag = (name) => process.argv.includes(name);
const version = flag("--version") ? process.argv[process.argv.indexOf("--version") + 1] : "1.0.0";
if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version ?? "")) throw new Error("Give a version such as 1.0.0.");
const run = promisify(execFile);

// Fixed versions, checked, so that every build uses the same parts.
const PARTS = {
  mbedtls: ["https://github.com/Mbed-TLS/mbedtls/releases/download/mbedtls-3.6.2/mbedtls-3.6.2.tar.bz2", "8b54fb9bcf4d5a7078028e0520acddefb7900b3e66fec7f7175bb5b7d85ccdca", "mbedtls-3.6.2"],
  sdk: ["https://github.com/phracker/MacOSX-SDKs/releases/download/11.3/MacOSX10.6.sdk.tar.xz", "ad93f3e25c1ee71e457ced1a9c106c2e6741afb96252f259a5b7c625d1156fe8", "MacOSX10.6.sdk"],
};
function part(name) {
  const [url, sum, folder] = PARTS[name];
  const place = path.join(work, name);
  if (existsSync(place)) return path.join(place, folder);
  mkdirSync(place + ".new", { recursive: true });
  const file = path.join(work, path.basename(url));
  execFileSync("curl", ["-fsSL", "--retry", "3", "-o", file, url], { stdio: "inherit" });
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== sum) throw new Error(`${url} is not the file it should be.`);
  execFileSync("tar", ["xf", file, "-C", place + ".new", "--no-same-owner"]);
  renameSync(place + ".new", place);
  return path.join(place, folder);
}

async function objects(name, clang, list) {
  const folder = path.join(work, "objects-" + name);
  mkdirSync(folder, { recursive: true });
  const waiting = [...list], made = [];
  await Promise.all(cpus().map(async () => {
    for (let file; (file = waiting.shift()); ) {
      const object = path.join(folder, path.basename(file) + ".o");
      made.push(object);
      await run("clang", [...clang, "-c", file, "-o", object]);
    }
  }));
  return made.sort();
}

/** Changes how the app starts from the way of 10.8 and later (LC_MAIN) to that of 10.6 (LC_UNIXTHREAD), which newer Macs know too. */
function startTheOldWay(file) {
  const app = readFileSync(file);
  const commands = [];
  let text, vars;
  for (let at = 32, left = app.readUInt32LE(16); left--; at += app.readUInt32LE(at + 4)) commands.push(app.subarray(at, at + app.readUInt32LE(at + 4)));
  const first = Math.min(...commands.filter((one) => one.readUInt32LE(0) === 0x19).flatMap((segment) => {
    if (segment.toString("latin1", 8, 14) === "__TEXT") text = segment.readBigUInt64LE(24);
    const parts = Array.from({ length: segment.readUInt32LE(64) }, (_, i) => 72 + i * 80);
    for (const at of parts) if (segment.toString("latin1", at, at + 14) === "__program_vars") vars = segment.readUInt32LE(at + 48);
    return parts.map((at) => segment.readUInt32LE(at + 48)).filter(Boolean);
  }));
  const changed = commands.map((one) => {
    if (one.readUInt32LE(0) !== 0x80000028) return Buffer.from(one);
    const thread = Buffer.alloc(184);
    [0x5, 184, 4, 42].forEach((value, i) => thread.writeUInt32LE(value, i * 4));
    thread.writeBigUInt64LE(text + one.readBigUInt64LE(8), 16 + 16 * 8); // the instruction to begin at
    return thread;
  });
  if (!vars || app.readBigUInt64LE(vars) !== text) throw new Error("The app would tell the system a wrong address for itself (start.c).");
  const all = Buffer.concat(changed);
  if (changed.filter((one) => one.readUInt32LE(0) === 5).length !== 1 || 32 + all.length > first) throw new Error("The start of the app could not be changed.");
  app.fill(0, 32, first);
  all.copy(app, 32);
  app.writeUInt32LE(all.length, 20);
  // Anything else 10.6 must understand but doesn't would stop it from starting.
  for (const one of changed) if (one.readUInt32LE(0) >= 0x80000000 && ![0x80000022, 0x80000018, 0x8000001c].includes(one.readUInt32LE(0))) throw new Error("10.6 can't start this app: 0x" + one.readUInt32LE(0).toString(16));
  writeFileSync(file, app);
}

const mbedtls = part("mbedtls");
const library = readdirSync(path.join(mbedtls, "library")).filter((name) => name.endsWith(".c")).map((name) => path.join(mbedtls, "library", name));
const common = ["-O2", "-I" + path.join(mbedtls, "include"), "-I" + path.join(mbedtls, "library"), "-I" + path.join(here, "src"), '-DMBEDTLS_USER_CONFIG_FILE="maxnet_tls.h"'];

if (flag("--bridge")) {
  const made = await objects("bridge", common, [...library, src("bridge.c"), path.join(here, "test", "bridge-alone.c")]);
  execFileSync("clang", [...made, "-lpthread", "-o", path.join(work, "bridge-alone")], { stdio: "inherit" });
  console.log(path.join(work, "bridge-alone"));
} else {
  const testing = flag("--test");
  const sdk = part("sdk");
  const mac = ["-target", "x86_64-apple-macosx10.6", "-isysroot", sdk];
  const made = await objects(testing ? "test" : "app", [...mac, ...common, "-Wall", "-Wno-deprecated-declarations", "-Wno-nullability-completeness", "-fno-objc-arc", "-fobjc-legacy-dispatch",
    `-DMAXNET_VERSION="${version}"`, ...(testing ? ["-DMAXNET_TEST"] : [])], [...library, src("bridge.c"), src("start.c"), src("start.s"), src("main.m")]);
  const app = path.join(out, testing ? "test" : "", "MaxNet.app"), inside = (...names) => path.join(app, "Contents", ...names);
  rmSync(app, { recursive: true, force: true });
  mkdirSync(inside("MacOS"), { recursive: true });
  mkdirSync(inside("Resources"));
  execFileSync("clang", [...mac, "-fuse-ld=lld", "-nostartfiles", "-Wl,-e,start", "-Wl,-no_pie", "-Wl,-headerpad,0x400", "-Wl,-dead_strip", "-Wl,-no_function_starts",
    "-Wl,-unexported_symbol,__mh_execute_header", // lld gives it a wrong value, which newer Macs' WebKit would trust
    ...made, ...["Cocoa", "WebKit", "IOKit"].flatMap((name) => ["-framework", name]), "-o", inside("MacOS", "MaxNet")], { stdio: "inherit" });
  startTheOldWay(inside("MacOS", "MaxNet"));
  writeFileSync(inside("Resources", "roots.pem"), rootCertificates.join("\n") + "\n");
  writeFileSync(inside("Resources", "MaxNet.icns"), readFileSync(src("MaxNet.icns")));
  writeFileSync(inside("PkgInfo"), "APPL????");
  const list = { CFBundleName: "MaxNet", CFBundleDisplayName: "MaxNet", CFBundleIdentifier: "net.moonbat.maxnet.legacy" + (testing ? ".test" : ""), CFBundleExecutable: "MaxNet", CFBundleIconFile: "MaxNet",
    CFBundlePackageType: "APPL", CFBundleInfoDictionaryVersion: "6.0", CFBundleShortVersionString: version, CFBundleVersion: version, LSMinimumSystemVersion: "10.6", NSPrincipalClass: "NSApplication",
    LSApplicationCategoryType: "public.app-category.social-networking", NSHumanReadableCopyright: "The MaxNet site, for old Macs." };
  writeFileSync(inside("Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n${
    Object.entries(list).map(([key, value]) => `<key>${key}</key><string>${value}</string>`).join("\n")
  }\n<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>\n</dict></plist>\n`);
  const zip = path.join(path.dirname(app), "SnowLeopard-MaxNet.zip");
  rmSync(zip, { force: true });
  execFileSync("zip", ["-qry", zip, "MaxNet.app"], { cwd: path.dirname(app), stdio: "inherit" });
  console.log(zip);
}
