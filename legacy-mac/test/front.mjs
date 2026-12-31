// A secure front for the copy of the site on this computer, like the one the real site has.
//   SITE=http://localhost:3000 node legacy-mac/test/front.mjs <folder> [port]     prints its port; its certificate goes in the folder
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
const folder = process.argv[2], file = (name) => path.join(folder, name), site = new URL(process.env.SITE);
if (!existsSync(file("front.pem"))) execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", file("front.key"), "-out", file("front.pem")], { stdio: "ignore" });
const server = https.createServer({ key: readFileSync(file("front.key")), cert: readFileSync(file("front.pem")), minVersion: "TLSv1.2" }, (request, response) => {
  // The copy only knows its own address, so it is told that everything comes from there.
  const headers = { ...request.headers, host: site.host };
  if (headers.origin) headers.origin = site.origin;
  const onward = http.request({ host: site.hostname, port: site.port, method: request.method, path: request.url, headers }, (reply) => { response.writeHead(reply.statusCode, reply.headers); reply.pipe(response); });
  onward.on("error", () => { response.writeHead(502).end(); });
  request.pipe(onward);
});
server.listen(Number(process.argv[3] || 0), "127.0.0.1", () => console.log(server.address().port));
