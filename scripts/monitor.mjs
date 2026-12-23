#!/usr/bin/env node
/**
 * Daily source monitor.
 *
 * Reads every source URL referenced in data/data.json, fetches it, reduces it to
 * readable text and compares it with the last reviewed ("acknowledged") baseline.
 * Results go to data/status.json, which the website reads.
 *
 *   node scripts/monitor.mjs                  check every source
 *   node scripts/monitor.mjs --ack all        accept the current page text as the new baseline for all sources
 *   node scripts/monitor.mjs --ack small      accept only pages whose change is tiny (4 lines or fewer, e.g. menus)
 *   node scripts/monitor.mjs --ack <url>      the same for one source
 *   node scripts/monitor.mjs --urls file.txt  check the URLs listed in a text file (used by the tests)
 *
 * Environment: DATA_DIR (default ./data), MIN_CHANGED_LINES (default 3), CONCURRENCY (default 4)
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const SNAP_DIR = path.join(DATA_DIR, "snapshots");
const MIN_CHANGED_LINES = Number(process.env.MIN_CHANGED_LINES || 3);
const CONCURRENCY = Number(process.env.CONCURRENCY || 4);
const HOST_GAP_MS = Number(process.env.HOST_GAP_MS ?? 400);
const UA = "Mozilla/5.0 (compatible; MotadataCompareMonitor/1.0; +documentation change check)";

const args = process.argv.slice(2);
const ackIdx = args.indexOf("--ack");
const ackTarget = ackIdx >= 0 ? args[ackIdx + 1] || "all" : null;
const urlsIdx = args.indexOf("--urls");
const urlsFile = urlsIdx >= 0 ? args[urlsIdx + 1] : null;

const id = (u) => crypto.createHash("sha1").update(u).digest("hex").slice(0, 12);
const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- which URLs to watch ---------- */
function collectUrls() {
  if (urlsFile) return fs.readFileSync(urlsFile, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const d = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "data.json"), "utf8"));
  const set = new Set();
  for (const line of Object.values(d.lines)) for (const v of line.vendors) for (const c of v.cells) if (/^https?:/.test(c[2])) set.add(c[2]);
  for (const list of Object.values(d.editions)) for (const e of list) if (/^https?:/.test(e.url)) set.add(e.url);
  for (const list of Object.values(d.sources)) for (const s of list) if (/^https?:/.test(s.url)) set.add(s.url);
  try {
    const ds = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "datasheet.json"), "utf8"));
    for (const line of Object.values(ds)) for (const k of ["scan", "import", "admin", "integrations"]) for (const x of line[k] || []) if (/^https?:/.test(x.u)) set.add(x.u);
  } catch (e) { /* datasheet.json is optional */ }
  return [...set].sort();
}

/* ---------- page text ---------- */
const ENT = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " ", "&ndash;": "-", "&mdash;": "-", "&rsquo;": "'", "&lsquo;": "'", "&ldquo;": '"', "&rdquo;": '"' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, g) => {
  if (ENT[m]) return ENT[m];
  if (g[0] === "#") { const n = g[1].toLowerCase() === "x" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : " "; }
  return " ";
});
const VOLATILE = [
  /^(last )?(updated|modified|reviewed)\b/i, /^published\b/i, /^©|^copyright\b/i,
  /^(accept|reject|manage) (all )?cookies/i, /cookie (policy|settings|preferences)/i,
  /^\W*\d[\d\s.,:/-]*\W*$/, // lines that are only numbers or dates
  /^(all )?(views|downloads|post views):?\s*[\d,]+/i, /^\d+ \d+ obj\b/, /^\d{10} \d{5} [nf]\s*$/, /^(visit profile|related resources|keep reading|view all articles|in this article|share:?|author)$/i, // counters, PDF internals, blog furniture
  /^(ask ai|new question|switch to|floating|sidebar|full screen|copy)$/i, /^ai-generated responses may be inaccurate/i, /^how can i help you today\??$/i, /^ask me anything about\b/i, /^your use of this ai-powered assistant/i, /^what (are|do|how) .{0,60}\?.{0,200}\?$/i, // AI-assistant widgets
  /^(we'?re|we are) (offline|online)\b/i, /^leave a message$/i, /^(close|download|login|register|expand all|save (page|site) as pdf)$/i, // chat widget and page chrome
];
export function toText(html) {
  let h = html.replace(/<!--[\s\S]*?-->/g, " ");
  h = h.replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ");
  const main = h.match(/<main\b[\s\S]*?<\/main>/i) || h.match(/<article\b[\s\S]*?<\/article>/i);
  if (main) h = main[0];
  else h = h.replace(/<(nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, " ");
  h = h.replace(/<\/?(p|div|section|li|ul|ol|tr|td|th|table|h[1-6]|br|pre|blockquote|dd|dt|dl|summary|details|figure|figcaption)\b[^>]*>/gi, "\n");
  h = decode(h.replace(/<[^>]+>/g, " ")).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
  const lines = h.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > 1 && !VOLATILE.some((r) => r.test(l)));
  return lines.join("\n");
}
const titleOf = (html) => { const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i); return m ? decode(m[1]).replace(/\s+/g, " ").trim().slice(0, 140) : ""; };

