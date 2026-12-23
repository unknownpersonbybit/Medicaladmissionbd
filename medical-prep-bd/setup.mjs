#!/usr/bin/env node
/**
 * One-command setup for the Cloudflare side of the site.
 *
 *   node setup.mjs              interactive setup (safe to run again)
 *   node setup.mjs --dry-run    show what would happen, no network, no file changes
 *   node setup.mjs --help
 *
 * What it does:
 *   1. logs you in to Cloudflare (browser opens once)
 *   2. creates the D1 database "mcq-db" and creates its tables (worker/schema.sql)
 *   3. writes the database id and your site address into worker/wrangler.toml
 *   4. deploys the Worker, then sets ADMIN_PASSWORD and TOKEN_SECRET as Worker secrets
 *   5. writes the Worker address into js/config.js (API_BASE)
 *
 * The admin password is typed hidden, piped straight to Cloudflare through stdin and is never
 * written to a file, a command line or the screen. Needs Node.js 18 or newer, no npm packages.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { randomBytes } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKER_DIR = path.join(ROOT, "worker");
const TOML = path.join(WORKER_DIR, "wrangler.toml");
const CONFIG = path.join(ROOT, "js", "config.js");
const DB_NAME = "mcq-db";
const PLACEHOLDER_ID = "PASTE-YOUR-DATABASE-ID-HERE";
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/* ------------------------------------------------------------------ pure helpers (exported for tests) */

export const stripAnsi = (s) => String(s).replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");

/** Replace every secret value in a text by *** (used before printing any command output). */
export function redact(text, secrets = []) {
  let out = String(text);
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join("***");
  return out;
}

export const isPlaceholderId = (id) => !id || !UUID_RE.test(id) || id.includes("PASTE");

/** Database id from `wrangler d1 create` output (a toml snippet, or a sentence containing the uuid). */
export function parseDatabaseId(output) {
  const text = stripAnsi(output);
  const m = text.match(/database_id\s*[=:]\s*"?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (m) return m[1].toLowerCase();
  const any = text.match(UUID_RE);
  return any ? any[0].toLowerCase() : null;
}

/** Find a database by name in `wrangler d1 list --json` output, or in the plain table form. */
export function parseDatabaseList(output, name = DB_NAME) {
  const text = stripAnsi(output);
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start >= 0 && end > start) {
    try {
      const arr = JSON.parse(text.slice(start, end + 1));
      const hit = arr.find((d) => d && d.name === name);
      if (hit) return String(hit.uuid || hit.id || "").toLowerCase() || null;
    } catch { /* fall through to text */ }
  }
  for (const line of text.split(/\r?\n/)) {
    if (line.includes(name)) { const m = line.match(UUID_RE); if (m) return m[0].toLowerCase(); }
  }
  return null;
}

/** The first https://....workers.dev address in the output of `wrangler deploy`. */
export function parseWorkerUrl(output) {
  const m = stripAnsi(output).match(/https:\/\/[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.workers\.dev/i);
  return m ? m[0].toLowerCase() : null;
}

/** Account name + id pairs from the table printed by `wrangler whoami`. */
export function parseAccounts(output) {
  const out = [];
  const re = /[│|]\s*([^│|\n]+?)\s*[│|]\s*([0-9a-f]{32})\s*[│|]/gi;
  let m;
  while ((m = re.exec(stripAnsi(output)))) out.push({ name: m[1], id: m[2].toLowerCase() });
  return out;
}

/**
 * Turn what the user typed into one or more site origins.
 *   "fahim"                       -> https://fahim.github.io
 *   "fahim.github.io"             -> https://fahim.github.io
 *   "https://mysite.com/path/"    -> https://mysite.com
 *   "a, https://b.com"            -> https://a.github.io,https://b.com
 * Returns null when nothing usable was typed.
 */
export function normalizeOrigins(input) {
  const parts = String(input || "").split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    let o = null;
    if (/^https?:\/\//i.test(p)) {
      try { const u = new URL(p); o = u.origin.toLowerCase(); } catch { o = null; }
    } else if (/^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(p)) {
      o = `https://${p.toLowerCase()}.github.io`; // a plain GitHub username
    } else if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(p)) {
      o = `https://${p.toLowerCase()}`;
    }
    if (!o) return null;
    if (!out.includes(o)) out.push(o);
  }
  return out.length ? out.join(",") : null;
}

