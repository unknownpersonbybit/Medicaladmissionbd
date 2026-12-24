# মেডিকেল প্রস্তুতি: Medical admission MCQ prep (Bangladesh)

A static Bangla MCQ practice site for MBBS/BDS admission. Students need no login by default and their progress stays in their own browser (optional Google login and Premium, see below). The site runs on GitHub Pages. An optional Cloudflare Worker + D1 database powers the admin panel.

**Setup guides:** `SETUP-GUIDE-BN.md` (step by step, in Bangla) and `COPILOT-PROMPT.md` (one prompt for GitHub Copilot agent mode). The fastest route is `node setup.mjs`.

## What students get
- 5 subjects (Biology, Chemistry, Physics, English, General Knowledge), sets of 50: **Learn**, **Practice** (instant feedback), **Flashcards**.
- **Explanation after a wrong answer** (when the admin wrote one; otherwise a "request explanation" button that reaches the admin).
- Model test (100 Q, 60 min, negative marking), per-subject tests, custom tests, daily challenge, mistakes notebook, saved questions, personal notes on any question, search.
- **Spaced review** (1, 3, 7, 16, 35 days), exam **countdown** with a daily target, "continue where you stopped", set filters and jump-to-question, print/PDF of a set, text size buttons, dark mode, offline use, install as an app.
- Keyboard: `1-4` pick an option, `Enter`/`→` next, `B` save, `/` search.

## What the admin panel does (`#/admin`)
সারসংক্ষেপ (stats) · প্রশ্ন সম্পাদনা (fix flagged questions, answers, explanations, free-sample marks) · **প্রশ্ন ও ব্যাখ্যা আপলোড** (ONE CSV/JSON file with questions + explanations, downloadable templates, preview with counts, duplicate check, error CSV, chunked resumable upload, import history with undo of the last batch, export in the same format) · ব্যাখ্যা (explanation manager: draft/reviewed with reviewer name, free samples, bulk review, student requests) · অর্ডার (approve/reject/refund manual payments, revenue) · ব্যবহারকারী (grant/revoke Premium by e-mail, block) · প্রিমিয়াম ও লগইন (plans, bKash/Nagad/Rocket numbers, benefits table, free-question limit, coupons, FAQ, terms/refund/privacy pages) · রিপোর্ট · বিজ্ঞাপন (ads, per-slot, master switch) · লেখা পরিবর্তন (every text) · সাইট সেটিংস · ডেটা ও ব্যাকআপ.

Ads never appear while a timed test is running. The master switch removes every ad at once; Premium students with the "no ads" benefit never load an ad script. Follow your ad network's policies; with AdSense, put its `ads.txt` in the repository root. "Direct" ad mode runs the pasted code inside your page, so use it only for a network you trust.

## Optional: Google login, Premium (manual payment) and the free limit
**Both switches are OFF by default and the site then behaves exactly as before.** Turn them on in admin → প্রিমিয়াম ও লগইন after you add a Google Client ID (steps in `SETUP-GUIDE-BN.md`).
- **Login**: Google Sign-In only (no passwords). The Worker verifies Google's ID token (signature, audience, issuer, expiry, verified e-mail) and issues its own signed session token (7 days). Device limit is checked at sign-in.
- **Premium**: the student picks a plan, sends money by bKash/Nagad/Rocket, and enters the sender number and TrxID. The order waits as *pending* until the admin approves it in the **অর্ডার** tab. There is no payment gateway and the site cannot verify a TrxID by itself; the admin must check it in their own payment app. The price always comes from the server-side plan, never from the browser. A TrxID can be used only once.
- **Benefits** (each one is enforced in code, see `js/flags.js`): all questions, no ads, all explanations, cloud sync, unlimited model/custom tests, detailed analytics, print/PDF. A benefit that is switched off in the table is neither advertised nor locked.
- **Free limit**: the admin chooses how many questions are free (first N per subject, only the questions marked free, or both; or a total split by the exam pattern). It is chosen by serial number, never random, so it never reshuffles, and raising the number only adds questions. **Important:** question text lives in the GitHub files, which anyone can open, so the free limit is a website limit, not protection against copying. Explanations are different: the Worker sends the non-free ones only to Premium tokens.
- **Cloud sync** stores one small row per student (progress, bookmarks, notes), written at most every 10 minutes and only when something changed; merging never loses data.
- Payment records are kept when an account is deleted (without personal details). Write your own terms and refund text in the admin, and check local rules for selling subscriptions.

