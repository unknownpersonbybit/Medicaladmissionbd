/* Premium page, checkout (manual bKash / Nagad / Rocket payment, approved by the admin), account page and the small text pages.
   Nothing here decides who is Premium: the Worker signs the token, js/ent.js reads it. This file only shows things and sends the order. */
import { h, icon, toast, modal, confirmBox, money, dateBn, dateTimeBn, daysLeft, bn, copyText } from "../util.js";
import { S, api, premiumOn, loginOn, benefitOn, jsonSetting, developer, setting, explCoverage } from "../data.js";
import { FLAGS, FLAG_KEYS } from "../flags.js";
import { ent } from "../ent.js";
import { account, googleButton, refresh, logout, deleteAccount, deviceId } from "../auth.js";
import * as sync from "../sync.js";
import { errMsg } from "../errors.js";
import { t } from "../texts.js";

const STATUS = { pending: ["অপেক্ষমাণ", "warn"], approved: ["অনুমোদিত", "ok"], rejected: ["বাতিল", "bad"], refunded: ["ফেরত", "bad"] };
const METHOD_TYPE = { personal: "পার্সোনাল", agent: "এজেন্ট", merchant: "মার্চেন্ট" };
const durLabel = (d = {}) => (d.kind === "life" ? t("আজীবন") : d.kind === "exam" ? t("পরীক্ষা পর্যন্ত") : t("{n} মাস", { n: bn(d.months || 1) }));
const priceOf = (p) => (Number(p.sale) > 0 && Number(p.sale) < Number(p.price) ? Number(p.sale) : Number(p.price));
const plans = () => jsonSetting("plans", []).filter((p) => p.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
const methods = () => jsonSetting("methods", []).filter((m) => m.on !== false).sort((a, b) => (a.order || 0) - (b.order || 0));

/* ---------- small pieces other pages use ---------- */
export function premiumStrip() {
  if (!premiumOn()) return null;
  if (ent.active()) {
    return h("a", { class: "premium-strip on", href: "#/account" }, h("span", { class: "sb", html: icon("crown") }),
      h("span", {}, h("b", {}, t("প্রিমিয়াম চালু আছে")), h("small", {}, ent.expires() >= 4102444800 ? t("আজীবন") : t("মেয়াদ {n} দিন বাকি", { n: bn(daysLeft(ent.expires())) }))));
  }
  return h("a", { class: "premium-strip", href: "#/premium" }, h("span", { class: "sb", html: icon("crown") }),
    h("span", {}, h("b", {}, t("প্রিমিয়াম নিন")), h("small", {}, t("সব প্রশ্ন, সব ব্যাখ্যা ও বিজ্ঞাপনমুক্ত ব্যবহার"))));
}
/** shown when a student taps something locked */
export function premiumPrompt(message) {
  return modal({
    title: t("প্রিমিয়ামে পাবেন"), body: h("p", {}, message),
    actions: [{ label: t("পরে"), value: false, class: "btn-ghost" }, { label: t("প্রিমিয়াম দেখুন"), value: true, class: "btn-primary", onclick: () => { location.hash = "#/premium"; } }],
  });
}

/* ---------- login box (used on the Premium and account pages) ---------- */
function loginBox(after, why) {
  const box = h("div", { class: "panel ink login-box" }, h("h2", {}, t("গুগল দিয়ে লগইন")),
    h("p", { class: "muted" }, why || t("লগইন করলে প্রিমিয়াম আপনার অ্যাকাউন্টে থাকে এবং আপনার অগ্রগতি সব ডিভাইসে মেলানো যায়। কোনো পাসওয়ার্ড লাগে না।")));
  const slot = h("div", { class: "google-slot" });
  box.append(slot, h("p", { class: "muted small" }, t("আমরা শুধু আপনার নাম ও ইমেইল রাখি। লগইন ছাড়াও সাইটের ফ্রি অংশ ব্যবহার করা যায়।")));
  googleButton(slot, (err) => { if (!err) after(); });
  return box;
}

/* ---------- /premium ---------- */
export async function premium(root) {
  const wrap = h("div"); root.append(wrap);
  const draw = () => {
    wrap.innerHTML = "";
    if (!premiumOn()) {
      wrap.append(h("div", { class: "empty" }, h("div", { class: "sb", html: icon("crown") }), h("h2", {}, t("এখন প্রিমিয়াম চালু নেই")), h("p", { class: "muted" }, t("সাইটের সব ফ্রি অংশ আগের মতোই ব্যবহার করতে পারবেন।")), h("a", { class: "btn btn-primary", href: "#/" }, t("হোমে ফিরুন"))));
      return;
    }
    const on = ent.active();
    wrap.append(h("section", { class: "premium-hero" },
      h("span", { class: "sb big", html: icon("crown") }),
      h("h1", {}, on ? t("আপনি প্রিমিয়াম সদস্য") : t("প্রিমিয়াম")),
      h("p", { class: "muted" }, on ? t("মেয়াদ: {d}", { d: ent.expires() >= 4102444800 ? t("আজীবন") : dateBn(ent.expires()) }) : t("ভর্তি প্রস্তুতির সব প্রশ্ন, ব্যাখ্যা ও সুবিধা এক জায়গায়। পেমেন্ট বিকাশ, নগদ বা রকেটে, অ্যাডমিন যাচাই করলেই চালু।")),
      on ? h("a", { class: "btn btn-primary", href: "#/account" }, t("আমার অ্যাকাউন্ট")) : null));
    wrap.append(benefitsTable());
    if (!on || ent.expires() < 4102444800) wrap.append(plansSection(draw));
    const faq = jsonSetting("faq", []);
    if (faq.length) wrap.append(h("section", { class: "section" }, h("h2", {}, t("সাধারণ প্রশ্ন")), faq.map((x) => h("details", { class: "faq" }, h("summary", {}, x.q), h("p", {}, x.a)))));
    wrap.append(policyLinks());
  };
  draw();
  // redraw only when Premium really switched on or off (a plain token refresh must not wipe the "order received" message)
  let was = ent.active() + "|" + ent.loggedIn();
  const onEnt = () => { if (!document.body.contains(wrap)) return window.removeEventListener("mpb:ent", onEnt); const now = ent.active() + "|" + ent.loggedIn(); if (now !== was) { was = now; draw(); } };
  window.addEventListener("mpb:ent", onEnt);
  return () => window.removeEventListener("mpb:ent", onEnt);
}

function benefitsTable() {
  let rows = jsonSetting("benefits", null);
  if (!Array.isArray(rows) || !rows.length) rows = FLAG_KEYS.map((f) => ({ flag: f, label: FLAGS[f].label, free: "—", premium: "✓", on: true }));
  rows = rows.filter((r) => r.on !== false && FLAGS[r.flag]).sort((a, b) => (a.order || 0) - (b.order || 0));
  const cov = explCoverage();
  return h("section", { class: "section" }, h("h2", {}, t("ফ্রি ও প্রিমিয়াম")),
    h("div", { class: "tbl-wrap" }, h("table", { class: "tbl ben" }, h("thead", {}, h("tr", {}, h("th", {}, t("সুবিধা")), h("th", {}, t("ফ্রি")), h("th", {}, t("প্রিমিয়াম")))),
      h("tbody", {}, rows.map((r) => h("tr", {}, h("td", {}, h("span", { class: "what" }, h("span", { class: "ic", html: icon(FLAGS[r.flag].icon) }), r.label || FLAGS[r.flag].label)), h("td", {}, r.free || "—"), h("td", {}, h("b", {}, r.premium || "✓"))))))),
    cov.n ? h("p", { class: "muted small" }, t("এখন {n}টি প্রশ্নের ব্যাখ্যা প্রস্তুত, তার মধ্যে {r}টি বিশেষজ্ঞ যাচাইকৃত।", { n: bn(cov.n), r: bn(cov.reviewed) })) : null);
}

function plansSection(redraw) {
  const list = plans();
  const sec = h("section", { class: "section", id: "plans" }, h("h2", {}, t("প্ল্যান বেছে নিন")));
  if (!list.length) { sec.append(h("p", { class: "notice" }, t("এখনো কোনো প্ল্যান যোগ করা হয়নি।"))); return sec; }
  const checkoutBox = h("div");
  const grid = h("div", { class: "plan-grid" });
  for (const p of list) {
    const price = priceOf(p);
    grid.append(h("div", { class: "plan-pick" + (p.badge ? " hot" : "") },
      p.badge ? h("span", { class: "chip badge" }, p.badge) : null,
      h("h3", {}, p.name), h("div", { class: "price" }, p.sale && price < p.price ? h("s", {}, money(p.price)) : null, h("b", {}, money(price))),
      h("small", { class: "muted" }, durLabel(p.dur)), p.desc ? h("p", { class: "small" }, p.desc) : null,
      h("button", { class: "btn btn-primary", type: "button", onclick: () => openCheckout(checkoutBox, p, redraw) }, t("কিনুন"))));
  }
  sec.append(grid, checkoutBox);
  return sec;
}

/* ---------- checkout ---------- */
function openCheckout(box, plan, redraw) {
  box.innerHTML = "";
  const again = () => openCheckout(box, plan, redraw);
  if (!ent.loggedIn()) { box.append(loginBox(again, t("অর্ডার দিতে আগে গুগল দিয়ে লগইন করুন।"))); box.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
  const ms = methods();
  if (!ms.length) { box.append(h("p", { class: "notice" }, t("এখনো কোনো পেমেন্ট মাধ্যম চালু করা হয়নি।"))); return; }
  let method = ms[0], discount = 0, coupon = "";
  const price = priceOf(plan);
  const total = h("b", {}, money(price));
  const msg = h("p", { class: "notice hide", role: "alert" });
  const sender = h("input", { type: "tel", inputmode: "numeric", id: "co-sender", placeholder: "01XXXXXXXXX", autocomplete: "tel", maxlength: 14 });
  const trx = h("input", { type: "text", id: "co-trx", placeholder: t("যেমন: 8N7A6D5EE7"), autocapitalize: "characters", autocomplete: "off", maxlength: 24 });
  const note = h("input", { type: "text", id: "co-note", placeholder: t("ঐচ্ছিক"), maxlength: 200 });
  const code = h("input", { type: "text", id: "co-coupon", placeholder: t("কুপন (থাকলে)"), autocapitalize: "characters", maxlength: 24 });
  const methodBox = h("div"), steps = h("div");
  const show = () => {
    methodBox.innerHTML = "";
    const tabs = h("div", { class: "seg", role: "tablist" });
    for (const m of ms) tabs.append(h("button", { type: "button", class: m.id === method.id ? "on" : "", onclick: () => { method = m; show(); } }, m.logo ? h("img", { src: m.logo, alt: "", width: 20, height: 20 }) : null, m.name));
    methodBox.append(tabs);
    steps.innerHTML = "";
    steps.append(h("div", { class: "panel pay-steps" },
      h("p", {}, t("{m} {k} নম্বরে {a} সেন্ড মানি করুন:", { m: method.name, k: t(METHOD_TYPE[method.type] || ""), a: money(Number(total.dataset.v || price)) })),
      h("div", { class: "row pay-num" }, h("b", { class: "num" }, method.number), h("button", { class: "btn btn-sm", type: "button", onclick: async () => { await copyText(method.number); toast(t("নম্বর কপি হয়েছে")); } }, t("কপি"))),
      method.steps ? h("p", { class: "small", style: { whiteSpace: "pre-line" } }, method.steps) : null,
      method.qr ? h("img", { class: "pay-qr", src: method.qr, alt: t("পেমেন্ট QR"), width: 160, height: 160 }) : null));
  };
  const checkCode = async () => {
    msg.classList.add("hide");
    if (!code.value.trim()) { discount = 0; coupon = ""; total.textContent = money(price); total.dataset.v = price; show(); return; }
    try {
      const r = await api("/api/coupon/check", { method: "POST", user: true, body: { plan: plan.id, code: code.value } });
      discount = r.discount; coupon = r.code; total.textContent = money(r.amount); total.dataset.v = r.amount; show(); toast(t("কুপন লাগানো হয়েছে"));
    } catch (e) { msg.textContent = errMsg(e); msg.classList.remove("hide"); }
  };
  const submit = async (e) => {
    e.preventDefault();
    msg.classList.add("hide");
    const btn = e.submitter || form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const r = await api("/api/orders", { method: "POST", user: true, body: { plan: plan.id, method: method.id, sender: sender.value, trx: trx.value, coupon, note: note.value } });
      box.innerHTML = "";
      const pm = jsonSetting("payMessages", {});
      box.append(h("div", { class: "panel ink done" }, h("span", { class: "sb", html: icon("check") }), h("h2", {}, t("অর্ডার জমা হয়েছে")),
        h("p", {}, t("অর্ডার নম্বর {id}, টাকা {a}।", { id: bn(r.order.id), a: money(r.order.amount) })), h("p", { class: "muted" }, pm.pending || t("অ্যাডমিন পেমেন্ট মিলিয়ে দেখে অনুমোদন করলে প্রিমিয়াম চালু হবে। সাধারণত অল্প সময় লাগে।")),
        h("a", { class: "btn btn-primary", href: "#/account" }, t("অর্ডারের অবস্থা দেখুন"))));
      refresh(true).catch(() => {});
    } catch (er) { msg.textContent = errMsg(er); msg.classList.remove("hide"); btn.disabled = false; }
  };
  const form = h("form", { class: "panel ink checkout", onsubmit: submit },
    h("h2", {}, t("{p} প্ল্যান", { p: plan.name })), h("div", { class: "row" }, h("span", { class: "muted" }, t("মোট:")), total),
    methodBox, steps,
    h("div", { class: "field" }, h("label", { for: "co-sender" }, t("যে নম্বর থেকে টাকা পাঠিয়েছেন")), sender),
    h("div", { class: "field" }, h("label", { for: "co-trx" }, t("TrxID (পেমেন্ট মেসেজে আছে)")), trx),
    h("div", { class: "field" }, h("label", { for: "co-coupon" }, t("কুপন")), h("div", { class: "row" }, code, h("button", { class: "btn btn-sm", type: "button", onclick: checkCode }, t("লাগান")))),
    h("div", { class: "field" }, h("label", { for: "co-note" }, t("নোট")), note), msg,
    h("button", { class: "btn btn-primary", type: "submit" }, t("অর্ডার জমা দিন")),
    h("p", { class: "muted small" }, t("টাকা পাঠানোর পরেই এই ফর্ম পূরণ করুন। ভুল TrxID দিলে অর্ডার বাতিল হতে পারে।")));
  total.dataset.v = price;
  box.append(form); show();
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ---------- /account ---------- */
export async function account_(root) {
  const wrap = h("div"); root.append(wrap);
  const draw = () => {
    wrap.innerHTML = "";
    wrap.append(h("h1", {}, t("আমার অ্যাকাউন্ট")));
    if (!loginOn()) { wrap.append(h("p", { class: "notice" }, t("লগইন এখন চালু নেই।"))); return; }
    if (!ent.loggedIn()) { wrap.append(loginBox(draw)); return; }
    const u = ent.user() || {};
    wrap.append(h("div", { class: "panel row acct" }, u.picture ? h("img", { class: "avatar", src: u.picture, alt: "", width: 52, height: 52, referrerpolicy: "no-referrer" }) : h("span", { class: "sb", html: icon("user") }),
      h("div", { class: "grow" }, h("b", {}, u.name || t("শিক্ষার্থী")), h("div", { class: "muted small" }, u.email || "")),
      h("button", { class: "btn btn-sm", type: "button", onclick: () => { logout(); location.hash = "#/"; } }, t("লগআউট"))));
    if (premiumOn()) {
      const on = ent.active();
      const claims = (ent.get() && ent.get().claims.fl) || [];
      wrap.append(h("section", { class: "section" }, h("h2", {}, t("প্রিমিয়াম")),
        h("div", { class: "panel" + (on ? " ink" : "") }, on
          ? [h("p", {}, h("b", {}, t("চালু আছে")), " · ", ent.expires() >= 4102444800 ? t("আজীবন") : t("{d} পর্যন্ত ({n} দিন বাকি)", { d: dateBn(ent.expires()), n: bn(daysLeft(ent.expires())) })), h("div", { class: "row wrap" }, claims.filter((f) => FLAGS[f]).map((f) => h("span", { class: "chip" }, FLAGS[f].short)))]
          : [h("p", {}, t("এখন আপনি ফ্রি ব্যবহার করছেন।")), h("a", { class: "btn btn-primary", href: "#/premium" }, t("প্রিমিয়াম দেখুন"))])));
    }
    const ordersBox = h("section", { class: "section" }, h("h2", {}, t("আমার অর্ডার")));
    const list = account.orders || [];
    if (!list.length) ordersBox.append(h("p", { class: "muted" }, t("এখনো কোনো অর্ডার নেই।")));
    else ordersBox.append(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["অর্ডার", "প্ল্যান", "টাকা", "TrxID", "অবস্থা", "তারিখ"].map((x) => h("th", {}, t(x))))),
      h("tbody", {}, list.map((o) => { const [lab, kind] = STATUS[o.status] || [o.status, ""]; return h("tr", {}, h("td", {}, bn(o.id)), h("td", {}, o.plan), h("td", {}, money(o.amount)), h("td", {}, o.trx), h("td", {}, h("span", { class: "chip st-" + kind }, t(lab)), o.reason ? h("div", { class: "small muted" }, o.reason) : null), h("td", {}, dateBn(o.created))); })))));
    ordersBox.append(h("button", { class: "btn btn-sm", type: "button", onclick: async (e) => { e.currentTarget.disabled = true; await refresh(true); draw(); } }, t("অবস্থা আবার দেখুন")));
    wrap.append(ordersBox);
    // sync
    const st = sync.status();
    wrap.append(h("section", { class: "section" }, h("h2", {}, t("অগ্রগতি সিঙ্ক")),
      h("div", { class: "panel" }, st.allowed
        ? [h("p", {}, t("আপনার অগ্রগতি অ্যাকাউন্টে সংরক্ষিত হয়। শেষ সিঙ্ক: {d}", { d: st.last ? dateTimeBn(Math.floor(st.last / 1000)) : t("এখনো হয়নি") })),
          h("button", { class: "btn btn-sm", type: "button", onclick: async (e) => { e.currentTarget.disabled = true; try { await sync.syncNow(); toast(t("সিঙ্ক হয়েছে")); } catch (er) { toast(errMsg(er), "err"); } draw(); } }, t("এখনই সিঙ্ক করুন"))]
        : [h("p", { class: "muted" }, t("সব ডিভাইসে অগ্রগতি মেলানো প্রিমিয়ামের সুবিধা।")), h("a", { class: "btn btn-sm", href: "#/premium" }, t("প্রিমিয়াম দেখুন"))])));
    // devices
    const devs = account.devices || [];
    if (devs.length) wrap.append(h("section", { class: "section" }, h("h2", {}, t("লগইন করা ডিভাইস")), h("div", { class: "panel" }, devs.map((d) => h("div", { class: "row between" },
      h("span", {}, d.label || t("ডিভাইস"), d.id === deviceId() ? h("span", { class: "chip", style: { marginLeft: "0.4rem" } }, t("এই ডিভাইস")) : null),
      d.id === deviceId() ? null : h("button", { class: "btn btn-sm", type: "button", onclick: async () => { try { await api("/api/devices/" + d.id, { method: "DELETE", user: true }); account.devices = devs.filter((x) => x.id !== d.id); draw(); } catch (e) { toast(errMsg(e), "err"); } } }, t("সরান")))))));
    wrap.append(h("section", { class: "section" }, h("h2", {}, t("ডেটা মুছুন")), h("div", { class: "panel" }, h("p", { class: "muted small" }, t("অ্যাকাউন্ট মুছলে সংরক্ষিত অগ্রগতি ও লগইন তথ্য মুছে যায়। পেমেন্টের হিসাব ব্যক্তিগত তথ্য ছাড়া রাখা হয়।")),
      h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: async () => { if (!(await confirmBox(t("অ্যাকাউন্ট মুছবেন?"), t("এটি আর ফেরানো যাবে না।"), t("মুছুন"), t("থাক"), true))) return; try { await deleteAccount(); toast(t("অ্যাকাউন্ট মুছে গেছে")); location.hash = "#/"; } catch (e) { toast(errMsg(e), "err"); } } }, t("আমার অ্যাকাউন্ট মুছুন")))));
  };
  draw();
  if (ent.loggedIn()) refresh(true).then((r) => r && document.body.contains(wrap) && draw()).catch(() => {});
  let was = ent.active() + "|" + ent.loggedIn();
  const onEnt = () => { if (!document.body.contains(wrap)) return window.removeEventListener("mpb:ent", onEnt); const now = ent.active() + "|" + ent.loggedIn(); if (now !== was) { was = now; draw(); } };
  window.addEventListener("mpb:ent", onEnt);
  return () => window.removeEventListener("mpb:ent", onEnt);
}
export { account_ as accountPage };

