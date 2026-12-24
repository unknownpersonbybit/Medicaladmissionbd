/* Google sign-in (optional), the student's session and account details.
   The Google script is loaded only when the student opens the login screen, so nobody is tracked just for visiting. */
import { api, S, loginOn, googleClientId, clearPrivateCaches } from "./data.js";
import { ent } from "./ent.js";
import { h, toast } from "./util.js";
import { t } from "./texts.js";
import { errMsg } from "./errors.js";
import { store } from "./store.js";
import * as sync from "./sync.js";

export const account = { orders: [], devices: [], user: null };

export function deviceId() {
  let id = store.read("device", "");
  if (!id) { id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""); store.write("device", id); }
  return id;
}
const deviceLabel = () => {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? "অ্যান্ড্রয়েড" : /iPhone|iPad/.test(ua) ? "আইফোন/আইপ্যাড" : /Windows/.test(ua) ? "উইন্ডোজ" : /Mac/.test(ua) ? "ম্যাক" : /Linux/.test(ua) ? "লিনাক্স" : "ডিভাইস";
  const br = /Edg\//.test(ua) ? "এজ" : /Chrome\//.test(ua) ? "ক্রোম" : /Firefox\//.test(ua) ? "ফায়ারফক্স" : /Safari\//.test(ua) ? "সাফারি" : "ব্রাউজার";
  return os + " · " + br;
};

let gsiPromise = null;
function loadGsi() {
  if (window.google && window.google.accounts) return Promise.resolve();
  if (!gsiPromise) gsiPromise = new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.defer = true;
    s.onload = () => res(); s.onerror = () => { gsiPromise = null; rej(new Error("Failed to fetch")); };
    document.head.append(s);
  });
  return gsiPromise;
}

function apply(r) {
  ent.set(r.token, r.user);
  account.user = r.user; account.orders = r.orders || account.orders; if (r.devices) account.devices = r.devices;
}

/** called with the credential Google hands back */
export async function signIn(credential) {
  const r = await api("/api/auth/google", { method: "POST", body: { credential, deviceId: deviceId(), label: deviceLabel() } });
  apply(r);
  sync.afterLogin().catch(() => {});
  return r;
}

/** draws Google's own button into `box`. onDone(err|null) is called after the sign-in attempt. */
export async function googleButton(box, onDone, { text = "signin_with" } = {}) {
  if (!loginOn()) { box.append(h("p", { class: "muted small" }, t("লগইন এখন চালু নেই।"))); return; }
  box.append(h("div", { class: "skel", style: { width: "240px", height: "44px" } }));
  try { await loadGsi(); } catch (e) { box.innerHTML = ""; box.append(h("p", { class: "notice warn" }, t("গুগলের সঙ্গে যোগাযোগ করা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।"))); return; }
  box.innerHTML = "";
  window.google.accounts.id.initialize({
    client_id: googleClientId(), ux_mode: "popup", auto_select: false, cancel_on_tap_outside: true,
    callback: async (resp) => {
      try { await signIn(resp.credential); toast(t("লগইন হয়েছে")); onDone && onDone(null); }
      catch (e) { if (e.message === "device_limit") { deviceLimitDialog(e, resp.credential, onDone); return; } toast(errMsg(e), "err"); onDone && onDone(e); }
    },
  });
  window.google.accounts.id.renderButton(box, { type: "standard", theme: "outline", size: "large", text, shape: "pill", locale: "bn", width: 260 });
}

async function deviceLimitDialog(e, credential, onDone) {
  const { modal } = await import("./util.js");
  const list = (e.data && e.data.devices) || [];
  const body = h("div", {}, h("p", {}, t("এই অ্যাকাউন্টে সর্বোচ্চ {n}টি ডিভাইসে লগইন করা যায়। একটি পুরোনো ডিভাইস সরান:", { n: (e.data && e.data.limit) || "" })),
    ...list.map((d) => h("div", { class: "row", style: { justifyContent: "space-between", margin: "0.4rem 0" } }, h("span", {}, d.label || t("ডিভাইস")),
      h("button", { class: "btn btn-sm", type: "button", onclick: async (ev) => {
        ev.currentTarget.disabled = true;
        try { await api("/api/auth/device-remove", { method: "POST", body: { ticket: e.data.ticket, deviceId: d.id } }); await signIn(credential); toast(t("লগইন হয়েছে")); document.querySelector(".scrim") && document.querySelector(".scrim").remove(); onDone && onDone(null); }
        catch (er) { toast(errMsg(er), "err"); }
      } }, t("সরান")))));
  await modal({ title: t("ডিভাইসের সীমা পূর্ণ"), body, actions: [{ label: t("বন্ধ করুন"), value: 1, class: "btn-ghost" }] });
}

/** fresh token and account details from the Worker (at login, after an order is approved, and at most once a day otherwise) */
export async function refresh(force = false) {
  if (!ent.loggedIn() || !loginOn()) return null;
  if (!force && !ent.stale() && account.user) return account;
  try {
    const r = await api("/api/me", { user: true, timeout: 8000 });
    apply(r);
    return account;
  } catch (e) {
    if (e.status === 401 || e.status === 403) { logout(true); if (e.message === "banned") toast(errMsg(e), "err"); }
    return null;
  }
}
export function logout(silent = false) {
  sync.stop();
  ent.clear(); clearPrivateCaches();
  account.orders = []; account.devices = []; account.user = null;
  try { window.google && window.google.accounts.id.disableAutoSelect(); } catch {}
  if (!silent) toast(t("লগআউট হয়েছে"));
}
export async function deleteAccount() {
  await api("/api/me", { method: "DELETE", user: true });
  sync.stop(); ent.clear(); clearPrivateCaches();
  account.orders = []; account.devices = []; account.user = null;
}
/** runs once when the site opens */
export function startAuth() {
  if (!S.apiOn || !loginOn()) return;
  if (ent.loggedIn()) { refresh().then(() => sync.start()).catch(() => {}); }
  window.addEventListener("pagehide", () => sync.flush(true));
}