## One-file upload format
Download the template from the upload tab (also in `templates/`). Columns (Bangla or English names, any order): `serial` (blank = next free number), `question`, `option_ক` … `option_ঘ`, `correct` (ক/খ/গ/ঘ), `explanation` (plain text, max 1,500 characters), `reference`, `free` (হ্যাঁ/না), `status` (খসড়া/যাচাইকৃত). A row with an existing serial and no question adds only the explanation. The template's sample row (serial "উদাহরণ") is rejected until deleted. Questions with the damage the data tool looks for (two questions glued together, merged options ...) are imported but stay hidden and flagged. Explanations are stored in the database in chunks of 500 serial numbers per row (not one row per question), and the browser caches each chunk for a year by content hash.

## Files
```
index.html, 404.html, sw.js, manifest.webmanifest   app shell, PWA, offline
css/ js/ fonts/ assets/                              the site (vanilla JS modules, no build step)
data/                                                question JSON + texts-catalog.json + notes.json
source-data/                                         your original 5 JSON files, untouched
tools/build_data.py                                  source-data -> data/  (flags damaged questions)
tools/build_texts.py                                 refreshes data/texts-catalog.json after you add texts
worker/                                              Cloudflare Worker (index.js, lib.js, bank.js, premium.js, validate.js) + schema.sql + wrangler.toml
worker/worker-bundle.js                              the same Worker as ONE file, for pasting into the Cloudflare dashboard (rebuild: node tools/bundle_worker.mjs)
templates/                                           CSV and JSON upload templates
tests/                                               automated tests (node tests/test_*.mjs)
tools/sim_load.mjs                                   load estimate for N students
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

## Upgrading from 1.1.x
Copy the new files over the old ones, then run `node setup.mjs` again (it is safe to repeat; the schema only adds tables) or, on the dashboard path, run the new `worker/schema.sql` in the D1 console and paste the new `worker/worker-bundle.js` into the Worker. Raise nothing by hand: `VERSION`/`sw.js` are already 1.2.0.

## Load budget (Cloudflare free plan)
Limits (checked on Cloudflare's pages in December 2026, they can change): Workers Free = 100,000 requests/day, 10 ms CPU per request; D1 Free = 5 million rows read/day, 100,000 rows written/day, 5 GB storage.
Design that keeps usage low: `/api/bootstrap` returns settings and the bank manifest in one call (cached 60 s in memory, 5 minutes in the browser, ETag/304); question and explanation chunks are fetched once per browser by content hash and cached for a year; usage pings are one row per day; sync is at most one write per student every 10 minutes.
`node tools/sim_load.mjs 1000` counts what 1,000 students do in a day against the real Worker code: about **5.4 Worker requests and 6.5 database statements per student**, i.e. ~5,400 requests (5% of the daily limit) and ~6,500 statements. This is a **calculated estimate from a simulation, not a measurement on real Cloudflare**; real use depends on how often students come back and clear their cache.

## Tests
`node tests/test_importer.mjs` (28 checks), `test_worker.mjs` (42), `test_gate.mjs` (18), `test_merge.mjs` (12). They use Node's built-in SQLite in place of D1 and a fake Google key, so they need no network. They do not prove anything about real Google, real Cloudflare or real ad networks.

## Customizing
- **Texts**: edit them in the admin (লেখা পরিবর্তন). New text in code: wrap it in `t("…")` (see `js/texts.js`) and run `python3 tools/build_texts.py`.
- **Exam pattern**: `EXAM` in `js/config.js` or the admin. Default: 100 Q, 60 min, 0.25 negative, pass 40, split Bio 30 / Chem 25 / Phy 20 / Eng 15 / GK 10. This is an assumption; check the latest official circular.
- **Formula notes**: `data/notes.json`.

## Privacy and security
Without login, student progress, notes and bookmarks are in the browser only (`localStorage`, prefix `mpb:`). With login and cloud sync (Premium), a copy is stored in the database under the student's Google account and is removed when the account is deleted. Usage counters are off by default and, when on, store only daily totals (no IDs). The Worker signs admin tokens (12 h), limits failed logins (5 per 15 min) and reports, and only accepts admin writes with the token. Never put the password in a file or in chat.

## Troubleshooting
Blank page: check Pages and that `index.html` is at the repo root. Admin can't connect: `API_BASE` and `ALLOWED_ORIGIN` (exactly `https://user.github.io`, no path). Old version after an update: raise `VERSION` in `sw.js`. Login locked: wait 15 minutes.
