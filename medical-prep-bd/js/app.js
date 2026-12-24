import { CONFIG } from "./config.js";
import { h, $, icon, initRipple, sheet, modal, toast } from "./util.js";
import { prefs } from "./store.js";
import { boot, brand, developer, setting, S, loadRemote, ping } from "./data.js";
import { initBg } from "./bg.js";
import * as student from "./views/home.js";
import * as study from "./views/study.js";
import * as exam from "./views/exam.js";
import * as me from "./views/me.js";
import * as rev from "./views/review.js";
import * as prem from "./views/premium.js";
import { startAuth } from "./auth.js";
import { premiumOn, loginOn } from "./data.js";
import { t } from "./texts.js";

const view = $("#view");

/* ---------------- routes ---------------- */
const routes = () => [
  [/^\/?$/, student.home, t("হোম")],
  [/^\/subjects$/, student.subjects, t("বিষয়সমূহ")],
  [/^\/s\/([\w-]+)$/, student.subject, t("বিষয়")],
  [/^\/study\/([\w-]+)\/(\d+)$/, study.studySet, t("অধ্যয়ন")],
  [/^\/drill\/(mistakes|saved|learned)$/, study.drill, t("অনুশীলন")],
  [/^\/tests$/, exam.setup, t("টেস্ট")],
  [/^\/exam$/, exam.run, t("পরীক্ষা")],
  [/^\/result\/([\w-]+)$/, exam.result, t("ফলাফল")],
  [/^\/daily$/, me.daily, t("দৈনিক চ্যালেঞ্জ")],
  [/^\/review$/, rev.review, t("আজকের রিভিশন")],
  [/^\/mynotes$/, rev.myNotes, t("নিজের নোট")],
  [/^\/progress$/, me.progress, t("অগ্রগতি")],
  [/^\/saved$/, me.saved, t("সংরক্ষিত প্রশ্ন")],
  [/^\/mistakes$/, me.mistakes, t("ভুল খাতা")],
  [/^\/notes$/, me.notes, t("সূত্র ও নোট")],
  [/^\/contact$/, me.contact, t("যোগাযোগ")],
  [/^\/settings$/, me.settings, t("সেটিংস")],
  [/^\/search$/, me.search, t("খুঁজুন")],
  [/^\/premium$/, prem.premium, t("প্রিমিয়াম")],
  [/^\/account$/, prem.accountPage, t("আমার অ্যাকাউন্ট")],
  [/^\/p\/(terms|refund|privacy|advertise)$/, prem.textPage, t("তথ্য")],
  [/^\/admin$/, () => import("./views/admin.js").then((m) => m.admin), t("অ্যাডমিন"), true],
];

let cleanup = null;
let routeToken = 0;

async function navigate() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, qs] = raw.split("?");
  const query = Object.fromEntries(new URLSearchParams(qs || ""));
  const token = ++routeToken;
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  let handler = null, params = [], title = "", lazy = false;
  for (const [re, fn, ttl, lz] of routes()) { const m = path.match(re); if (m) { handler = fn; params = m.slice(1); title = ttl; lazy = !!lz; break; } }
  view.innerHTML = "";
  view.append(h("div", { class: "skel", style: { width: "55%", height: "32px" } }), h("div", { class: "skel" }), h("div", { class: "skel", style: { width: "80%" } }));
  try {
    if (!handler) { view.innerHTML = ""; view.append(notFound()); return; }
    let fn = handler;
    // lazy view modules return their handler from a promise
    if (lazy) fn = await handler();
    const box = h("div", { class: "view-in" });
    const result = await fn(box, params, query);
    if (token !== routeToken) return; // user already navigated elsewhere
    view.innerHTML = "";
    view.append(box);
    if (typeof result === "function") cleanup = result;
    document.title = (title && path !== "/" && path !== "" ? title + " - " : "") + brand().name;
    markNav(path);
    reveal(box);
    if (!query.keep) window.scrollTo({ top: 0 });
    view.focus({ preventScroll: true });
  } catch (err) {
    console.error(err);
    if (token !== routeToken) return;
    view.innerHTML = "";
    view.append(errorBox(err));
  }
}

function notFound() {
  return h("div", { class: "empty" }, h("div", { class: "sb" }, h("span", { html: icon("search") })), h("h2", {}, t("পাতাটি পাওয়া যায়নি")), h("p", {}, t("লিংকটি ভুল হতে পারে।")), h("a", { class: "btn btn-primary", href: "#/" }, t("হোমে ফিরুন")));
}
function errorBox(err) {
  return h("div", { class: "empty" }, h("div", { class: "sb", style: { "--c": "var(--pulse)" } }, h("span", { html: icon("alert") })), h("h2", {}, t("লোড করা যায়নি")),
    h("p", {}, t("ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।")), h("button", { class: "btn btn-primary", onclick: () => navigate() }, t("আবার চেষ্টা করুন")),
    h("p", { class: "muted small", style: { marginTop: "1rem" } }, String(err && err.message || err)));
}

