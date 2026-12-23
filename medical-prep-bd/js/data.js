/* Loads the question files from GitHub, merges the admin's fixes from the Cloudflare Worker, and decides what students may see. */
import { CONFIG } from "./config.js";
import { norm, LETTERS } from "./util.js";
import { store } from "./store.js";
import { t, setTexts, parseTexts } from "./texts.js";

export const S = { manifest: null, subjects: {}, overrides: {}, settings: {}, apiOn: !!CONFIG.API_BASE, apiOk: false, ovVersion: 0 };

/* ---------------- Worker API ---------------- */
const TOKEN_KEY = "mpb-admin-token";
export const adminToken = {
  get: () => { try { const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || "null"); return t && t.exp * 1000 > Date.now() ? t.token : null; } catch { return null; } },
  set: (token, exp) => { try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp })); } catch {} },
  clear: () => { try { sessionStorage.removeItem(TOKEN_KEY); } catch {} },
};

export async function api(path, { method = "GET", body, admin = false, timeout = 8000 } = {}) {
  if (!CONFIG.API_BASE) throw new Error("no_api");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (admin) headers.Authorization = "Bearer " + (adminToken.get() || "");
    const res = await fetch(CONFIG.API_BASE.replace(/\/+$/, "") + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctl.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || "http_" + res.status); e.status = res.status; throw e; }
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
  if (cachedPub) { S.settings = cachedPub.settings || {}; setTexts(parseTexts(S.settings.texts)); }
  if (cachedOv) { S.overrides = cachedOv.items || {}; S.ovVersion = cachedOv.version || 0; }
  try {
    const pub = await api("/api/public", { timeout: 4500 });
    S.settings = pub.settings || {};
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
export function adsConfig() {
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
    q: row.q, o: row.o.slice(), a: row.a, f: row.f || [], x: row.x || "", e: row.e || "", admin: !!row.admin,
  };
  q.orig = { q: q.q, o: q.o.slice(), a: q.a, f: q.f.slice(), e: q.e };
  q.noShuffle = q.o.some((t) => CROSS_REF.test(t));
  applyOverride(q, S.overrides[q.id]);
  return q;
}

export function applyOverride(q, ov) {
  if (!ov) { q.fixed = false; q.hidden = false; return q; }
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
      return sub.list;
    }).catch((e) => { sub.loading = null; throw e; });
  }
  return sub.loading;
}
export const loadAll = () => Promise.all(subjectKeys().map(loadSubject));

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

/** May a student see this question? ctx: "learn" | "test" */
export function visible(q, ctx = "test") {
  if (q.hidden) return false;
  if (!q.f.length) return true;
  const p = suspectPolicy();
  return p === "show" || (p === "learn" && ctx === "learn");
}
export function pool(key, ctx = "test") {
  const sub = S.subjects[key];
  return sub && sub.list ? sub.list.filter((q) => visible(q, ctx)) : [];
}

/** Sets of SET_SIZE questions by serial number. Returns [{n, items}] with at least one visible question. */
export function setsOf(key, ctx = "learn") {
  const by = new Map();
  for (const q of pool(key, ctx)) { if (!by.has(q.set)) by.set(q.set, []); by.get(q.set).push(q); }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([n, items]) => ({ n, items }));
}

export function counts() {
  let total = 0;
  const per = {};
  for (const m of S.manifest.subjects) {
    const sub = S.subjects[m.key];
    let v;
    if (sub.list) v = sub.list.filter((q) => visible(q, "test")).length; // exact once loaded
    else v = m.clean; // from the manifest until the file is loaded
    per[m.key] = v; total += v;
  }
  return { total, per };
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
