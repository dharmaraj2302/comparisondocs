(function () {
"use strict";
var $ = function (id) { return document.getElementById(id); };
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function safeUrl(u) { return /^https?:\/\//.test(u || "") ? u : ""; }

var D = null, ST = { generatedAt: null, summary: {}, urls: {} };
var S = { line: "obs", tab: "compare", sel: {}, cats: {}, q: "", lead: false, srcFilter: "" };
var TABS = ["compare", "leads", "editions", "sources"];

/* ---------- loading ---------- */
function getJson(u) { return fetch(u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); }); }
Promise.all([getJson("data/data.json"), getJson("data/status.json").catch(function () { return ST; })]).then(function (r) {
  D = r[0]; ST = r[1] || ST;
  readHash(); resetFilters(true); bind(); render();
}).catch(function (e) {
  document.querySelector("main").innerHTML = '<div class="card"><h3>The data could not be loaded</h3><p>' + esc(e.message) + '. If you opened this file directly from disk, run <code>npm run dev</code> and open the address it prints.</p></div>';
});

/* ---------- helpers ---------- */
function line() { return D.lines[S.line]; }
function vendors() { return line().vendors; }
function activeVendors() { return vendors().filter(function (v) { return v.mot || S.sel[v.id]; }); }
function lab(x) {
  if (x[3]) return x[3];
  return { Y: "Yes", P: "Partial", N: "Not documented", T: x[1] || "Info", U: "Not researched" }[x[0]];
}
function stateOf(url) { var s = url && ST.urls[url]; return s ? s.state : ""; }
function flagged(x) { return stateOf(x[2]) === "changed"; }
function fmt(iso) { if (!iso) return "never"; try { return new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return iso; } }
function cov(v) { var n = 0; v.cells.forEach(function (x) { if (x[0] !== "U") n++; }); return n / v.cells.length; }
function flaggedCount(v) { var n = 0; v.cells.forEach(function (x) { if (flagged(x)) n++; }); return n; }

function resetFilters(first) {
  S.sel = {}; S.cats = {};
  line().caps.forEach(function (c) { S.cats[c.cat] = true; });
  if (first && S.pre) { S.pre.forEach(function (id) { S.sel[id] = true; }); }
}
function readHash() {
  var p = {}; location.hash.replace(/^#/, "").split("&").forEach(function (kv) { var a = kv.split("="); if (a[0]) p[a[0]] = decodeURIComponent(a[1] || ""); });
  if (p.line && D.lines[p.line]) S.line = p.line;
  if (TABS.indexOf(p.tab) >= 0) S.tab = TABS[TABS.indexOf(p.tab)];
  else if (location.hash === "#sources") S.tab = "sources";
  if (p.v) S.pre = p.v.split(",");
}
function writeHash() {
  var v = Object.keys(S.sel).filter(function (k) { return S.sel[k]; }).join(",");
  history.replaceState(null, "", "#line=" + S.line + "&tab=" + S.tab + (v ? "&v=" + v : ""));
}

/* ---------- events ---------- */
function bind() {
  $("pl-obs").onclick = function () { S.line = "obs"; resetFilters(); render(); };
  $("pl-itsm").onclick = function () { S.line = "itsm"; resetFilters(); render(); };
  $("tabs").onclick = function (e) { var t = e.target.getAttribute && e.target.getAttribute("data-tab"); if (t) { S.tab = t; closeDrawer(); render(); } };
  $("q").oninput = function () { S.q = this.value.toLowerCase(); drawTable(); };
  $("leadOnly").onchange = function () { S.lead = this.checked; drawTable(); };
  $("drawerClose").onclick = closeDrawer;
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeDrawer(); });
  $("tbl").onclick = function (e) {
    var b = e.target.closest && e.target.closest("[data-v]");
    if (b) openDrawer(b.getAttribute("data-v"), +b.getAttribute("data-i"));
  };
  $("xlsx").onclick = exportXlsx; $("xlsx2").onclick = exportXlsx;
  $("fresh").onclick = function (e) { e.preventDefault(); S.tab = "sources"; S.srcFilter = ""; render(); };
}

