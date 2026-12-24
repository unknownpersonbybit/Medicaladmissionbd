export let passed = 0, failed = 0;
export function ok(cond, msg) { if (cond) passed++; else { failed++; console.log("  FAIL:", msg); } }
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
export function eq(a, b, msg) { const A = stable(a), B = stable(b); if (A === B) passed++; else { failed++; console.log("  FAIL:", msg, "\n    got     ", A, "\n    expected", B); } }
export const summary = () => { console.log(`${passed} passed, ${failed} failed`); if (failed) process.exitCode = 1; };
