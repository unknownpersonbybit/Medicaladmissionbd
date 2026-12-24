/* Which questions are free. Pure functions (no DOM, no network) so they can be tested on their own.
   cfg = {on, all, mode: "first"|"marked"|"mixed", per: {subject: N}, total: N|null}   (set in admin: ফ্রি প্রশ্ন সীমা)
   Rules: only clean questions count; the free set is chosen by serial number (never random), so it never changes day to day,
   and raising N only adds more questions: progress on the old ones stays. */

/** how many free questions each subject gets */
export function quotas(cfg, subjects, pattern) {
  const out = {};
  const per = cfg.per || {};
  const keys = subjects.map((s) => s.key);
  for (const k of keys) if (per[k] != null && per[k] !== "") out[k] = Math.max(0, Number(per[k]) || 0);
  if (cfg.total != null && cfg.total !== "") {
    // a single total is split by the exam pattern (e.g. biology 30 : chemistry 25 ...). Subjects that have their own number keep it.
    const rest = keys.filter((k) => !(k in out));
    let budget = Math.max(0, Number(cfg.total) - keys.filter((k) => k in out).reduce((a, k) => a + out[k], 0));
    const w = rest.map((k) => Math.max(0, Number((pattern.split || {})[k]) || 0));
    const sum = w.reduce((a, b) => a + b, 0) || rest.length;
    const raw = rest.map((k, i) => (budget * (sum === rest.length && !w.some(Boolean) ? 1 : w[i])) / sum);
    const base = raw.map(Math.floor);
    let left = budget - base.reduce((a, b) => a + b, 0);
    raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left > 0) { base[i]++; left--; } });
    rest.forEach((k, i) => { out[k] = base[i]; });
  }
  return out;
}

/** marks q.free on every question of one subject. `list` = all questions of the subject, `isClean(q)` = can a student see it at all. */
export function markFree(list, quota, cfg, isClean) {
  const clean = list.filter(isClean).sort((a, b) => a.n - b.n);
  for (const q of list) q.free = false;
  if (cfg.all) { for (const q of clean) q.free = true; return; }
  const mode = cfg.mode || "first";
  const marked = clean.filter((q) => q.freeMark);
  if (mode === "marked") { for (const q of marked) q.free = true; return; }
  const n = quota == null ? 0 : quota;
  if (mode === "mixed") {
    for (const q of marked) q.free = true;
    let need = Math.max(0, n - marked.length);
    for (const q of clean) { if (need <= 0) break; if (!q.free) { q.free = true; need--; } }
    return;
  }
  clean.slice(0, n).forEach((q) => { q.free = true; });
}
