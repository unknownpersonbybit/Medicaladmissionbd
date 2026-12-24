/**
 * Cloudflare Worker + D1 backend for the medical-admission prep site.
 *
 * The big question files live on GitHub. This Worker only stores the small stuff:
 *   - overrides : admin fixes to individual questions (text, options, answer, hide)
 *   - settings  : brand name, logo, developer photo, contact, announcement, exam pattern ...
 *   - reports   : "this question is wrong" / "please add an explanation" reports from students
 *   - events    : optional anonymous daily counters (visits, exams started) - no personal data
 *   Settings also hold the ad configuration and the editable site texts.
 *
 * Secrets (set with `wrangler secret put`):
 *   ADMIN_PASSWORD  the password you type on the admin login page
 *   TOKEN_SECRET    any long random string, used to sign login tokens
 * Optional variable (wrangler.toml [vars]):
 *   ALLOWED_ORIGIN  e.g. "https://yourname.github.io" (comma separated). Default "*".
 */

import {
  HttpError, json, now, safeParse, readJson, corsHeaders, ipHash, safeEqual, signAdmin, adminFromRequest, allSettings, getVersion, bumpVersion,
  audit, sha1, b64urlDecode, setBoot, BOOT,
} from "./lib.js";
import { serveChunk, bankManifest, importRows, undoBatch, adminBankAll, saveExplanation, bulkExplanationStatus, importHistory } from "./bank.js";
import { googleLogin, removeDeviceWithTicket, me, removeDevice, checkCoupon, createOrder, myOrders, syncGet, syncPut, adminGoogle, adminPremium } from "./premium.js";
import { cleanJsonSetting, JSON_SETTING_KEYS } from "./validate.js";

const SETTING_LIMITS = {
  brandName: 60, tagline: 160, logo: 360000, devName: 60, devBio: 500, devPhoto: 360000,
  telegram: 200, facebook: 200, youtube: 200, announcement: 400, announcementOn: 5,
  examPattern: 2000, suspectPolicy: 10, footerNote: 300, accent: 12,
  ads: 60000,        // JSON: ad switches, slots and ad code (see js/ads.js)
  texts: 150000,     // JSON: {"default text": "your text"} for every editable sentence on the site
  examDate: 20,      // YYYY-MM-DD of the admission test, shown as a countdown
  examDateLabel: 80, // e.g. "মেডিকেল ভর্তি পরীক্ষা"
  eventsOn: 5,       // "true" = count anonymous usage events
  siteNotice: 600,   // optional extra notice shown on the home page
  // ---- login and Premium ----
  loginOn: 5, premiumOn: 5, googleClientId: 200, deviceLimit: 3, syncFree: 5, alertOn: 5, onboardOn: 5,
  supportPhone: 30, supportPhoto: 200, orderHours: 40,
  plans: 20000, methods: 30000, benefits: 8000, faq: 12000, free: 4000, pages: 60000, payMessages: 1500,
};
const EVENT_NAMES = new Set(["visit", "exam_start", "exam_done", "practice", "ad_view"]);
const IMG_KEYS = new Set(["logo", "devPhoto"]);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      const res = await route(request, env, url, ctx);
      for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
      return res;
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      const msg = err instanceof HttpError ? err.message : "server_error";
      if (!(err instanceof HttpError)) console.error(err);
      return json({ error: msg, ...(err instanceof HttpError && err.extra ? err.extra : {}) }, status, cors);
    }
  },
};