/* ---------- render ---------- */
function render() {
  $("pl-obs").className = S.line === "obs" ? "on" : "";
  $("pl-itsm").className = S.line === "itsm" ? "on" : "";
  Array.prototype.forEach.call($("tabs").children, function (b) { b.className = b.getAttribute("data-tab") === S.tab ? "on" : ""; });
  TABS.forEach(function (t) { $("tab-" + t).classList.toggle("hidden", t !== S.tab); });
  document.querySelector(".wrap").classList.toggle("nosidebar", S.tab === "sources");
  $("side").classList.toggle("hidden", S.tab === "sources");
  $("filterPanel").classList.toggle("hidden", S.tab !== "compare");
  drawFresh(); drawChips();
  if (S.tab === "compare") { drawLegend(); drawTable(); }
  if (S.tab === "leads") drawLeads();
  if (S.tab === "editions") drawEditions();
  if (S.tab === "sources") drawSources();
  writeHash();
}

function drawFresh() {
  var f = $("fresh"), n = (ST.summary && ST.summary.changed) || 0;
  if (!ST.generatedAt) { f.textContent = "Daily source check starts after the first scheduled run"; f.className = "fresh"; return; }
  f.textContent = "Sources checked " + fmt(ST.generatedAt) + (n ? " · " + n + " page" + (n > 1 ? "s" : "") + " changed, awaiting review" : " · no changes waiting");
  f.className = "fresh" + (n ? " warn" : "");
}

function drawChips() {
  var h = "";
  vendors().forEach(function (v) {
    if (v.mot) { h += '<span class="chip fixed">' + esc(v.name) + "</span>"; return; }
    var tag = v.ev === "low" ? '<span class="tag low">low evidence</span>' : v.ev === "user" ? '<span class="tag">team sheet</span>' : '<span class="tag">' + Math.round(cov(v) * 100) + "% reviewed</span>";
    var fc = flaggedCount(v); if (fc) tag += ' <span class="tag chg">' + fc + " flagged</span>";
    h += '<label class="chip' + (S.sel[v.id] ? " on" : "") + '"><input type="checkbox" data-vid="' + esc(v.id) + '"' + (S.sel[v.id] ? " checked" : "") + "> " + esc(v.name) + " " + tag + "</label>";
  });
  h += '<div style="width:100%;font-size:12px;margin-top:2px"><a href="#" id="selAll">Select all</a> · <a href="#" id="selNone">Clear</a></div>';
  $("vendorChips").innerHTML = h;
  $("vendorChips").onchange = function (e) { var id = e.target.getAttribute("data-vid"); if (id) { S.sel[id] = e.target.checked; render(); } };
  $("selAll").onclick = function (e) { e.preventDefault(); vendors().forEach(function (v) { if (!v.mot) S.sel[v.id] = true; }); render(); };
  $("selNone").onclick = function (e) { e.preventDefault(); S.sel = {}; render(); };
  var sc = vendors().some(function (v) { return v.scope; });
  $("scopeNote").textContent = sc ? "Endpoint Central is only compared on the patch, asset and endpoint rows that overlap with ServiceOps editions." : "Low evidence means only an intro or index page was available for that vendor.";

  var c = "";
  var cats = []; line().caps.forEach(function (k) { if (cats.indexOf(k.cat) < 0) cats.push(k.cat); });
  cats.forEach(function (k) { c += '<label class="chip' + (S.cats[k] ? " on" : "") + '"><input type="checkbox" data-cat="' + esc(k) + '"' + (S.cats[k] ? " checked" : "") + "> " + esc(k.toLowerCase().replace(/(^|[\s/&,-])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); })) + "</label>"; });
  $("catChips").innerHTML = c;
  $("catChips").onchange = function (e) { var k = e.target.getAttribute("data-cat"); if (k) { S.cats[k] = e.target.checked; render(); } };
}

