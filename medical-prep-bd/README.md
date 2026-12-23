# মেডিকেল প্রস্তুতি: Medical admission MCQ prep (Bangladesh)

A static Bangla MCQ practice site for MBBS/BDS admission. Students need no login and their progress stays in their own browser. The site runs on GitHub Pages. An optional Cloudflare Worker + D1 database powers the admin panel.

**Setup guides:** `SETUP-GUIDE-BN.md` (step by step, in Bangla) and `COPILOT-PROMPT.md` (one prompt for GitHub Copilot agent mode). The fastest route is `node setup.mjs`.

## What students get
- 5 subjects (Biology, Chemistry, Physics, English, General Knowledge), sets of 50: **Learn**, **Practice** (instant feedback), **Flashcards**.
- **Explanation after a wrong answer** (when the admin wrote one; otherwise a "request explanation" button that reaches the admin).
- Model test (100 Q, 60 min, negative marking), per-subject tests, custom tests, daily challenge, mistakes notebook, saved questions, personal notes on any question, search.
- **Spaced review** (1, 3, 7, 16, 35 days), exam **countdown** with a daily target, "continue where you stopped", set filters and jump-to-question, print/PDF of a set, text size buttons, dark mode, offline use, install as an app.
- Keyboard: `1-4` pick an option, `Enter`/`→` next, `B` save, `/` search.

## What the admin panel does (`#/admin`)
সারসংক্ষেপ (stats) · প্রশ্ন সম্পাদনা (fix flagged questions, answers, explanations) · নতুন প্রশ্ন (batch upload JSON/CSV with preview and duplicate check, or one by one) · ব্যাখ্যা (student requests, bulk upload, export questions without explanations) · রিপোর্ট · বিজ্ঞাপন (master on/off, interstitial before a test, banners, your own ad code or image) · লেখা পরিবর্তন (every sentence on the site) · সাইট সেটিংস (name, logo, developer photo and Telegram, exam date, exam pattern, announcement, colours, anonymous usage counters) · ডেটা ও ব্যাকআপ.

Ads never appear while a timed test is running. The master switch removes every ad at once. Follow your ad network's policies; with AdSense, put its `ads.txt` in the repository root. "Direct" ad mode runs the pasted code inside your page, so use it only for a network you trust.

## Files
```
index.html, 404.html, sw.js, manifest.webmanifest   app shell, PWA, offline
css/ js/ fonts/ assets/                              the site (vanilla JS modules, no build step)
data/                                                question JSON + texts-catalog.json + notes.json
source-data/                                         your original 5 JSON files, untouched
tools/build_data.py                                  source-data -> data/  (flags damaged questions)
tools/build_texts.py                                 refreshes data/texts-catalog.json after you add texts
worker/                                              Cloudflare Worker (index.js) + schema.sql + wrangler.toml
setup.mjs                                            one-command Cloudflare setup
```

## Data: read this first
`python3 tools/build_data.py` rebuilds `data/` from `source-data/`. It never rewrites wording; it repairs only deterministic damage and **flags** the rest. Last run: 9,892 questions, **7,378 clean**, **2,514 flagged** (leaked or cut text, merged questions, stray foreign-script letters, duplicate options, conflicting answers). Flagged questions are **hidden from students** until fixed in the admin panel (`SUSPECT_POLICY` in `js/config.js`: `hide`, `learn`, `show`). If a raw file carries an `explanation` field it is kept.

The code cannot check facts. Have a subject teacher review the questions before promoting the site. Re-running `build_data.py` overwrites `data/`, so don't run it after you commit corrected files.

## Run locally
```
python3 -m http.server 8000     # then open http://localhost:8000
```

## Deploy
1. **GitHub Pages**: upload everything, Settings → Pages → Deploy from a branch → `main` / root. All paths are relative, so a project path works.
2. **Cloudflare**: `node setup.mjs` (creates the D1 database and tables, writes the ids, deploys the Worker, sets `ADMIN_PASSWORD` and `TOKEN_SECRET` as secrets without ever writing them to a file, puts the Worker address into `js/config.js`). Manual steps are in `SETUP-GUIDE-BN.md`.
3. Open `<site>/#/admin`.

Without a Worker the site still works fully; the admin page shows a setup notice and error reports fall back to Telegram.

## Making admin fixes permanent
Fixes live in D1 as overrides, merged onto the GitHub JSON in the browser. To store them in GitHub: admin → ডেটা ও ব্যাকআপ → download each subject file → replace the file in `data/` → raise `VERSION` in `sw.js` and `js/config.js`. Added questions and explanations are included in that download.

## Customizing
- **Texts**: edit them in the admin (লেখা পরিবর্তন). New text in code: wrap it in `t("…")` (see `js/texts.js`) and run `python3 tools/build_texts.py`.
- **Exam pattern**: `EXAM` in `js/config.js` or the admin. Default: 100 Q, 60 min, 0.25 negative, pass 40, split Bio 30 / Chem 25 / Phy 20 / Eng 15 / GK 10. This is an assumption; check the latest official circular.
- **Formula notes**: `data/notes.json`.

## Privacy and security
Student progress, notes and bookmarks are in the browser only (`localStorage`, prefix `mpb:`). Usage counters are off by default and, when on, store only daily totals (no IDs). The Worker signs admin tokens (12 h), limits failed logins (5 per 15 min) and reports, and only accepts admin writes with the token. Never put the password in a file or in chat.

## Troubleshooting
Blank page: check Pages and that `index.html` is at the repo root. Admin can't connect: `API_BASE` and `ALLOWED_ORIGIN` (exactly `https://user.github.io`, no path). Old version after an update: raise `VERSION` in `sw.js`. Login locked: wait 15 minutes.
