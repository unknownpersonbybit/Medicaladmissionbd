/* Loads the question files from GitHub, merges the admin's fixes from the Cloudflare Worker, and decides what students may see. */
import { CONFIG } from "./config.js";
import { norm, LETTERS } from "./util.js";
import { store } from "./store.js";
import { t, setTexts, parseTexts } from "./texts.js";
import { ent } from "./ent.js";
import { quotas, markFree } from "./gate.js";

export const S = { manifest: null, subjects: {}, overrides: {}, settings: {}, apiOn: !!CONFIG.API_BASE, apiOk: false, ovVersion: 0, bank: { q: {}, x: {} }, expl: {}, xlocked: new Set(), xdone: new Set() };

/* ---------------- Worker API ---------------- */
const TOKEN_KEY = "mpb-admin-token";
export const adminToken = {
  get: () => { try { const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || "null"); return t && t.exp * 1000 > Date.now() ? t.token : null; } catch { return null; } },
  set: (token, exp) => { try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp })); } catch {} },
  clear: () => { try { sessionStorage.removeItem(TOKEN_KEY); } catch {} },
};

export async function api(path, { method = "GET", body, admin = false, user = false, timeout = 8000, noStore = false } = {}) {
  if (!CONFIG.API_BASE) throw new Error("no_api");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (admin) headers.Authorization = "Bearer " + (adminToken.get() || "");
    else if (user && ent.token()) headers.Authorization = "Bearer " + ent.token();
    const res = await fetch(CONFIG.API_BASE.replace(/\/+$/, "") + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctl.signal, cache: noStore ? "no-store" : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || "http_" + res.status); e.status = res.status; e.data = data; throw e; }
    return data;
  } finally { clearTimeout(timer); }
}

/* ---------------- boot ---------------- */
export async function boot() {
  const mf = await (await fetch(CONFIG.DATA_BASE + "manifest.json", { cache: "no-cache" })).json();
  S.manifest = mf;
  for (const m of mf.subjects) S.subjects[m.key] = { meta: m, list: null, byId: new Map(), loading: null };
  if (S.apiOn) await loadRemote();
}

export async function loadRemote() {
  const cachedPub = store.read("remote-pub", null), cachedOv = store.read("remote-ov", null);
  if (cachedPub) { S.settings = cachedPub.settings || {}; S.bank = cachedPub.bank || S.bank; setTexts(parseTexts(S.settings.texts)); }
  if (cachedOv) { S.overrides = cachedOv.items || {}; S.ovVersion = cachedOv.version || 0; }
  try {
    // ONE call: settings, ads, plans, payment methods, benefits, free limit and the bank manifest (cached 5 minutes, ETag)
    const pub = await api("/api/bootstrap", { timeout: 4500 });
    S.settings = pub.settings || {};
    S.bank = pub.bank || { q: {}, x: {} };
    setTexts(parseTexts(S.settings.texts));
    store.write("remote-pub", pub);
    if (pub.version !== S.ovVersion || !cachedOv) {
      const ov = await api("/api/overrides?v=" + (cachedOv ? S.ovVersion : 0), { timeout: 6000 });
      if (!ov.unchanged) { S.overrides = ov.items || {}; S.ovVersion = ov.version; store.write("remote-ov", ov); }
    }
    S.apiOk = true;
  } catch { S.apiOk = false; }
}