function drawLegend() {
  $("legend").innerHTML = '<b>Colour code</b> <span class="pill Y">Yes</span> included <span class="pill P">Partial</span> add-on, separate product or higher edition <span class="pill N">Not documented</span> not found in the vendor documentation (not proof that it is absent) <span class="pill T">Info</span> descriptive <span class="pill U">Not researched</span> <span><span class="pill" style="cursor:default">Click a cell<span class="flag"></span></span> orange dot = source page changed, verdict awaiting review</span>';
}

function leads(av) {
  var mot = av[0], out = {};
  line().caps.forEach(function (k, i) {
    if (!S.cats[k.cat] || mot.cells[i][0] !== "Y") return;
    var gap = [];
    av.slice(1).forEach(function (v) { var x = v.cells[i]; if (x[0] === "N" || x[0] === "P") gap.push({ name: v.name, label: lab(x), status: x[0] }); });
    if (gap.length) out[i] = gap;
  });
  return out;
}

function drawTable() {
  var av = activeVendors(), caps = line().caps, ld = leads(av), shown = 0, lastCat = "";
  var h = "<thead><tr><th>Feature</th>" + av.map(function (v) { return "<th>" + esc(v.name) + "</th>"; }).join("") + "</tr></thead><tbody>";
  caps.forEach(function (k, i) {
    if (!S.cats[k.cat]) return;
    if (S.q && k.name.toLowerCase().indexOf(S.q) < 0) return;
    if (S.lead && !ld[i]) return;
    if (k.cat !== lastCat) { h += '<tr class="cat"><td colspan="' + (av.length + 1) + '">' + esc(k.cat) + "</td></tr>"; lastCat = k.cat; }
    shown++;
    h += '<tr><td class="cap">' + esc(k.name) + "</td>";
    av.forEach(function (v) {
      var x = v.cells[i], t = x[0];
      h += '<td class="vc"><button class="pill ' + t + '" data-v="' + esc(v.id) + '" data-i="' + i + '" title="Click for the finding and source">' + esc(lab(x)) + (flagged(x) ? '<span class="flag" title="Source page changed"></span>' : "") + "</button></td>";
    });
    h += "</tr>";
  });
  $("tbl").innerHTML = h + "</tbody>";
  var mot = av[0], y = 0, tot = 0;
  caps.forEach(function (k, i) { if (!S.cats[k.cat]) return; tot++; if (mot.cells[i][0] === "Y") y++; });
  $("kpis").innerHTML =
    '<div class="kpi"><b>' + y + " / " + tot + "</b><span>rows marked Yes for " + esc(mot.name) + "</span></div>" +
    '<div class="kpi"><b>' + Object.keys(ld).length + "</b><span>rows where Motadata is Yes and a selected competitor is partial or not documented</span></div>" +
    '<div class="kpi"><b>' + (av.length - 1) + "</b><span>competitors selected</span></div>";
  $("tblNote").textContent = av.length < 2 ? "Pick one or more competitors on the left to compare." : shown ? "" : "No rows match the current filters.";
}

function drawLeads() {
  var av = activeVendors(), ld = leads(av), caps = line().caps, h = '<div class="sec"><h2>Where Motadata ' + esc(line().label) + " leads</h2>";
  if (av.length < 2) { $("leads").innerHTML = h + '<p class="lead">Pick one or more competitors on the left to see where Motadata is ahead.</p></div>'; return; }
  h += '<p class="lead">Rows where Motadata is Yes and at least one selected competitor is partial (add-on, separate product or higher edition) or has nothing in its documentation. "Not documented" means not found, so confirm before using it against a specific customer.</p>';
  var cur = "", open = false, any = false;
  caps.forEach(function (k, i) {
    if (!ld[i]) return; any = true;
    if (k.cat !== cur) { if (open) h += "</ul></div>"; h += '<div class="card"><h3>' + esc(k.cat) + "</h3><ul>"; cur = k.cat; open = true; }
    h += "<li><b>" + esc(k.name) + '</b> <span class="gap">· ' + ld[i].map(function (g) { return esc(g.name) + ": " + esc(g.label); }).join(" · ") + "</span></li>";
  });
  if (open) h += "</ul></div>";
  if (!any) h += '<div class="card">No gaps in the selected categories for the selected competitors.</div>';
  $("leads").innerHTML = h + "</div>";
}

