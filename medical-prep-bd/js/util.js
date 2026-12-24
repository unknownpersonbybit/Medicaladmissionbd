/* Small helpers shared by every view. No dependencies. */

import { t } from "./texts.js";

const BN = "০১২৩৪৫৬৭৮৯";

// append(null) would print the word "null". Make append/prepend skip empty values everywhere.
for (const m of ["append", "prepend"]) {
  const orig = Element.prototype[m];
  Element.prototype[m] = function (...args) { return orig.apply(this, args.filter((x) => x != null && x !== false)); };
}
export const bn = (n) => String(n).replace(/\d/g, (d) => BN[d]);
/** Bangla numbers with grouping, money as ৳, dates in Bangla (Intl "bn-BD") */
const NF = new Intl.NumberFormat("bn-BD");
export const numBn = (n) => NF.format(Number(n) || 0);
export const money = (n) => "৳" + NF.format(Math.round(Number(n) || 0));
const DF = new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" });
const DTF = new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" });
/** unix seconds -> "২২ ডিসেম্বর ২০২৬" */
export const dateBn = (sec) => (sec ? DF.format(new Date(sec * 1000)) : "");
export const dateTimeBn = (sec) => (sec ? DTF.format(new Date(sec * 1000)) : "");
export const daysLeft = (sec) => Math.max(0, Math.ceil((sec * 1000 - Date.now()) / 86400000));
export const fmt = (n, dec = 0) => bn(Number(n).toFixed(dec).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1"));
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const LETTERS = ["ক", "খ", "গ", "ঘ"];

export function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return bn(String(m).padStart(2, "0")) + ":" + bn(String(s).padStart(2, "0"));
}
export function fmtDuration(sec) {
  sec = Math.round(sec);
  const m = Math.floor(sec / 60), s = sec % 60;
  return (m ? t("{n} মিনিট", { n: bn(m) }) + " " : "") + (s || !m ? t("{n} সেকেন্ড", { n: bn(s) }) : "");
}
export function fmtDate(ts) {
  try {
    return new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(ts));
  } catch { return new Date(ts).toLocaleString(); }
}
export const todayKey = (d = new Date()) => {
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Tiny element builder: h("div", {class:"x", onclick:fn}, "text", child) */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith("--")) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k === "dataset") Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- random ---------- */
function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return (h ^= h >>> 16) >>> 0; };
}
export function rngFrom(seed) {
  const s = xmur3(String(seed))();
  let a = s;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/** Normalise text for searching: Bangla digits to ASCII, lower case, strip joiners and spaces. */
export function norm(s) {
  return String(s).replace(/[০-৯]/g, (d) => BN.indexOf(d)).replace(/[\u200c\u200d]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/* ---------- icons ---------- */
const P = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  book: '<path d="M4 4h6a3 3 0 013 3v13a2 2 0 00-2-2H4z"/><path d="M20 4h-6a3 3 0 00-3 3v13a2 2 0 012-2h7z"/>',
  test: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9z"/><path d="M9 14l2 2 4-4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  moon: '<path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  xcircle: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  send: '<path d="M21 4L3 11l6 2 2 6 3-4 5 3z"/>',
  leaf: '<path d="M5 19c0-9 5-14 15-14 0 10-5 15-14 15"/><path d="M5 19l8-8"/>',
  flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3"/><path d="M8 15h8"/>',
  atom: '<circle cx="12" cy="12" r="1.5"/><ellipse cx="12" cy="12" rx="9" ry="3.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)"/>',
  english: '<path d="M3 19L8 5l5 14M5 14.5h6M15 19v-6a3 3 0 016 0v6M15 16h6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  check: '<path d="M5 13l4 4 10-10"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  cards: '<rect x="3" y="7" width="14" height="13" rx="2"/><path d="M7 7V4h14v13h-4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 5-7 8-7s7 2 8 7"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
  refresh: '<path d="M20 11a8 8 0 10-2.3 6M20 4v7h-7"/>',
  print: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z"/>',
  flame: '<path d="M12 3c1 4 5 5.5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 2.5 1.5 2.5C10 8.5 11 6 12 3z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  repeat: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  megaphone: '<path d="M3 11v2a1 1 0 001 1h3l7 4V6L7 10H4a1 1 0 00-1 1zM18 9a4 4 0 010 6"/>',
  type: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3M12 15v2"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5M3 17.5l9 5 9-5"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  logout: '<path d="M10 4H5a1 1 0 00-1 1v14a1 1 0 001 1h5M15 8l4 4-4 4M19 12H9"/>',
  wallet: '<path d="M4 7a2 2 0 012-2h12v4M4 7v11a2 2 0 002 2h14V9H6a2 2 0 01-2-2z"/><circle cx="16.5" cy="14.5" r="1"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>',
  share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8"/>',
};
export const icon = (name, extra = "") =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${P[name] || P.book}</svg>`;
export const iconEl = (name) => { const s = document.createElement("span"); s.style.display = "contents"; s.innerHTML = icon(name); return s.firstChild; };

/* ---------- toast / modal / sheet ---------- */
export function toast(msg, type = "") {
  let box = $(".toasts");
  if (!box) { box = h("div", { class: "toasts", role: "status", "aria-live": "polite" }); document.body.append(box); }
  const t = h("div", { class: "toast " + type }, msg);
  box.append(t);
  setTimeout(() => t.remove(), 3000);
}

export function modal({ title, body, actions = [], wide = false, dismissible = true }) {
  return new Promise((resolve) => {
    const m = h("div", { class: "modal" + (wide ? " wide" : ""), role: "dialog", "aria-modal": "true", "aria-label": title || "" });
    if (title) m.append(h("h3", {}, title));
    if (typeof body === "string") m.append(h("div", { html: body })); else if (body) m.append(body);
    const scrim = h("div", { class: "scrim" }, m);
    const close = (v) => { scrim.remove(); document.removeEventListener("keydown", onKey); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape" && dismissible) close(null); };
    document.addEventListener("keydown", onKey);
    if (dismissible) scrim.addEventListener("pointerdown", (e) => { if (e.target === scrim) close(null); });
    if (actions.length) {
      const bar = h("div", { class: "actions" });
      for (const a of actions) {
        bar.append(h("button", { class: "btn rip " + (a.class || ""), onclick: async () => {
          if (a.onclick) { const r = await a.onclick(m); if (r === false) return; }
          close(a.value);
        } }, a.label));
      }
      m.append(bar);
    }
    document.body.append(scrim);
    const first = $("input,textarea,button.btn-primary,button.btn", m); if (first) first.focus({ preventScroll: true });
    m.close = close;
  });
}
export const confirmBox = (title, text, ok = t("হ্যাঁ"), cancel = t("না"), danger = false) =>
  modal({ title, body: h("p", {}, text), actions: [{ label: cancel, value: false, class: "btn-ghost" }, { label: ok, value: true, class: danger ? "btn-danger" : "btn-primary" }] });

export function sheet(content) {
  const scrim = h("div", { class: "scrim", style: { placeItems: "end stretch", padding: 0 } });
  const s = h("div", { class: "sheet" }, content);
  scrim.append(s);
  scrim.addEventListener("pointerdown", (e) => { if (e.target === scrim) scrim.remove(); });
  s.addEventListener("click", (e) => { if (e.target.closest("a")) scrim.remove(); });
  document.body.append(scrim);
  return () => scrim.remove();
}

/* ---------- ripple on any .rip element ---------- */
export function initRipple() {
  document.addEventListener("pointerdown", (e) => {
    const t = e.target.closest(".rip, .btn, .icon-btn, .opt, .qa, .srow, .dock a, .dock button, .seg button, .tabs button, .nb, .set .ring");
    if (!t || t.disabled) return;
    const r = t.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 2.2;
    const s = h("span", { class: "ripple", style: { width: size + "px", height: size + "px", left: e.clientX - r.left - size / 2 + "px", top: e.clientY - r.top - size / 2 + "px" } });
    if (getComputedStyle(t).position === "static") t.style.position = "relative";
    t.style.overflow = t.style.overflow || "hidden";
    t.append(s);
    setTimeout(() => s.remove(), 650);
  }, { passive: true });
}

/* ---------- confetti ---------- */
export function confetti(ms = 2600) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = h("canvas", { id: "confetti" });
  document.body.append(c);
  const ctx = c.getContext("2d");
  const W = (c.width = innerWidth), H = (c.height = innerHeight);
  const colors = ["#0a8f7c", "#e0434a", "#2b7be4", "#e08a1e", "#7c5cd6", "#d4437c", "#1e9e5f"];
  const bits = Array.from({ length: 110 }, () => ({ x: W / 2 + (Math.random() - 0.5) * 120, y: H * 0.35, vx: (Math.random() - 0.5) * 11, vy: -Math.random() * 12 - 3, r: Math.random() * 6 + 3, c: colors[(Math.random() * colors.length) | 0], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, shape: Math.random() < 0.5 }));
  const t0 = performance.now();
  (function tick(t) {
    const p = (t - t0) / ms;
    ctx.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.vy += 0.28; b.x += b.vx; b.y += b.vy; b.rot += b.vr; b.vx *= 0.995;
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - p); ctx.translate(b.x, b.y); ctx.rotate(b.rot); ctx.fillStyle = b.c;
      if (b.shape) { ctx.beginPath(); ctx.arc(0, 0, b.r, 0, 7); ctx.fill(); } else ctx.fillRect(-b.r, -b.r / 2, b.r * 2, b.r);
      ctx.restore();
    }
    if (p < 1) requestAnimationFrame(tick); else c.remove();
  })(t0);
}

/** Animate a number from 0 to `to` inside `el` (Bangla digits). */
export function countUp(el, to, ms = 900, decimals = 0) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = fmt(to, decimals); return; }
  const t0 = performance.now();
  (function step(t) {
    const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(to * e, decimals);
    if (p < 1) requestAnimationFrame(step); else el.textContent = fmt(to, decimals);
  })(t0);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = h("textarea", { style: { position: "fixed", opacity: 0 } }); ta.value = text; document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {} ta.remove(); return ok;
  }
}

export function downloadFile(name, text, type = "application/json") {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