/* ---------- fetching ---------- */
const hostChain = new Map();
function politely(host, fn) {
  const prev = hostChain.get(host) || Promise.resolve();
  const run = prev.then(fn);
  hostChain.set(host, run.then(() => sleep(HOST_GAP_MS), () => sleep(HOST_GAP_MS)));
  return run;
}
async function fetchPage(url) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await politely(new URL(url).host, () => fetch(url, { redirect: "follow", signal: AbortSignal.timeout(30000), headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "accept-language": "en" } }));
      if (res.status >= 500) { last = { httpStatus: res.status, error: "HTTP " + res.status }; await sleep(1500 * (attempt + 1)); continue; }
      const type = res.headers.get("content-type") || "";
      const body = res.status < 400 ? await res.text() : "";
      return { httpStatus: res.status, finalUrl: res.url, type, body };
    } catch (e) { last = { httpStatus: 0, error: String(e.cause?.code || e.message || e) }; await sleep(1500 * (attempt + 1)); }
  }
  return last;
}

/* ---------- browser fallback (pages blocked to plain fetches or built in the browser) ---------- */
let browserP = null;
async function getBrowser() {
  if (process.env.NO_BROWSER) return null;
  if (!browserP) browserP = import("playwright").then((m) => m.chromium.launch()).catch(() => null);
  return browserP;
}
export async function closeBrowser() { const b = await browserP; if (b) await b.close(); }
async function renderPage(url) {
  const b = await getBrowser();
  if (!b) return null;
  const ctx = await b.newContext({ userAgent: UA, locale: "en-US" });
  try {
    const pg = await ctx.newPage();
    const res = await politely(new URL(url).host, () => pg.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 }));
    await pg.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    const type = (res && res.headers()["content-type"]) || "";
    if (/pdf/i.test(type)) return { httpStatus: res.status(), finalUrl: pg.url(), type, body: "", pdf: true };
    return { httpStatus: res ? res.status() : 0, finalUrl: pg.url(), type: type || "text/html", body: await pg.content() };
  } catch (e) { return null; } finally { await ctx.close(); }
}

/* ---------- snapshots (the reviewed baseline, gzipped) ---------- */
const snapPath = (u) => path.join(SNAP_DIR, id(u) + ".txt.gz");
const readSnap = (u) => (fs.existsSync(snapPath(u)) ? zlib.gunzipSync(fs.readFileSync(snapPath(u))).toString("utf8") : null);
const writeSnap = (u, text) => { fs.mkdirSync(SNAP_DIR, { recursive: true }); fs.writeFileSync(snapPath(u), zlib.gzipSync(text, { level: 9 })); };
function diffCounts(base, cur) {
  const a = new Set(base.split("\n")), b = new Set(cur.split("\n"));
  let removed = 0, added = 0;
  for (const l of a) if (!b.has(l)) removed++;
  for (const l of b) if (!a.has(l)) added++;
  return { added, removed };
}


