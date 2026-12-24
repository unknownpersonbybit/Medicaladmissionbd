/* Shared helpers for the Worker: errors, JSON, tokens (HS256 JWT), Google ID-token check, cached settings. */
import { FLAG_KEYS } from "../js/flags.js";

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const now = () => Math.floor(Date.now() / 1000);
export const safeParse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

export async function readJson(request, max = 2_000_000) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > max) throw new HttpError(413, "too_large");
  let text;
  try { text = await request.text(); } catch { throw new HttpError(400, "bad_json"); }
  if (text.length > max) throw new HttpError(413, "too_large");
  try { return JSON.parse(text); } catch { throw new HttpError(400, "bad_json"); }
}
export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...extra } });
}

/* ---------- crypto ---------- */
export function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function b64urlDecode(str) {
  str = String(str).replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4) str += "=";
  const bin = atob(str);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64urlText = (s) => b64url(enc.encode(s));
export async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg))));
}
export async function safeEqual(a, b, secret) {
  const [x, y] = await Promise.all([hmac(secret || "k", a), hmac(secret || "k", b)]);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.min(x.length, y.length); i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
export async function sha1(text) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-1", enc.encode(text)));
  return [...d].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 12);
}
export async function ipHash(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "0.0.0.0";
  return (await hmac(env.TOKEN_SECRET || "salt", ip)).slice(0, 24);
}

/* ---------- signed tokens ----------
   Students: a standard HS256 JWT {sub,name,picture,fl,pe,exp}. Checking one needs NO database read.
   Admin  : {exp, role:"admin"} signed the same way (payload.sig). A student token can never pass as an admin token. */
