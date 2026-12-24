/* Admin: orders (manual payment approval), users, and the "Premium and login" settings (plans, payment methods, benefits, free limit, coupons, FAQ, pages).
   Every price and every permission is decided by the Worker; this page only edits the settings and shows the data. */
import { h, icon, bn, toast, modal, confirmBox, money, dateTimeBn, dateBn, downloadFile } from "../util.js";
import { S, setting, jsonSetting, subjectKeys, subjectName } from "../data.js";
import { FLAGS, FLAG_KEYS } from "../flags.js";

const STATUS = { pending: ["অপেক্ষমাণ", "warn"], approved: ["অনুমোদিত", "ok"], rejected: ["বাতিল", "bad"], refunded: ["ফেরত", "bad"] };

function askText(title, label, ok = "ঠিক আছে") {
  const input = h("input", { type: "text", maxlength: 200, "aria-label": label, placeholder: label });
  return modal({ title, body: h("div", { class: "field" }, input), actions: [{ label: "বাদ", value: null, class: "btn-ghost" }, { label: ok, value: "ok", class: "btn-primary" }] }).then((v) => (v === "ok" ? input.value.trim() : null));
}
const field = (label, el, hint) => h("div", { class: "field" }, h("label", {}, label), el, hint ? h("p", { class: "muted small", style: { margin: "0.2rem 0 0" } }, hint) : null);
const textIn = (v, ph, max = 200) => { const el = h("input", { type: "text", placeholder: ph || "", maxlength: max }); el.value = v == null ? "" : v; return el; };
const numIn = (v, ph) => { const el = h("input", { type: "number", min: 0, placeholder: ph || "" }); el.value = v == null ? "" : v; return el; };
const areaIn = (v, rows = 3, max = 8000) => { const el = h("textarea", { rows, maxlength: max }); el.value = v == null ? "" : v; return el; };
const checkIn = (label, on) => { const el = h("input", { type: "checkbox", checked: !!on }); return { el, row: h("label", { class: "check", style: { marginBottom: "0.5rem" } }, el, h("span", { class: "bubble" }, h("b", {}, "✓")), label) }; };

async function saveSettings(ctx, body) {
  try { await ctx.call("/api/admin/settings", { method: "PUT", body }); } catch (e) { toast(ctx.errText(e), "err"); return false; }
  Object.assign(S.settings, body);
  window.dispatchEvent(new Event("mpb:settings"));
  toast("সংরক্ষিত হয়েছে");
  return true;
}

/* ======================================================================
   অর্ডার
   ====================================================================== */