/* ---------- scan-time triage: does a change touch the cells that cite this page? ---------- */
let CELL_TERMS = null;
const STOP = new Set("with that this from have been will also support supports supported includes include which their they them than into using used uses documented documentation page pages other more only each when where what your you the and for are not can any all via per set its".split(" "));
function cellTerms() {
  if (CELL_TERMS) return CELL_TERMS;
  CELL_TERMS = new Map();
  try {
    const d = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "data.json"), "utf8"));
    for (const L of Object.values(d.lines || {})) for (const v of L.vendors || []) (v.cells || []).forEach((c, i) => {
      if (!c || !c[2]) return;
      const words = ((c[1] || "") + " " + (L.caps[i]?.name || "")).toLowerCase().match(/[a-z][a-z0-9+-]{3,}/g) || [];
      const set = CELL_TERMS.get(c[2]) || new Set();
      for (const w of words) if (!STOP.has(w)) set.add(w);
      CELL_TERMS.set(c[2], set);
    });
  } catch {}
  return CELL_TERMS;
}
/* Returns the changed lines that mention at least 2 distinctive words of a cell citing this URL. Empty = cosmetic. */
function touchesCells(url, base, cur) {
  const terms = cellTerms().get(url);
  if (!terms || !terms.size) return [];
  const A = new Set(base.split("\n")), B = new Set(cur.split("\n")), hits = [];
  for (const l of [...B].filter((x) => !A.has(x)).concat([...A].filter((x) => !B.has(x)))) {
    const w = new Set((l.toLowerCase().match(/[a-z][a-z0-9+-]{3,}/g) || []).filter((x) => terms.has(x)));
    if (w.size >= 2) hits.push(l.slice(0, 140));
  }
  return hits;
}

/* ---------- one URL ---------- */
async function check(url, prev, { rebase }) {
  const t = now();
  const base = { lastChecked: t, lastChanged: prev?.lastChanged || null, firstSeen: prev?.firstSeen || t };
  let r = await fetchPage(url), viaBrowser = false;
  const needsBrowser = !r || r.httpStatus === 401 || r.httpStatus === 403 || r.httpStatus === 404 || r.httpStatus === 429 || (r.httpStatus < 400 && /html|xml/i.test(r.type) && toText(r.body || "").length < 300);
  if (needsBrowser) { const rb = await renderPage(url); if (rb && !rb.pdf && rb.httpStatus > 0 && rb.httpStatus < 400 && toText(rb.body).length >= 300) { r = rb; viaBrowser = true; } }
  if (!r || r.error && !r.httpStatus) return { ...base, state: prev?.state === "changed" ? "changed" : "broken", httpStatus: 0, note: "Could not connect: " + (r?.error || "unknown"), added: prev?.added, removed: prev?.removed, title: prev?.title };
  if (r.httpStatus === 404 || r.httpStatus === 410) return { ...base, state: "broken", httpStatus: r.httpStatus, note: "Page not found (HTTP " + r.httpStatus + "). The source may have moved." };
  if (r.httpStatus === 401 || r.httpStatus === 403 || r.httpStatus === 429) return { ...base, state: prev?.state === "changed" ? "changed" : "blocked", httpStatus: r.httpStatus, note: "The site refused an automated visit (HTTP " + r.httpStatus + "). Check this one by hand.", added: prev?.added, removed: prev?.removed, title: prev?.title };
  if (r.httpStatus >= 400) return { ...base, state: "broken", httpStatus: r.httpStatus, note: "HTTP " + r.httpStatus };
  if (!/html|text|xml/i.test(r.type) && r.body.length === 0) return { ...base, state: "thin", httpStatus: r.httpStatus, note: "Not an HTML page (" + (r.type || "unknown type") + ")." };

  const text = toText(r.body), title = titleOf(r.body);
  const out = { ...base, httpStatus: r.httpStatus, title, chars: text.length, ...(viaBrowser ? { viaBrowser: true } : {}) };
  if (r.finalUrl && r.finalUrl.replace(/\/$/, "") !== url.replace(/\/$/, "")) out.redirectedTo = r.finalUrl;
  if (text.length < 300) return { ...out, state: "thin", note: "Very little text came back, so the page is probably built in the browser. Check this one by hand." };

  const baseline = readSnap(url);
  if (baseline == null || rebase) { writeSnap(url, text); return { ...out, state: "ok", lastChanged: rebase ? t : prev?.lastChanged || null, added: 0, removed: 0 }; }
  const { added, removed } = diffCounts(baseline, text);
  if (added + removed >= MIN_CHANGED_LINES) {
    if (process.env.SHOW_DIFF) { const A = new Set(baseline.split("\n")), B = new Set(text.split("\n")); console.log("DIFF " + url); for (const l of B) if (!A.has(l)) console.log("  + " + l.slice(0, 160)); for (const l of A) if (!B.has(l)) console.log("  - " + l.slice(0, 160)); }
    if (!process.env.NO_TRIAGE) {
      const hits = touchesCells(url, baseline, text);
      if (!hits.length) { writeSnap(url, text); return { ...out, state: "ok", added: 0, removed: 0, lastChanged: t, note: `Auto-accepted at scan time: ${added} added / ${removed} removed lines, none touching the cells that cite this page.` }; }
      out.touches = hits.slice(0, 3);
    }
    const changedBefore = prev?.state === "changed" && prev.added === added && prev.removed === removed;
    return { ...out, state: "changed", added, removed, lastChanged: changedBefore ? prev.lastChanged : t, note: `${added} line(s) added, ${removed} removed since the version last reviewed.` + (out.touches ? " Touches: " + out.touches.join(" | ") : "") };
  }
  return { ...out, state: "ok", added, removed };
}

