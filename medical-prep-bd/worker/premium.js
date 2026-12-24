/* Login (Google), Premium status, manual-payment orders, coupons, cloud sync, devices and the admin tools for them. */
import { LIFETIME, MAX_PENDING_ORDERS, SYNC_LIMIT, FLAG_KEYS } from "../js/flags.js";
import {
  HttpError, json, now, safeParse, readJson, allSettings, bumpVersion, audit, signJwt, verifyJwt, signAdmin, userFromRequest, tokenHas,
  verifyGoogle, validFlags, fmtBdPhone, benefitOn,
} from "./lib.js";

const SESSION_TTL = 2 * 86400;
const jsonOf = (set, key, d) => safeParse(set[key] || "", d);
const isEmail = (s) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(s);

/* ---------- entitlement ---------- */
const activeEnt = (row) => (row && row.expires > now() ? { planId: row.plan_id || "", flags: validFlags(safeParse(row.flags, [])), expires: row.expires, source: row.source || "" } : null);

async function sessionFor(env, user, entRow) {
  const ent = activeEnt(entRow);
  const t = now();
  const token = await signJwt(env, { sub: user.id, name: user.name || "", picture: user.picture || "", fl: ent ? ent.flags : [], pe: ent ? ent.expires : 0, iat: t, exp: t + SESSION_TTL });
  return { token, exp: t + SESSION_TTL, ent };
}
const publicUser = (u) => ({ name: u.name || "", email: u.email, picture: u.picture || "" });
const orderView = (o) => ({ id: o.id, plan: safeParse(o.plan, {}).name || o.plan_id, amount: o.amount, method: o.method, trx: o.trx_id, status: o.status, reason: o.reason || "", created: o.created, decided: o.decided || 0 });
async function recentOrders(env, userId, limit = 10) {
  const { results } = await env.DB.prepare("SELECT id, plan_id, plan, amount, method, trx_id, status, reason, created, decided FROM orders WHERE user_id=? ORDER BY id DESC LIMIT ?").bind(userId, limit).all();
  return results.map(orderView);
}

/* ---------- sign in ---------- */
export async function googleLogin(request, env) {
  const cfg = await allSettings(env);
  if (cfg.loginOn !== "true") throw new HttpError(403, "login_disabled");
  const body = await readJson(request, 20000);
  const g = await verifyGoogle(env, body.credential, cfg.googleClientId || env.GOOGLE_CLIENT_ID || "");
  const t = now();
  const old = await env.DB.prepare("SELECT id, banned FROM users WHERE id=?").bind(g.sub).first();
  if (old && old.banned) throw new HttpError(403, "banned");
  await env.DB.prepare(
    "INSERT INTO users(id,email,name,picture,created,last_login) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email, name=excluded.name, picture=excluded.picture, last_login=excluded.last_login"
  ).bind(g.sub, g.email, g.name, g.picture, t, t).run();
  // a grant made by e-mail before the first login now belongs to this account
  const pre = await env.DB.prepare("SELECT user_id FROM entitlements WHERE user_id=?").bind("email:" + g.email).first();
  if (pre) {
    const mine = await env.DB.prepare("SELECT user_id FROM entitlements WHERE user_id=?").bind(g.sub).first();
    if (!mine) await env.DB.prepare("UPDATE entitlements SET user_id=? WHERE user_id=?").bind(g.sub, "email:" + g.email).run();
  }
  // device limit is checked only here, at sign-in
  const deviceId = /^[A-Za-z0-9_-]{8,40}$/.test(String(body.deviceId || "")) ? String(body.deviceId) : "";
  const limit = Number(cfg.deviceLimit) || 0;
  if (deviceId) {
    const label = String(body.label || "").slice(0, 60);
    if (limit > 0) {
      const known = await env.DB.prepare("SELECT device_id FROM devices WHERE user_id=? AND device_id=?").bind(g.sub, deviceId).first();
      if (!known) {
        const c = await env.DB.prepare("SELECT COUNT(*) c FROM devices WHERE user_id=?").bind(g.sub).first();
        if (c.c >= limit) {
          const { results } = await env.DB.prepare("SELECT device_id, label, last_seen FROM devices WHERE user_id=? ORDER BY last_seen DESC").bind(g.sub).all();
          const ticket = await signJwt(env, { sub: g.sub, tk: "dev", iat: t, exp: t + 600 });
          throw new HttpError(403, "device_limit", { ticket, devices: results.map((d) => ({ id: d.device_id, label: d.label, last: d.last_seen })), limit });
        }
      }
    }
    await env.DB.prepare("INSERT INTO devices(user_id,device_id,label,last_seen) VALUES(?,?,?,?) ON CONFLICT(user_id,device_id) DO UPDATE SET last_seen=excluded.last_seen, label=excluded.label").bind(g.sub, deviceId, String(body.label || "").slice(0, 60), t).run();
  }
  const user = { id: g.sub, email: g.email, name: g.name, picture: g.picture };
  const entRow = await env.DB.prepare("SELECT * FROM entitlements WHERE user_id=?").bind(g.sub).first();
  const s = await sessionFor(env, user, entRow);
  return json({ ...s, user: publicUser(user), orders: await recentOrders(env, g.sub) });
}