export async function signJwt(env, claims) {
  if (!env.TOKEN_SECRET) throw new HttpError(500, "admin_not_configured");
  const h = b64urlText(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64urlText(JSON.stringify(claims));
  return `${h}.${p}.${await hmac(env.TOKEN_SECRET, `${h}.${p}`)}`;
}
export async function verifyJwt(env, token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || !env.TOKEN_SECRET) return null;
  const [h, p, s] = parts;
  const head = safeParse(dec.decode(b64urlDecode(h)), null);
  if (!head || head.alg !== "HS256") return null;
  if (!(await safeEqual(s, await hmac(env.TOKEN_SECRET, `${h}.${p}`), env.TOKEN_SECRET))) return null;
  const c = safeParse(dec.decode(b64urlDecode(p)), null);
  if (!c || !c.sub || !(c.exp > now())) return null;
  return c;
}
export function bearer(request) {
  const h = request.headers.get("Authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7) : "";
}
export async function userFromRequest(request, env) {
  const t = bearer(request);
  return t ? verifyJwt(env, t) : null;
}
export async function signAdmin(env, extra = {}) {
  const exp = now() + 12 * 3600;
  const payload = b64urlText(JSON.stringify({ exp, role: "admin", ...extra }));
  return { token: `${payload}.${await hmac(env.TOKEN_SECRET, payload)}`, exp };
}
export async function adminFromRequest(request, env) {
  const [payload, sig] = bearer(request).split(".");
  if (!payload || !sig || !env.TOKEN_SECRET) throw new HttpError(401, "unauthorized");
  if (!(await safeEqual(sig, await hmac(env.TOKEN_SECRET, payload), env.TOKEN_SECRET))) throw new HttpError(401, "unauthorized");
  const data = safeParse(dec.decode(b64urlDecode(payload)), null);
  if (!data || data.role !== "admin") throw new HttpError(401, "unauthorized");
  if (data.exp < now()) throw new HttpError(401, "token_expired");
  return data;
}
/** Does this student token carry the benefit right now? */
export function tokenHas(claims, flag) {
  return !!(claims && claims.pe > now() && Array.isArray(claims.fl) && claims.fl.includes(flag));
}

/* ---------- Google sign-in (ID-token flow) ---------- */
let JWKS = { at: 0, keys: null, url: "" };
async function googleKeys(env, force = false) {
  const url = env.GOOGLE_JWKS_URL || "https://www.googleapis.com/oauth2/v3/certs";
  if (!force && JWKS.keys && JWKS.url === url && Date.now() - JWKS.at < 3600_000) return JWKS.keys;
  const res = await fetch(url);
  if (!res.ok) throw new HttpError(502, "google_unreachable");
  const data = await res.json();
  JWKS = { at: Date.now(), keys: data.keys || [], url };
  return JWKS.keys;
}
/** Verifies signature (RS256), issuer, audience, expiry and verified email. Returns {sub,email,name,picture}. */
export async function verifyGoogle(env, credential, clientId) {
  if (!clientId) throw new HttpError(400, "google_not_configured");
  const parts = String(credential || "").split(".");
  if (parts.length !== 3) throw new HttpError(401, "bad_google_token");
  const head = safeParse(dec.decode(b64urlDecode(parts[0])), null), body = safeParse(dec.decode(b64urlDecode(parts[1])), null);
  if (!head || !body || head.alg !== "RS256" || !head.kid) throw new HttpError(401, "bad_google_token");
  let keys = await googleKeys(env), jwk = keys.find((k) => k.kid === head.kid);
  if (!jwk) { keys = await googleKeys(env, true); jwk = keys.find((k) => k.kid === head.kid); }
  if (!jwk) throw new HttpError(401, "bad_google_token");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlDecode(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new HttpError(401, "bad_google_token");
  if (body.iss !== "https://accounts.google.com" && body.iss !== "accounts.google.com") throw new HttpError(401, "bad_google_token");
  if (body.aud !== clientId) throw new HttpError(401, "bad_google_audience");
  if (!(body.exp > now() - 60)) throw new HttpError(401, "google_token_expired");
  if (body.email_verified !== true && body.email_verified !== "true") throw new HttpError(401, "email_not_verified");
  if (!body.sub || !body.email) throw new HttpError(401, "bad_google_token");
  return { sub: String(body.sub), email: String(body.email).toLowerCase(), name: String(body.name || "").slice(0, 80), picture: String(body.picture || "").slice(0, 300) };
}

/* ---------- settings (a few seconds of memory cache; one small query) ---------- */
let SETS = { at: 0, v: null };
export function dropSettingsCache() { SETS = { at: 0, v: null }; BOOT = null; }
export async function allSettings(env) {
  if (SETS.v && Date.now() - SETS.at < 20_000) return SETS.v;
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key != 'version'").all();
  const out = {};
  for (const r of results) out[r.key] = r.value;
  SETS = { at: Date.now(), v: out };
  return out;
}
export let BOOT = null;
export const setBoot = (v) => { BOOT = v; };
/** is this benefit advertised in the admin benefits table? (not advertised = not enforced) */
export function benefitOn(set, flag) {
  const list = safeParse(set.benefits || "", null);
  if (!Array.isArray(list) || !list.length) return true;
  const r = list.find((b) => b.flag === flag);
  return !!r && r.on !== false;
}
export const jsonSetting = (set, key, d) => safeParse(set[key] || "", d);

export async function getVersion(env) {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key='version'").first();
  return r ? Number(r.value) : 0;
}
export async function bumpVersion(env) {
  await env.DB.prepare(
    "INSERT INTO settings(key,value,updated_at) VALUES('version','1',?) ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1, updated_at=excluded.updated_at"
  ).bind(now()).run();
  dropSettingsCache();
}
export async function audit(env, actor, action, target, detail) {
  await env.DB.prepare("INSERT INTO audit_log(ts,actor,action,target,detail) VALUES(?,?,?,?,?)").bind(now(), String(actor || "admin").slice(0, 80), action, String(target || "").slice(0, 120), String(detail == null ? "" : typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)).run();
}

export function corsHeaders(request, env) {
  const allowed = (env.ALLOWED_ORIGIN || "*").split(",").map((s) => s.trim());
  const origin = request.headers.get("Origin") || "";
  const allow = allowed.includes("*") ? "*" : allowed.includes(origin) ? origin : allowed[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, If-None-Match",
    "Access-Control-Expose-Headers": "ETag",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin, Authorization",
  };
}
export const validFlags = (arr) => (Array.isArray(arr) ? arr.filter((f) => FLAG_KEYS.includes(f)) : []);
export const fmtBdPhone = (s) => {
  let d = String(s || "").replace(/[\s\-+()]/g, "").replace(/[০-৯]/g, (c) => "০১২৩৪৫৬৭৮৯".indexOf(c));
  if (d.startsWith("880")) d = d.slice(2);
  if (d.length === 10 && d[0] === "1") d = "0" + d;
  return /^01[3-9]\d{8}$/.test(d) ? d : "";
};