/* ---------------- shell ---------------- */
const navItems = () => [
  { href: "#/", label: t("হোম"), icon: "home", m: /^\/?$/ },
  { href: "#/subjects", label: t("বিষয়"), icon: "book", m: /^\/(subjects|s\/|study\/|drill\/)/ },
  { href: "#/tests", label: t("টেস্ট"), icon: "test", m: /^\/(tests|exam|result)/ },
  { href: "#/progress", label: t("অগ্রগতি"), icon: "chart", m: /^\/(progress|mistakes|saved)/ },
];
const deskExtra = () => [
  { href: "#/daily", label: t("দৈনিক"), m: /^\/daily/ },
  { href: "#/review", label: t("রিভিশন"), m: /^\/review/ },
  { href: "#/notes", label: t("নোট"), m: /^\/notes/ },
  { href: "#/contact", label: t("যোগাযোগ"), m: /^\/contact/ },
];

const fallbackImg = (src) => (e) => { e.target.onerror = null; e.target.src = src; };

function renderShell() {
  const b = brand();
  const top = $("#top");
  top.innerHTML = "";
  top.append(
    h("a", { class: "brand", href: "#/", "aria-label": b.name }, h("img", { src: b.logo, alt: "", width: 38, height: 38, id: "brand-logo", onerror: fallbackImg("assets/logo.svg") }), h("span", {}, b.name)),
    h("nav", { class: "nav", "aria-label": t("মেনু") }, [...navItems(), ...deskExtra()].map((n) => h("a", { href: n.href, dataset: { m: n.m.source } }, n.label))),
    h("div", { class: "search-wrap" },
      h("form", { class: "search-box", role: "search", onsubmit: (e) => { e.preventDefault(); const v = e.target.q.value.trim(); if (v) location.hash = "#/search?q=" + encodeURIComponent(v); } },
        h("span", { html: icon("search") }), h("input", { name: "q", type: "search", placeholder: t("প্রশ্ন খুঁজুন"), "aria-label": t("প্রশ্ন খুঁজুন") })),
      h("button", { class: "icon-btn search-btn", type: "button", "aria-label": t("খুঁজুন"), onclick: openSearch }, h("span", { html: icon("search") })),
      h("button", { class: "icon-btn", type: "button", id: "theme-btn", "aria-label": t("থিম বদলান"), onclick: toggleTheme })));
  syncThemeIcon();

  const dock = $("#dock");
  dock.innerHTML = "";
  for (const n of navItems()) dock.append(h("a", { href: n.href, dataset: { m: n.m.source } }, h("span", { html: icon(n.icon) }), n.label));
  dock.append(h("button", { type: "button", onclick: openMore }, h("span", { html: icon("menu") }), t("আরও")));

  const dev = developer();
  const foot = $("#foot");
  foot.innerHTML = "";
  foot.append(
    h("div", { class: "row" }, h("strong", {}, b.name), h("span", { class: "muted" }, b.tagline)),
    h("div", { class: "row" },
      h("a", { class: "dev-pill rip", href: dev.telegram, target: "_blank", rel: "noopener noreferrer" }, h("img", { src: dev.photo, alt: "", width: 28, height: 28, onerror: fallbackImg("assets/developer.svg") }), h("span", {}, t("ডেভেলপার: {name}", { name: dev.name }))),
      h("a", { href: "#/contact" }, t("যোগাযোগ ও ভুল রিপোর্ট")), h("a", { href: "#/settings" }, t("সেটিংস")), premiumOn() ? h("a", { href: "#/premium" }, t("প্রিমিয়াম")) : null, loginOn() ? h("a", { href: "#/account" }, t("আমার অ্যাকাউন্ট")) : null, h("a", { href: "#/admin", class: "muted" }, t("অ্যাডমিন"))),
    h("p", { class: "muted small", style: { margin: 0 } }, setting("footerNote", t("এই সাইটের প্রশ্ন ও উত্তর অনুশীলনের জন্য। কোনো ভুল পেলে ডেভেলপারকে জানান। চূড়ান্ত প্রস্তুতির আগে পাঠ্যবইয়ের সঙ্গে মিলিয়ে নিন।"))));

  const ban = $("#banner");
  ban.innerHTML = "";
  if (setting("announcementOn", "") === "true" && setting("announcement", "")) ban.append(h("div", { class: "banner" }, setting("announcement", "")));

  const fav = $("#fav");
  if (fav && b.logo.startsWith("data:")) { fav.href = b.logo; fav.removeAttribute("type"); }
  const accent = setting("accent", "");
  if (/^#[0-9a-f]{6}$/i.test(accent)) document.documentElement.style.setProperty("--brand", accent);
}
function markNav(path) {
  for (const a of document.querySelectorAll(".nav a, .dock a")) {
    const re = new RegExp(a.dataset.m);
    if (re.test(path)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
}
function openMore() {
  const items = [["bolt", t("দৈনিক চ্যালেঞ্জ"), "#/daily"], ["repeat", t("আজকের রিভিশন"), "#/review"], ["edit", t("নিজের নোট"), "#/mynotes"], ["xcircle", t("ভুল খাতা"), "#/mistakes"], ["bookmark", t("সংরক্ষিত প্রশ্ন"), "#/saved"], ["note", t("সূত্র ও নোট"), "#/notes"], ["search", t("প্রশ্ন খুঁজুন"), "#/search"], ["gear", t("সেটিংস"), "#/settings"], ["send", t("ডেভেলপারের সঙ্গে যোগাযোগ"), "#/contact"]];
  if (premiumOn()) items.unshift(["crown", t("প্রিমিয়াম"), "#/premium"]);
  if (loginOn()) items.unshift(["user", t("আমার অ্যাকাউন্ট"), "#/account"]);
  sheet(h("div", {}, h("h3", {}, t("আরও")), items.map(([ic, t, href]) => h("a", { href }, h("span", { html: icon(ic) }), t))));
}
function openSearch() {
  const input = h("input", { type: "search", placeholder: t("প্রশ্নের শব্দ লিখুন"), "aria-label": t("প্রশ্ন খুঁজুন") });
  modal({ title: t("প্রশ্ন খুঁজুন"), body: h("form", { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) { location.hash = "#/search?q=" + encodeURIComponent(input.value.trim()); e.target.closest(".scrim").remove(); } } }, input) , actions: [{ label: t("বাতিল"), value: null, class: "btn-ghost" }, { label: t("খুঁজুন"), value: 1, class: "btn-primary", onclick: () => { if (!input.value.trim()) return false; location.hash = "#/search?q=" + encodeURIComponent(input.value.trim()); } }] });
}

/* ---------------- small polish ---------------- */
/** list items fade in as they scroll into view (skipped when the visitor prefers less motion) */
let io = null;
function reveal(scope) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
  io = io || new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }, { rootMargin: "0px 0px -6% 0px" });
  scope.querySelectorAll(".srow, .set, .qa, .plan-card, .panel, .note-item, .q").forEach((el, i) => {
    if (el.getBoundingClientRect().top < innerHeight) { el.style.setProperty("--d", Math.min(i, 8) * 45 + "ms"); el.classList.add("rv", "in"); return; }
    el.classList.add("rv"); io.observe(el);
  });
}
window.addEventListener("keydown", (e) => {
  if (e.key === "/" && !e.target.closest("input,textarea,select") && !e.ctrlKey && !e.metaKey) { const i = $(".search-box input"); if (i && i.offsetParent) { e.preventDefault(); i.focus(); } else openSearch(); }
});
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); window.__installPrompt = e; window.dispatchEvent(new Event("mpb:install")); });