/** after "device limit": remove one of the old devices using the short ticket from the error, then sign in again */
export async function removeDeviceWithTicket(request, env) {
  const body = await readJson(request, 5000);
  const c = await verifyJwt(env, body.ticket);
  if (!c || c.tk !== "dev") throw new HttpError(401, "unauthorized");
  await env.DB.prepare("DELETE FROM devices WHERE user_id=? AND device_id=?").bind(c.sub, String(body.deviceId || "")).run();
  return json({ ok: true });
}

async function requireUser(request, env) {
  const c = await userFromRequest(request, env);
  if (!c) throw new HttpError(401, "login_required");
  return c;
}

/** /api/me: fresh token + account details. The site calls it at most once a day per device, after login and after an order is approved. */
export async function me(request, env, method) {
  const c = await requireUser(request, env);
  if (method === "DELETE") {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM users WHERE id=?").bind(c.sub),
      env.DB.prepare("DELETE FROM entitlements WHERE user_id=?").bind(c.sub),
      env.DB.prepare("DELETE FROM progress WHERE user_id=?").bind(c.sub),
      env.DB.prepare("DELETE FROM devices WHERE user_id=?").bind(c.sub),
      env.DB.prepare("UPDATE orders SET user_id='deleted', email='', sender='', note='' WHERE user_id=?").bind(c.sub), // payment records are kept for accounts, without personal details
    ]);
    return json({ ok: true });
  }
  const user = await env.DB.prepare("SELECT id, email, name, picture, banned FROM users WHERE id=?").bind(c.sub).first();
  if (!user) throw new HttpError(401, "login_required");
  if (user.banned) throw new HttpError(403, "banned");
  const entRow = await env.DB.prepare("SELECT * FROM entitlements WHERE user_id=?").bind(c.sub).first();
  const s = await sessionFor(env, user, entRow);
  const { results } = await env.DB.prepare("SELECT device_id, label, last_seen FROM devices WHERE user_id=? ORDER BY last_seen DESC").bind(c.sub).all();
  return json({ ...s, user: publicUser(user), orders: await recentOrders(env, c.sub, 20), devices: results.map((d) => ({ id: d.device_id, label: d.label, last: d.last_seen })) });
}
export async function removeDevice(request, env, id) {
  const c = await requireUser(request, env);
  await env.DB.prepare("DELETE FROM devices WHERE user_id=? AND device_id=?").bind(c.sub, id).run();
  return json({ ok: true });
}

/* ---------- plans, prices, coupons ---------- */
export function planList(cfg) { return jsonOf(cfg, "plans", []); }
const priceOf = (p) => (Number(p.sale) > 0 && Number(p.sale) < Number(p.price) ? Number(p.sale) : Number(p.price));