export async function ordersTab(box, ctx) {
  const st = { status: "pending", q: "", page: 0 };
  const picked = new Set();
  const cards = h("div", { class: "kpis" }), list = h("div"), pager = h("div", { class: "pager" });
  const seg = h("div", { class: "seg" }, [["pending", "অপেক্ষমাণ"], ["approved", "অনুমোদিত"], ["rejected", "বাতিল"], ["refunded", "ফেরত"], ["all", "সব"]].map(([v, l]) => h("button", { type: "button", class: v === st.status ? "on" : "", onclick: (e) => { st.status = v; st.page = 0; seg.querySelectorAll("button").forEach((b) => b.classList.remove("on")); e.currentTarget.classList.add("on"); load(); } }, l)));
  const search = h("input", { type: "search", placeholder: "TrxID, মোবাইল নম্বর বা ইমেইল", "aria-label": "খুঁজুন" });
  let tt; search.oninput = () => { clearTimeout(tt); tt = setTimeout(() => { st.q = search.value; st.page = 0; load(); }, 300); };
  const kpi = (l, v) => h("div", { class: "kpi" }, h("b", {}, v), h("span", {}, l));

  async function revenue() {
    try {
      const r = await ctx.call("/api/admin/revenue");
      cards.innerHTML = "";
      cards.append(kpi("আজকের আয়", money(r.today.s)), kpi("গত ৭ দিন", money(r.week.s)), kpi("গত ৩০ দিন", money(r.month.s)), kpi("মোট আয়", money(r.all.s)), kpi("অপেক্ষমাণ অর্ডার", bn(r.pending)), kpi("মোট ব্যবহারকারী", bn(r.users)), kpi("চালু প্রিমিয়াম", bn(r.premium)));
    } catch { /* optional */ }
  }
  async function act(o, action) {
    let reason = "";
    if (action === "reject" || action === "refund") { reason = await askText(action === "reject" ? "অর্ডার বাতিল" : "টাকা ফেরত", "কারণ (ছাত্র দেখতে পাবে)", "নিশ্চিত"); if (reason == null) return; }
    else if (!(await confirmBox("অনুমোদন করবেন?", `${o.email} · ${o.plan} · ${money(o.amount)} · TrxID ${o.trx_id}। আপনি কি পেমেন্ট মিলিয়ে দেখেছেন?`, "অনুমোদন", "না"))) return;
    try { await ctx.call(`/api/admin/orders/${o.id}/${action}`, { method: "POST", body: { reason } }); toast("হয়ে গেছে"); picked.delete(o.id); load(); revenue(); } catch (e) { toast(ctx.errText(e), "err"); }
  }
  async function load() {
    list.innerHTML = ""; list.append(h("div", { class: "skel" }));
    let r;
    try { r = await ctx.call(`/api/admin/orders?status=${st.status}&q=${encodeURIComponent(st.q)}&page=${st.page}`); } catch (e) { list.innerHTML = ""; return list.append(h("p", { class: "notice" }, ctx.errText(e))); }
    list.innerHTML = "";
    if (!r.items.length) list.append(h("p", { class: "muted" }, "কোনো অর্ডার নেই।"));
    else {
      list.append(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["", "নং", "ইমেইল", "প্ল্যান", "টাকা", "মাধ্যম", "পাঠানো নম্বর", "TrxID", "সময়", "অবস্থা", ""].map((x) => h("th", {}, x)))),
        h("tbody", {}, r.items.map((o) => { const [lab, kind] = STATUS[o.status] || [o.status, ""]; return h("tr", {},
          h("td", {}, o.status === "pending" ? h("input", { type: "checkbox", "aria-label": "বাছাই", checked: picked.has(o.id), onchange: (e) => { e.target.checked ? picked.add(o.id) : picked.delete(o.id); } }) : null),
          h("td", {}, bn(o.id)), h("td", {}, o.email || "—"), h("td", {}, o.plan), h("td", {}, money(o.amount), o.coupon ? h("div", { class: "small muted" }, o.coupon) : null), h("td", {}, o.method), h("td", {}, o.sender), h("td", {}, h("b", {}, o.trx_id), o.note ? h("div", { class: "small muted" }, o.note) : null), h("td", {}, dateTimeBn(o.created)),
          h("td", {}, h("span", { class: "chip st-" + kind }, lab), o.reason ? h("div", { class: "small muted" }, o.reason) : null),
          h("td", {}, h("div", { class: "row", style: { gap: "0.3rem", flexWrap: "nowrap" } },
            o.status === "pending" ? [h("button", { class: "btn btn-sm btn-primary", type: "button", onclick: () => act(o, "approve") }, "অনুমোদন"), h("button", { class: "btn btn-sm btn-danger", type: "button", onclick: () => act(o, "reject") }, "বাতিল")] : null,
            o.status === "approved" ? h("button", { class: "btn btn-sm btn-danger", type: "button", onclick: () => act(o, "refund") }, "ফেরত") : null))); })))));
    }
    pager.innerHTML = "";
    if (st.page > 0 || r.more) pager.append(h("button", { class: "btn btn-sm", type: "button", disabled: st.page === 0, onclick: () => { st.page--; load(); } }, "আগের"), h("span", {}, bn(st.page + 1)), h("button", { class: "btn btn-sm", type: "button", disabled: !r.more, onclick: () => { st.page++; load(); } }, "পরের"));
  }
  const bulk = h("button", { class: "btn btn-sm btn-primary", type: "button", onclick: async () => {
    if (!picked.size) return toast("আগে অর্ডার বাছাই করুন", "err");
    if (!(await confirmBox("একসঙ্গে অনুমোদন", `${bn(picked.size)}টি অর্ডার অনুমোদন করবেন? সবগুলোর পেমেন্ট মিলিয়ে নিয়েছেন তো?`, "অনুমোদন", "না"))) return;
    try { const r = await ctx.call("/api/admin/orders/bulk-approve", { method: "POST", body: { ids: [...picked] } }); toast(`${bn(r.done.length)}টি অনুমোদিত` + (r.failed.length ? `, ${bn(r.failed.length)}টি হয়নি` : ""), r.failed.length ? "err" : ""); picked.clear(); load(); revenue(); } catch (e) { toast(ctx.errText(e), "err"); }
  } }, "বাছাইগুলো অনুমোদন");
  box.append(cards, h("div", { class: "row wrap", style: { margin: "0.8rem 0" } }, seg, h("div", { class: "grow" }, search), bulk), list, pager,
    h("div", { class: "panel", style: { marginTop: "1rem" } }, h("h3", {}, "কার্যকলাপের লগ ও ব্যাকআপ"), h("div", { class: "row" },
      h("button", { class: "btn btn-sm", type: "button", onclick: () => auditDialog(ctx) }, "লগ দেখুন"),
      h("button", { class: "btn btn-sm", type: "button", onclick: async () => { try { const b = await ctx.call("/api/admin/backup"); downloadFile("premium-backup-" + new Date().toISOString().slice(0, 10) + ".json", JSON.stringify(b, null, 1)); } catch (e) { toast(ctx.errText(e), "err"); } } }, h("span", { html: icon("download") }), "অর্ডার ও ইউজার ব্যাকআপ"))));
  await Promise.all([revenue(), load()]);
}
async function auditDialog(ctx) {
  let r;
  try { r = await ctx.call("/api/admin/audit?page=0"); } catch (e) { return toast(ctx.errText(e), "err"); }
  modal({ title: "সাম্প্রতিক কার্যকলাপ", wide: true, body: h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["সময়", "কে", "কী", "কোথায়", "বিবরণ"].map((x) => h("th", {}, x)))),
    h("tbody", {}, r.items.map((a) => h("tr", {}, h("td", {}, dateTimeBn(a.ts)), h("td", {}, a.actor), h("td", {}, a.action), h("td", {}, a.target), h("td", { class: "small" }, a.detail)))))), actions: [{ label: "বন্ধ করুন", value: 1, class: "btn-primary" }] });
}

