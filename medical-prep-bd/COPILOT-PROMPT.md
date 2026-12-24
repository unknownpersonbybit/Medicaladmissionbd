# GitHub Copilot দিয়ে এক প্রম্পটে সেটআপ

## কীভাবে ব্যবহার করবেন (বাংলায়)

1. https://code.visualstudio.com থেকে **VS Code** ইনস্টল করুন এবং https://nodejs.org থেকে **Node.js (LTS)** ইনস্টল করুন। GitHub অ্যাকাউন্টে VS Code-এ সাইন ইন করুন (Copilot চালু থাকতে হবে)।
2. `medical-prep-bd.zip` আনজিপ করুন। VS Code-এ **File → Open Folder** দিয়ে `medical-prep-bd` ফোল্ডারটি খুলুন।
3. **Copilot Chat** খুলুন (উপরে চ্যাট আইকন বা `Ctrl+Alt+I`)। নিচে মোড বেছে নিন: **Agent**।
4. নিচের বক্সের পুরো লেখা কপি করে চ্যাটে পেস্ট করে Enter চাপুন।
5. Copilot টার্মিনালে কমান্ড চালাবে। ঘটনাক্রমে দুটি জিনিস আপনাকে করতে হবে:
   - Cloudflare লগইন: ব্রাউজার খুলবে, আপনি লগইন করে **Allow** চাপবেন।
   - **অ্যাডমিন পাসওয়ার্ড**: টার্মিনালে নিজে টাইপ করবেন (টাইপ করার সময় কিছু দেখা যাবে না)। এটি Copilot-কে বা চ্যাটে বলবেন না।
6. কমান্ড চালানোর অনুমতি চাইলে **Allow / Continue** চাপুন।
7. শেষে Copilot দুটি ঠিকানা দেবে: আপনার সাইট এবং অ্যাডমিন প্যানেল (`…/#/admin`)।

Copilot ভুল করলে বা আটকে গেলে `SETUP-GUIDE-BN.md` ফাইলের হাতে-কলমে পদ্ধতি অনুসরণ করুন।

---

## প্রম্পট (কপি করুন)

````text
You are setting up a finished static website project that is already open in this workspace. Work in agent mode, run the terminal commands yourself, and keep your messages short and in simple English (the user is not a developer). Do NOT redesign or rewrite the project: it is complete and tested. Your job is only deployment.

WHAT THE PROJECT IS
- A static Bangla medical-admission MCQ site (index.html, js/, css/, data/ ...) meant for GitHub Pages.
- A Cloudflare Worker + D1 database in worker/ (admin panel backend).
- A ready-made one-command setup script: setup.mjs (Node 18+, no npm packages). Read setup.mjs and SETUP-GUIDE-BN.md once before you start so you know what it does.

HARD RULES
1. NEVER ask the user to paste the admin password into the chat, NEVER write it into any file, command line, commit, log or message. The user types it themselves in the terminal when setup.mjs asks. If a tool shows it, redact it.
2. Do not modify anything in data/ or source-data/. Do not run tools/build_data.py or tools/build_texts.py.
3. Do not disable security checks, TLS verification, CORS (ALLOWED_ORIGIN) or the admin login. Do not commit secrets, .env files, .wrangler/ or node_modules/.
4. If any command fails, stop and show the user the exact error text and one suggested fix. Do not loop through random fixes more than twice.
5. Ask before anything destructive (deleting a repository, force-push, resetting git history).

STEPS
1. Check tools: run `node --version` (need 18+), `git --version`, and `gh --version` (GitHub CLI is optional). If Node or git is missing, tell the user exactly what to install and wait.
2. Ask the user ONE question: "What is your GitHub username, and what should the repository be called? (default: medical-prep)". Nothing else.
3. Cloudflare setup: tell the user "A browser window will open to log in to Cloudflare, and then the terminal will ask you to type an admin password. Type it yourself there; do not tell me." Then run `node setup.mjs` in the integrated terminal in the project root and let the user answer its prompts (GitHub username = the one from step 2; the script asks the password itself). Wait for "Finished". Confirm that:
   - worker/wrangler.toml now has a real database_id (a UUID) and ALLOWED_ORIGIN = https://<username>.github.io
   - js/config.js now has API_BASE set to the https://....workers.dev address the script printed.
4. Git and GitHub:
   - If this folder is not a git repository: `git init`, `git branch -M main`.
   - Make sure a .gitignore exists containing at least: node_modules/, .wrangler/, .env, .dev.vars
   - `git add -A`, `git commit -m "Medical prep site"`.
   - If `gh` is installed and logged in (`gh auth status`): `gh repo create <username>/<repo> --public --source=. --remote=origin --push`. Otherwise tell the user to create an empty PUBLIC repository named <repo> at https://github.com/new (no README), then run `git remote add origin https://github.com/<username>/<repo>.git` and `git push -u origin main` (ask them to sign in when Git asks).
5. GitHub Pages: if `gh` works, run `gh api -X POST repos/<username>/<repo>/pages -f "source[branch]=main" -f "source[path]=/"` (if Pages already exists, that is fine). Otherwise give the user these clicks: repository Settings -> Pages -> Source: Deploy from a branch -> main -> / (root) -> Save.
6. Wait for the deployment (check every 20 seconds for up to 5 minutes): `https://<username>.github.io/<repo>/` should answer HTTP 200.
7. Verify and report:
   - GET https://<username>.github.io/<repo>/data/manifest.json returns JSON with 5 subjects.
   - GET <worker address>/api/health returns {"ok":true}.
   - GET <worker address>/api/bootstrap returns JSON with "settings" and "bank" (settings may be empty).
   Print the final result as:
     Site:  https://<username>.github.io/<repo>/
     Admin: https://<username>.github.io/<repo>/#/admin
     Worker: <worker address>
   and a 5-line checklist telling the user what to do next in the admin panel: set logo and developer photo (সাইট সেটিংস), set the exam date, fix the flagged questions (প্রশ্ন সম্পাদনা), upload questions with explanations from ONE file (প্রশ্ন ও ব্যাখ্যা আপলোড), turn on Google login and Premium only if wanted (প্রিমিয়াম ও লগইন; both are OFF by default and need the Google steps in SETUP-GUIDE-BN.md), add ads only if wanted (বিজ্ঞাপন), and download a backup (ডেটা ও ব্যাকআপ).

FINISH by telling the user, in Bangla and in two sentences, that the site is live, and that the 2,514 questions marked "যাচাই বাকি" stay hidden from students until they are fixed or confirmed in the admin panel, and that answers should be checked by a teacher.
````

---

## নোট
- এই প্রম্পট শুধু **ডিপ্লয়** করে। প্রশ্ন ঠিক করা, লোগো বসানো, বিজ্ঞাপন, লেখা বদলানো, প্রশ্ন ও ব্যাখ্যা আপলোড সব অ্যাডমিন প্যানেল থেকে হবে। গুগল লগইন ও প্রিমিয়াম ডিফল্টে বন্ধ; চালু করতে `SETUP-GUIDE-BN.md`-এর “গুগল লগইন ও প্রিমিয়াম” অংশ দেখুন।
- Cloudflare লগইন ও পাসওয়ার্ড টাইপ করা Copilot আপনার হয়ে করতে পারে না। এটা নিরাপত্তার জন্যই।
- `gh` (GitHub CLI) থাকলে ধাপ আরও স্বয়ংক্রিয় হয়: https://cli.github.com