function examEnd(cfg) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cfg.examDate || "")) return 0;
  return Math.floor(Date.parse(cfg.examDate + "T23:59:59+06:00") / 1000) || 0;
}
/** when does the plan end if it starts now (0 = not sellable) */
export function planEnd(plan, cfg, from) {
  const d = plan.dur || {};
  if (d.kind === "life") return LIFETIME;
  if (d.kind === "exam") { const e = examEnd(cfg); return e > from ? e : 0; }
  return from + Math.max(1, Number(d.months) || 1) * 30 * 86400;
}

async function couponCheck(env, code, plan, price) {
  code = String(code || "").trim().toUpperCase();
  if (!code) return { code: "", discount: 0 };
  const c = await env.DB.prepare("SELECT * FROM coupons WHERE code=?").bind(code).first();
  if (!c || !c.active) throw new HttpError(400, "coupon_invalid");
  if (c.expires && c.expires < now()) throw new HttpError(400, "coupon_expired");
  const plans = safeParse(c.plans, []);
  if (plans.length && !plans.includes(plan.id)) throw new HttpError(400, "coupon_not_for_plan");
  if (c.max_uses > 0) {
    const used = await env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE coupon=? AND status IN ('pending','approved')").bind(code).first();
    if (used.n >= c.max_uses) throw new HttpError(400, "coupon_used_up");
  }
  const discount = c.kind === "percent" ? Math.floor((price * Math.min(100, c.value)) / 100) : Math.min(price - 1, c.value);
  return { code, discount: Math.max(0, Math.min(price - 1, discount)) };
}
export async function checkCoupon(request, env) {
  await requireUser(request, env);
  const body = await readJson(request, 2000);
  const cfg = await allSettings(env);
  const plan = planList(cfg).find((p) => p.id === body.plan && p.active);
  if (!plan) throw new HttpError(400, "plan_invalid");
  const price = priceOf(plan);
  const r = await couponCheck(env, body.code, plan, price);
  return json({ code: r.code, price, discount: r.discount, amount: price - r.discount });
}

/* ---------- orders ---------- */
export async function createOrder(request, env, ctx) {
  const claims = await requireUser(request, env);
  const cfg = await allSettings(env);
  if (cfg.premiumOn !== "true") throw new HttpError(403, "premium_disabled");
  const body = await readJson(request, 8000);
  const plan = planList(cfg).find((p) => p.id === body.plan && p.active);
  if (!plan) throw new HttpError(400, "plan_invalid");
  if (!planEnd(plan, cfg, now())) throw new HttpError(400, "plan_expired");
  const method = jsonOf(cfg, "methods", []).find((m) => m.id === body.method && m.on);
  if (!method) throw new HttpError(400, "method_invalid");
  const sender = fmtBdPhone(body.sender);
  if (!sender) throw new HttpError(400, "sender_invalid");
  const trx = String(body.trx || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9]{6,24}$/.test(trx)) throw new HttpError(400, "trx_invalid");
  if (method.regex) { try { if (!new RegExp(method.regex).test(trx)) throw 0; } catch { throw new HttpError(400, "trx_invalid"); } }
  const user = await env.DB.prepare("SELECT id, email, banned FROM users WHERE id=?").bind(claims.sub).first();
  if (!user) throw new HttpError(401, "login_required");
  if (user.banned) throw new HttpError(403, "banned");
  const pend = await env.DB.prepare("SELECT COUNT(*) c FROM orders WHERE user_id=? AND status='pending'").bind(user.id).first();
  if (pend.c >= MAX_PENDING_ORDERS) throw new HttpError(429, "too_many_pending");
  const price = priceOf(plan);                     // the amount ALWAYS comes from the server-side plan, never from the browser
  const cp = await couponCheck(env, body.coupon, plan, price);
  const amount = price - cp.discount;
  const snap = { id: plan.id, name: plan.name, dur: plan.dur, flags: validFlags(plan.flags) };
  let id;
  try {
    const r = await env.DB.prepare(
      "INSERT INTO orders(user_id,email,plan_id,plan,list_price,amount,coupon,method,sender,trx_id,note,status,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending',?)"
    ).bind(user.id, user.email, plan.id, JSON.stringify(snap), price, amount, cp.code, method.id, sender, trx, String(body.note || "").slice(0, 200), now()).run();
    id = r.meta.last_row_id;
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) throw new HttpError(409, "duplicate_trx");
    throw e;
  }
  const alert = telegramAlert(env, cfg, `🔔 নতুন প্রিমিয়াম অর্ডার #${id}\nপ্ল্যান: ${plan.name}\nটাকা: ৳${amount}\nমাধ্যম: ${method.name}\nপাঠানোর নম্বর: ${sender}\nTrxID: ${trx}`);
  if (ctx && ctx.waitUntil) ctx.waitUntil(alert); else await alert;
  return json({ ok: true, order: { id, status: "pending", amount, plan: plan.name } });
}
export async function myOrders(request, env) {
  const c = await requireUser(request, env);
  return json({ orders: await recentOrders(env, c.sub, 30) });
}
async function telegramAlert(env, cfg, text) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID || cfg.alertOn === "false") return;
  try { await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text }) }); } catch { /* an alert must never break an order */ }
}