/* ---------- main ---------- */
async function main() {
  fs.mkdirSync(SNAP_DIR, { recursive: true });
  const statusFile = path.join(DATA_DIR, "status.json");
  const prevAll = fs.existsSync(statusFile) ? JSON.parse(fs.readFileSync(statusFile, "utf8")).urls || {} : {};
  let urls = collectUrls();
  let rebaseSet = null;
  if (ackTarget === "small") { urls = urls.filter((u) => { const v = prevAll[u]; return v && v.state === "changed" && (v.added || 0) + (v.removed || 0) <= 4; }); rebaseSet = new Set(urls); }
  else if (ackTarget && ackTarget !== "all") { if (!urls.includes(ackTarget)) { console.error("Unknown URL: " + ackTarget); process.exit(2); } rebaseSet = new Set([ackTarget]); urls = [ackTarget]; }
  if (ackTarget === "all") rebaseSet = new Set(urls);
  console.log(`${ackTarget ? "Acknowledging" : "Checking"} ${urls.length} source page(s)…`);

  const results = {};
  let next = 0, done = 0;
  async function worker() {
    while (next < urls.length) {
      const u = urls[next++];
      try { results[u] = await check(u, prevAll[u], { rebase: rebaseSet?.has(u) }); }
      catch (e) { results[u] = { ...(prevAll[u] || {}), state: prevAll[u]?.state || "broken", lastChecked: now(), note: "Monitor error: " + e.message }; }
      if (++done % 25 === 0) console.log(`  ${done}/${urls.length}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker));
  await closeBrowser().catch(() => {});

  const merged = ackTarget && ackTarget !== "all" ? { ...prevAll, ...results } : results;
  const summary = { total: 0, ok: 0, changed: 0, broken: 0, blocked: 0, thin: 0 };
  for (const v of Object.values(merged)) { summary.total++; summary[v.state] = (summary[v.state] || 0) + 1; }
  const sorted = Object.fromEntries(Object.keys(merged).sort().map((k) => [k, merged[k]]));
  fs.writeFileSync(statusFile, JSON.stringify({ generatedAt: now(), summary, urls: sorted }, null, 1) + "\n");

  const changed = Object.entries(sorted).filter(([, v]) => v.state === "changed");
  const broken = Object.entries(sorted).filter(([, v]) => v.state === "broken");
  const lines = [];
  if (changed.length) { lines.push("### Pages that changed since they were last reviewed", ""); for (const [u, v] of changed) lines.push(`- ${u} (+${v.added} / -${v.removed} lines, first seen ${String(v.lastChanged).slice(0, 10)})`); lines.push(""); }
  if (broken.length) { lines.push("### Pages that no longer load", ""); for (const [u, v] of broken) lines.push(`- ${u} (${v.note})`); lines.push(""); }
  fs.writeFileSync(path.join(DATA_DIR, "report.md"), lines.join("\n"));
  console.log("Done:", JSON.stringify(summary));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
