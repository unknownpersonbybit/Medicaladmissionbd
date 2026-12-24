/* helpers shared by the Worker tests */
import worker from "../worker/index.js";
import { makeDB } from "./d1shim.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));

export let passed = 0, failed = 0;
export function ok(cond, msg) { if (cond) passed++; else { failed++; console.log("  FAIL:", msg); } }
export function eq(a, b, msg) { const A = JSON.stringify(a), B = JSON.stringify(b); if (A === B) passed++; else { failed++; console.log("  FAIL:", msg, "\n    got     ", A, "\n    expected", B); } }
export const summary = () => { console.log(`${passed} passed, ${failed} failed`); if (failed) process.exitCode = 1; };

/* a test RSA key pair that plays "Google" */
const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const kp2 = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", kp.publicKey)), kid: "test-kid", alg: "RS256", use: "sig" };
export const CLIENT_ID = "test-client.apps.googleusercontent.com";
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
export async function googleToken(claims = {}, { kid = "test-kid", key = kp.privateKey } = {}) {
  const h = b64({ alg: "RS256", kid, typ: "JWT" });
  const t = Math.floor(Date.now() / 1000);
  const p = b64({ iss: "https://accounts.google.com", aud: CLIENT_ID, sub: "g-1", email: "a@example.com", email_verified: true, name: "পরীক্ষার্থী", picture: "https://x/p.png", iat: t, exp: t + 3600, ...claims });
  const sig = Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${h}.${p}`))).toString("base64url");
  return `${h}.${p}.${sig}`;
}
export const otherKey = kp2.privateKey;
const realFetch = globalThis.fetch;
export const fetched = [];
globalThis.fetch = async (u, init) => {
  const url = String(u && u.url || u);
  if (url.startsWith("https://jwks.test/")) return new Response(JSON.stringify({ keys: [jwk] }), { headers: { "content-type": "application/json" } });
  if (url.startsWith("https://api.telegram.org/")) { fetched.push({ url, body: init && init.body }); return new Response("{}"); }
  return realFetch(u, init);
};

export function makeEnv(extra = {}) {
  const DB = makeDB(path.join(here, "../worker/schema.sql"));
  return { DB, TOKEN_SECRET: "test-secret-1234567890", ADMIN_PASSWORD: "pw-test", ADMIN_EMAILS: "boss@example.com", GOOGLE_JWKS_URL: "https://jwks.test/certs", ALLOWED_ORIGIN: "*", ...extra };
}
export const ctx = { waitUntil: (p) => p };
export async function call(env, method, p, { body, token, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (body !== undefined) h["Content-Type"] = "application/json";
  if (token) h.Authorization = "Bearer " + token;
  const res = await worker.fetch(new Request("https://api.test" + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined }), env, ctx);
  if (raw) return res;
  let data = null; const text = await res.text(); try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}
export async function adminToken(env) { return (await call(env, "POST", "/api/login", { body: { password: env.ADMIN_PASSWORD } })).data.token; }
export async function setSettings(env, admin, obj) { return call(env, "PUT", "/api/admin/settings", { token: admin, body: obj }); }
export async function loginStudent(env, claims = {}, device = {}) {
  return call(env, "POST", "/api/auth/google", { body: { credential: await googleToken(claims), ...device } });
}
export const PLANS = [
  { id: "m1", name: "১ মাস", price: 300, sale: null, dur: { kind: "months", months: 1 }, flags: ["allQuestions", "noAds", "explanations", "cloudSync"], active: true },
  { id: "ads", name: "শুধু বিজ্ঞাপনমুক্ত", price: 99, dur: { kind: "months", months: 1 }, flags: ["noAds"], active: true },
  { id: "life", name: "আজীবন", price: 2000, sale: 1500, dur: { kind: "life" }, flags: ["allQuestions", "noAds", "explanations", "cloudSync", "premiumTests", "proAnalytics", "exportPdf"], active: true },
];
export const METHODS = [{ id: "bkash", name: "বিকাশ", number: "01700000000", type: "personal", on: true, steps: "টাকা পাঠান", regex: "" }, { id: "nagad", name: "নগদ", number: "01800000000", type: "agent", on: true }];
