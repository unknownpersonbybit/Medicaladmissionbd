import * as L from "./lib.mjs";
const { ok, eq, call, makeEnv, adminToken, setSettings, loginStudent, googleToken, CLIENT_ID } = L;

async function boot() {
  const env = makeEnv();
  const admin = await adminToken(env);
  const r = await setSettings(env, admin, { loginOn: "true", premiumOn: "true", googleClientId: CLIENT_ID, plans: JSON.stringify(L.PLANS), methods: JSON.stringify(L.METHODS), examDate: "2099-01-01" });
  eq(r.status, 200, "settings saved");
  return { env, admin };
}

console.log("— Phase 1: bootstrap, tokens, Google");
{
  const { env, admin } = await boot();
  const b = await call(env, "GET", "/api/bootstrap");
  eq(b.status, 200, "bootstrap 200");
  ok(b.data.settings.loginOn === "true" && JSON.parse(b.data.settings.plans).length === 3, "bootstrap carries settings and plans");
  ok(b.data.bank && b.data.bank.x && b.data.bank.q, "bootstrap carries the bank manifest");
  eq(b.headers.get("cache-control"), "public, max-age=300", "bootstrap is cacheable for 5 minutes");
  const etag = b.headers.get("etag");
  const b2 = await call(env, "GET", "/api/bootstrap", { headers: { "If-None-Match": etag }, raw: true });
  eq(b2.status, 304, "If-None-Match gives 304");
  env.DB.reset();
  await call(env, "GET", "/api/bootstrap");
  eq(env.DB.log.length, 0, "a second bootstrap within a minute costs zero database queries");
  // an admin write refreshes it
  await setSettings(env, admin, { siteNotice: "নতুন বার্তা" });
  const b3 = await call(env, "GET", "/api/bootstrap");
  eq(b3.data.settings.siteNotice, "নতুন বার্তা", "after a save the new settings are served");

  // Google sign-in
  const good = await loginStudent(env, {}, { deviceId: "dev-00000001", label: "ফোন" });
  eq(good.status, 200, "good Google token signs in");
  ok(good.data.token && good.data.user.email === "a@example.com" && good.data.ent === null, "token, user, no premium yet");
  const bad = async (claims, opts, status, msg) => eq((await call(env, "POST", "/api/auth/google", { body: { credential: await googleToken(claims, opts) } })).status, status, msg);
  await bad({ aud: "other-client" }, {}, 401, "wrong audience refused");
  await bad({ iss: "https://evil.example" }, {}, 401, "wrong issuer refused");
  await bad({ exp: Math.floor(Date.now() / 1000) - 3600 }, {}, 401, "expired token refused");
  await bad({ email_verified: false }, {}, 401, "unverified e-mail refused");
  await bad({}, { key: L.otherKey }, 401, "wrong signature refused");
  await bad({}, { kid: "unknown" }, 401, "unknown key id refused");
  const tampered = (await googleToken()).split(".");
  tampered[1] = Buffer.from(JSON.stringify({ iss: "https://accounts.google.com", aud: CLIENT_ID, sub: "g-1", email: "evil@example.com", email_verified: true, exp: 9999999999 })).toString("base64url");
  eq((await call(env, "POST", "/api/auth/google", { body: { credential: tampered.join(".") } })).status, 401, "edited payload refused");
  const u = await env.DB.prepare("SELECT * FROM users").all();
  eq(u.results.length, 1, "only the good sign-in created a user");
  eq(Object.keys(u.results[0]).sort(), ["banned", "created", "email", "id", "last_login", "name", "picture"], "only sub/email/name/picture are stored");
  // login switch
  await setSettings(env, admin, { loginOn: "false" });
  eq((await loginStudent(env)).status, 403, "login can be switched off");
  await setSettings(env, admin, { loginOn: "true" });

  // student token needs zero database reads
  const { verifyJwt, userFromRequest } = await import("../worker/lib.js");
  const dead = { TOKEN_SECRET: env.TOKEN_SECRET, DB: { prepare() { throw new Error("database was used"); } } };
  const claims = await verifyJwt(dead, good.data.token);
  ok(claims && claims.sub === "g-1", "token verifies with no database at all");
  ok(!(await verifyJwt(dead, good.data.token.slice(0, -2) + "xx")), "forged token refused");
  const adminTok = admin;
  ok(!(await verifyJwt(dead, adminTok)), "an admin token is not a student token");
  eq((await call(env, "GET", "/api/admin/stats", { token: good.data.token })).status, 401, "a student token cannot open the admin API");
  eq((await call(env, "GET", "/api/admin/stats", { token: admin })).status, 200, "admin token works");
}

