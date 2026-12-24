import { quotas, markFree } from "../js/gate.js";
import { ok, eq, summary } from "./lib_min.mjs";
const subjects = ["biology", "chemistry", "physics", "english", "gk"].map((key) => ({ key }));
const pattern = { split: { biology: 30, chemistry: 25, physics: 20, english: 15, gk: 10 } };
const mk = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ n: i + 1, bad: false, ...extra }));
const clean = (q) => !q.bad;

// total split by exam pattern
let q = quotas({ total: 100 }, subjects, pattern);
eq(q, { biology: 30, chemistry: 25, physics: 20, english: 15, gk: 10 }, "100 splits as 30/25/20/15/10");
q = quotas({ total: 50 }, subjects, pattern);
eq(Object.values(q).reduce((a, b) => a + b, 0), 50, "split always sums to the total");
eq(q, { biology: 15, chemistry: 13, physics: 10, english: 7, gk: 5 }, "largest remainder rounding: " + JSON.stringify(q));
q = quotas({ total: 7 }, subjects, pattern);
eq(Object.values(q).reduce((a, b) => a + b, 0), 7, "tiny total still sums");
q = quotas({ total: 0 }, subjects, pattern); eq(Object.values(q), [0, 0, 0, 0, 0], "zero = nothing free");
q = quotas({ per: { biology: 40 }, total: 60 }, subjects, pattern);
eq(q.biology, 40, "a per-subject number wins over the split"); eq(Object.values(q).reduce((a, b) => a + b, 0), 60, "the rest of the total goes to the other subjects");
q = quotas({ per: { biology: 5, gk: "" } }, subjects, pattern); eq(q, { biology: 5 }, "subjects with no number get none unless a total is set");

// first-N by serial, clean only, stable
let list = mk(100); list[2].bad = true; list[5].bad = true;
markFree(list, 10, { mode: "first" }, clean);
eq(list.filter((x) => x.free).map((x) => x.n), [1, 2, 4, 5, 7, 8, 9, 10, 11, 12], "first 10 CLEAN questions by serial (flagged ones skipped)");
markFree(list, 10, { mode: "first" }, clean);
eq(list.filter((x) => x.free).length, 10, "same answer the second time (stable, no reshuffle)");
const before = new Set(list.filter((x) => x.free).map((x) => x.n));
markFree(list, 20, { mode: "first" }, clean);
ok([...before].every((n) => list.find((x) => x.n === n).free), "raising N keeps every question that was free");
eq(list.filter((x) => x.free).length, 20, "…and adds up to the new N");
markFree(list, 0, { mode: "first" }, clean); eq(list.filter((x) => x.free).length, 0, "N = 0 locks everything");
markFree(list, 0, { all: true }, clean); eq(list.filter((x) => x.free).length, 98, "'সব ফ্রি' frees all clean questions");

// marked / mixed
list = mk(60); [50, 51, 3].forEach((n) => { list[n - 1].freeMark = true; });
markFree(list, 5, { mode: "marked" }, clean);
eq(list.filter((x) => x.free).map((x) => x.n), [3, 50, 51], "marked mode: only the marked ones");
markFree(list, 5, { mode: "mixed" }, clean);
eq(list.filter((x) => x.free).map((x) => x.n), [1, 2, 3, 50, 51], "mixed: marked first, then fill by serial up to N");
markFree(list, 2, { mode: "mixed" }, clean);
eq(list.filter((x) => x.free).map((x) => x.n), [3, 50, 51], "mixed: if marked already exceed N, only marked");
list[2].bad = true; markFree(list, 5, { mode: "marked" }, clean);
eq(list.filter((x) => x.free).map((x) => x.n), [50, 51], "a flagged question is never free even if marked");
summary();