/* ---------------- settings with defaults ---------------- */
export function setting(key, fallback) {
  const v = S.settings[key];
  return v == null || v === "" ? fallback : v;
}
export function brand() {
  return {
    name: setting("brandName", CONFIG.BRAND.name),
    tagline: setting("tagline", CONFIG.BRAND.tagline),
    logo: setting("logo", "assets/logo.svg"),
  };
}
export function developer() {
  return {
    name: setting("devName", CONFIG.DEVELOPER.name),
    bio: setting("devBio", CONFIG.DEVELOPER.bio),
    photo: setting("devPhoto", "assets/developer.svg"),
    telegram: setting("telegram", CONFIG.DEVELOPER.telegram),
    facebook: setting("facebook", CONFIG.DEVELOPER.facebook),
  };
}
export function examPattern() {
  let p = { ...CONFIG.EXAM, split: { ...CONFIG.EXAM.split } };
  try {
    const o = JSON.parse(S.settings.examPattern || "null");
    if (o && typeof o === "object") p = { ...p, ...o, split: { ...p.split, ...(o.split || {}) } };
  } catch {}
  return p;
}
/* ---------------- login, Premium and the free limit ---------------- */
const flag = (key, fallback) => { const v = S.settings[key]; return v === "true" ? true : v === "false" ? false : fallback; };
export const loginOn = () => S.apiOn && flag("loginOn", CONFIG.LOGIN_ENABLED) && !!(S.settings.googleClientId || "").trim();
export const premiumOn = () => S.apiOn && loginOn() && flag("premiumOn", CONFIG.PREMIUM_ENABLED);
export const googleClientId = () => (S.settings.googleClientId || "").trim();
export function jsonSetting(key, fallback) {
  try { const v = JSON.parse(S.settings[key] || "null"); return v == null ? fallback : v; } catch { return fallback; }
}
export function freeConfig() {
  const c = { on: false, all: false, mode: "first", per: {}, total: null, ...jsonSetting("free", {}) };
  if (!S.apiOn && CONFIG.SOFT_FREE_LIMIT > 0) return { on: true, all: false, mode: "first", per: {}, total: CONFIG.SOFT_FREE_LIMIT, soft: true };
  return c;
}
/** is this benefit advertised (a row in the admin benefits table)? A benefit that is not advertised is not enforced either. */
export function benefitOn(flag) {
  const list = jsonSetting("benefits", null);
  if (!Array.isArray(list) || !list.length) return true;
  const r = list.find((b) => b.flag === flag);
  return !!r && r.on !== false;
}
/** is this Premium feature locked for the student right now? (never when Premium is switched off) */
export const featureLocked = (flag) => premiumOn() && benefitOn(flag) && !ent.can(flag);

/** is anything locked for this student right now? */
export function gateOn() {
  const c = freeConfig();
  if (!c.on || c.all) return false;
  if (!c.soft && !premiumOn()) return false;
  return !ent.can("allQuestions");
}
function recomputeFree(key) {
  const sub = S.subjects[key];
  if (!sub || !sub.list) return;
  const cfg = freeConfig();
  const subjects = S.manifest.subjects;
  const q = quotas(cfg, subjects, examPattern());
  markFree(sub.list, q[key], cfg, (x) => baseVisible(x, "test"));
}
export function recomputeAllFree() { for (const k of subjectKeys()) recomputeFree(k); }
window.addEventListener("mpb:ent", () => { S.xdone = new Set(); S.expl = {}; S.xlocked = new Set(); });

export function adsConfig() {
  if (ent.can("noAds")) return { on: false, slots: {}, interstitial: { everyMin: 10, skipSec: 5, perTest: true }, practiceEvery: 0, premium: true };
  const d = { on: false, slots: {}, interstitial: { everyMin: 10, skipSec: 5, perTest: true }, practiceEvery: 0 };
  try { const o = JSON.parse(S.settings.ads || "null"); if (o && typeof o === "object") return { ...d, ...o, interstitial: { ...d.interstitial, ...(o.interstitial || {}) }, slots: { ...(o.slots || {}) } }; } catch {}
  return d;
}
export function examDate() {
  const v = setting("examDate", "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return { date: v, label: setting("examDateLabel", "") };
}
/** Anonymous usage counter (only when the admin switched it on). Never sends anything about the student. */
export function ping(name) {
  if (!S.apiOn || setting("eventsOn", "") !== "true") return;
  try { fetch(CONFIG.API_BASE.replace(/\/+$/, "") + "/api/ping", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ e: name }), keepalive: true }).catch(() => {}); } catch {}
}
export const suspectPolicy = () => setting("suspectPolicy", CONFIG.SUSPECT_POLICY);

