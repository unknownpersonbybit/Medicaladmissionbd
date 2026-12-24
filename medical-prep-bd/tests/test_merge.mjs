import { mergeProgress } from "../js/merge.js";
import { ok, eq, summary } from "./lib_min.mjs";
const A = { stats: { "b-1": { a: 3, c: 2, ok: 1, t: 100 }, "b-2": { a: 1, c: 0, ok: 0, t: 50 } }, days: { "2026-12-01": 5 }, bookmarks: { "b-1": 10 }, learned: {}, srs: { "b-1": { b: 2, due: 500 } }, qnotes: { "b-1": "আমার নোট" }, history: [{ id: "x1", ts: 5 }], last: { t: 5, k: "bio" } };
const B = { stats: { "b-1": { a: 5, c: 2, ok: 0, t: 200 }, "b-3": { a: 1, c: 1, ok: 1, t: 10 } }, days: { "2026-12-01": 9, "2026-12-02": 2 }, bookmarks: { "b-9": 20 }, srs: { "b-1": { b: 0, due: 900 } }, qnotes: { "b-1": "অন্য নোট", "b-4": "চার" }, history: [{ id: "x2", ts: 9 }, { id: "x1", ts: 5 }], last: { t: 9, k: "chem" } };
const m = mergeProgress(A, B);
eq(m.stats["b-1"], { a: 5, c: 2, ok: 0, t: 200 }, "larger counters, newest answer decides ok");
ok(m.stats["b-2"] && m.stats["b-3"], "answers only on one device are kept");
eq(m.days, { "2026-12-01": 9, "2026-12-02": 2 }, "daily counts take the larger");
eq(Object.keys(m.bookmarks).sort(), ["b-1", "b-9"], "bookmarks are joined");
eq(m.srs["b-1"], { b: 0, due: 900 }, "the later review wins");
ok(m.qnotes["b-1"].includes("আমার নোট") && m.qnotes["b-1"].includes("অন্য নোট") && m.qnotes["b-4"] === "চার", "notes from both devices are kept");
eq(m.history.map((e) => e.id), ["x2", "x1"], "history is joined without duplicates, newest first");
eq(m.last, { t: 9, k: "chem" }, "newest 'continue' wins");
// merging twice changes nothing (so a retry cannot corrupt data)
eq(mergeProgress(m, B), m, "idempotent: merge(merge(a,b), b) = merge(a,b)");
eq(mergeProgress(m, A), m, "idempotent with the other side too");
eq(mergeProgress({}, B).stats, B.stats, "a new device with nothing gets everything");
eq(mergeProgress(A, {}).stats, A.stats, "an empty server copy loses nothing");
summary();