/** give or extend Premium. Never shortens an existing longer period. */
async function grant(env, userId, { flags, end, source, planId = "", note = "" }) {
  const cur = await env.DB.prepare("SELECT * FROM entitlements WHERE user_id=?").bind(userId).first();
  const t = now();
  const active = cur && cur.expires > t;
  const f = [...new Set([...(active ? validFlags(safeParse(cur.flags, [])) : []), ...validFlags(flags)])];
  const expires = Math.max(end, active ? cur.expires : 0);
  await env.DB.prepare(
    "INSERT INTO entitlements(user_id,plan_id,flags,expires,source,note,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET plan_id=excluded.plan_id, flags=excluded.flags, expires=excluded.expires, source=excluded.source, note=excluded.note, updated_at=excluded.updated_at"
  ).bind(userId, planId, JSON.stringify(f), expires, source, String(note).slice(0, 200), t).run();
  return { flags: f, expires };
}
const endFrom = async (env, userId, plan, cfg) => {
  const cur = await env.DB.prepare("SELECT expires FROM entitlements WHERE user_id=?").bind(userId).first();
  const t = now();
  const base = cur && cur.expires > t && cur.expires < LIFETIME ? cur.expires : t;
  return planEnd(plan, cfg, base);
};

async function decide(env, id, action, reason, actor) {
  const o = await env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(id).first();
  if (!o) throw new HttpError(404, "order_not_found");
  const t = now();
  if (action === "approve") {
    if (o.status !== "pending") throw new HttpError(409, "bad_state");
    const cfg = await allSettings(env);
    const plan = safeParse(o.plan, {});
    const end = await endFrom(env, o.user_id, plan, cfg);
    if (!end) throw new HttpError(409, "plan_expired");
    const r = await env.DB.prepare("UPDATE orders SET status='approved', decided=?, decided_by=? WHERE id=? AND status='pending'").bind(t, actor, id).run();
    if (!r.meta.changes) throw new HttpError(409, "bad_state");
    const e = await grant(env, o.user_id, { flags: plan.flags, end, source: "order:" + id, planId: plan.id });
    await audit(env, actor, "order_approve", "#" + id, `${o.amount}৳ ${o.email}`);
    return { status: "approved", expires: e.expires };
  }
  if (action === "reject") {
    const r = await env.DB.prepare("UPDATE orders SET status='rejected', reason=?, decided=?, decided_by=? WHERE id=? AND status='pending'").bind(String(reason || "").slice(0, 200), t, actor, id).run();
    if (!r.meta.changes) throw new HttpError(409, "bad_state");
    await audit(env, actor, "order_reject", "#" + id, reason || "");
    return { status: "rejected" };
  }
  if (action === "refund") {
    const r = await env.DB.prepare("UPDATE orders SET status='refunded', reason=?, decided=?, decided_by=? WHERE id=? AND status='approved'").bind(String(reason || "").slice(0, 200), t, actor, id).run();
    if (!r.meta.changes) throw new HttpError(409, "bad_state");
    await env.DB.prepare("UPDATE entitlements SET expires=? WHERE user_id=? AND source=?").bind(t, o.user_id, "order:" + id).run();
    await audit(env, actor, "order_refund", "#" + id, reason || "");
    return { status: "refunded" };
  }
  throw new HttpError(400, "bad_action");
}