/* ======================================================================
   ব্যবহারকারী
   ====================================================================== */
export async function usersTab(box, ctx) {
  const st = { q: "", page: 0 };
  const list = h("div"), pager = h("div", { class: "pager" });
  const search = h("input", { type: "search", placeholder: "ইমেইল বা নাম", "aria-label": "খুঁজুন" });
  let tt; search.oninput = () => { clearTimeout(tt); tt = setTimeout(() => { st.q = search.value; st.page = 0; load(); }, 300); };
  async function load() {
    list.innerHTML = ""; list.append(h("div", { class: "skel" }));
    let r;
    try { r = await ctx.call(`/api/admin/users?q=${encodeURIComponent(st.q)}&page=${st.page}`); } catch (e) { list.innerHTML = ""; return list.append(h("p", { class: "notice" }, ctx.errText(e))); }
    list.innerHTML = "";
    if (!r.items.length) list.append(h("p", { class: "muted" }, "কোনো ব্যবহারকারী নেই।"));
    else list.append(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["নাম", "ইমেইল", "শেষ লগইন", "প্রিমিয়াম", ""].map((x) => h("th", {}, x)))),
      h("tbody", {}, r.items.map((u) => { const live = u.expires > Date.now() / 1000; return h("tr", {}, h("td", {}, u.name || "—", u.banned ? h("span", { class: "chip st-bad", style: { marginLeft: "0.4rem" } }, "বন্ধ") : null), h("td", {}, u.email), h("td", {}, dateBn(u.last)),
        h("td", {}, live ? h("span", { class: "chip st-ok" }, u.expires >= 4102444800 ? "আজীবন" : dateBn(u.expires) + " পর্যন্ত") : "—"),
        h("td", {}, h("div", { class: "row", style: { gap: "0.3rem", flexWrap: "nowrap" } },
          h("button", { class: "btn btn-sm", type: "button", onclick: () => grantDialog(ctx, u.email, load) }, "প্রিমিয়াম দিন"),
          live ? h("button", { class: "btn btn-sm btn-danger", type: "button", onclick: async () => { if (!(await confirmBox("প্রিমিয়াম বন্ধ করবেন?", u.email, "বন্ধ করুন", "না", true))) return; try { await ctx.call("/api/admin/users/revoke", { method: "POST", body: { email: u.email } }); toast("বন্ধ হয়েছে"); load(); } catch (e) { toast(ctx.errText(e), "err"); } } }, "বন্ধ") : null,
          h("button", { class: "btn btn-sm btn-ghost", type: "button", onclick: async () => { try { await ctx.call("/api/admin/users/ban", { method: "POST", body: { email: u.email, banned: !u.banned } }); load(); } catch (e) { toast(ctx.errText(e), "err"); } } }, u.banned ? "চালু করুন" : "ব্লক")))); })))));
    pager.innerHTML = "";
    if (st.page > 0 || r.more) pager.append(h("button", { class: "btn btn-sm", type: "button", disabled: st.page === 0, onclick: () => { st.page--; load(); } }, "আগের"), h("span", {}, bn(st.page + 1)), h("button", { class: "btn btn-sm", type: "button", disabled: !r.more, onclick: () => { st.page++; load(); } }, "পরের"));
  }
  box.append(h("div", { class: "row", style: { marginBottom: "0.8rem" } }, h("div", { class: "grow" }, search), h("button", { class: "btn btn-primary", type: "button", onclick: () => grantDialog(ctx, "", load) }, h("span", { html: icon("crown") }), "হাতে প্রিমিয়াম দিন")), list, pager);
  await load();
}
function grantDialog(ctx, email0, done) {
  const plans = jsonSetting("plans", []);
  const email = textIn(email0, "student@gmail.com", 120);
  const planSel = h("select", {}, h("option", { value: "" }, "প্ল্যান ছাড়া (নিজে দিন বেছে নিন)"), plans.map((p) => h("option", { value: p.id }, p.name)));
  const days = numIn("", "কত দিন"), life = checkIn("আজীবন", false), note = textIn("", "কারণ (লগে থাকবে)", 120);
  const flagBoxes = FLAG_KEYS.map((f) => ({ f, ...checkIn(FLAGS[f].label, true) }));
  const body = h("div", {}, field("ইমেইল (গুগল অ্যাকাউন্টের)", email, "ছাত্র পরে এই ইমেইলে লগইন করলেই সুবিধা পাবে।"), field("প্ল্যান", planSel),
    h("div", { class: "row" }, field("অথবা দিন", days), life.row), h("p", { class: "muted small" }, "প্ল্যান বেছে নিলে সেই প্ল্যানের সুবিধা ও মেয়াদ বসবে। প্ল্যান ছাড়া দিলে নিচের সুবিধা ও দিন/আজীবন লাগবে।"),
    flagBoxes.map((x) => x.row), field("নোট", note));
  modal({ title: "হাতে প্রিমিয়াম দিন", body, wide: true, actions: [{ label: "বাদ", value: false, class: "btn-ghost" }, { label: "দিন", value: true, class: "btn-primary", onclick: async () => {
    const b = { email: email.value.trim(), note: note.value.trim() };
    if (planSel.value) b.planId = planSel.value; else { b.flags = flagBoxes.filter((x) => x.el.checked).map((x) => x.f); if (life.el.checked) b.life = true; else b.days = Number(days.value) || 0; }
    try { const r = await ctx.call("/api/admin/users/grant", { method: "POST", body: b }); toast(r.pending ? "দেওয়া হলো (ছাত্র প্রথম লগইনে পাবে)" : "প্রিমিয়াম দেওয়া হলো"); done && done(); } catch (e) { toast(ctx.errText(e), "err"); return false; }
  } }] });
}

