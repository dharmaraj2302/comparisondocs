// Runs the monitor against a local server to prove each state is detected. No internet needed.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const long = (tag) => Array.from({ length: 30 }, (_, i) => `<p>${tag} feature line number ${i} with enough words to count</p>`).join("");
let stable = long("stable"), moving = long("moving");
const page = (b, extra = "") => `<html><head><title>t</title><script>var x=${Math.random()}</script></head><body><nav>menu ${Math.random()}</nav><main>${b}${extra}</main><footer>© ${Math.random()}</footer></body></html>`;
const server = http.createServer((req, res) => {
  if (req.url === "/stable") return res.end(page(stable));
  if (req.url === "/moving") return res.end(page(moving));
  if (req.url === "/gone") { res.statusCode = 404; return res.end("nope"); }
  if (req.url === "/blocked") { res.statusCode = 403; return res.end("bot"); }
  if (req.url === "/spa") return res.end("<html><body><div id=root></div><script>render()</script></body></html>");
  res.statusCode = 404; res.end();
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mon-"));
fs.writeFileSync(path.join(dir, "urls.txt"), ["/stable", "/moving", "/gone", "/blocked", "/spa"].map((p) => base + p).join("\n"));
const run = (...a) => new Promise((ok, bad) => { const p = spawn("node", [path.join(here, "monitor.mjs"), "--urls", path.join(dir, "urls.txt"), ...a], { env: { ...process.env, DATA_DIR: dir, HOST_GAP_MS: "0" } }); let e = ""; p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c ? bad(new Error(e)) : ok())); });
const st = () => JSON.parse(fs.readFileSync(path.join(dir, "status.json"), "utf8")).urls;

await run(); let s = st();
assert.equal(s[base + "/stable"].state, "ok"); assert.equal(s[base + "/moving"].state, "ok");
assert.equal(s[base + "/gone"].state, "broken"); assert.equal(s[base + "/blocked"].state, "blocked"); assert.equal(s[base + "/spa"].state, "thin");
console.log("1 baseline ok: stable/moving ok, gone=broken, blocked=blocked, spa=thin");

await run(); s = st();
assert.equal(s[base + "/stable"].state, "ok", "script/nav/footer noise must not flag a change");
console.log("2 noise ignored (random scripts, nav and footer text)");

moving = moving.replace("moving feature line number 3 ", "moving NEW CAPABILITY ANNOUNCED ").replace("number 4 ", "number FOUR ").replace("number 5 ", "number FIVE ");
await run(); s = st();
assert.equal(s[base + "/moving"].state, "changed"); assert.ok(s[base + "/moving"].added >= 3);
assert.equal(s[base + "/stable"].state, "ok");
console.log("3 real edit flagged as changed (+%d / -%d)", s[base + "/moving"].added, s[base + "/moving"].removed);

await run(); s = st();
assert.equal(s[base + "/moving"].state, "changed", "flag must persist until reviewed");
console.log("4 flag persists on the next daily run");

await run("--ack", base + "/moving"); s = st();
assert.equal(s[base + "/moving"].state, "ok");
await run(); s = st();
assert.equal(s[base + "/moving"].state, "ok");
console.log("5 acknowledge clears the flag and stays clear");
server.close();
console.log("ALL MONITOR TESTS PASSED");