/* ---------- cloud sync: one row per user ---------- */
export async function syncGet(request, env) {
  const c = await requireUser(request, env);
  const cfg = await allSettings(env);
  if (!syncAllowed(cfg, c)) throw new HttpError(403, "sync_not_allowed");
  const row = await env.DB.prepare("SELECT data, updated_at FROM progress WHERE user_id=?").bind(c.sub).first();
  return json(row ? { data: row.data, at: row.updated_at } : { data: "", at: 0 });
}
const syncAllowed = (cfg, c) => cfg.premiumOn !== "true" || cfg.syncFree === "true" || !benefitOn(cfg, "cloudSync") || tokenHas(c, "cloudSync");
export async function syncPut(request, env) {
  const c = await requireUser(request, env);
  const cfg = await allSettings(env);
  if (!syncAllowed(cfg, c)) throw new HttpError(403, "sync_not_allowed");
  const body = await readJson(request, SYNC_LIMIT + 2000);
  const data = typeof body.data === "string" ? body.data : "";
  if (!data || data.length > SYNC_LIMIT) throw new HttpError(413, "sync_too_large");
  if (!safeParse(data, null)) throw new HttpError(400, "bad_json");
  const base = Number(body.base) || 0, t = now();
  // conditional write: only if nobody else saved since the version this device last saw
  if (base === 0) {
    const r = await env.DB.prepare("INSERT OR IGNORE INTO progress(user_id,data,updated_at) VALUES(?,?,?)").bind(c.sub, data, t).run();
    if (r.meta.changes) return json({ ok: true, at: t });
  } else {
    const r = await env.DB.prepare("UPDATE progress SET data=?, updated_at=? WHERE user_id=? AND updated_at=?").bind(data, Math.max(t, base + 1), c.sub, base).run();
    if (r.meta.changes) return json({ ok: true, at: Math.max(t, base + 1) });
  }
  const cur = await env.DB.prepare("SELECT data, updated_at FROM progress WHERE user_id=?").bind(c.sub).first();
  throw new HttpError(409, "sync_conflict", { data: cur ? cur.data : "", at: cur ? cur.updated_at : 0 });
}