function drawEditions() {
  var h = '<div class="sec"><h2>Editions and what each includes</h2><p class="lead">What each purchase tier covers, as listed on the vendor site. Pricing is intentionally left out.</p>';
  activeVendors().forEach(function (v) {
    var e = D.editions[v.id];
    h += '<div class="card"><h3>' + esc(v.name) + "</h3>";
    if (!e || !e.length) h += "<p class='gap'>Editions have not been researched for this vendor yet.</p>";
    else e.forEach(function (x) {
      var st = stateOf(x.url);
      h += "<p><b>" + esc(x.name) + "</b><br>" + esc(x.desc) + (safeUrl(x.url) ? ' <a href="' + esc(x.url) + '" target="_blank" rel="noopener">source</a>' : "") + (st === "changed" ? ' <span class="tag chg">source changed</span>' : "") + "</p>";
    });
    h += "</div>";
  });
  $("editions").innerHTML = h + "</div>";
}

function drawSources() {
  var used = {}, labels = {};
  Object.keys(D.lines).forEach(function (l) { D.lines[l].vendors.forEach(function (v) { v.cells.forEach(function (x) { if (x[2]) (used[x[2]] = used[x[2]] || {})[v.name] = 1; }); }); });
  Object.keys(D.editions).forEach(function (id) { D.editions[id].forEach(function (x) { if (x.url) { var n = vendorName(id); (used[x.url] = used[x.url] || {})[n] = 1; } }); });
  Object.keys(D.sources).forEach(function (id) { D.sources[id].forEach(function (s) { labels[s.url] = s.label; if (!used[s.url]) (used[s.url] = {})[vendorName(id)] = 1; }); });
  var urls = Object.keys(used).sort(), sm = ST.summary || {}, rows = urls.map(function (u) { return { u: u, s: ST.urls[u] || null }; });
  var attn = rows.filter(function (r) { return r.s && (r.s.state === "changed" || r.s.state === "broken"); }).length;
  var f = S.srcFilter || (attn ? "attention" : "all");
  var opts = [["attention", "Needs attention (" + attn + ")"], ["changed", "Changed"], ["broken", "Not loading"], ["blocked", "Check by hand"], ["all", "All (" + urls.length + ")"]];
  var shown = rows.filter(function (r) {
    if (f === "all") return true; if (f === "attention") return r.s && (r.s.state === "changed" || r.s.state === "broken");
    if (f === "blocked") return r.s && (r.s.state === "blocked" || r.s.state === "thin"); return r.s && r.s.state === f;
  });
  var h = '<div class="sec"><h2>Sources &amp; monitoring</h2><p class="lead">Every page behind a verdict is fetched once a day. When a page differs from the version last reviewed, its cells show an orange dot here and in the comparison until someone re-checks the verdict. Last run: <b>' + esc(fmt(ST.generatedAt)) + "</b>.</p>";
  h += '<div class="kpis"><div class="kpi"><b>' + urls.length + "</b><span>source pages watched</span></div><div class=\"kpi\"><b>" + (sm.changed || 0) + "</b><span>changed, awaiting review</span></div><div class=\"kpi\"><b>" + (sm.broken || 0) + "</b><span>no longer loading</span></div><div class=\"kpi\"><b>" + ((sm.blocked || 0) + (sm.thin || 0)) + "</b><span>cannot be read automatically</span></div></div>";
  h += '<div class="filters" id="sf">' + opts.map(function (o) { return '<button data-f="' + o[0] + '" class="' + (o[0] === f ? "on" : "") + '">' + esc(o[1]) + "</button>"; }).join("") + "</div>";
  if (!shown.length) h += '<div class="card">' + (ST.generatedAt ? "Nothing in this view." : "No check has run yet. The first scheduled run records every page as the starting point; changes are flagged from the second run on.") + "</div>";
  else {
    h += '<table class="stbl"><thead><tr><th>Source</th><th>Used for</th><th>Status</th><th>Last checked</th><th>Changed</th></tr></thead><tbody>';
    shown.forEach(function (r) {
      var s = r.s, st = s ? s.state : "";
      h += "<tr><td><a href=\"" + esc(r.u) + '" target="_blank" rel="noopener">' + esc(labels[r.u] || (s && s.title) || r.u.replace(/^https?:\/\//, "")) + "</a><br><span class=\"gap\">" + esc(r.u.replace(/^https?:\/\//, "")) + "</span></td><td>" + esc(Object.keys(used[r.u]).join(", ")) + "</td><td>" +
        (st ? '<span class="state ' + st + '">' + esc({ ok: "Unchanged", changed: "Changed", broken: "Not loading", blocked: "Check by hand", thin: "Check by hand" }[st]) + "</span>" : '<span class="gap">Not checked yet</span>') +
        (s && s.note && st !== "ok" ? "<br><span class=\"gap\">" + esc(s.note) + "</span>" : "") + "</td><td>" + esc(s ? fmt(s.lastChecked) : "") + "</td><td>" + esc(s && s.lastChanged && st === "changed" ? fmt(s.lastChanged) : "") + "</td></tr>";
    });
    h += "</tbody></table>";
  }
  $("sources").innerHTML = h + "</div>";
  $("sf").onclick = function (e) { var b = e.target.getAttribute && e.target.getAttribute("data-f"); if (b) { S.srcFilter = b; drawSources(); } };
}
function vendorName(id) {
  var n = id; Object.keys(D.lines).forEach(function (l) { D.lines[l].vendors.forEach(function (v) { if (v.id === id) n = v.name; }); }); return n;
}

/* ---------- details ---------- */
function openDrawer(vid, i) {
  var v = vendors().filter(function (x) { return x.id === vid; })[0], x = v.cells[i], k = line().caps[i], s = x[2] ? ST.urls[x[2]] : null;
  var h = "<h3>" + esc(k.name) + '</h3><div class="sub">' + esc(v.name) + " · " + esc(k.cat) + '</div><span class="pill ' + x[0] + '" style="cursor:default">' + esc(lab(x)) + "</span>";
  if (s && s.state === "changed") h += '<div class="box warnbox"><b>Source page changed</b><br>The page behind this verdict changed on ' + esc(fmt(s.lastChanged)) + " (" + s.added + " lines added, " + s.removed + " removed). The verdict below has not been re-checked yet.</div>";
  if (s && s.state === "broken") h += '<div class="box warnbox"><b>Source no longer loads</b><br>' + esc(s.note || "") + "</div>";
  if (x[1] && x[1] !== lab(x)) h += '<div class="box"><b>What the source says</b><br>' + esc(x[1]) + "</div>";
  else if (x[0] === "U") h += '<div class="box">This row has not been researched for ' + esc(v.name) + " yet.</div>";
  if (safeUrl(x[2])) h += '<div class="box"><b>Source</b><br><a href="' + esc(x[2]) + '" target="_blank" rel="noopener">' + esc(x[2]) + "</a>" + (s ? '<br><span class="gap">Last checked ' + esc(fmt(s.lastChecked)) + "</span>" : "") + "</div>";
  else if (x[0] !== "U") h += '<div class="box">No page link is attached to this verdict.</div>';
  if (v.ev === "low") h += '<div class="box">Only an intro or index page was reviewed for this vendor, so "not documented" is weak evidence here.</div>';
  if (v.ev === "user") h += '<div class="box">Taken from the team\'s own comparison sheet and not yet re-checked against the vendor documentation.</div>';
  if (x[0] === "N") h += '<div class="box gap">"Not documented" means it was not found in the pages reviewed. It does not prove the feature is missing.</div>';
  $("drawerBody").innerHTML = h; $("drawer").classList.remove("hidden");
}

/* ---------- Excel export (built in the browser, nothing is uploaded) ---------- */
var XL_COL = { Y: ["FFE2F4E5", "FF1E7B34"], P: ["FFFFF1DB", "FF9A5B00"], N: ["FFFBE4E1", "FFB3261E"], T: ["FFFFFFFF", "FF14171F"], U: ["FFEEEEEE", "FF666666"] };
function loadScript(src) {
  return new Promise(function (ok, bad) { if (window.ExcelJS) return ok(); var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error("Could not load the Excel library")); }; document.head.appendChild(s); });
}
function exportXlsx() {
  var btns = [$("xlsx"), $("xlsx2")], old = btns.map(function (b) { return b.innerHTML; });
  btns.forEach(function (b) { b.disabled = true; b.textContent = "Building Excel…"; });
  loadScript("assets/vendor/exceljs.min.js").then(buildXlsx).catch(function (e) { alert("Excel export failed: " + e.message); }).then(function () {
    btns.forEach(function (b, i) { b.disabled = false; b.innerHTML = old[i]; });
  });
}
function buildXlsx() {
  var all = vendors(), picked = all.filter(function (v) { return !v.mot && S.sel[v.id]; });
  var av = picked.length ? all.filter(function (v) { return v.mot || S.sel[v.id]; }) : all;
  var caps = line().caps, ld = leads(av), wb = new ExcelJS.Workbook();
  wb.creator = "Motadata comparison"; wb.created = new Date();
  var thin = { style: "thin", color: { argb: "FFE1E5EC" } }, box = { top: thin, left: thin, bottom: thin, right: thin };
  function head(row) { row.eachCell(function (c) { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF111111" } }; c.alignment = { vertical: "middle", wrapText: true }; c.border = box; }); row.height = 22; }

  /* 1. Comparison */
  var ws = wb.addWorksheet("Comparison", { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  var cols = [{ header: "Category", width: 24 }, { header: "Feature", width: 38 }];
  av.forEach(function (v) { cols.push({ header: v.name, width: 16 }); cols.push({ header: v.name + " - what the source says", width: 46 }); });
  ws.columns = cols; head(ws.getRow(1));
  var n = 0, lastCat = null;
  caps.forEach(function (k, i) {
    if (!S.cats[k.cat]) return;
    if (S.q && k.name.toLowerCase().indexOf(S.q) < 0) return;
    if (S.lead && !ld[i]) return;
    var vals = [k.cat, k.name];
    av.forEach(function (v) { var x = v.cells[i]; vals.push(lab(x)); vals.push(x[1] && x[1] !== lab(x) ? x[1] : ""); });
    var r = ws.addRow(vals); n++;
    r.getCell(1).font = { bold: true, color: { argb: lastCat === k.cat ? "FF999999" : "FFD9540A" } }; lastCat = k.cat;
    r.getCell(2).font = { bold: true };
    av.forEach(function (v, j) {
      var x = v.cells[i], st = XL_COL[x[0]] || XL_COL.U, c = r.getCell(3 + j * 2), f = r.getCell(4 + j * 2);
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: st[0] } };
      c.font = { bold: true, color: { argb: st[1] } };
      if (safeUrl(x[2])) c.value = { text: lab(x), hyperlink: x[2], tooltip: "Open the vendor page" }, c.font = { bold: true, underline: true, color: { argb: st[1] } };
      c.alignment = { vertical: "top", wrapText: true }; f.alignment = { vertical: "top", wrapText: true }; f.font = { color: { argb: "FF444444" }, size: 10 };
    });
    r.eachCell({ includeEmpty: true }, function (c) { c.border = box; if (!c.alignment) c.alignment = { vertical: "top", wrapText: true }; });
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };

  /* 2. Where Motadata leads */
  var wl = wb.addWorksheet("Where Motadata leads", { views: [{ state: "frozen", ySplit: 1 }] });
  wl.columns = [{ header: "Category", width: 24 }, { header: "Feature", width: 40 }, { header: "Competitor", width: 24 }, { header: "Their status", width: 18 }, { header: "What the source says", width: 70 }];
  head(wl.getRow(1));
  caps.forEach(function (k, i) {
    if (!S.cats[k.cat] || !ld[i]) return;
    av.slice(1).forEach(function (v) {
      var x = v.cells[i]; if (x[0] !== "N" && x[0] !== "P") return;
      var r = wl.addRow([k.cat, k.name, v.name, lab(x), x[1] && x[1] !== lab(x) ? x[1] : ""]), st = XL_COL[x[0]];
      r.getCell(4).fill = { type: "pattern", pattern: "solid", fgColor: { argb: st[0] } }; r.getCell(4).font = { bold: true, color: { argb: st[1] } };
      r.eachCell({ includeEmpty: true }, function (c) { c.border = box; c.alignment = { vertical: "top", wrapText: true }; });
    });
  });

  /* 3. Editions (no pricing) */
  var we = wb.addWorksheet("Editions");
  we.columns = [{ header: "Product", width: 26 }, { header: "Edition", width: 28 }, { header: "What it includes", width: 90 }, { header: "Source", width: 50 }]; head(we.getRow(1));
  av.forEach(function (v) {
    var e = D.editions[v.id] || [];
    e.forEach(function (x) {
      var r = we.addRow([v.name, x.name, x.desc, safeUrl(x.url) ? { text: x.url, hyperlink: x.url } : ""]);
      r.eachCell({ includeEmpty: true }, function (c) { c.border = box; c.alignment = { vertical: "top", wrapText: true }; });
    });
  });

  /* 4. Sources */
  var wsrc = wb.addWorksheet("Sources");
  wsrc.columns = [{ header: "Product", width: 26 }, { header: "Feature", width: 40 }, { header: "Status", width: 16 }, { header: "Source page", width: 80 }, { header: "Last checked", width: 22 }, { header: "Page state", width: 16 }]; head(wsrc.getRow(1));
  av.forEach(function (v) {
    caps.forEach(function (k, i) {
      if (!S.cats[k.cat]) return; var x = v.cells[i]; if (!safeUrl(x[2])) return; var s = ST.urls[x[2]];
      var r = wsrc.addRow([v.name, k.name, lab(x), { text: x[2], hyperlink: x[2] }, s ? fmt(s.lastChecked) : "", s ? ({ ok: "Unchanged", changed: "Changed", broken: "Not loading", blocked: "Check by hand", thin: "Check by hand" }[s.state] || s.state) : ""]);
      r.eachCell({ includeEmpty: true }, function (c) { c.border = box; c.alignment = { vertical: "top", wrapText: true }; });
    });
  });

  /* 5. Read me */
  var wn = wb.addWorksheet("Read me"); wn.getColumn(1).width = 120;
  var now = new Date().toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short" });
  [
    ["Motadata " + line().label + " comparison"],
    ["Generated " + now + ". Sources last checked " + fmt(ST.generatedAt) + "."],
    ["Compared: " + av.map(function (v) { return v.name; }).join(", ")],
    [n + " feature rows on the Comparison sheet" + (picked.length ? "" : " (no competitor was selected, so every competitor is included)") + "."],
    [""],
    ["Colour code"],
    ["Yes (green): documented as included. Partial (amber): add-on, separate product or higher edition. Not documented (red): not found in the vendor documentation pages that were read. This is not proof that the feature is absent."],
    ["Each status cell links to the official vendor page the verdict came from. Information comes from vendor documentation and product pages only. Pricing is intentionally not compared."],
    ["Vendors change their products. Check the linked page before quoting a row to a customer."],
    ["Some ServiceNow cells rely on product pages or PDFs because the documentation site could not always be read, so treat those as weaker evidence."]
  ].forEach(function (a, i) { var r = wn.addRow(a); r.getCell(1).alignment = { wrapText: true, vertical: "top" }; if (i === 0) r.getCell(1).font = { bold: true, size: 16, color: { argb: "FFD9540A" } }; if (i === 5) r.getCell(1).font = { bold: true }; });

  return wb.xlsx.writeBuffer().then(function (buf) {
    var d = new Date(), stamp = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    var a = document.createElement("a"), u = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.href = u; a.download = "Motadata-" + line().label.replace(/[^A-Za-z0-9]+/g, "") + "-comparison-" + stamp + ".xlsx";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
  });
}
function closeDrawer() { $("drawer").classList.add("hidden"); }
})();
