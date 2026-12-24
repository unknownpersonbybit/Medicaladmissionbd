/* Load estimate: simulates N students for one day against the real Worker code (with Node's SQLite standing in for D1)
   and counts Worker requests and database statements, so they can be compared with Cloudflare's free-tier limits.
   Run:  node tools/sim_load.mjs [students]      (default 1000)
   It is a count, not a speed test, and it does not touch any real Cloudflare account. */
import * as L from "../tests/lib.mjs";
const N = Number(process.argv[2]) || 1000;
const env = L.makeEnv();
const admin = await L.adminToken(env);
await L.setSettings(env, admin, { loginOn: "true", premiumOn: "true", googleClientId: L.CLIENT_ID, plans: JSON.stringify(L.PLANS), methods: JSON.stringify(L.METHODS), eventsOn: "true" });
// a realistic bank: 3 subjects x 1,500 explanations (3 chunks each)
for (const subject of ["biology", "chemistry", "physics"]) {
  for (let part = 0; part < 6; part++) {
    const rows = Array.from({ length: 250 }, (_, i) => ({ act: "expl", n: part * 250 + i + 1, e: "ব্যাখ্যা ".repeat(30), ref: "সূত্র", st: "draft", free: i % 10 === 0 }));
    // explanation-only rows need no question, so the Worker accepts them as long as the serial exists in the GitHub file (the Worker does not know that file)
    await L.call(env, "POST", "/api/admin/import", { token: admin, body: { key: subject + part, seq: 0, subject, mode: "new", rights: true, total: 250, name: "sim", rows } });
  }
}
let requests = 0; const by = {};
const count = (res, tag) => { requests++; by[tag] = (by[tag] || 0) + 1; return res; };
const boot0 = await L.call(env, "GET", "/api/bootstrap"); const etag = boot0.headers.get("etag");
const hashes = {}; for (const [s, v] of Object.entries(boot0.data.bank.x)) hashes[s] = v.chunks;
env.DB.reset(); requests = 0; Object.keys(by).forEach((k) => delete by[k]);
let loggedIn = 0, synced = 0;
for (let u = 0; u < N; u++) {
  // one visit: first-time browsers download the bootstrap, then the explanation chunks of the subjects they open (browser cache keeps them for a year)
  count(await L.call(env, "GET", "/api/bootstrap", { raw: true, headers: u % 3 ? { "If-None-Match": etag } : {} }), "bootstrap");
  count(await L.call(env, "GET", "/api/overrides?v=0", { raw: true }), "overrides");
  const subs = Object.keys(hashes).slice(0, 1 + (u % 3));
  const newBrowser = u % 4 === 0;
  if (newBrowser) for (const s of subs) for (const [idx, h] of Object.entries(hashes[s])) count(await L.call(env, "GET", `/api/bank/x/${s}/${idx}?h=${h}`, { raw: true }), "chunk");
  count(await L.call(env, "POST", "/api/ping", { body: { event: "visit" }, raw: true }), "ping");
  if (u % 10 < 3) { // 30% sign in
    loggedIn++;
    const r = await L.loginStudent(env, { sub: "g" + u, email: `s${u}@example.com` }, { deviceId: "dev-" + String(u).padStart(8, "0"), label: "ফোন" }); count(r, "login");
    count(await L.call(env, "GET", "/api/me", { token: r.data.token, raw: true }), "me");
    if (u % 10 === 0) { synced++; for (let k = 0; k < 3; k++) count(await L.call(env, "PUT", "/api/sync", { token: r.data.token, body: { data: "{}", base: 0 }, raw: true }), "sync"); }
  }
}
const log = env.DB.log;
const writes = log.filter((q) => /^(INSERT|UPDATE|DELETE|REPLACE)/i.test(q)).length, reads = log.length - writes;
console.log(`Students: ${N}   (signed in: ${loggedIn}, with cloud sync: ${synced})`);
console.log(`Worker requests: ${requests}   (${(requests / N).toFixed(1)} per student)   free limit 100,000 per day`);
console.log("  by kind:", JSON.stringify(by));
console.log(`D1 statements: ${log.length}  (reads ${reads}, writes ${writes})`);
console.log(`  rough upper bound of rows read: ${reads * 50}   free limit 5,000,000 per day;  writes: ${writes * 3}   free limit 100,000 per day`);
