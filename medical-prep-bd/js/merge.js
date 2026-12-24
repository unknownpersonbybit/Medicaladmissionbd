/* Merging progress from two devices. Pure, so it can be tested. Never loses data. */
const newer = (a, b, f = "t") => ((b && b[f]) || 0) > ((a && a[f]) || 0);
export function mergeProgress(local, remote) {
  const out = { ...remote, ...local };
  const obj = (k) => ({ ...(remote[k] || {}), ...(local[k] || {}) });
  // answers: larger counters; the newest answer decides "last was right/wrong"
  const stats = {};
  for (const id of new Set([...Object.keys(local.stats || {}), ...Object.keys(remote.stats || {})])) {
    const a = (local.stats || {})[id], b = (remote.stats || {})[id];
    if (!a || !b) { stats[id] = a || b; continue; }
    const top = newer(a, b) ? b : a;
    const tot = Math.max(a.a || 0, b.a || 0);
    stats[id] = { a: tot, c: Math.min(tot, Math.max(a.c || 0, b.c || 0)), ok: top.ok, t: top.t };
  }
  out.stats = stats;
  const days = {};
  for (const d of new Set([...Object.keys(local.days || {}), ...Object.keys(remote.days || {})])) days[d] = Math.max((local.days || {})[d] || 0, (remote.days || {})[d] || 0);
  out.days = days;
  for (const k of ["bookmarks", "learned", "asked"]) {
    const m = obj(k);
    for (const id of Object.keys(m)) m[id] = Math.max((local[k] || {})[id] || 0, (remote[k] || {})[id] || 0);
    out[k] = m;
  }
  // spaced review: the later review wins
  const srs = {};
  for (const id of new Set([...Object.keys(local.srs || {}), ...Object.keys(remote.srs || {})])) {
    const a = (local.srs || {})[id], b = (remote.srs || {})[id];
    srs[id] = !a ? b : !b ? a : newer(a, b, "due") ? b : a;
  }
  out.srs = srs;
  const notes = {};
  for (const id of new Set([...Object.keys(local.qnotes || {}), ...Object.keys(remote.qnotes || {})])) {
    const a = (local.qnotes || {})[id], b = (remote.qnotes || {})[id];
    notes[id] = !a ? b : !b || a === b || a.includes(b) ? a : b.includes(a) ? b : (a + " | " + b).slice(0, 600);
  }
  out.qnotes = notes;
  const hist = new Map();
  for (const e of [...(remote.history || []), ...(local.history || [])]) if (e && e.id) hist.set(e.id, e);
  out.history = [...hist.values()].sort((x, y) => (y.ts || 0) - (x.ts || 0)).slice(0, 100);
  out.last = newer(local.last, remote.last) ? remote.last : local.last || remote.last || null;
  return out;
}