/* ---------------- subjects ---------------- */
export const subjectKeys = () => S.manifest.subjects.map((m) => m.key);
export const subjectName = (key) => (S.subjects[key] ? t(S.subjects[key].meta.name) : key);
export const subjectStyle = (key) => CONFIG.SUBJECT_STYLE[key] || CONFIG.SUBJECT_STYLE.other;

const CROSS_REF = /(^|[\s,(])(ক|খ|গ|ঘ)([\s,.)]|$)|উপরের সব|উপরের কোনো|কোনোটিই নয়|সবগুলোই সঠিক|none of (the )?(above|these)|all of (the )?(above|these)|\bboth (a|b|c|d)\b/i;

function build(key, row, lang) {
  const q = {
    id: `${key}-${row.i}`, key, n: row.i, set: Math.ceil(row.i / CONFIG.SET_SIZE), lang,
    q: row.q, o: row.o.slice(), a: row.a, f: row.f || [], x: row.x || "", e: row.e || "", admin: !!row.admin, free: true, freeMark: !!row.free,
  };
  q.orig = { q: q.q, o: q.o.slice(), a: q.a, f: q.f.slice(), e: q.e };
  q.noShuffle = q.o.some((t) => CROSS_REF.test(t));
  applyOverride(q, S.overrides[q.id]);
  return q;
}

export function applyOverride(q, ov) {
  if (!ov) { q.fixed = false; q.hidden = false; if (!q.admin) q.freeMark = false; return q; }
  if (!q.admin || ov.free != null) q.freeMark = !!ov.free;
  if (ov.q != null) q.q = ov.q;
  if (ov.o != null) q.o = ov.o.slice();
  if (ov.a != null) q.a = ov.a;
  if (ov.e != null) q.e = ov.e;
  q.hidden = !!ov.hidden;
  q.fixed = ov.q != null || ov.o != null || ov.a != null || !!ov.verified || !!ov.added;
  if (q.fixed) q.f = []; // an admin has looked at it
  q.noShuffle = q.o.some((t) => CROSS_REF.test(t));
  return q;
}

export function loadSubject(key) {
  const sub = S.subjects[key];
  if (!sub) return Promise.resolve([]);
  if (sub.list) return Promise.resolve(sub.list);
  if (!sub.loading) {
    sub.loading = fetch(CONFIG.DATA_BASE + sub.meta.file).then((r) => { if (!r.ok) throw new Error("load_" + key); return r.json(); }).then((rows) => {
      sub.list = rows.filter((r) => r && typeof r.q === "string" && Array.isArray(r.o) && r.o.length === 4 && Number.isInteger(r.a) && r.a >= 0 && r.a < 4).map((r) => build(key, r, sub.meta.lang));
      for (const q of sub.list) { sub.byId.set(q.id, q); q._s = norm(q.q + " " + q.o.join(" ")); }
      // questions the admin added from the panel (they live in the database, not in the GitHub files)
      for (const [id, ov] of Object.entries(S.overrides)) if (ov && ov.added && ov.k === key) addAdminQuestion(id, ov);
      return loadAddedChunks(key, sub);
    }).then((list) => { recomputeFree(key); return loadExplanations(key).then(() => list); }).catch((e) => { sub.loading = null; throw e; });
  }
  return sub.loading;
}
export const loadAll = () => Promise.all(subjectKeys().map(loadSubject));

