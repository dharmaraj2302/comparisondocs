# Motadata comparison site

ObserveOps and ServiceOps compared with similar tools. A static website (no build step, no database) plus a daily job that re-checks every source page and flags the ones that changed. There are no file downloads anywhere on the site.

```
index.html, assets/        the website
data/data.json             all verdicts, sources and editions (what the site shows)
data/status.json           result of the last daily check (written by the job)
data/snapshots/            the last reviewed text of each source page (written by the job)
scripts/monitor.mjs        the daily checker
scripts/set-cell.mjs       update one verdict after you reviewed a page
.github/workflows/         schedules the checker every day at 02:00 IST
```

## Put it online (about 10 minutes)

1. Create a GitHub repository and push this folder to it.
2. In Vercel or Netlify choose **Import from GitHub**, pick the repository. Framework: **Other**. Build command: empty. Output directory: `.` (the repo root). `vercel.json` and `netlify.toml` are already included.
3. In GitHub open **Actions**, pick **Check source pages** and press **Run workflow** once. This first run records every source page as the starting point. Nothing is flagged on this run.
4. From then on the job runs every day. When it commits new results, Vercel or Netlify redeploys on its own and the site header shows the new "Sources checked" time.

In the repository settings set **Actions > General > Workflow permissions** to "Read and write".

## What happens when a vendor changes a page

* The page text is compared with the version that was last reviewed. Small noise (menus, footers, dates, scripts) is ignored; a page counts as changed when 3 or more lines differ (`MIN_CHANGED_LINES`).
* Every cell that rests on that page gets an orange dot on the site, and the page appears under **Sources & monitoring > Needs attention**. The verdict itself is not changed automatically.
* A GitHub issue titled "Source pages changed - review needed" lists the pages. It closes itself when nothing is waiting.
* You open the page, decide whether the verdict still holds, and if not run
  `node scripts/set-cell.mjs obs "Checkmk" "Layer2 Discovery" Y "Yes (CDP / LLDP)" "what the page says" "https://…"`
  (or edit `data/data.json`), commit, and then mark the page reviewed: **Actions > Check source pages > Run workflow**, paste the page URL (or `all`) in the box. The dot disappears after that run.

Other states shown on the Sources tab: **Not loading** (404 or the site is down, the source may have moved), **Check by hand** (the site refuses automated visits, or the page is built in the browser so there is no text to compare).

## Run it on your computer

```
npm run dev          # site on http://localhost:8080 (opening index.html straight from disk will not load the data)
npm run monitor      # run the checker yourself
npm test             # tests the checker against a local test server, no internet needed
```
Needs Node 20 or newer.

## Things to know

* Pages that are drawn in the browser (some vendor doc portals) return almost no text to the checker and show as **Check by hand**. Reading those automatically needs a headless browser step in the workflow; it can be added if the Sources tab shows many of them.
* GitHub pauses scheduled workflows after 60 days without repository activity. The daily results commit counts as activity, so this normally never happens.
* The comparison content is the 2026-12-18 research plus the later online checks. Source pages are monitored, but a changed page is only a prompt to re-check, never an automatic verdict.