/* ======================================================================
   প্রিমিয়াম ও লগইন সেটিংস
   ====================================================================== */
/** a repeating list of cards. fields = [{k, label, type: text|number|area|select|check|flags|image, options?, max?}] */
function listEditor(items, fields, blank, { fixed = false, title = (it, i) => "#" + bn(i + 1) } = {}) {
  const wrap = h("div"), data = items.map((x) => ({ ...x }));
  const draw = () => {
    wrap.innerHTML = "";
    data.forEach((it, i) => {
      const card = h("div", { class: "panel", style: { marginBottom: "0.7rem" } });
      const head = h("div", { class: "row between" }, h("b", {}, title(it, i)), fixed ? null : h("div", { class: "row", style: { gap: "0.3rem" } },
        h("button", { class: "btn btn-sm btn-ghost", type: "button", disabled: i === 0, onclick: () => { [data[i - 1], data[i]] = [data[i], data[i - 1]]; draw(); } }, "↑"),
        h("button", { class: "btn btn-sm btn-ghost", type: "button", disabled: i === data.length - 1, onclick: () => { [data[i + 1], data[i]] = [data[i], data[i + 1]]; draw(); } }, "↓"),
        h("button", { class: "btn btn-sm btn-danger", type: "button", onclick: () => { data.splice(i, 1); draw(); } }, "মুছুন")));
      const grid = h("div", { class: "row wrap", style: { alignItems: "start" } });
      for (const f of fields) {
        let el;
        const v = it[f.k];
        if (f.type === "check") { const c = checkIn(f.label, v !== false && !!v || (v === undefined && f.def)); c.el.onchange = () => { it[f.k] = c.el.checked; }; grid.append(c.row); continue; }
        if (f.type === "flags") {
          el = h("div", {}, FLAG_KEYS.map((fl) => { const c = checkIn(FLAGS[fl].label, (v || []).includes(fl)); c.el.onchange = () => { const s = new Set(it[f.k] || []); c.el.checked ? s.add(fl) : s.delete(fl); it[f.k] = [...s]; }; return c.row; }));
        } else if (f.type === "select") { el = h("select", { onchange: (e) => { it[f.k] = e.target.value; draw(); } }, f.options.map(([val, l]) => h("option", { value: val, selected: val === (v == null ? f.options[0][0] : v) }, l))); }
        else if (f.type === "area") { el = areaIn(v, 3, f.max || 1000); el.oninput = () => { it[f.k] = el.value; }; }
        else if (f.type === "number") { el = numIn(v); el.oninput = () => { it[f.k] = el.value === "" ? null : Number(el.value); }; }
        else { el = textIn(v, f.ph, f.max || 200); el.oninput = () => { it[f.k] = el.value; }; }
        if (f.show && !f.show(it)) continue;
        grid.append(h("div", { class: "field", style: { minWidth: f.wide ? "100%" : "180px", flex: f.wide ? "1 1 100%" : "1 1 180px" } }, h("label", {}, f.label), el, f.hint ? h("p", { class: "muted small", style: { margin: "0.2rem 0 0" } }, f.hint) : null));
      }
      card.append(head, grid); wrap.append(card);
    });
    if (!fixed) wrap.append(h("button", { class: "btn btn-sm", type: "button", onclick: () => { data.push(typeof blank === "function" ? blank(data) : { ...blank }); draw(); } }, h("span", { html: icon("plus") }), "যোগ করুন"));
  };
  draw();
  return { el: wrap, get: () => data };
}