/* ----------------------------- routing ----------------------------- */
async function route(request, env, url, ctx) {
  const path = url.pathname.replace(/\/+$/, "");
  const m = request.method;

  if (path === "/api/health") return json({ ok: true });

  // ---------- public ----------
  if (path === "/api/bootstrap" && m === "GET") return bootstrap(request, env);
  if (path === "/api/public" && m === "GET") {
    const settings = await allSettings(env);
    const version = await getVersion(env);
    return json({ settings, version }, 200, { "Cache-Control": "public, max-age=30" });
  }
  if (path === "/api/overrides" && m === "GET") {
    const version = await getVersion(env);
    if (url.searchParams.get("v") === String(version)) return json({ version, unchanged: true });
    const { results } = await env.DB.prepare("SELECT id, data FROM overrides").all();
    const items = {};
    for (const r of results) items[r.id] = safeParse(r.data, {});
    return json({ version, items }, 200, { "Cache-Control": "public, max-age=30" });
  }
  if (path === "/api/report" && m === "POST") return submitReport(request, env);
  if (path === "/api/ping" && m === "POST") return ping(request, env);
  if (path === "/api/login" && m === "POST") return login(request, env);
  if (path === "/api/login/google" && m === "POST") return adminGoogle(request, env);
  let pm;
  if ((pm = path.match(/^\/api\/bank\/([qx])\/([a-z0-9_]{2,20})\/(\d{1,4})$/i)) && m === "GET") return serveChunk(request, env, pm[1], pm[2], pm[3], url);
  if ((pm = path.match(/^\/api\/asset\/([a-f0-9]{8,16})$/)) && m === "GET") return serveAsset(env, pm[1]);
  // students
  if (path === "/api/auth/google" && m === "POST") return googleLogin(request, env);
  if (path === "/api/auth/device-remove" && m === "POST") return removeDeviceWithTicket(request, env);
  if (path === "/api/me" && (m === "GET" || m === "DELETE")) return me(request, env, m);
  if ((pm = path.match(/^\/api\/devices\/([A-Za-z0-9_-]{8,40})$/)) && m === "DELETE") return removeDevice(request, env, pm[1]);
  if (path === "/api/orders" && m === "POST") return createOrder(request, env, ctx);
  if (path === "/api/orders" && m === "GET") return myOrders(request, env);
  if (path === "/api/coupon/check" && m === "POST") return checkCoupon(request, env);
  if (path === "/api/sync" && m === "GET") return syncGet(request, env);
  if (path === "/api/sync" && m === "PUT") return syncPut(request, env);

  // ---------- admin ----------
  if (path.startsWith("/api/admin/")) {
    const adminClaims = await adminFromRequest(request, env);
    const actor = adminClaims.email || "অ্যাডমিন";
    const rest = path.slice("/api/admin/".length);
    const handled = await adminPremium(request, env, rest, m, url, actor);
    if (handled) return handled;
    const extra = await adminBank(request, env, rest, m, url, actor);
    if (extra) return extra;

    if (rest === "stats" && m === "GET") {
      const o = await env.DB.prepare("SELECT COUNT(*) c FROM overrides").first();
      const r = await env.DB.prepare("SELECT COUNT(*) c FROM reports WHERE status='open'").first();
      const ex = await env.DB.prepare("SELECT COUNT(*) c FROM reports WHERE status='open' AND reason='need_explanation'").first();
      return json({ overrides: o.c, openReports: r.c, explainRequests: ex.c, version: await getVersion(env) });
    }
    if (rest === "events" && m === "GET") {
      const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      const { results } = await env.DB.prepare("SELECT day, name, n FROM events WHERE day>=? ORDER BY day").bind(since).all();
      return json({ items: results });
    }
    if (rest === "explanations" && m === "POST") {
      // bulk: {items: {"biology-12": "explanation text", ...}} merged into existing overrides
      const body = await readJson(request);
      const items = body && body.items;
      if (!items || typeof items !== "object") throw new HttpError(400, "items_required");
      const ids = Object.keys(items);
      for (const id of ids) {
        if (!/^[a-z0-9_-]{3,40}$/i.test(id)) throw new HttpError(400, "bad_id");
        if (typeof items[id] !== "string" || items[id].length > 2000) throw new HttpError(400, "bad_explanation");
      }
      const existing = new Map();
      for (let i = 0; i < ids.length; i += 80) {
        const part = ids.slice(i, i + 80);
        const { results } = await env.DB.prepare(`SELECT id, data, note FROM overrides WHERE id IN (${part.map(() => "?").join(",")})`).bind(...part).all();
        for (const r of results) existing.set(r.id, r);
      }
      const stmts = ids.map((id) => {
        const old = existing.get(id);
        const data = old ? safeParse(old.data, {}) : {};
        const text = items[id].trim();
        if (text) data.e = text; else delete data.e;
        return upsertOverride(env, id, data, old ? old.note : "");
      });
      for (let i = 0; i < stmts.length; i += 100) await env.DB.batch(stmts.slice(i, i + 100));
      if (stmts.length) await bumpVersion(env);
      return json({ saved: stmts.length });
    }
    if (rest === "overrides" && m === "GET") {
      const { results } = await env.DB.prepare("SELECT id, data, note, updated_at FROM overrides ORDER BY updated_at DESC").all();
      return json({ items: results.map((r) => ({ id: r.id, ...safeParse(r.data, {}), note: r.note, updatedAt: r.updated_at })) });
    }
    if (rest === "overrides" && m === "DELETE") {
      await env.DB.prepare("DELETE FROM overrides").run();
      await bumpVersion(env);
      return json({ ok: true });
    }
    if (rest === "overrides/import" && m === "POST") {
      const body = await readJson(request);
      const items = body && body.items;
      if (!items || typeof items !== "object") throw new HttpError(400, "items_required");
      const entries = Object.entries(items);
      if (entries.length > 1500) throw new HttpError(413, "too_many_items");
      const stmts = [];
      for (const [id, v] of entries) {
        if (!v || typeof v !== "object") throw new HttpError(400, "bad_item");
        const clean = cleanOverride(id, v);
        stmts.push(upsertOverride(env, id, clean, v.note || ""));
      }
      if (!stmts.length) return json({ imported: 0 });
      for (let i = 0; i < stmts.length; i += 100) await env.DB.batch(stmts.slice(i, i + 100));
      await bumpVersion(env);
      return json({ imported: stmts.length });
    }
    let mm;
    if ((mm = rest.match(/^override\/([a-z0-9_-]+)$/i))) {
      const id = mm[1];
      if (m === "PUT") {
        const body = await readJson(request);
        const clean = cleanOverride(id, body);
        await upsertOverride(env, id, clean, body.note || "").run();
        await bumpVersion(env);
        return json({ ok: true, id });
      }
      if (m === "DELETE") {
        await env.DB.prepare("DELETE FROM overrides WHERE id=?").bind(id).run();
        await bumpVersion(env);
        return json({ ok: true });
      }
    }
    if (rest === "settings" && m === "PUT") {
      const body = await readJson(request);
      const stmts = [];
      for (const [k, v] of Object.entries(body || {})) {
        if (!(k in SETTING_LIMITS)) continue;
        let val = v == null ? "" : String(v);
        if (JSON_SETTING_KEYS.includes(k)) val = cleanJsonSetting(k, val);
        if (val.length > SETTING_LIMITS[k]) throw new HttpError(413, `${k}_too_large`);
        if (IMG_KEYS.has(k) && val && !/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(val)) {
          throw new HttpError(400, `${k}_must_be_image`);
        }
        stmts.push(
          env.DB.prepare(
            "INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at"
          ).bind(k, val, now())
        );
      }
      if (stmts.length) { await env.DB.batch(stmts); await bumpVersion(env); await audit(env, actor, "settings", "", Object.keys(body).filter((k) => k in SETTING_LIMITS).join(",")); }
      return json({ ok: true, saved: stmts.length });
    }
    if (rest === "reports" && m === "GET") {
      const status = url.searchParams.get("status") || "open";
      const q = status === "all"
        ? env.DB.prepare("SELECT id,qid,reason,note,status,created_at FROM reports ORDER BY created_at DESC LIMIT 500")
        : env.DB.prepare("SELECT id,qid,reason,note,status,created_at FROM reports WHERE status=? ORDER BY created_at DESC LIMIT 500").bind(status);
      const { results } = await q.all();
      return json({ items: results });
    }
    if ((mm = rest.match(/^reports\/(\d+)$/))) {
      const id = Number(mm[1]);
      if (m === "PATCH") {
        const body = await readJson(request);
        const status = body.status === "resolved" ? "resolved" : "open";
        await env.DB.prepare("UPDATE reports SET status=? WHERE id=?").bind(status, id).run();
        return json({ ok: true });
      }
      if (m === "DELETE") {
        await env.DB.prepare("DELETE FROM reports WHERE id=?").bind(id).run();
        return json({ ok: true });
      }
    }
  }
  throw new HttpError(404, "not_found");
}