console.log("— Phase 1: bank chunks (explanations)");
{
  const { env, admin } = await boot();
  const rows = [
    { act: "new", n: 9001, q: "প্রশ্ন এক?", o: ["ক১", "খ১", "গ১", "ঘ১"], a: 0, e: "ব্যাখ্যা এক", ref: "বই ১", free: true, st: "reviewed" },
    { act: "new", n: 9002, q: "প্রশ্ন দুই?", o: ["ক২", "খ২", "গ২", "ঘ২"], a: 1, e: "ব্যাখ্যা দুই", ref: "বই ২", free: false },
    { act: "new", n: 9003, q: "প্রশ্ন তিন?", o: ["ক৩", "খ৩", "গ৩", "ঘ৩"], a: 2 },
  ];
  const imp = await call(env, "POST", "/api/admin/import", { token: admin, body: { subject: "biology", mode: "new", rows, rights: true, key: "k1", total: 3, opts: { reviewer: "ডা. রহমান" } } });
  eq(imp.status, 200, "import accepted");
  eq(imp.data.counts.new, 3, "3 new questions");
  const man = (await call(env, "GET", "/api/bootstrap")).data.bank;
  eq([man.x.biology.n, man.x.biology.free, man.q.biology.n], [2, 1, 3], "manifest counts (no text)");
  ok(!JSON.stringify(man).includes("ব্যাখ্যা এক"), "manifest holds no explanation text");
  const hx = Object.values(man.x.biology.chunks)[0];
  const url = "/api/bank/x/biology/" + Object.keys(man.x.biology.chunks)[0];
  const anon = await call(env, "GET", url + "?h=" + hx);
  eq(Object.keys(anon.data.items), ["9001"], "anonymous sees only the free explanation");
  eq(anon.data.locked, [9002], "…and learns which ids are locked, without text");
  ok(!JSON.stringify(anon.data).includes("ব্যাখ্যা দুই"), "locked text never leaves the Worker");
  ok(/public/.test(anon.headers.get("cache-control")) && /immutable/.test(anon.headers.get("cache-control")), "free response is edge/browser cacheable");
  // a free (no premium) student
  const stu = (await loginStudent(env)).data;
  const free = await call(env, "GET", url, { token: stu.token });
  eq(Object.keys(free.data.items), ["9001"], "free student sees only free items");
  // premium student
  const t = L.makeEnv; // (unused)
  const ord = async (trx, plan = "m1") => call(env, "POST", "/api/orders", { token: stu.token, body: { plan, method: "bkash", sender: "01711111111", trx } });
  const o1 = await ord("ABC123XYZ");
  eq(o1.status, 200, "order created");
  const ap = await call(env, "POST", "/api/admin/orders/" + o1.data.order.id + "/approve", { token: admin });
  eq(ap.status, 200, "approved");
  const me = (await call(env, "GET", "/api/me", { token: stu.token })).data;
  ok(me.ent && me.ent.flags.includes("explanations"), "/api/me returns the new entitlement");
  env.DB.reset();
  const prem = await call(env, "GET", url, { token: me.token });
  eq(Object.keys(prem.data.items).sort(), ["9001", "9002"], "premium student gets every explanation");
  ok(/private/.test(prem.headers.get("cache-control")) && /no-store/.test(prem.headers.get("cache-control")), "premium response is never shared-cached");
  ok(env.DB.log.filter((x) => /FROM bank/.test(x)).length === 1 && env.DB.log.length <= 2, "chunk request = one row read (+ cached settings), session check used no database: " + env.DB.log.length);
  // switching premium off opens everything (site behaves like the old version)
  await setSettings(env, admin, { premiumOn: "false" });
  const open = await call(env, "GET", url, { token: undefined });
  eq(Object.keys(open.data.items).sort(), ["9001", "9002"], "premium switched off: everyone sees all");
}
L.summary();
