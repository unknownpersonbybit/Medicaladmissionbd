/* Everything a student does is saved in this browser only (localStorage). No account, no server. */
import { todayKey } from "./util.js";

const PREFIX = "mpb:";
const mem = {};
const cache = {};

function read(key, def) {
  if (key in cache) return cache[key];
  let v = def;
  try { const raw = localStorage.getItem(PREFIX + key); if (raw != null) v = JSON.parse(raw); } catch { if (key in mem) v = mem[key]; }
  cache[key] = v;
  return v;
}
export const hooks = { write: null }; // js/sync.js listens here to know when progress changed
function write(key, val) {
  cache[key] = val;
  if (hooks.write) { try { hooks.write(key); } catch {} }
  try { localStorage.setItem(PREFIX + key, JSON.stringify(val)); } catch { mem[key] = val; }
}
export const store = { read, write };

/* ---------- settings ---------- */
export const prefs = {
  get: () => ({ theme: "auto", font: 1, goal: 20, examDate: "", ...read("prefs", {}) }),
  set: (patch) => write("prefs", { ...prefs.get(), ...patch }),
};

/* ---------- per-question stats ---------- */
export const stats = {
  all: () => read("stats", {}),
  get: (id) => read("stats", {})[id],
  record(id, correct) {
    const s = read("stats", {});
    const o = s[id] || { a: 0, c: 0 };
    s[id] = { a: o.a + 1, c: o.c + (correct ? 1 : 0), ok: correct ? 1 : 0, t: Date.now() };
    write("stats", s);
    srs.update(id, correct);
    // daily activity log (streak + goal)
    const days = read("days", {});
    const k = todayKey();
    days[k] = (days[k] || 0) + 1;
    write("days", days);
  },
};
export const days = {
  all: () => read("days", {}),
  today: () => read("days", {})[todayKey()] || 0,
  streak() {
    const d = read("days", {});
    let n = 0;
    const cur = new Date();
    if (!d[todayKey(cur)]) cur.setDate(cur.getDate() - 1); // today not started yet: count from yesterday
    while (d[todayKey(cur)]) { n++; cur.setDate(cur.getDate() - 1); }
    return n;
  },
};

/* ---------- spaced repetition: a question you got right comes back after 1, 3, 7, 16, 35 days; a wrong one is due at once ---------- */
const DAY = 86400000, GAPS = [0, 1, 3, 7, 16, 35];
export const srs = {
  all: () => read("srs", {}),
  update(id, correct) {
    const m = { ...read("srs", {}) };
    const box = correct ? Math.min(5, ((m[id] && m[id].b) || 0) + 1) : 0;
    m[id] = { b: box, due: Date.now() + GAPS[box] * DAY };
    write("srs", m);
  },
  due() {
    const now = Date.now();
    return Object.entries(read("srs", {})).filter(([, v]) => v.due <= now).sort((a, b) => a[1].due - b[1].due).map(([id]) => id);
  },
};

/* ---------- personal notes on a question, and "please explain" requests already sent ---------- */
export const qnotes = {
  all: () => read("qnotes", {}),
  get: (id) => read("qnotes", {})[id] || "",
  set(id, text) { const m = { ...read("qnotes", {}) }; const v = String(text).trim().slice(0, 600); if (v) m[id] = v; else delete m[id]; write("qnotes", m); },
};
/* ---------- where the student studied last (for "continue") ---------- */
export const lastStudy = {
  get: () => read("last", null),
  set: (v) => write("last", { ...v, t: Date.now() }),
};

/* ---------- bookmarks and learned ---------- */
function setStore(name) {
  return {
    all: () => read(name, {}),
    has: (id) => !!read(name, {})[id],
    toggle(id) { const m = { ...read(name, {}) }; if (m[id]) delete m[id]; else m[id] = Date.now(); write(name, m); return !!m[id]; },
    remove(id) { const m = { ...read(name, {}) }; delete m[id]; write(name, m); },
  };
}
export const bookmarks = setStore("bookmarks");
export const learned = setStore("learned");
export const asked = setStore("asked");

/* ---------- mistakes: questions whose last attempt was wrong ---------- */
export const mistakes = {
  ids: () => Object.entries(read("stats", {})).filter(([, v]) => v.ok === 0).map(([k]) => k),
};

/* ---------- test history ---------- */
export const history = {
  all: () => read("history", []),
  add(entry, snapshot) {
    const list = [entry, ...read("history", [])].slice(0, 100);
    write("history", list);
    const snaps = read("snaps", {});
    snaps[entry.id] = snapshot;
    // keep only the 8 newest snapshots (they hold full question text)
    const keep = list.slice(0, 8).map((e) => e.id);
    for (const k of Object.keys(snaps)) if (!keep.includes(k)) delete snaps[k];
    write("snaps", snaps);
  },
  snap: (id) => read("snaps", {})[id],
};

/* ---------- exam in progress (so a refresh does not lose it) ---------- */
export const liveExam = {
  get: () => read("live", null),
  set: (e) => write("live", e),
  clear: () => write("live", null),
};

/* ---------- daily challenge ---------- */
export const daily = {
  get: () => { const d = read("daily", null); return d && d.date === todayKey() ? d : null; },
  set: (d) => write("daily", d),
};

/* ---------- backup ---------- */
const KEYS = ["prefs", "stats", "days", "bookmarks", "learned", "history", "snaps", "daily", "srs", "qnotes", "asked", "last"];
export function exportAll() {
  const out = { app: "mpb", version: 1, savedAt: new Date().toISOString() };
  for (const k of KEYS) out[k] = read(k, null);
  return JSON.stringify(out);
}
export function importAll(text) {
  const d = JSON.parse(text);
  if (!d || d.app !== "mpb") throw new Error("not_backup");
  for (const k of KEYS) if (d[k] != null) write(k, d[k]);
}
export function resetAll() {
  for (const k of [...KEYS, "live"]) { delete cache[k]; try { localStorage.removeItem(PREFIX + k); } catch {} delete mem[k]; }
}