/* ---------- admin sign-in by Google (allow-list in the ADMIN_EMAILS variable) ---------- */
export async function adminGoogle(request, env) {
  const cfg = await allSettings(env);
  const list = String(env.ADMIN_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (!list.length) throw new HttpError(403, "admin_google_not_configured");
  const body = await readJson(request, 20000);
  const g = await verifyGoogle(env, body.credential, cfg.googleClientId || env.GOOGLE_CLIENT_ID || "");
  if (!list.includes(g.email)) throw new HttpError(403, "not_an_admin");
  const s = await signAdmin(env, { email: g.email });
  await audit(env, g.email, "admin_login", "google", "");
  return json(s);
}

/* ---------- admin: orders, users, coupons, revenue, log ---------- */
const PAGE = 25;
const dhakaDay = (offsetDays = 0) => {
  const d = new Date(Date.now() + 6 * 3600_000);
  d.setUTCHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000) - 6 * 3600 - offsetDays * 86400;
};
export async function adminPremium(request, env, rest, method, url, actor) {
  let m;
  if (rest === "orders" && method === "GET") {
    const status = url.searchParams.get("status") || "pending", q = (url.searchParams.get("q") || "").trim();
    const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
    const where = [], args = [];
    if (status !== "all") { where.push("status=?"); args.push(status); }
    if (q) { where.push("(trx_id=? OR sender=? OR email LIKE ?)"); args.push(q.toUpperCase(), fmtBdPhone(q) || q, q.toLowerCase() + "%"); }
    const { results } = await env.DB.prepare(`SELECT id, email, plan_id, plan, amount, coupon, method, sender, trx_id, note, status, reason, created, decided, decided_by FROM orders ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ${PAGE + 1} OFFSET ${page * PAGE}`).bind(...args).all();
    return json({ items: results.slice(0, PAGE).map((o) => ({ ...o, plan: safeParse(o.plan, {}).name || o.plan_id })), more: results.length > PAGE });
  }
  if ((m = rest.match(/^orders\/(\d+)\/(approve|reject|refund)$/)) && method === "POST") {
    const body = await readJson(request, 2000).catch(() => ({}));
    return json(await decide(env, Number(m[1]), m[2], body.reason, actor));
  }
  if (rest === "orders/bulk-approve" && method === "POST") {
    const body = await readJson(request, 4000);
    const ids = Array.isArray(body.ids) ? body.ids.slice(0, 50).map(Number).filter((n) => Number.isInteger(n)) : [];
    const done = [], failed = [];
    for (const id of ids) { try { await decide(env, id, "approve", "", actor); done.push(id); } catch (e) { failed.push({ id, error: e.message }); } }
    return json({ done, failed });
  }
  if (rest === "revenue" && method === "GET") {
    const q = async (from) => (await env.DB.prepare("SELECT COALESCE(SUM(amount),0) s, COUNT(*) c FROM orders WHERE status='approved' AND decided>=?").bind(from).first());
    const [today, week, month, all] = await Promise.all([q(dhakaDay()), q(dhakaDay(6)), q(dhakaDay(29)), q(0)]);
    const pend = await env.DB.prepare("SELECT COUNT(*) c FROM orders WHERE status='pending'").first();
    const users = await env.DB.prepare("SELECT COUNT(*) c FROM users").first();
    const act = await env.DB.prepare("SELECT COUNT(*) c FROM entitlements WHERE expires>?").bind(now()).first();
    return json({ today, week, month, all, pending: pend.c, users: users.c, premium: act.c });
  }
  if (rest === "users" && method === "GET") {
    const q = (url.searchParams.get("q") || "").trim().toLowerCase(), page = Math.max(0, Number(url.searchParams.get("page")) || 0);
    const args = [], where = q ? "WHERE u.email LIKE ? OR LOWER(u.name) LIKE ?" : "";
    if (q) args.push(q + "%", q + "%");
    const { results } = await env.DB.prepare(`SELECT u.id, u.email, u.name, u.banned, u.last_login, e.expires, e.flags, e.source FROM users u LEFT JOIN entitlements e ON e.user_id=u.id ${where} ORDER BY u.last_login DESC LIMIT ${PAGE + 1} OFFSET ${page * PAGE}`).bind(...args).all();
    return json({ items: results.slice(0, PAGE).map((u) => ({ id: u.id, email: u.email, name: u.name, banned: !!u.banned, last: u.last_login, expires: u.expires || 0, flags: safeParse(u.flags, []), source: u.source || "" })), more: results.length > PAGE });
  }
  if (rest === "users/grant" && method === "POST") {
    const body = await readJson(request, 3000);
    const email = String(body.email || "").trim().toLowerCase();
    if (!isEmail(email)) throw new HttpError(400, "bad_email");
    const cfg = await allSettings(env);
    let flags = validFlags(body.flags), end, planId = "", plan = null;
    const t = now();
    if (body.planId) {
      plan = planList(cfg).find((p) => p.id === body.planId);
      if (!plan) throw new HttpError(400, "plan_invalid");
      planId = plan.id; flags = validFlags(plan.flags);
    }
    if (!flags.length) throw new HttpError(400, "flags_required");
    const u = await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first();
    const uid = u ? u.id : "email:" + email;
    const cur = await env.DB.prepare("SELECT expires FROM entitlements WHERE user_id=?").bind(uid).first();
    const base = cur && cur.expires > t && cur.expires < LIFETIME ? cur.expires : t;
    if (body.life) end = LIFETIME;
    else if (Number(body.days) > 0) end = base + Math.min(3650, Number(body.days)) * 86400;
    else if (plan) end = planEnd(plan, cfg, base);
    if (!end) throw new HttpError(400, "duration_required");
    const r = await grant(env, uid, { flags, end, source: "manual", planId, note: body.note });
    await audit(env, actor, "grant", email, `${r.flags.join(",")} → ${r.expires}${body.note ? " | " + body.note : ""}`);
    return json({ ok: true, expires: r.expires, pending: !u });
  }
  if (rest === "users/revoke" && method === "POST") {
    const body = await readJson(request, 2000);
    const email = String(body.email || "").trim().toLowerCase();
    const u = await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first();
    const r = await env.DB.prepare("UPDATE entitlements SET expires=?, source='revoked', updated_at=? WHERE user_id=? OR user_id=?").bind(now(), now(), u ? u.id : "-", "email:" + email).run();
    await audit(env, actor, "revoke", email, String(body.note || ""));
    return json({ ok: true, changed: r.meta.changes });
  }
  if (rest === "users/ban" && method === "POST") {
    const body = await readJson(request, 2000);
    const email = String(body.email || "").trim().toLowerCase();
    await env.DB.prepare("UPDATE users SET banned=? WHERE email=?").bind(body.banned ? 1 : 0, email).run();
    await audit(env, actor, body.banned ? "ban" : "unban", email, "");
    return json({ ok: true });
  }
  if (rest === "coupons" && method === "GET") {
    const { results } = await env.DB.prepare("SELECT c.code, c.kind, c.value, c.max_uses, c.expires, c.plans, c.active, (SELECT COUNT(*) FROM orders o WHERE o.coupon=c.code AND o.status IN ('pending','approved')) used FROM coupons c ORDER BY c.created DESC LIMIT 200").all();
    return json({ items: results.map((c) => ({ ...c, plans: safeParse(c.plans, []), active: !!c.active })) });
  }
  if ((m = rest.match(/^coupons\/([A-Za-z0-9_-]{2,24})$/))) {
    const code = m[1].toUpperCase();
    if (method === "PUT") {
      const b = await readJson(request, 2000);
      const kind = b.kind === "fixed" ? "fixed" : "percent";
      const value = Math.floor(Number(b.value));
      if (!(value > 0) || (kind === "percent" && value > 100) || value > 100000) throw new HttpError(400, "bad_coupon");
      const plans = Array.isArray(b.plans) ? b.plans.filter((p) => /^[a-z0-9_-]{2,20}$/i.test(p)).slice(0, 20) : [];
      await env.DB.prepare("INSERT INTO coupons(code,kind,value,max_uses,expires,plans,active,created) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET kind=excluded.kind, value=excluded.value, max_uses=excluded.max_uses, expires=excluded.expires, plans=excluded.plans, active=excluded.active")
        .bind(code, kind, value, Math.max(0, Math.floor(Number(b.max_uses) || 0)), Math.max(0, Math.floor(Number(b.expires) || 0)), JSON.stringify(plans), b.active === false ? 0 : 1, now()).run();
      await audit(env, actor, "coupon_save", code, `${kind} ${value}`);
      return json({ ok: true });
    }
    if (method === "DELETE") { await env.DB.prepare("DELETE FROM coupons WHERE code=?").bind(code).run(); await audit(env, actor, "coupon_delete", code, ""); return json({ ok: true }); }
  }
  if (rest === "audit" && method === "GET") {
    const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
    const { results } = await env.DB.prepare(`SELECT ts, actor, action, target, detail FROM audit_log ORDER BY id DESC LIMIT ${PAGE + 1} OFFSET ${page * PAGE}`).all();
    return json({ items: results.slice(0, PAGE), more: results.length > PAGE });
  }
  if (rest === "backup" && method === "GET") {
    // orders, users and entitlements for a downloadable backup (restore steps are in the setup guide)
    const [o, u, e, c] = await Promise.all([
      env.DB.prepare("SELECT * FROM orders ORDER BY id").all(), env.DB.prepare("SELECT id,email,name,banned,created,last_login FROM users").all(),
      env.DB.prepare("SELECT * FROM entitlements").all(), env.DB.prepare("SELECT * FROM coupons").all(),
    ]);
    return json({ orders: o.results, users: u.results, entitlements: e.results, coupons: c.results });
  }
  return null;
}
export { FLAG_KEYS };
