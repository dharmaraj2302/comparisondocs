#!/usr/bin/env node
// Update one verdict after reviewing a changed source page.
//   node scripts/set-cell.mjs <obs|itsm> "<vendor name or id>" "<feature row>" <Y|P|N|T|U> "<label shown>" "<finding>" "<source url>"
// Then mark the page as reviewed:  npm run ack -- <source url>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "data.json");
const [lineId, vendor, feature, status, label = "", finding = "", url = ""] = process.argv.slice(2);
if (!feature || !"YPNTU".includes(status || "?")) { console.error('Usage: node scripts/set-cell.mjs <obs|itsm> "<vendor>" "<feature>" <Y|P|N|T|U> "<label>" "<finding>" "<url>"'); process.exit(2); }
const d = JSON.parse(fs.readFileSync(file, "utf8"));
const line = d.lines[lineId]; if (!line) { console.error("Unknown line " + lineId); process.exit(2); }
const v = line.vendors.find((x) => x.id === vendor || x.name.toLowerCase() === vendor.toLowerCase()); if (!v) { console.error("Unknown vendor. Options: " + line.vendors.map((x) => x.name).join(", ")); process.exit(2); }
const i = line.caps.findIndex((c) => c.name.toLowerCase() === feature.toLowerCase()); if (i < 0) { console.error("Unknown feature row: " + feature); process.exit(2); }
if (url && !/^https:\/\//.test(url)) { console.error("The source URL must start with https://"); process.exit(2); }
const before = v.cells[i].slice();
v.cells[i] = [status, finding, url, label];
fs.writeFileSync(file, JSON.stringify(d));
console.log(`${v.name} / ${line.caps[i].name}\n  was: ${JSON.stringify(before)}\n  now: ${JSON.stringify(v.cells[i])}`);