/* ----------------------------- handlers ----------------------------- */
async function submitReport(request, env) {
  const body = await readJson(request);
  if (body.hp) return json({ ok: true }); // honeypot: bots fill hidden fields
  const qid = String(body.qid || "");
  if (!/^[a-z0-9_-]{3,40}$/i.test(qid)) throw new HttpError(400, "bad_qid");
  const reason = ["wrong_answer", "broken_text", "typo", "need_explanation", "other"].includes(body.reason) ? body.reason : "other";
  const note = String(body.note || "").slice(0, 500);
  const ip = await ipHash(request, env);
  await env.DB.prepare("DELETE FROM hits WHERE ts<?").bind(now() - 86400).run(); // housekeeping
  const hour = now() - 3600;
  const c = await env.DB.prepare("SELECT COUNT(*) c FROM hits WHERE kind='report' AND ip=? AND ts>?").bind(ip, hour).first();
  if (c.c >= 20) throw new HttpError(429, "too_many_reports");
  const dup = await env.DB.prepare("SELECT id FROM reports WHERE qid=? AND ip_hash=? AND status='open'").bind(qid, ip).first();
  if (!dup) {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO reports(qid,reason,note,status,ip_hash,created_at) VALUES(?,?,?,'open',?,?)").bind(qid, reason, note, ip, now()),
      env.DB.prepare("INSERT INTO hits(kind,ip,ts) VALUES('report',?,?)").bind(ip, now()),
    ]);
  }
  return json({ ok: true });
}