/* ---------------- explanations (free ones for everybody, the rest only with Premium; the Worker decides) ---------------- */
const PRIVATE_CACHE = "mpb-private";
export const clearPrivateCaches = () => { try { caches.delete(PRIVATE_CACHE); } catch {} S.xdone = new Set(); S.expl = {}; S.xlocked = new Set(); };
export async function loadExplanations(key) {
  const info = S.bank && S.bank.x && S.bank.x[key];
  if (!info || !S.apiOn) return;
  const prem = ent.can("explanations");
  await Promise.all(Object.entries(info.chunks).map(async ([idx, hash]) => {
    const mark = `${key}:${idx}:${hash}:${prem ? 1 : 0}`;
    if (S.xdone.has(mark)) return;
    const path = `/api/bank/x/${key}/${idx}?h=${hash}${prem ? "&m=p" : ""}`;
    try {
      let d = null;
      if (prem && "caches" in window) { // Premium copies are private to this device and removed when the student logs out
        const c = await caches.open(PRIVATE_CACHE), hit = await c.match(path);
        if (hit) d = await hit.json();
        else { d = await api(path, { user: true, noStore: true, timeout: 12000 }); await c.put(path, new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } })); }
      } else d = await api(path, { user: prem, noStore: prem, timeout: 9000 });
      for (const [n, v] of Object.entries(d.items || {})) S.expl[`${key}-${n}`] = v;
      for (const n of d.locked || []) S.xlocked.add(`${key}-${n}`);
      S.xdone.add(mark);
    } catch { /* offline or not signed in any more: the legacy free explanation (if any) still works */ }
  }));
}
/** explanation for a question id: {t, r, s: "reviewed"|"draft"|"", rv, free} | {locked: true} | null */
export function explFor(id, legacy = "") {
  const x = S.expl[id];
  if (x && x.t) return { t: x.t, r: x.r || "", s: x.s || "draft", rv: x.rv || "", free: !!x.f };
  if (legacy) return { t: legacy, r: "", s: "", rv: "", free: true };
  if (S.xlocked.has(id)) return { locked: true };
  return null;
}
/** how many questions have a ready explanation (numbers from the manifest, no text) */
export function explCoverage() {
  let n = 0, free = 0, reviewed = 0;
  for (const v of Object.values((S.bank && S.bank.x) || {})) { n += v.n || 0; free += v.free || 0; reviewed += v.reviewed || 0; }
  return { n, free, reviewed };
}

/** questions the admin uploaded from the panel (kept in the database in chunks of 500, public) */
async function loadAddedChunks(key, sub) {
  const info = S.bank && S.bank.q && S.bank.q[key];
  if (!info || !S.apiOn) return sub.list;
  await Promise.all(Object.entries(info.chunks).map(async ([idx, hash]) => {
    try {
      const d = await api(`/api/bank/q/${key}/${idx}?h=${hash}`, { timeout: 9000 });
      for (const [n, it] of Object.entries(d.items || {})) {
        const id = `${key}-${n}`;
        if (sub.byId.has(id) || !it || !Array.isArray(it.o)) continue;
        const q = build(key, { i: Number(n), q: it.q, o: it.o, a: it.a, f: it.f || [], free: !!it.free, admin: true }, sub.meta.lang);
        q._s = norm(q.q + " " + q.o.join(" "));
        sub.list.push(q); sub.byId.set(id, q);
      }
    } catch { /* offline: the browser keeps the chunks it already downloaded */ }
  }));
  sub.list.sort((a, b) => a.n - b.n);
  return sub.list;
}

/** Put an admin-added question into its subject list (no-op when the GitHub files already contain it). */
export function addAdminQuestion(id, ov) {
  const sub = S.subjects[ov.k];
  if (!sub || !sub.list || sub.byId.has(id)) return sub && sub.byId.get(id);
  const q = build(ov.k, { i: ov.n, q: ov.q, o: ov.o, a: ov.a, e: ov.e, admin: true }, sub.meta.lang);
  q._s = norm(q.q + " " + q.o.join(" "));
  sub.list.push(q); sub.byId.set(q.id, q);
  return q;
}
export function dropAdminQuestion(id) {
  const key = id.split("-")[0], sub = S.subjects[key];
  if (!sub || !sub.list) return;
  const q = sub.byId.get(id);
  if (q && q.admin) { sub.byId.delete(id); sub.list = sub.list.filter((x) => x !== q); }
}

