/* Ads, fully controlled from the admin panel ("বিজ্ঞাপন" tab). Nothing here runs unless the admin switches ads on.
   Slots: "interstitial" (shown when a student starts a test, with a short wait), "home", "study", "result" banners, and
   a banner every N questions in practice. Ads are never shown while a timed test is running. */
import { h } from "./util.js";
import { t } from "./texts.js";
import { adsConfig, ping } from "./data.js";
import { store } from "./store.js";

export const SLOTS = ["interstitial", "home", "study", "practice", "result"];
const okUrl = (u) => /^https:\/\//i.test(String(u || ""));
const okImg = (u) => okUrl(u) || /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(String(u || ""));

/** Is this slot config something we can draw? */
export function slotUsable(s) {
  if (!s || !s.on) return false;
  return s.type === "image" ? okImg(s.image) && okUrl(s.link) : !!String(s.html || "").trim();
}
export function slotConfig(name) {
  const c = adsConfig();
  if (!c.on) return null;
  const s = c.slots[name];
  return slotUsable(s) ? s : null;
}

/** Draw one ad from its config. "safe" mode puts the code in a sandboxed frame; "direct" mode runs it in the page
    (some networks, such as AdSense, need that). Used by the admin preview as well. */
export function renderSlot(s, { label = true } = {}) {
  let inner;
  if (s.type === "image") {
    inner = h("a", { href: s.link, target: "_blank", rel: "noopener noreferrer sponsored", class: "ad-img" }, h("img", { src: s.image, alt: s.alt || t("বিজ্ঞাপন"), loading: "lazy", style: { maxHeight: (Number(s.height) || 250) + "px" } }));
  } else if (s.mode === "direct") {
    inner = h("div", { class: "ad-direct" });
    try { inner.append(document.createRange().createContextualFragment(String(s.html))); } catch {}
  } else {
    const doc = '<!doctype html><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;background:transparent}body{display:flex;justify-content:center}</style>' + String(s.html);
    inner = h("iframe", { class: "ad-frame", sandbox: "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms", referrerpolicy: "no-referrer", title: t("বিজ্ঞাপন"), loading: "lazy", style: { height: Math.min(600, Math.max(50, Number(s.height) || 100)) + "px" } });
    inner.srcdoc = doc;
  }
  return h("aside", { class: "ad", "aria-label": t("বিজ্ঞাপন") }, label ? h("span", { class: "ad-tag" }, t("বিজ্ঞাপন")) : null, inner);
}

/** A banner for a page slot, or null when ads are off / the slot is empty. */
export function adBox(name) {
  const s = slotConfig(name);
  if (!s) return null;
  return renderSlot(s);
}

/** Every N questions of practice. Returns a banner or null. */
export function practiceAd(index) {
  const c = adsConfig();
  const n = Number(c.practiceEvery) || 0;
  if (!c.on || n < 2 || index === 0 || index % n !== 0) return null;
  return adBox("practice");
}

/** Shown when a student starts a test. Resolves when the student continues. Never blocks longer than skipSec. */
export function showInterstitial() {
  const c = adsConfig();
  const s = slotConfig("interstitial");
  if (!s) return Promise.resolve();
  const wait = Math.min(15, Math.max(0, Number(c.interstitial.skipSec) || 0));
  const gap = Math.max(0, Number(c.interstitial.everyMin) || 0) * 60000;
  const last = store.read("adlast", 0);
  if (gap && Date.now() - last < gap) return Promise.resolve();
  store.write("adlast", Date.now());
  ping("ad_view");
  return new Promise((resolve) => {
    let left = wait;
    const go = h("button", { class: "btn btn-primary", type: "button", disabled: left > 0, onclick: () => { clearInterval(timer); scrim.remove(); document.removeEventListener("keydown", onKey); resolve(); } });
    const paint = () => { go.disabled = left > 0; go.textContent = left > 0 ? t("{n} সেকেন্ড পরে এগিয়ে যেতে পারবেন", { n: String(left).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]) }) : t("পরীক্ষা শুরু করুন"); };
    const modal = h("div", { class: "modal ad-modal", role: "dialog", "aria-modal": "true", "aria-label": t("বিজ্ঞাপন") },
      h("div", { class: "ad-modal-body" }, renderSlot(s)), h("div", { class: "actions" }, go));
    const scrim = h("div", { class: "scrim" }, modal);
    const onKey = (e) => { if (e.key === "Escape" && left <= 0) go.click(); };
    document.addEventListener("keydown", onKey);
    document.body.append(scrim);
    paint();
    const timer = setInterval(() => { left--; paint(); if (left <= 0) { clearInterval(timer); go.focus({ preventScroll: true }); } }, 1000);
  });
}