async function ping(request, env) {
  const body = await readJson(request);
  const name = String(body.e || "");
  if (!EVENT_NAMES.has(name)) throw new HttpError(400, "bad_event");
  const on = await env.DB.prepare("SELECT value FROM settings WHERE key='eventsOn'").first();
  if (!on || on.value !== "true") return json({ ok: true, counted: false });
  const ip = await ipHash(request, env);
  const hour = now() - 3600;
  const c = await env.DB.prepare("SELECT COUNT(*) c FROM hits WHERE kind='ping' AND ip=? AND ts>?").bind(ip, hour).first();
  if (c.c >= 120) return json({ ok: true, counted: false });
  const day = new Date().toISOString().slice(0, 10);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO events(day,name,n) VALUES(?,?,1) ON CONFLICT(day,name) DO UPDATE SET n=n+1").bind(day, name),
    env.DB.prepare("INSERT INTO hits(kind,ip,ts) VALUES('ping',?,?)").bind(ip, now()),
  ]);
  return json({ ok: true, counted: true });
}

async function login(request, env) {
  if (!env.ADMIN_PASSWORD || !env.TOKEN_SECRET) throw new HttpError(500, "admin_not_configured");
  const ip = await ipHash(request, env);
  const since = now() - 15 * 60;
  const fails = await env.DB.prepare("SELECT COUNT(*) c FROM hits WHERE kind='login_fail' AND ip=? AND ts>?").bind(ip, since).first();
  if (fails.c >= 5) throw new HttpError(429, "too_many_attempts");
  const body = await readJson(request);
  const ok = await safeEqual(String(body.password || ""), env.ADMIN_PASSWORD, env.TOKEN_SECRET);
  if (!ok) {
    await env.DB.prepare("INSERT INTO hits(kind,ip,ts) VALUES('login_fail',?,?)").bind(ip, now()).run();
    throw new HttpError(401, "wrong_password");
  }
  return json(await signAdmin(env));
}

