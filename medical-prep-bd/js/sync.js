/* Cloud sync for signed-in students: ONE row per student on the Worker.
   Progress stays in localStorage as before. The row is written at most once every 10 minutes (and when the page is closed), only if something changed.
   The merge never loses data: bookmarks and mistakes are joined, counters take the larger value, the newest answer wins. */
import { api, S, premiumOn, benefitOn } from "./data.js";
import { store, hooks } from "./store.js";
import { ent } from "./ent.js";
import { mergeProgress } from "./merge.js";
export { mergeProgress };

export const SYNC_KEYS = ["stats", "days", "bookmarks", "learned", "asked", "srs", "qnotes", "history", "last"];
const EVERY = 10 * 60 * 1000;
let dirty = false, applying = false, timer = null, base = 0, running = false;

export function allowed() {
  if (!ent.loggedIn()) return false;
  if (!premiumOn()) return true;
  return ent.can("cloudSync") || S.settings.syncFree === "true" || !benefitOn("cloudSync");
}

/* ---------- packing: gzip + base64 keeps even a year of answers under the 150 KB limit ---------- */
async function pack(obj) {
  const text = JSON.stringify(obj);
  if (typeof CompressionStream === "undefined") return JSON.stringify({ v: 1, raw: text });
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return JSON.stringify({ v: 1, z: btoa(bin) });
}
export async function unpack(text) {
  if (!text) return {};
  const o = JSON.parse(text);
  if (o.raw) return JSON.parse(o.raw);
  if (!o.z) return {};
  const bin = atob(o.z), buf = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

const collect = () => { const o = {}; for (const k of SYNC_KEYS) o[k] = store.read(k, null); o.goal = (store.read("prefs", {}) || {}).goal; o.examDate = (store.read("prefs", {}) || {}).examDate; return o; };
function applyLocal(m) {
  applying = true;
  try {
    for (const k of SYNC_KEYS) if (m[k] != null) store.write(k, m[k]);
    const p = store.read("prefs", {}) || {};
    const patch = {}; if (m.goal && !p.goal) patch.goal = m.goal; if (m.examDate && !p.examDate) patch.examDate = m.examDate;
    if (Object.keys(patch).length) store.write("prefs", { ...p, ...patch });
  } finally { applying = false; }
}

/* ---------- talking to the Worker ---------- */
const getBase = () => Number(store.read("sync-base", 0)) || 0;
async function pull() {
  const r = await api("/api/sync", { user: true, timeout: 10000 });
  return { remote: r.data ? await unpack(r.data) : {}, at: r.at || 0 };
}
async function push(local, keepalive = false) {
  const body = JSON.stringify({ data: await pack(local), base });
  if (keepalive && body.length > 60000) return false; // browsers allow only ~64 KB while a page closes; it will go next visit
  const url = (await import("./config.js")).CONFIG.API_BASE.replace(/\/+$/, "") + "/api/sync";
  const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: "Bearer " + ent.token() }, body, keepalive });
  const data = await res.json().catch(() => ({}));
  if (res.ok) { base = data.at; store.write("sync-base", base); store.write("sync-last", Date.now()); dirty = false; return true; }
  if (res.status === 409) { const e = new Error("sync_conflict"); e.data = data; throw e; }
  const e = new Error(data.error || "http_" + res.status); e.status = res.status; throw e;
}

/** pull, merge, apply, and push back if the merge differs from the server copy. Safe to call any time. */
export async function syncNow(keepalive = false) {
  if (running || !allowed()) return false;
  running = true;
  try {
    for (let tries = 0; tries < 3; tries++) {
      const { remote, at } = await pull();
      base = at;
      const merged = mergeProgress(collect(), remote);
      applyLocal(merged);
      try { await push(collect(), keepalive); return true; }
      catch (e) { if (e.message !== "sync_conflict") throw e; /* someone saved in between: loop and merge again */ }
    }
    return false;
  } catch { return false; } finally { running = false; }
}
export async function afterLogin() { base = 0; await syncNow(); start(); }

export function start() {
  if (!allowed()) return;
  base = getBase();
  hooks.write = (key) => { if (!applying && SYNC_KEYS.includes(key)) { dirty = true; schedule(); } };
  schedule();
}
function schedule() {
  if (timer || !dirty) return;
  const wait = Math.max(5000, EVERY - (Date.now() - (Number(store.read("sync-last", 0)) || 0)));
  timer = setTimeout(async () => { timer = null; if (dirty) await syncNow(); }, wait);
}
/** page is closing: send what changed (only if there is something new) */
export function flush(closing = false) {
  if (!dirty || !allowed()) return;
  push(collect(), closing).catch(() => {});
}
export function stop() { hooks.write = null; dirty = false; clearTimeout(timer); timer = null; base = 0; for (const k of ["sync-base", "sync-last"]) store.write(k, 0); }
export const status = () => ({ allowed: allowed(), dirty, last: Number(store.read("sync-last", 0)) || 0 });