/* ---------------- theme and font ---------------- */
export function applyPrefs() {
  const p = prefs.get();
  const dark = p.theme === "dark" || (p.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.setProperty("--fs", p.font);
  document.dispatchEvent(new Event("themechange"));
  syncThemeIcon();
}
function syncThemeIcon() {
  const btn = $("#theme-btn");
  if (btn) btn.innerHTML = icon(document.documentElement.dataset.theme === "dark" ? "sun" : "moon");
}
function toggleTheme() {
  prefs.set({ theme: document.documentElement.dataset.theme === "dark" ? "light" : "dark" });
  applyPrefs();
}
window.addEventListener("mpb:prefs", applyPrefs);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (prefs.get().theme === "auto") applyPrefs(); });
/** other modules call this after changing brand/developer settings */
window.addEventListener("mpb:settings", () => { renderShell(); markNav((location.hash.replace(/^#/, "") || "/").split("?")[0]); });

/* ---------------- start ---------------- */
async function start() {
  initRipple();
  initBg();
  renderShell();
  try {
    await boot();
  } catch (e) {
    console.error(e);
    view.innerHTML = "";
    view.append(errorBox(e));
    return;
  }
  startAuth();
  renderShell(); // now with the logo, name and developer photo from the database
  try { if (!sessionStorage.getItem("mpb-visit")) { sessionStorage.setItem("mpb-visit", "1"); ping("visit"); } } catch {}
  window.addEventListener("hashchange", navigate);
  navigate();
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
start();
export { navigate, loadRemote };