/** Put the database id and allowed origin into wrangler.toml text. Everything else is left alone. */
export function patchToml(src, { databaseId, origin }) {
  let out = src;
  if (databaseId) {
    if (!UUID_RE.test(databaseId)) throw new Error("bad database id");
    out = out.replace(/^(\s*database_id\s*=\s*)"[^"]*"/m, (_, a) => `${a}"${databaseId}"`);
  }
  if (origin) {
    if (/["\n\r\\]/.test(origin)) throw new Error("bad origin");
    out = out.replace(/^(\s*ALLOWED_ORIGIN\s*=\s*)"[^"]*"/m, (_, a) => `${a}"${origin}"`);
  }
  return out;
}

/** Put the Worker address into js/config.js (API_BASE). */
export function patchConfig(src, url) {
  if (!/^https:\/\/[^\s"'\\]+$/.test(url)) throw new Error("bad worker url");
  const clean = url.replace(/\/+$/, "");
  return src.replace(/(API_BASE\s*:\s*)(["'])[^"']*\2/, (_, a) => `${a}"${clean}"`);
}

export function readTomlValue(src, key) {
  const m = src.match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`, "m"));
  return m ? m[1] : "";
}

/* ------------------------------------------------------------------ running wrangler */

const IS_WIN = process.platform === "win32";

function realRunner(args, { cwd = ROOT, input, inherit = false } = {}) {
  const base = ["--yes", "wrangler@3", ...args];
  const opts = {
    cwd, input, encoding: "utf8", maxBuffer: 20 * 1024 * 1024,
    stdio: inherit ? ["inherit", "inherit", "inherit"] : [input != null ? "pipe" : "ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", FORCE_COLOR: "0", NO_COLOR: "1" },
  };
  // On Windows npx is a .cmd file and needs a shell. Arguments here never contain spaces or secrets.
  const r = IS_WIN ? spawnSync("npx " + base.join(" "), { ...opts, shell: true }) : spawnSync("npx", base, opts);
  return { status: r.status == null ? 1 : r.status, out: stripAnsi((r.stdout || "") + (r.stderr || "")), error: r.error };
}

const FAKE_UUID = "00000000-0000-4000-8000-00000000d1d1";
function fakeRunner(args) {
  const line = "[dry-run] npx --yes wrangler@3 " + args.join(" ");
  const secretName = args[0] === "secret" && args[1] === "put" ? args[2] : null;
  console.log(secretName ? line + "   (value would be piped through stdin, hidden)" : line);
  const cmd = args.join(" ");
  if (cmd.startsWith("whoami")) return { status: 0, out: "You are logged in with an OAuth Token, associated with the email demo@example.com.\n│ Account Name │ Account ID │\n│ Demo account │ 0123456789abcdef0123456789abcdef │\n" };
  if (cmd.startsWith("d1 create")) return { status: 0, out: `Successfully created DB '${DB_NAME}'\n\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "${DB_NAME}"\ndatabase_id = "${FAKE_UUID}"\n` };
  if (cmd.startsWith("d1 list")) return { status: 0, out: JSON.stringify([{ uuid: FAKE_UUID, name: DB_NAME }]) };
  if (cmd.startsWith("d1 execute")) return { status: 0, out: "Executed 9 commands" };
  if (cmd.startsWith("deploy")) return { status: 0, out: "Deployed mcq-prep-api triggers\n  https://mcq-prep-api.demo.workers.dev\n" };
  if (secretName) return { status: 0, out: `Success! Uploaded secret ${secretName}` };
  return { status: 0, out: "" };
}

/* ------------------------------------------------------------------ terminal input (works typed or piped) */

function makeIO() {
  const queue = [], waiters = [];
  let closed = false, muted = false;
  const sink = new Writable({ write(chunk, _enc, cb) { if (!muted) process.stdout.write(chunk); cb(); } });
  const rl = createInterface({ input: process.stdin, output: sink, terminal: !!process.stdin.isTTY });
  rl.on("line", (l) => (waiters.length ? waiters.shift()(l) : queue.push(l)));
  rl.on("close", () => { closed = true; while (waiters.length) waiters.shift()(null); });
  rl.on("SIGINT", () => { process.stdout.write("\n"); process.exit(130); });
  const next = () => new Promise((res) => { if (queue.length) res(queue.shift()); else if (closed) res(null); else waiters.push(res); });
  return {
    async ask(question, { hidden = false } = {}) {
      process.stdout.write(question);
      muted = hidden;
      const line = await next();
      muted = false;
      if (hidden) process.stdout.write("\n");
      if (line == null) throw new Error("Input ended before all questions were answered.");
      return line;
    },
    pause: () => rl.pause(),
    resume: () => rl.resume(),
    close: () => rl.close(),
  };
}

/* ------------------------------------------------------------------ main */

const HELP = `Medical prep site: Cloudflare setup

  node setup.mjs                interactive setup (safe to run again)
  node setup.mjs --dry-run      print every step without touching Cloudflare or your files
  node setup.mjs --dry-run --write-patches
                                dry run, but still write worker/wrangler.toml and js/config.js
  node setup.mjs --help

Needs Node.js 18+. The first run opens your browser once to log in to Cloudflare.
`;

const say = (s = "") => console.log(s);
const step = (n, total, s) => say(`\n[${n}/${total}] ${s}`);
const indent = (t) => String(t).trim().split(/\r?\n/).map((l) => "    " + l).join("\n");

class Stop extends Error {}
const fail = (msg) => { throw new Stop(msg); };

export async function main(argv = process.argv.slice(2)) {
  const flags = new Set(argv);
  if (flags.has("--help") || flags.has("-h")) { say(HELP); return 0; }
  const dry = flags.has("--dry-run");
  const writePatches = !dry || flags.has("--write-patches");
  const run = dry ? fakeRunner : realRunner;
  const secretsInUse = [];

  const major = Number(process.versions.node.split(".")[0]);
  if (major < 18) { console.error(`Node.js 18 or newer is needed (you have ${process.versions.node}). Get the LTS version from https://nodejs.org`); return 1; }
  for (const f of [TOML, path.join(WORKER_DIR, "schema.sql"), path.join(WORKER_DIR, "index.js"), CONFIG]) {
    if (!existsSync(f)) { console.error("Missing file: " + path.relative(ROOT, f) + ". Run this script from the project folder."); return 1; }
  }

  say("Medical prep site: Cloudflare setup" + (dry ? "  (DRY RUN: nothing is sent or changed)" : ""));
  say("Your password stays on this computer and goes straight to Cloudflare. It is never saved in a file.");

  const io = makeIO();
  try {
    /* ---- questions first, so the long part can run without waiting for you ---- */
    let toml = readFileSync(TOML, "utf8");
    const currentOrigin = readTomlValue(toml, "ALLOWED_ORIGIN");
    const originIsDefault = !currentOrigin || currentOrigin.includes("YOUR-GITHUB-USERNAME");
    let origin = null;
    while (!origin) {
      const hint = originIsDefault ? "" : ` [Enter = keep ${currentOrigin}]`;
      const a = (await io.ask(`\nYour GitHub username (or your full site address, e.g. https://example.com)${hint}: `)).trim();
      if (!a && !originIsDefault) { origin = currentOrigin; break; }
      origin = normalizeOrigins(a);
      if (!origin) say("  That does not look right. Type just your GitHub username, for example: fahim");
    }
    say("  Site address allowed to use the admin API: " + origin);

    let password = null;
    const existingId = readTomlValue(toml, "database_id");
    const firstRun = isPlaceholderId(existingId);
    const doPassword = firstRun || /^y/i.test((await io.ask("\nSet or reset the admin password now? (answer n only if you already set it earlier) [y/N]: ")).trim());
    if (doPassword) {
      for (;;) {
        const p1 = await io.ask("\nChoose an admin password (at least 8 characters, typing is hidden): ", { hidden: true });
        if (p1.length < 8) { say("  Too short. Use at least 8 characters."); continue; }
        if (p1 !== p1.trim()) { say("  Please do not start or end the password with a space."); continue; }
        const p2 = await io.ask("Type it again: ", { hidden: true });
        if (p1 !== p2) { say("  The two passwords are different. Try again."); continue; }
        password = p1;
        break;
      }
      secretsInUse.push(password);
    }
    const tokenSecret = doPassword ? randomBytes(32).toString("base64url") : null;
    if (tokenSecret) secretsInUse.push(tokenSecret);

    const TOTAL = 7;

    /* ---- 1. Cloudflare login ---- */
    step(1, TOTAL, "Cloudflare login");
    let who = run(["whoami"]);
    const loggedOut = (r) => r.status !== 0 || /not authenticated|not logged in|you are not/i.test(r.out);
    if (loggedOut(who)) {
      say("  Not logged in yet. Your browser will open: click Allow, then come back here.");
      io.pause();
      const lr = run(["login"], { inherit: true });
      io.resume();
      if (lr.status !== 0) fail("Cloudflare login did not finish. Run the script again.");
      who = run(["whoami"]);
      if (loggedOut(who)) fail("Still not logged in. If you use an API token, set CLOUDFLARE_API_TOKEN and run again.");
    } else say("  Already logged in.");
    const accounts = parseAccounts(who.out);
    if (accounts.length > 1 && !process.env.CLOUDFLARE_ACCOUNT_ID) {
      say("  You have more than one Cloudflare account:");
      accounts.forEach((a, i) => say(`    ${i + 1}. ${a.name}`));
      let pick = 0;
      while (!pick) {
        const n = Number((await io.ask("  Which one should host the site? Type its number: ")).trim());
        if (Number.isInteger(n) && n >= 1 && n <= accounts.length) pick = n;
      }
      process.env.CLOUDFLARE_ACCOUNT_ID = accounts[pick - 1].id;
    }

    /* ---- 2. database ---- */
    step(2, TOTAL, `Database "${DB_NAME}"`);
    let dbId = isPlaceholderId(existingId) ? null : existingId;
    if (dbId) say("  Reusing the database id already in worker/wrangler.toml.");
    else {
      const cr = run(["d1", "create", DB_NAME]);
      if (cr.status === 0) dbId = parseDatabaseId(cr.out);
      else if (/already exists/i.test(cr.out)) {
        say("  A database with this name already exists. Looking it up.");
        const lr = run(["d1", "list", "--json"]);
        dbId = lr.status === 0 ? parseDatabaseList(lr.out, DB_NAME) : null;
      } else fail("Could not create the database:\n" + indent(redact(cr.out, secretsInUse)));
      if (!dbId) {
        say("  Could not read the database id automatically.");
        say("  Open https://dash.cloudflare.com, go to Storage & Databases, then D1, open mcq-db and copy its ID.");
        for (;;) { const a = (await io.ask("  Paste the database ID: ")).trim(); if (UUID_RE.test(a)) { dbId = a.toLowerCase(); break; } say("  That is not a valid ID (it looks like 8-4-4-4-12 letters and digits)."); }
      }
      say("  Database id: " + dbId);
    }

    /* ---- 3. wrangler.toml ---- */
    step(3, TOTAL, "Saving the database id and site address in worker/wrangler.toml");
    const patchedToml = patchToml(toml, { databaseId: dbId, origin });
    if (writePatches) { if (patchedToml !== toml) writeFileSync(TOML, patchedToml); say("  Done."); }
    else say("  [dry-run] would set database_id = " + dbId + " and ALLOWED_ORIGIN = " + origin);
    toml = patchedToml;

    /* ---- 4. tables ---- */
    step(4, TOTAL, "Creating the tables");
    if (dry && !writePatches) say("  (the real run uses worker/wrangler.toml with the id above)");
    const ex = run(["d1", "execute", DB_NAME, "--remote", "--file=schema.sql", "--yes"], { cwd: WORKER_DIR });
    if (ex.status !== 0) fail("Creating the tables failed:\n" + indent(redact(ex.out, secretsInUse)));
    say("  Done.");

    /* ---- 5. deploy ---- */
    step(5, TOTAL, "Deploying the Worker");
    const dp = run(["deploy"], { cwd: WORKER_DIR });
    if (dp.status !== 0) fail("Deploy failed:\n" + indent(redact(dp.out, secretsInUse)));
    let workerUrl = parseWorkerUrl(dp.out);
    if (!workerUrl) {
      say("  Deployed, but the address was not printed. Find it in the Cloudflare dashboard: Workers & Pages, mcq-prep-api.");
      for (;;) { const a = (await io.ask("  Paste the Worker address (https://....workers.dev): ")).trim().replace(/\/+$/, ""); if (/^https:\/\/\S+$/.test(a)) { workerUrl = a; break; } }
    }
    say("  Worker address: " + workerUrl);

    /* ---- 6. secrets ---- */
    step(6, TOTAL, "Saving the admin password in Cloudflare");
    if (!doPassword) say("  Skipped. The password you set earlier is unchanged.");
    else {
      for (const [name, value] of [["ADMIN_PASSWORD", password], ["TOKEN_SECRET", tokenSecret]]) {
        // the value goes through stdin only: not on the command line, not in a file, not on screen
        const r = dry ? run(["secret", "put", name]) : run(["secret", "put", name], { cwd: WORKER_DIR, input: value });
        if (r.status !== 0) fail(`Could not save ${name}:\n` + indent(redact(r.out, secretsInUse)));
        say("  Saved " + name + ".");
      }
    }

    /* ---- 7. site config ---- */
    step(7, TOTAL, "Telling the website where the Worker is (js/config.js)");
    const cfg = readFileSync(CONFIG, "utf8");
    const patchedCfg = patchConfig(cfg, workerUrl);
    if (!/API_BASE\s*:\s*"https:/.test(patchedCfg)) fail("Could not find API_BASE in js/config.js. Open it and set API_BASE to " + workerUrl + " by hand.");
    if (writePatches) { if (patchedCfg !== cfg) writeFileSync(CONFIG, patchedCfg); say("  Done."); }
    else say(`  [dry-run] would set API_BASE to ${workerUrl}`);

    if (!dry) {
      say("\nChecking that the Worker answers...");
      let ok = false;
      for (let i = 0; i < 5 && !ok; i++) {
        try { const r = await fetch(workerUrl + "/api/health", { signal: AbortSignal.timeout(8000) }); ok = r.ok && (await r.json()).ok === true; } catch { /* new workers.dev addresses can take a few seconds */ }
        if (!ok) await new Promise((r) => setTimeout(r, 3000));
      }
      say(ok ? "  The Worker is live." : "  No answer yet. A brand new address can take a minute. Open " + workerUrl + "/api/health later; it should show {\"ok\":true}.");
    }

    say("\n==================== Finished ====================");
    say("Worker address : " + workerUrl);
    say("Allowed origin : " + origin);
    say("\nWhat is left:");
    say("  1. Upload the project to GitHub (with git: git add -A && git commit -m \"setup\" && git push)");
    say("  2. GitHub repo: Settings, Pages, Deploy from a branch, main, / (root), Save");
    const site = origin.split(",")[0];
    say(`  3. Open ${site}/<repo-name>/#/admin and sign in with the password you chose`);
    say("\nThe password is not stored anywhere on this computer. To change it later: run this script again and answer y.");
    return 0;
  } catch (e) {
    if (e instanceof Stop) { console.error("\nStopped: " + redact(e.message, secretsInUse)); return 1; }
    console.error("\nUnexpected problem: " + redact(e && e.message ? e.message : String(e), secretsInUse));
    return 1;
  } finally {
    io.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