/** Re-apply overrides after the admin saves (keeps the UI in sync without reloading files). */
export function refreshOverride(id) {
  const key = id.split("-")[0];
  const q = S.subjects[key] && S.subjects[key].byId.get(id);
  if (q) { q.f = q.orig.f.slice(); q.e = q.orig.e; q.q = q.orig.q; q.o = q.orig.o.slice(); q.a = q.orig.a; applyOverride(q, S.overrides[id]); }
  return q;
}

export function getQ(id) {
  const key = String(id).split("-")[0];
  return S.subjects[key] ? S.subjects[key].byId.get(id) : undefined;
}

/** May a student see this question, ignoring the free limit? ctx: "learn" | "test" */
export function baseVisible(q, ctx = "test") {
  if (q.hidden) return false;
  if (!q.f.length) return true;
  const p = suspectPolicy();
  return p === "show" || (p === "learn" && ctx === "learn");
}
/** Is it behind the Premium lock for this student? */
export const isLocked = (q) => gateOn() && !q.free;
/** May this student open it now? (clean AND free, or Premium) */
export function visible(q, ctx = "test") { return baseVisible(q, ctx) && !isLocked(q); }
export function pool(key, ctx = "test") {
  const sub = S.subjects[key];
  return sub && sub.list ? sub.list.filter((q) => visible(q, ctx)) : [];
}
/** questions in a subject that exist but are locked for this student */
export function lockedCount(key, ctx = "test") {
  const sub = S.subjects[key];
  return sub && sub.list ? sub.list.filter((q) => baseVisible(q, ctx) && isLocked(q)).length : 0;
}

/** Sets of SET_SIZE questions by serial number. Only sets with at least one question the student may open. */
export function setsOf(key, ctx = "learn") {
  const by = new Map();
  for (const q of pool(key, ctx)) { if (!by.has(q.set)) by.set(q.set, []); by.get(q.set).push(q); }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([n, items]) => ({ n, items }));
}
/** every set with its open and locked question counts (the subject page shows locked sets with a lock) */
export function setsInfo(key, ctx = "learn") {
  const sub = S.subjects[key];
  const by = new Map();
  if (!sub || !sub.list) return [];
  for (const q of sub.list) {
    if (!baseVisible(q, ctx)) continue;
    if (!by.has(q.set)) by.set(q.set, { n: q.set, items: [], locked: 0 });
    const e = by.get(q.set);
    if (isLocked(q)) e.locked++; else e.items.push(q);
  }
  return [...by.values()].sort((a, b) => a.n - b.n);
}

export function counts() {
  let total = 0;
  const per = {};
  for (const m of S.manifest.subjects) {
    const sub = S.subjects[m.key];
    let v;
    if (sub.list) v = sub.list.filter((q) => visible(q, "test")).length; // exact once loaded
    else v = gateOn() ? freeEstimate(m) : m.clean; // from the manifest until the file is loaded
    per[m.key] = v; total += v;
  }
  return { total, per };
}

function freeEstimate(m) {
  const cfg = freeConfig();
  if (cfg.mode === "marked") return 0;
  const q = quotas(cfg, S.manifest.subjects, examPattern());
  return Math.min(m.clean, q[m.key] || 0);
}
/** how many questions exist in total for Premium (manifest numbers until the files are loaded) */
export function totalCounts() {
  let total = 0;
  for (const m of S.manifest.subjects) { const sub = S.subjects[m.key]; total += sub.list ? sub.list.filter((q) => baseVisible(q, "test")).length : m.clean; }
  return total;
}

/** Shuffle a question's options for a test. Returns {q, o, a, k, id} with a = index of the correct option after shuffling. */
export function present(q, rng = Math.random) {
  const idx = [0, 1, 2, 3];
  if (!q.noShuffle) for (let i = 3; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const item = { id: q.id, k: q.key, n: q.n, lang: q.lang, q: q.q, o: idx.map((i) => q.o[i]), a: idx.indexOf(q.a), pick: null, flag: false };
  if (q.e) item.e = q.e;
  return item;
}

export { LETTERS };