/* ---------- /p/terms, /p/refund, /p/privacy, /p/advertise ---------- */
const DEFAULT_PAGES = {
  terms: "এই সাইটের প্রশ্ন ও ব্যাখ্যা শুধু অনুশীলনের জন্য। প্রিমিয়াম একজন শিক্ষার্থীর নিজের ব্যবহারের জন্য, অন্যকে শেয়ার বা বিক্রি করা যাবে না।\n\nভুল পেলে রিপোর্ট করুন, আমরা যাচাই করে ঠিক করব।",
  refund: "পেমেন্ট যাচাইয়ের পরে প্রিমিয়াম চালু হয়। কারিগরি সমস্যায় প্রিমিয়াম চালু না হলে যোগাযোগ করুন; অ্যাডমিন যাচাই করে সমাধান বা ফেরত দেবেন।",
  privacy: "আমরা শুধু গুগল থেকে নাম ও ইমেইল রাখি। পেমেন্টের তথ্য (নম্বর, TrxID) শুধু যাচাইয়ের জন্য। অগ্রগতি সিঙ্ক করলে তা আপনার অ্যাকাউন্টে সংরক্ষিত হয়। অ্যাকাউন্ট মুছলে এগুলো মুছে যায়।",
  advertise: "এই সাইটে বিজ্ঞাপন দিতে চাইলে ডেভেলপারের সঙ্গে যোগাযোগ করুন।",
};
const PAGE_TITLE = { terms: "শর্তাবলি", refund: "ফেরত নীতি", privacy: "গোপনীয়তা নীতি", advertise: "বিজ্ঞাপন দিন" };
export async function textPage(root, [kind]) {
  const pages = jsonSetting("pages", {});
  const body = pages[kind] || DEFAULT_PAGES[kind] || "";
  root.append(h("h1", {}, t(PAGE_TITLE[kind] || "তথ্য")), h("div", { class: "panel prose" }, String(body).split(/\n{2,}/).map((p) => h("p", { style: { whiteSpace: "pre-line" } }, p))));
  if (kind === "advertise") {
    const rates = pages.rates || [];
    if (rates.length) root.append(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["জায়গা", "দাম", "বিবরণ"].map((x) => h("th", {}, t(x))))), h("tbody", {}, rates.map((r) => h("tr", {}, h("td", {}, r.name), h("td", {}, r.price), h("td", {}, r.desc)))))));
    const d = developer();
    if (d.telegram) root.append(h("p", {}, h("a", { class: "btn btn-primary", href: d.telegram, target: "_blank", rel: "noopener noreferrer" }, t("টেলিগ্রামে যোগাযোগ"))));
  }
  root.append(policyLinks());
}
function policyLinks() {
  return h("p", { class: "muted small policy-links" }, [["terms", "শর্তাবলি"], ["refund", "ফেরত নীতি"], ["privacy", "গোপনীয়তা নীতি"], ["advertise", "বিজ্ঞাপন দিন"]].map(([k, l]) => h("a", { href: "#/p/" + k }, t(l))));
}