async function uploadImage(ctx, file) {
  if (file.size > 190_000) throw new Error("image_invalid");
  const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  return (await ctx.call("/api/admin/asset", { method: "POST", body: { data } })).url;
}
const imageField = (ctx, label, it, key) => {
  const inp = textIn(it[key] || "", "https://… বা ছবি বেছে নিন", 200); inp.oninput = () => { it[key] = inp.value; };
  const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", class: "hide", onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { const url = await uploadImage(ctx, f); it[key] = url; inp.value = url; toast("ছবি আপলোড হয়েছে"); } catch (er) { toast(ctx.errText(er), "err"); } e.target.value = ""; } });
  return h("div", { class: "field", style: { flex: "1 1 220px" } }, h("label", {}, label), h("div", { class: "row", style: { flexWrap: "nowrap" } }, inp, h("button", { class: "btn btn-sm", type: "button", onclick: () => file.click() }, "ছবি"), file));
};

export async function premiumTab(box, ctx) {
  const sec = (title, hint, ...kids) => h("div", { class: "panel", style: { marginBottom: "1rem" } }, h("h3", {}, title), hint ? h("p", { class: "muted small" }, hint) : null, ...kids);
  const flagVal = (k, d = false) => (S.settings[k] === "true" ? true : S.settings[k] === "false" ? false : d);

  /* 1. switches */
  const loginOn = checkIn("গুগল লগইন চালু", flagVal("loginOn")), premiumOn = checkIn("প্রিমিয়াম বিক্রি চালু (লগইনও চালু থাকতে হবে)", flagVal("premiumOn"));
  const gid = textIn(setting("googleClientId", ""), "123456-abc.apps.googleusercontent.com", 200);
  const devLimit = numIn(setting("deviceLimit", "3")), syncFree = checkIn("ফ্রি ছাত্রও অগ্রগতি সিঙ্ক করতে পারবে", flagVal("syncFree")), alertOn = checkIn("নতুন অর্ডারে টেলিগ্রাম বার্তা (Worker-এ বট সেট থাকলে)", flagVal("alertOn", true));
  const phone = textIn(setting("supportPhone", ""), "01XXXXXXXXX", 30), hours = numIn(setting("orderHours", "24"));
  const s1 = sec("চালু/বন্ধ ও গুগল লগইন", "দুটো বন্ধ থাকলে সাইট আগের মতোই কাজ করে: লগইন নেই, কিছু তালাবদ্ধ নয়। গুগল ক্লায়েন্ট আইডি না দিলে লগইন চালু হয় না (গাইডের ধাপ দেখুন)।",
    loginOn.row, premiumOn.row, field("Google Client ID", gid), h("div", { class: "row wrap" }, field("সর্বোচ্চ ডিভাইস (০ = সীমা নেই)", devLimit), field("সাপোর্টের নম্বর", phone), field("অর্ডার যাচাইয়ের সময় (ঘণ্টা)", hours)), syncFree.row, alertOn.row,
    h("button", { class: "btn btn-primary", type: "button", onclick: () => saveSettings(ctx, { loginOn: String(loginOn.el.checked), premiumOn: String(premiumOn.el.checked), googleClientId: gid.value.trim(), deviceLimit: String(Number(devLimit.value) || 0), syncFree: String(syncFree.el.checked), alertOn: String(alertOn.el.checked), supportPhone: phone.value.trim(), orderHours: String(Number(hours.value) || 24) }) }, "সংরক্ষণ"));

  /* 2. free limit */
  const fc = { on: false, all: false, mode: "first", per: {}, total: null, ...jsonSetting("free", {}) };
  const fOn = checkIn("ফ্রি সীমা চালু (বন্ধ থাকলে সব প্রশ্ন সবার জন্য খোলা)", fc.on), fAll = checkIn("সবাইকে সব প্রশ্ন দিন (সীমা বাতিল)", fc.all);
  const fMode = h("select", {}, [["first", "প্রতিটি বিষয়ের প্রথম N টি (ক্রম অনুযায়ী)"], ["marked", "শুধু আমি যেগুলো “ফ্রি নমুনা” চিহ্নিত করেছি"], ["mixed", "চিহ্নিতগুলো + বাকিটা প্রথম থেকে"]].map(([v, l]) => h("option", { value: v, selected: fc.mode === v }, l)));
  const fTotal = numIn(fc.total, "মোট কতগুলো ফ্রি");
  const fPer = {}; const perFields = subjectKeys().map((k) => { fPer[k] = numIn(fc.per && fc.per[k], "—"); return field(subjectName(k), fPer[k]); });
  const s2 = sec("ফ্রি প্রশ্নের সীমা", "মোট সংখ্যা দিলে মডেল টেস্টের অনুপাতে বিষয়ে ভাগ হয়; বিষয়ের ঘরে নিজের সংখ্যা দিলে সেটাই চলে। সংখ্যা বাড়ালে পুরনো ফ্রি প্রশ্ন একই থাকে, নতুন কিছু খোলে। এটি ওয়েবসাইটের সীমা; GitHub-এ ফাইল খুললে প্রশ্ন পড়া যায় (README দেখুন)।",
    fOn.row, fAll.row, field("পদ্ধতি", fMode), field("মোট ফ্রি প্রশ্ন", fTotal), h("div", { class: "row wrap" }, perFields),
    h("button", { class: "btn btn-primary", type: "button", onclick: () => { const per = {}; for (const k of subjectKeys()) if (fPer[k].value !== "") per[k] = Number(fPer[k].value); saveSettings(ctx, { free: JSON.stringify({ on: fOn.el.checked, all: fAll.el.checked, mode: fMode.value, per, total: fTotal.value === "" ? null : Number(fTotal.value) }) }); } }, "সংরক্ষণ"));

  /* 3. benefits (one row per flag, only flags the code really enforces) */
  const saved = jsonSetting("benefits", []);
  const rows = FLAG_KEYS.map((fl, i) => { const r = saved.find((b) => b.flag === fl) || {}; return { flag: fl, on: r.on !== false, label: r.label || FLAGS[fl].label, free: r.free || "—", premium: r.premium || "✓", order: r.order != null ? r.order : i }; });
  const ben = listEditor(rows, [{ k: "on", type: "check", label: "দেখাও ও কার্যকর রাখো", def: true }, { k: "label", label: "সুবিধার নাম" }, { k: "free", label: "ফ্রিতে কী পাবে", max: 40 }, { k: "premium", label: "প্রিমিয়ামে কী পাবে", max: 40 }], {}, { fixed: true, title: (it) => FLAGS[it.flag].short });
  const s3 = sec("প্রিমিয়ামের সুবিধা", "এই তালিকায় শুধু সেই সুবিধাই আছে যা সাইটের কোডে সত্যিই কাজ করে। বন্ধ করলে সুবিধাটি আর বিজ্ঞাপিত হয় না এবং তালাও থাকে না।", ben.el,
    h("button", { class: "btn btn-primary", type: "button", onclick: () => saveSettings(ctx, { benefits: JSON.stringify(ben.get().map((b, i) => ({ ...b, order: i }))) }) }, "সংরক্ষণ"));

  /* 4. plans */
  const plans = listEditor(jsonSetting("plans", []).map((p) => ({ ...p, months: (p.dur && p.dur.months) || 1, dur: (p.dur && p.dur.kind) || "months" })), [
    { k: "id", label: "আইডি (ইংরেজি, ছোট হাতের)", ph: "monthly", max: 20 }, { k: "name", label: "নাম", ph: "১ মাস", max: 60 }, { k: "price", label: "দাম (৳)", type: "number" }, { k: "sale", label: "ছাড়ের দাম (৳, ঐচ্ছিক)", type: "number" },
    { k: "dur", label: "মেয়াদের ধরন", type: "select", options: [["months", "কয়েক মাস"], ["exam", "পরীক্ষার তারিখ পর্যন্ত"], ["life", "আজীবন"]] }, { k: "months", label: "মাস", type: "number", show: (it) => (it.dur || "months") === "months" },
    { k: "badge", label: "ব্যাজ (যেমন: জনপ্রিয়)", max: 20 }, { k: "desc", label: "ছোট বিবরণ", max: 200, wide: true }, { k: "flags", label: "এই প্ল্যানে যা মিলবে", type: "flags", wide: true }, { k: "active", type: "check", label: "বিক্রির জন্য চালু", def: true }], (d) => ({ id: "plan" + (d.length + 1), name: "", price: 100, flags: FLAG_KEYS.slice(), dur: "months", months: 1, active: true }), { title: (it) => it.name || it.id });
  // the nested duration object is edited through two flat helper fields
  const durFix = () => plans.get().forEach((p) => { if (typeof p.dur === "string" || p.dur == null) p.dur = { kind: p.dur || "months", months: Number(p.months) || 1 }; delete p.months; });
  const s4 = sec("প্ল্যান ও দাম", "দাম সবসময় সার্ভার থেকে নেওয়া হয়; ছাত্র ব্রাউজারে বদলালেও লাভ নেই।", plans.el,
    h("button", { class: "btn btn-primary", type: "button", onclick: () => { durFix(); saveSettings(ctx, { plans: JSON.stringify(plans.get().map((p, i) => ({ ...p, price: Number(p.price) || 0, sale: p.sale ? Number(p.sale) : null, order: i }))) }); } }, "সংরক্ষণ"));

  /* 5. payment methods */
  const methods = listEditor(jsonSetting("methods", []), [
    { k: "id", label: "আইডি", ph: "bkash", max: 20 }, { k: "name", label: "নাম", ph: "বিকাশ", max: 40 }, { k: "number", label: "নম্বর", max: 30 }, { k: "type", label: "ধরন", type: "select", options: [["personal", "পার্সোনাল"], ["agent", "এজেন্ট"], ["merchant", "মার্চেন্ট"]] },
    { k: "steps", label: "টাকা পাঠানোর নির্দেশনা", type: "area", max: 1000, wide: true }, { k: "regex", label: "TrxID-এর নিয়ম (ঐচ্ছিক, regex)", max: 100, hint: "যেমন বিকাশের জন্য ^[A-Z0-9]{10}$। ফাঁকা রাখলে ৬–২৪ অক্ষর চলে।" }, { k: "on", type: "check", label: "চালু", def: true }], (d) => ({ id: "m" + (d.length + 1), name: "", number: "", type: "personal", on: true }), { title: (it) => it.name || it.id });
  // logo and QR image pickers sit under each method card
  const addImages = () => { [...methods.el.querySelectorAll(".panel")].forEach((card, i) => { const it = methods.get()[i]; if (!it || card.dataset.img) return; card.dataset.img = "1"; card.append(h("div", { class: "row wrap" }, imageField(ctx, "লোগো", it, "logo"), imageField(ctx, "QR কোড", it, "qr"))); }); };
  addImages(); new MutationObserver(addImages).observe(methods.el, { childList: true });
  const s5 = sec("পেমেন্ট মাধ্যম (বিকাশ/নগদ/রকেট…)", "ছাত্র এই নম্বরে টাকা পাঠিয়ে TrxID দেয়, আপনি “অর্ডার” ট্যাব থেকে মিলিয়ে অনুমোদন করেন।", methods.el,
    h("button", { class: "btn btn-primary", type: "button", onclick: () => saveSettings(ctx, { methods: JSON.stringify(methods.get().map((m, i) => ({ ...m, order: i }))) }) }, "সংরক্ষণ"));

  /* 6. faq + messages + pages */
  const faq = listEditor(jsonSetting("faq", []), [{ k: "q", label: "প্রশ্ন", wide: true, max: 200 }, { k: "a", label: "উত্তর", type: "area", wide: true, max: 800 }], { q: "", a: "" }, { title: (it) => it.q || "প্রশ্ন" });
  const s6 = sec("সাধারণ প্রশ্নোত্তর (FAQ)", "", faq.el, h("button", { class: "btn btn-primary", type: "button", onclick: () => saveSettings(ctx, { faq: JSON.stringify(faq.get()) }) }, "সংরক্ষণ"));
  const pm = jsonSetting("payMessages", {});
  const pmIn = { pending: areaIn(pm.pending, 2, 240), approved: areaIn(pm.approved, 2, 240), rejected: areaIn(pm.rejected, 2, 240), help: areaIn(pm.help, 2, 240) };
  const s7 = sec("ছাত্রকে দেখানো বার্তা", "ফাঁকা রাখলে সাধারণ বার্তা দেখাবে।", field("অর্ডার জমা হলে", pmIn.pending), field("অনুমোদিত হলে", pmIn.approved), field("বাতিল হলে", pmIn.rejected), field("সাহায্য", pmIn.help),
    h("button", { class: "btn btn-primary", type: "button", onclick: () => saveSettings(ctx, { payMessages: JSON.stringify(Object.fromEntries(Object.entries(pmIn).map(([k, el]) => [k, el.value]))) }) }, "সংরক্ষণ"));
  const pg = jsonSetting("pages", {});
  const pgIn = { terms: areaIn(pg.terms, 5), refund: areaIn(pg.refund, 4), privacy: areaIn(pg.privacy, 5), advertise: areaIn(pg.advertise, 4) };
  const rates = listEditor(pg.rates || [], [{ k: "name", label: "জায়গা", max: 60 }, { k: "price", label: "দাম", max: 40 }, { k: "desc", label: "বিবরণ", max: 200, wide: true }], { name: "", price: "", desc: "" }, { title: (it) => it.name || "জায়গা" });
  const s8 = sec("শর্তাবলি, ফেরত নীতি, গোপনীয়তা ও বিজ্ঞাপন পাতা", "ফাঁকা রাখলে সাধারণ একটি লেখা দেখাবে। আইনি লেখা নিজে দেখে নিন।", field("শর্তাবলি", pgIn.terms), field("ফেরত নীতি", pgIn.refund), field("গোপনীয়তা নীতি", pgIn.privacy), field("“বিজ্ঞাপন দিন” পাতার লেখা", pgIn.advertise), h("h4", {}, "বিজ্ঞাপনের রেট"), rates.el,
    h("button", { class: "btn btn-primary", type: "button", onclick: () => saveSettings(ctx, { pages: JSON.stringify({ terms: pgIn.terms.value, refund: pgIn.refund.value, privacy: pgIn.privacy.value, advertise: pgIn.advertise.value, rates: rates.get() }) }) }, "সংরক্ষণ"));

  /* 9. coupons */
  const cbox = h("div");
  async function loadCoupons() {
    cbox.innerHTML = "";
    let r;
    try { r = await ctx.call("/api/admin/coupons"); } catch (e) { return cbox.append(h("p", { class: "notice" }, ctx.errText(e))); }
    if (r.items.length) cbox.append(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["কোড", "ছাড়", "ব্যবহার", "মেয়াদ", ""].map((x) => h("th", {}, x)))),
      h("tbody", {}, r.items.map((c) => h("tr", {}, h("td", {}, h("b", {}, c.code), c.active ? null : h("span", { class: "chip", style: { marginLeft: "0.4rem" } }, "বন্ধ")), h("td", {}, c.kind === "percent" ? bn(c.value) + "%" : money(c.value)), h("td", {}, bn(c.used) + (c.max_uses ? " / " + bn(c.max_uses) : "")), h("td", {}, c.expires ? dateBn(c.expires) : "—"),
        h("td", {}, h("button", { class: "btn btn-sm btn-danger", type: "button", onclick: async () => { if (!(await confirmBox("কুপন মুছবেন?", c.code, "মুছুন", "না", true))) return; try { await ctx.call("/api/admin/coupons/" + c.code, { method: "DELETE" }); loadCoupons(); } catch (e) { toast(ctx.errText(e), "err"); } } }, "মুছুন"))))))));
    else cbox.append(h("p", { class: "muted" }, "এখনো কোনো কুপন নেই।"));
    const code = textIn("", "কোড (যেমন EID20)", 24), kind = h("select", {}, [["percent", "শতাংশ (%)"], ["fixed", "টাকা (৳)"]].map(([v, l]) => h("option", { value: v }, l))), val = numIn("", "মান"), max = numIn("", "কতবার (০ = সীমাহীন)"), exp = h("input", { type: "date" });
    cbox.append(h("div", { class: "row wrap", style: { marginTop: "0.6rem", alignItems: "end" } }, field("কোড", code), field("ধরন", kind), field("মান", val), field("সর্বোচ্চ ব্যবহার", max), field("মেয়াদ (শেষ দিন)", exp),
      h("button", { class: "btn btn-primary", type: "button", onclick: async () => {
        const e = exp.value ? Math.floor(Date.parse(exp.value + "T23:59:59+06:00") / 1000) : 0;
        try { await ctx.call("/api/admin/coupons/" + encodeURIComponent(code.value.trim().toUpperCase()), { method: "PUT", body: { kind: kind.value, value: Number(val.value), max_uses: Number(max.value) || 0, expires: e, active: true } }); toast("কুপন সংরক্ষিত"); loadCoupons(); } catch (er) { toast(ctx.errText(er), "err"); }
      } }, "কুপন যোগ করুন")));
  }
  const s9 = sec("কুপন", "ছাড় ছাত্রের অর্ডারের সময় সার্ভারেই হিসাব হয়।", cbox);

  box.append(s1, s2, s3, s4, s5, s6, s7, s8, s9);
  await loadCoupons();
}