/** ONE call for everything the site needs to start: settings (ads, texts, plans, payment methods, benefits, free limit ...) and the bank manifest. */
async function bootstrap(request, env) {
  const fresh = BOOT && Date.now() - BOOT.at < 60_000;
  if (!fresh) {
    const version = await getVersion(env);
    const [settings, bank] = await Promise.all([allSettings(env), bankManifest(env)]);
    setBoot({ at: Date.now(), etag: `"b${version}"`, body: JSON.stringify({ version, settings, bank }) });
  }
  const b = BOOT;
  const headers = { "Cache-Control": "public, max-age=300", ETag: b.etag };
  if (request.headers.get("If-None-Match") === b.etag) return new Response(null, { status: 304, headers });
  return new Response(b.body, { status: 200, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
}

async function serveAsset(env, id) {
  const r = await env.DB.prepare("SELECT mime, data FROM assets WHERE id=?").bind(id).first();
  if (!r) throw new HttpError(404, "not_found");
  return new Response(b64urlDecode(r.data.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")), { headers: { "Content-Type": r.mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
}

/** admin: question bank (explanations, import), images */
async function adminBank(request, env, rest, m, url, actor) {
  let mm;
  if (rest === "asset" && m === "POST") {
    const body = await readJson(request, 400_000);
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ""));
    if (!match || match[2].length > 260_000) throw new HttpError(400, "image_invalid");
    const id = await sha1(match[2]);
    await env.DB.prepare("INSERT OR REPLACE INTO assets(id,mime,data,created) VALUES(?,?,?,?)").bind(id, match[1], match[2], now()).run();
    return json({ url: "/api/asset/" + id });
  }
  if (rest === "import" && m === "POST") return json(await importRows(env, await readJson(request, 1_500_000), actor));
  if (rest === "import/history" && m === "GET") return json(await importHistory(env));
  if ((mm = rest.match(/^import\/(\d+)\/undo$/)) && m === "POST") return json(await undoBatch(env, Number(mm[1]), actor));
  if ((mm = rest.match(/^bank\/([qx])\/([a-z0-9_]{2,20})$/i)) && m === "GET") return json(await adminBankAll(env, mm[1], mm[2]));
  if ((mm = rest.match(/^expl\/([a-z0-9_]{2,20})\/(\d{1,7})$/i)) && m === "PUT") return json(await saveExplanation(env, mm[1], Number(mm[2]), await readJson(request, 20000), actor));
  if (rest === "expl-bulk" && m === "POST") {
    const b = await readJson(request, 20000);
    return json(await bulkExplanationStatus(env, String(b.subject || ""), b.ns, b.status, b.reviewer, actor));
  }
  return null;
}

/* ----------------------------- helpers ----------------------------- */
function cleanOverride(id, v) {
  if (!/^[a-z0-9_-]{3,40}$/i.test(id)) throw new HttpError(400, "bad_id");
  const out = {};
  if (v.q != null) {
    const q = String(v.q).trim();
    if (!q || q.length > 1200) throw new HttpError(400, "bad_question");
    out.q = q;
  }
  if (v.o != null) {
    if (!Array.isArray(v.o) || v.o.length !== 4) throw new HttpError(400, "need_4_options");
    const o = v.o.map((x) => String(x).trim());
    if (o.some((x) => !x || x.length > 500)) throw new HttpError(400, "bad_option");
    if (new Set(o).size !== 4) throw new HttpError(400, "duplicate_options");
    out.o = o;
  }
  if (v.a != null) {
    const a = Number(v.a);
    if (!Number.isInteger(a) || a < 0 || a > 3) throw new HttpError(400, "bad_answer");
    out.a = a;
  }
  if (v.e != null) {
    const e = String(v.e).trim();
    if (e.length > 2000) throw new HttpError(400, "explanation_too_long");
    if (e) out.e = e;
  }
  if (v.added) {
    // a question added by the admin (not in the GitHub files): needs everything
    if (!/^[a-z0-9_]{2,20}$/i.test(String(v.k || ""))) throw new HttpError(400, "bad_subject");
    const n = Number(v.n);
    if (!Number.isInteger(n) || n < 1 || n > 9999999) throw new HttpError(400, "bad_serial");
    if (out.q == null || out.o == null || out.a == null) throw new HttpError(400, "added_needs_full_question");
    out.added = true; out.k = String(v.k); out.n = n;
  }
  if (v.free) out.free = true;
  if (v.hidden) out.hidden = true;
  if (v.verified) out.verified = true;
  return out;
}

function upsertOverride(env, id, data, note) {
  return env.DB.prepare(
    "INSERT INTO overrides(id,data,note,updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, note=excluded.note, updated_at=excluded.updated_at"
  ).bind(id, JSON.stringify(data), String(note).slice(0, 300), now());
}
