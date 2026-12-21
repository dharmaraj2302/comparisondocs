(function () {
"use strict";
var $ = function (id) { return document.getElementById(id); };
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function safeUrl(u) { return /^https?:\/\//.test(u || "") ? u : ""; }

var D = null, DS = null, ST = { generatedAt: null, summary: {}, urls: {} };
var S = { line: "obs", tab: "compare", sel: {}, cats: {}, q: "", lead: false, srcFilter: "", ds: { line: "obs", mods: {} } };
var TABS = ["compare", "datasheet", "leads", "editions", "sources"];

/* ---------- loading ---------- */
function getJson(u) { return fetch(u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); }); }
Promise.all([getJson("data/data.json"), getJson("data/status.json").catch(function () { return ST; }), getJson("data/datasheet.json").catch(function () { return null; })]).then(function (r) {
  D = r[0]; ST = r[1] || ST; DS = r[2];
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
  function bind(id, fn) { var el = $(id); if (el) el.onclick = fn; }
  bind("xlsx", exportXlsx); bind("xlsx2", exportXlsx); bind("cmpPdf", exportComparisonPdf);
  var dsTab = $("tab-datasheet") || document.createElement("div");
  dsTab.onclick = function (e) {
    var l = e.target.closest && e.target.closest("[data-l]"); if (l) { S.ds.line = l.getAttribute("data-l"); S.ds.mods = {}; drawDatasheetTab(); return; }
    var b = e.target.getAttribute && e.target.getAttribute("data-act");
    if (b === "all") { dsMods().forEach(function (m) { S.ds.mods[m.id] = true; }); drawDatasheetTab(); }
    if (b === "none") { S.ds.mods = {}; drawDatasheetTab(); }
    if (b === "go") exportDatasheet();
  };
  dsTab.onchange = function (e) { var m = e.target.getAttribute && e.target.getAttribute("data-m"); if (m) { S.ds.mods[m] = e.target.checked; drawDatasheetTab(); } };
  $("fresh").onclick = function (e) { e.preventDefault(); S.tab = "sources"; S.srcFilter = ""; render(); };
}

/* ---------- render ---------- */
function render() {
  $("pl-obs").className = S.line === "obs" ? "on" : "";
  $("pl-itsm").className = S.line === "itsm" ? "on" : "";
  Array.prototype.forEach.call($("tabs").children, function (b) { b.className = b.getAttribute("data-tab") === S.tab ? "on" : ""; });
  TABS.forEach(function (t) { var el = $("tab-" + t); if (el) el.classList.toggle("hidden", t !== S.tab); });
  var wide = S.tab === "sources" || S.tab === "datasheet";
  document.querySelector(".wrap").classList.toggle("nosidebar", wide);
  $("side").classList.toggle("hidden", wide);
  $("filterPanel").classList.toggle("hidden", S.tab !== "compare");
  drawFresh(); drawChips();
  if (S.tab === "compare") { drawLegend(); drawTable(); }
  if (S.tab === "datasheet") drawDatasheetTab();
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
function exportXlsx() {
  var btns = [$("xlsx"), $("xlsx2")].filter(Boolean), old = btns.map(function (b) { return b.innerHTML; });
  btns.forEach(function (b) { b.disabled = true; b.textContent = "Building Excel…"; });
  loadScript("assets/vendor/exceljs.min.js").then(buildXlsx).catch(function (e) { alert("Excel export failed: " + e.message); }).then(function () {
    btns.forEach(function (b, i) { b.disabled = false; b.innerHTML = old[i]; });
  });
}
function buildXlsx() {
  var av = activeVendors();
  var caps = line().caps, ld = leads(av), wb = new ExcelJS.Workbook(), mot = av[0];
  wb.creator = "Motadata comparison"; wb.created = new Date();
  var comp = av.slice(1), nc = av.length + 1;
  function solid(c) { return { type: "pattern", pattern: "solid", fgColor: { argb: c } }; }

  /* Sheet 1: Feature Comparison, same layout as the team's WhatsUp Gold sheet */
  var ws = wb.addWorksheet("Feature Comparison", { views: [{ state: "frozen", ySplit: 2 }] });
  ws.getColumn(1).width = 52; for (var k = 2; k <= nc; k++) ws.getColumn(k).width = nc > 3 ? 40 : 48;
  ws.mergeCells(1, 1, 1, nc);
  var t = ws.getCell(1, 1); t.value = comp.length ? "Feature Comparison: " + mot.name + " vs " + comp.map(function (v) { return v.name; }).join(", ") : mot.name + " Feature Sheet"; t.font = { bold: true, size: 14 };
  var hr = ws.addRow(["Dimension"].concat(av.map(function (v) { return v.name; })));
  hr.eachCell(function (c) { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = solid("FF111111"); });
  var lastCat = null, n = 0;
  caps.forEach(function (k, i) {
    if (!S.cats[k.cat]) return;
    if (S.q && k.name.toLowerCase().indexOf(S.q) < 0) return;
    if (S.lead && !ld[i]) return;
    if (k.cat !== lastCat) {
      var cr = ws.addRow([k.cat]); ws.mergeCells(cr.number, 1, cr.number, nc);
      var cc = cr.getCell(1); cc.font = { bold: true, color: { argb: "FFFFFFFF" } }; cc.fill = solid("FFFF6A13"); lastCat = k.cat;
    }
    var r = ws.addRow([k.name].concat(av.map(function (v) { return lab(v.cells[i]); }))); n++;
    r.eachCell({ includeEmpty: true }, function (c) { c.alignment = { vertical: "top", wrapText: true }; });
    av.forEach(function (v, j) {
      var x = v.cells[i], c = r.getCell(2 + j), st = x[0], col = XL_COL[st];
      if (st === "Y" || st === "P" || st === "N") { c.fill = solid(col[0]); c.font = { bold: true, color: { argb: col[1] } }; }
      if (safeUrl(x[2])) c.value = { text: String(lab(x)), hyperlink: x[2] };
      if (safeUrl(x[2]) && (st === "Y" || st === "P" || st === "N")) c.font = { bold: true, color: { argb: col[1] } };
      var fnd = x[1] && x[1] !== lab(x) ? x[1] : "";
      if ((st === "N" || st === "P") && (fnd || safeUrl(x[2]))) c.note = { texts: [{ text: (fnd ? fnd + "\n" : "") + (safeUrl(x[2]) ? "Source: " + x[2] : "") }], margins: { insetmode: "custom", inset: [0.1, 0.1, 0.1, 0.1] } };
    });
  });
  var fr = ws.addRow([""]); fr = ws.addRow(["Not documented means it was not found in the vendor's official documentation pages that were read; it is not proof that the feature is absent. Click a cell to open the source page, or hover for what the source says. Pricing is intentionally not compared. Generated " + new Date().toLocaleDateString("en-IN", { dateStyle: "long" }) + "; sources last checked " + fmt(ST.generatedAt) + "."]);
  ws.mergeCells(fr.number, 1, fr.number, nc); fr.getCell(1).font = { italic: true, size: 10, color: { argb: "FF666666" } }; fr.getCell(1).alignment = { wrapText: true, vertical: "top" }; fr.height = 42;

  /* Sheet 2: Key Advantages */
  var wk = wb.addWorksheet("Key Advantages");
  wk.getColumn(1).width = 40; wk.getColumn(2).width = 110;
  var kh = wk.addRow(["Area", "Strongest point for " + mot.name]);
  kh.eachCell(function (c) { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = solid("FF111111"); });
  var cats = []; caps.forEach(function (k) { if (S.cats[k.cat] && cats.indexOf(k.cat) < 0) cats.push(k.cat); });
  if (!comp.length) { wb.removeWorksheet(wk.id); return writeOut(); }
  cats.forEach(function (cat) {
    var items = [];
    caps.forEach(function (k, i) {
      if (k.cat !== cat || !ld[i]) return;
      var who = []; comp.forEach(function (v) { var x = v.cells[i]; if (x[0] === "N" || x[0] === "P") who.push(v.name + (x[0] === "P" ? " (partial)" : "")); });
      items.push(k.name + (comp.length > 1 ? " [" + who.join(", ") + "]" : (comp[0] && comp[0].cells[i][0] === "P" ? " (partial in " + comp[0].name + ")" : "")));
    });
    var r = wk.addRow([cat, items.length ? mot.name + " includes " + items.join("; ") + "." : "No gap against the selected competitors in this area."]);
    r.eachCell({ includeEmpty: true }, function (c) { c.alignment = { vertical: "top", wrapText: true }; });
  });

  return writeOut();
  function writeOut() { return wb.xlsx.writeBuffer().then(function (buf) {
    var d = new Date(), stamp = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    var a = document.createElement("a"), u = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.href = u; a.download = "Motadata-" + line().label.replace(/[^A-Za-z0-9]+/g, "") + "-comparison-" + stamp + ".xlsx";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
  }); }
}


function loadScript(src) {
  var key = src.split("/").pop();
  return new Promise(function (ok, bad) {
    if ((key.indexOf("exceljs") === 0 && window.ExcelJS) || (key.indexOf("pdf-lib") === 0 && window.PDFLib) || (key.indexOf("fontkit") === 0 && window.fontkit)) return ok();
    var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error("Could not load " + key)); }; document.head.appendChild(s);
  });
}

/* ---------- Datasheet tab ---------- */
function dsLine() { return DS && DS[S.ds.line]; }
function dsMods() { return dsLine() ? dsLine().modules : []; }
function motV(key) { return D.lines[key].vendors.filter(function (v) { return v.mot; })[0]; }
function hits(mod, sel) { return mod === "*" || mod.some(function (m) { return sel[m]; }); }
function pickedIds() { return dsMods().filter(function (m) { return S.ds.mods[m.id]; }).map(function (m) { return m.id; }); }
function dsPlan(key, ids) {
  var L = DS[key], sel = {}; ids.forEach(function (i) { sel[i] = true; });
  function pick(list) { return (list || []).filter(function (x) { return hits(x.mod, sel); }); }
  return { sel: sel, scan: pick(L.scan), imp: pick(L.import), admin: pick(L.admin), integ: pick(L.integrations) };
}
function drawDatasheetTab() {
  var box = $("datasheet"); if (!box) return;
  if (!DS) { box.innerHTML = '<div class="card"><h3>Datasheet</h3><p>The module list could not be loaded.</p></div>'; return; }
  var key = S.ds.line, L = DS[key], ids = pickedIds(), n = ids.length, mv = motV(key), caps = D.lines[key].caps;
  var h = '<div class="card dscard"><h3>Product datasheet (PDF)</h3><p class="note">Pick the product and the modules the customer is buying. The PDF contains only those modules, plus Platform, Administration and Integrations, with the discovery scan types and import wizard details for the modules you chose highlighted.</p>';
  h += '<div class="seg dsline"><button data-l="obs" class="' + (key === "obs" ? "on" : "") + '">ObserveOps</button><button data-l="itsm" class="' + (key === "itsm" ? "on" : "") + '">ServiceOps</button></div>';
  h += '<div class="dshead"><h4>Modules</h4><span><button class="lnk" data-act="all">Select all</button> · <button class="lnk" data-act="none">Clear</button></span></div><div class="dsmods">';
  L.modules.forEach(function (m) {
    var cnt = 0; caps.forEach(function (c, i) { if (m.cats.indexOf(c.cat) >= 0 && /[YPT]/.test(mv.cells[i][0])) cnt++; });
    h += '<label class="dsmod' + (S.ds.mods[m.id] ? " on" : "") + '"><input type="checkbox" data-m="' + esc(m.id) + '"' + (S.ds.mods[m.id] ? " checked" : "") + '><span><b>' + esc(m.name) + '</b><em>' + esc(m.desc) + " · " + cnt + " features</em></span></label>";
  });
  h += "</div>";
  if (n) {
    var P = dsPlan(key, ids);
    h += '<div class="dssum"><b>This PDF will include</b><ul><li>' + n + " module" + (n > 1 ? "s" : "") + ": " + esc(ids.map(function (i) { return L.modules.filter(function (m) { return m.id === i; })[0].name; }).join(", ")) + "</li>"
      + "<li>Always: Platform &amp; Deployment, Administration, Integrations</li>"
      + '<li>Highlighted for your selection: <span class="tag">' + P.scan.length + " scan / discovery</span> <span class=\"tag\">" + P.imp.length + " import</span> <span class=\"tag\">" + P.admin.length + " admin</span> <span class=\"tag\">" + P.integ.length + " integration</span></li></ul></div>";
  } else h += '<div class="dssum">Tick at least one module to enable the download.</div>';
  h += '<button class="xl" data-act="go" id="dsGo"' + (n ? "" : " disabled") + '>&#11015; Download ' + esc(D.lines[key].label) + " datasheet (PDF)</button></div>";
  box.innerHTML = h;
}
function exportDatasheet() {
  var b = $("dsGo"), old = b ? b.innerHTML : ""; if (b) { b.disabled = true; b.textContent = "Building PDF…"; }
  loadScript("assets/vendor/pdf-lib.min.js").then(function () { return loadScript("assets/vendor/fontkit.umd.min.js"); })
    .then(function () { return buildDatasheet(S.ds.line, pickedIds()); }).catch(function (e) { alert("Datasheet export failed: " + e.message); }).then(function () {
      var x = $("dsGo"); if (x) { x.disabled = !pickedIds().length; x.innerHTML = old; }
    });
}

function exportComparisonPdf() {
  var btn = $("cmpPdf"), old = btn ? btn.innerHTML : ""; if (btn) { btn.disabled = true; btn.textContent = "Building PDF…"; }
  var av = activeVendors();
  var cmp = { av: av, cats: S.cats, q: S.q, lead: S.lead, ld: leads(av) };
  loadScript("assets/vendor/pdf-lib.min.js").then(function () { return loadScript("assets/vendor/fontkit.umd.min.js"); })
    .then(function () { return buildDatasheet(S.line, [], cmp); }).catch(function (e) { alert("PDF export failed: " + e.message); }).then(function () { if (btn) { btn.disabled = false; btn.innerHTML = old; } });
}

/* ---------- PDF ---------- */
function buildDatasheet(key, ids, cmp) {
  if (!cmp && !ids.length) return Promise.resolve();
  var P = PDFLib, rgb = P.rgb, CORAL = rgb(242 / 255, 88 / 255, 86 / 255), TINT = rgb(1, 0.953, 0.949), GREY = rgb(0.941, 0.941, 0.941), INK = rgb(0.13, 0.13, 0.13), MUTE = rgb(0.45, 0.45, 0.45), LINE = rgb(0.89, 0.89, 0.89), WHITE = rgb(1, 1, 1), BLUE = rgb(0.02, 0.39, 0.76);
  var PW = 595.28, PH = 841.89, MX = 37, TW = PW - 2 * MX, COLX = 460, BANNER_H = 211, FOOT_H = 62;
  function get(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error("Missing " + u); return r.arrayBuffer(); }); }
  var L = cmp ? null : DS[key], plan = cmp ? null : dsPlan(key, ids), mv = motV(key), caps = D.lines[key].caps;
  return Promise.all(["Inter-Regular.ttf", "Inter-SemiBold.ttf", "Poppins-Medium.ttf", "banner.png", "logo.png", "qr.png"].map(function (f) { return get("assets/pdf/" + f); })).then(function (b) {
    return P.PDFDocument.create().then(function (doc) {
      doc.registerFontkit(window.fontkit);
      return Promise.all([doc.embedFont(b[0], { subset: false }), doc.embedFont(b[1], { subset: false }), doc.embedFont(b[2], { subset: false }), doc.embedPng(b[3]), doc.embedPng(b[4]), doc.embedPng(b[5])]).then(function (r) {
        var fR = r[0], fB = r[1], fH = r[2], imgBanner = r[3], imgLogo = r[4], imgQr = r[5];
        var cs = {}; fR.getCharacterSet().forEach(function (c) { cs[c] = 1; });
        function clean(t) { return String(t == null ? "" : t).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2192/g, ">").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim().split("").map(function (ch) { return cs[ch.charCodeAt(0)] ? ch : "?"; }).join(""); }
        function wrap(t, font, size, w) {
          var words = clean(t).split(" "), lines = [], cur = "";
          words.forEach(function (wd) { var tr = cur ? cur + " " + wd : wd; if (font.widthOfTextAtSize(tr, size) <= w || !cur) cur = tr; else { lines.push(cur); cur = wd; } });
          if (cur) lines.push(cur); return lines;
        }
        function titleCase(t) { return clean(t).toLowerCase().replace(/(^|[\s&\/(-])([a-z])/g, function (m, p, c) { return p + c.toUpperCase(); }).replace(/\b(Itsm|Cmdb|Ai|Itil|Sla|Slo|Apm|Rum|Snmp|Wan|Ups|Nccm|Ncm)\b/g, function (m) { return m.toUpperCase(); }); }
        var page, y, sources = [];
        function addSource(u) { if (safeUrl(u) && sources.indexOf(u) < 0) sources.push(u); }
        function addLink(pg, x, yy, w, h, url) {
          var ref = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, yy, x + w, yy + h], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: P.PDFString.of(url) } }));
          var ex = pg.node.Annots(); if (ex) ex.push(ref); else pg.node.set(P.PDFName.of("Annots"), doc.context.obj([ref]));
        }
        function newPage() { page = doc.addPage([PW, PH]); y = PH - 44; }
        function centred(t, font, size, yy, color, x0, w) { var tw = font.widthOfTextAtSize(t, size); page.drawText(t, { x: x0 + (w - tw) / 2, y: yy, size: size, font: font, color: color }); }
        function banner(title, sub) {
          page = doc.addPage([PW, PH]);
          page.drawImage(imgBanner, { x: 0, y: PH - BANNER_H, width: PW, height: BANNER_H });
          page.drawRectangle({ x: 0, y: PH - BANNER_H - 3.6, width: PW, height: 3.6, color: CORAL });
          var lw = 150, lh = lw * imgLogo.height / imgLogo.width;
          page.drawImage(imgLogo, { x: PW - MX - lw + 6, y: PH - 48 - lh, width: lw, height: lh });
          page.drawText(clean(title), { x: 30, y: PH - 140, size: 36, font: fB, color: rgb(0.07, 0.07, 0.07) });
          wrap(sub, fR, 8.5, TW - 10).slice(0, 3).forEach(function (ln, i) { page.drawText(ln, { x: 31, y: PH - 160 - i * 11, size: 8.5, font: fR, color: MUTE }); });
          y = PH - BANNER_H - 3.6 - 30;
        }
        function heading(t) { page.drawText(titleCase(t), { x: MX, y: y - 10, size: 12.5, font: fH, color: CORAL }); y -= 22; }
        function moduleHead(name, desc) {
          if (y - 90 < 40) newPage();
          page.drawText(clean(name), { x: MX, y: y - 14, size: 16, font: fH, color: INK }); y -= 22;
          page.drawRectangle({ x: MX, y: y - 1.2, width: TW, height: 1.2, color: CORAL }); y -= 6;
          if (desc) { page.drawText(clean(desc), { x: MX, y: y - 9, size: 8, font: fR, color: MUTE }); y -= 20; } else y -= 8;
        }
        function tableHead(colLabel) {
          page.drawRectangle({ x: MX, y: y - 14, width: COLX - MX, height: 14, color: GREY });
          page.drawText("Features", { x: MX + 5, y: y - 10, size: 7.5, font: fB, color: INK });
          page.drawRectangle({ x: COLX, y: y - 14, width: PW - MX - COLX, height: 14, color: CORAL });
          centred(colLabel, fB, 7.5, y - 10, WHITE, COLX, PW - MX - COLX);
          y -= 14;
        }
        function rowH(item) { return 5 + 7.5 * 1.35 + item.d.length * 7 * 1.3 + 4; }
        function section(cat, items, colLabel) {
          if (!items.length) return;
          var need = 22 + 14 + rowH(items[0]) + (items[1] ? rowH(items[1]) : 0);
          if (y - need < 40) newPage();
          heading(cat); tableHead(colLabel);
          items.forEach(function (it) {
            var h = rowH(it);
            if (y - h < 40) { newPage(); tableHead(colLabel); }
            page.drawText(it.n, { x: MX + 5, y: y - 5 - 7.5, size: 7.5, font: fR, color: INK });
            it.d.forEach(function (ln, i) { page.drawText(ln, { x: MX + 5, y: y - 5 - 7.5 - 9 - i * 9.1, size: 7, font: fR, color: MUTE }); });
            centred(it.a, it.a === "Partial" ? fB : fR, 7.5, y - 5 - 7.5, INK, COLX, PW - MX - COLX);
            y -= h; page.drawLine({ start: { x: MX, y: y }, end: { x: PW - MX, y: y }, thickness: 0.4, color: LINE });
          });
          y -= 14;
        }
        function rowsFor(cat) {
          var out = [];
          caps.forEach(function (k, i) {
            if (k.cat !== cat) return; var x = mv.cells[i], st = x[0]; if (st !== "Y" && st !== "P" && st !== "T") return;
            var det = st === "Y" ? "" : (st === "T" && x[3] ? x[3] : x[1]);
            det = clean(String(det).replace(/^(Per your sheet|User-supplied comparison sheet):\s*/i, ""));
            addSource(x[2]);
            out.push({ n: clean(k.name), a: st === "Y" ? "Yes" : st === "P" ? "Partial" : "Info", d: det ? wrap(det, fR, 7, COLX - MX - 12) : [] });
          });
          return out;
        }
        /* highlighted callout: tinted rows with a coral bar, title row in coral, source link on the right */
        function callout(title, items) {
          if (!items.length) return;
          var rows = items.map(function (it) { return { n: clean(it.n), d: wrap(it.d, fR, 7, COLX - MX - 14), u: it.u }; });
          function rh(r) { return 5 + 7.5 * 1.35 + r.d.length * 9.1 + 4; }
          if (y - (20 + rh(rows[0])) < 40) newPage();
          function head() {
            page.drawRectangle({ x: MX, y: y - 15, width: PW - 2 * MX, height: 15, color: CORAL });
            page.drawText(clean(title), { x: MX + 7, y: y - 10.5, size: 8, font: fB, color: WHITE });
            centred("Source", fB, 7.5, y - 10.5, WHITE, COLX, PW - MX - COLX); y -= 15;
          }
          head();
          rows.forEach(function (r) {
            var h = rh(r);
            if (y - h < 40) { newPage(); head(); }
            page.drawRectangle({ x: MX, y: y - h, width: PW - 2 * MX, height: h, color: TINT });
            page.drawRectangle({ x: MX, y: y - h, width: 2.5, height: h, color: CORAL });
            page.drawText(r.n, { x: MX + 8, y: y - 5 - 7.5, size: 7.8, font: fB, color: INK });
            r.d.forEach(function (ln, i) { page.drawText(ln, { x: MX + 8, y: y - 5 - 7.5 - 9.2 - i * 9.1, size: 7, font: fR, color: rgb(0.3, 0.3, 0.3) }); });
            if (safeUrl(r.u)) { var tw = fR.widthOfTextAtSize("Open page", 7); centred("Open page", fR, 7, y - 5 - 7.5, BLUE, COLX, PW - MX - COLX); addLink(page, COLX + (PW - MX - COLX - tw) / 2, y - 5 - 9, tw, 10, r.u); addSource(r.u); }
            y -= h; page.drawLine({ start: { x: MX, y: y }, end: { x: PW - MX, y: y }, thickness: 0.6, color: WHITE });
          });
          y -= 14;
        }
        if (cmp) {
          var mot = cmp.av[0], comp = cmp.av.slice(1), GR = 3, groups = [];
          if (!comp.length) groups.push([]); else for (var gi0 = 0; gi0 < comp.length; gi0 += GR) groups.push(comp.slice(gi0, gi0 + GR));
          var DARK = rgb(0.07, 0.07, 0.07), FILL = { Y: rgb(0.886, 0.957, 0.898), P: rgb(1, 0.945, 0.859), N: rgb(0.984, 0.894, 0.882) }, TXT = { Y: rgb(0.118, 0.482, 0.204), P: rgb(0.604, 0.357, 0), N: rgb(0.702, 0.149, 0.118) };
          banner(D.lines[key].label + " Comparison", mot.name + " vs " + (comp.length ? comp.map(function (v) { return v.name; }).join(", ") : "no competitors selected") + "  |  " + new Date().toLocaleDateString("en-IN", { dateStyle: "long" }));
          /* legend */
          var lx = MX; [["Yes", FILL.Y, TXT.Y, "documented"], ["Partial", FILL.P, TXT.P, "add-on, separate product or higher edition"], ["Not documented", FILL.N, TXT.N, "not found in the vendor's documentation"]].forEach(function (g) {
            var lw = fB.widthOfTextAtSize(g[0], 7) + 10; page.drawRectangle({ x: lx, y: y - 10, width: lw, height: 12, color: g[1] }); page.drawText(g[0], { x: lx + 5, y: y - 7, size: 7, font: fB, color: g[2] });
            var dw = fR.widthOfTextAtSize(g[3], 6.8); page.drawText(g[3], { x: lx + lw + 4, y: y - 7, size: 6.8, font: fR, color: MUTE }); lx += lw + dw + 16;
          });
          y -= 24;
          var ldArr = cmp.lead ? cmp.ld : null, FEATW = 138;
          groups.forEach(function (grp, gi) {
            var cols = [mot].concat(grp), CW = (TW - FEATW) / cols.length;
            if (groups.length > 1) { if (y - 70 < 40) newPage(); page.drawText("Part " + (gi + 1) + " of " + groups.length + ": " + clean(mot.name) + " vs " + clean(grp.map(function (v) { return v.name; }).join(", ")), { x: MX, y: y - 9, size: 9, font: fH, color: CORAL }); y -= 20; }
            function head() {
              var lines = cols.map(function (v) { return wrap(v.name, fB, 7, CW - 8).slice(0, 3); }), hh = Math.max.apply(null, lines.map(function (l) { return l.length; })) * 8.6 + 8;
              page.drawRectangle({ x: MX, y: y - hh, width: FEATW, height: hh, color: GREY });
              page.drawText("Features", { x: MX + 5, y: y - hh / 2 - 2.5, size: 7.5, font: fB, color: INK });
              cols.forEach(function (v, i) {
                page.drawRectangle({ x: MX + FEATW + i * CW, y: y - hh, width: CW, height: hh, color: i === 0 ? CORAL : DARK });
                lines[i].forEach(function (ln, j) { centred(ln, fB, 7, y - 9.5 - j * 8.6, WHITE, MX + FEATW + i * CW, CW); });
              });
              y -= hh;
            }
            if (y - 60 < 40) newPage(); head();
            var lastCat = null;
            caps.forEach(function (k, ri) {
              if (!cmp.cats[k.cat]) return; if (cmp.q && k.name.toLowerCase().indexOf(cmp.q) < 0) return; if (ldArr && !ldArr[ri]) return;
              var cells = cols.map(function (v) { var x = v.cells[ri], t = clean(lab(x)); return { st: x[0], lines: wrap(t, fR, 6.8, CW - 8) }; });
              var fl = wrap(k.name, fR, 7.5, FEATW - 10), h = Math.max(fl.length * 9.6, Math.max.apply(null, cells.map(function (c) { return c.lines.length; })) * 8.6) + 8;
              var bandH = k.cat !== lastCat ? 14 : 0;
              if (y - h - bandH < 40) { newPage(); head(); lastCat = null; bandH = 14; }
              if (k.cat !== lastCat) { page.drawRectangle({ x: MX, y: y - 14, width: TW, height: 14, color: CORAL }); page.drawText(titleCase(k.cat), { x: MX + 5, y: y - 10, size: 7.5, font: fB, color: WHITE }); y -= 14; lastCat = k.cat; }
              fl.forEach(function (ln, j) { page.drawText(ln, { x: MX + 5, y: y - 10 - j * 9.6, size: 7.5, font: fR, color: INK }); });
              cells.forEach(function (c, i) {
                var cx = MX + FEATW + i * CW;
                if (FILL[c.st]) page.drawRectangle({ x: cx + 0.5, y: y - h + 0.5, width: CW - 1, height: h - 1, color: FILL[c.st] });
                c.lines.forEach(function (ln, j) { centred(ln, FILL[c.st] ? fB : fR, 6.8, y - 9.5 - j * 8.6, TXT[c.st] || INK, cx, CW); });
              });
              y -= h; page.drawLine({ start: { x: MX, y: y }, end: { x: PW - MX, y: y }, thickness: 0.4, color: LINE });
            });
            y -= 16;
          });
        } else {
        var date = new Date().toLocaleDateString("en-IN", { dateStyle: "long" });
        var names = L.modules.filter(function (m) { return plan.sel[m.id]; });
        banner(D.lines[key].label + " Datasheet", "Modules: " + names.map(function (m) { return m.name; }).join(", ") + "  |  " + date);
        var shown = {};
        function once(list) { return list.filter(function (x) { if (shown[x.n]) return false; shown[x.n] = 1; return true; }); }
        L.base.forEach(function (c) { section(c, rowsFor(c), "Availability"); });
        names.forEach(function (m) {
          moduleHead(m.name, m.desc);
          m.cats.forEach(function (c) { section(c, rowsFor(c), "Availability"); });
          var mine = function (list) { return list.filter(function (x) { return x.mod === "*" ? true : x.mod.indexOf(m.id) >= 0; }); };
          callout("Highlight: types of scan and discovery", once(mine(plan.scan)));
          callout("Highlight: import wizard", once(mine(plan.imp)));
        });
        moduleHead("Administration", "Setup, users and access for the selected modules");
        L.adminCats.forEach(function (c) { section(c, rowsFor(c), "Availability"); });
        callout("Highlight: administration", once(plan.admin));
        moduleHead("Integrations", "How the selected modules connect to other tools");
        L.intCats.forEach(function (c) { section(c, rowsFor(c), "Availability"); });
        callout("Highlight: integrations", once(plan.integ));
        }
        var note = wrap(cmp ? "Not documented means the feature was not found in the vendor's official documentation pages that were read; it is not proof that the feature is absent. Pricing is intentionally not compared. Sources last checked " + fmt(ST.generatedAt) + ". Open the web comparison for the source link behind every cell." : "Yes = documented. Partial = only part of the capability is documented. Info = a specification or value rather than a yes/no feature. Based on Motadata's official documentation and product pages, and the Motadata team's own comparison sheet. Pricing is not included.", fR, 6.8, TW);
        if (y - note.length * 8.5 - 30 < 40) newPage();
        note.forEach(function (ln) { page.drawText(ln, { x: MX, y: y - 7, size: 6.8, font: fR, color: MUTE }); y -= 8.5; });
        y -= 12;
        if (sources.length) {
          if (y - 40 < 40) newPage();
          page.drawText("Sources", { x: MX, y: y - 9, size: 10, font: fH, color: CORAL }); y -= 18;
          sources.forEach(function (u) {
            if (y - 11 < 40) newPage();
            var t = clean(u); while (fR.widthOfTextAtSize(t, 6.5) > TW - 6 && t.length > 10) t = t.slice(0, -2);
            if (t !== clean(u)) t += "...";
            page.drawText(t, { x: MX + 2, y: y - 8, size: 6.5, font: fR, color: BLUE });
            addLink(page, MX + 2, y - 10, fR.widthOfTextAtSize(t, 6.5), 9, u); y -= 10;
          });
        }
        if (y < FOOT_H + 14) newPage();
        page.drawRectangle({ x: 0, y: 0, width: PW, height: FOOT_H, color: CORAL });
        page.drawText("Keep in touch", { x: MX, y: FOOT_H / 2 - 4, size: 10, font: fR, color: WHITE });
        page.drawLine({ start: { x: 128, y: 12 }, end: { x: 128, y: FOOT_H - 12 }, thickness: 0.6, color: WHITE });
        ["www.motadata.com", "India: 1800 889 1915 (Toll-free), sales@motadata.com", "(c) " + new Date().getFullYear() + " Mindarray Systems Limited. All rights reserved."].forEach(function (t, i) { page.drawText(t, { x: 140, y: FOOT_H - 21 - i * 10.5, size: 7, font: fR, color: WHITE }); });
        var qh = 52, qw = qh * imgQr.width / imgQr.height;
        page.drawImage(imgQr, { x: PW - MX - qw + 4, y: (FOOT_H - qh) / 2, width: qw, height: qh });
        doc.setTitle("Motadata " + D.lines[key].label + (cmp ? " Comparison" : " Datasheet")); doc.setAuthor("Motadata");
        return doc.save().then(function (bytes) {
          var d = new Date(), stamp = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
          var a = document.createElement("a"), u = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
          a.href = u; a.download = "Motadata-" + D.lines[key].label + (cmp ? "-comparison-" : "-datasheet-") + stamp + ".pdf";
          document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
        });
      });
    });
  });
}
function closeDrawer() { $("drawer").classList.add("hidden"); }
})();
