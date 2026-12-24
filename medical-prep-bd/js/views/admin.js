/* Admin panel: fix questions, read student reports, change logo / developer photo / contact / exam pattern.
   Everything is saved to the Cloudflare Worker (D1). The page itself is public code; the API refuses anything without the admin token. */
import { h, icon, bn, fmt, fmtDate, toast, modal, confirmBox, norm, downloadFile, LETTERS, pct } from "../util.js";
import { CONFIG } from "../config.js";
import { S, api, adminToken, loadAll, subjectKeys, subjectName, getQ, refreshOverride, setting, brand, developer, examPattern, suspectPolicy, visible, dropAdminQuestion, addAdminQuestion, explFor, premiumOn, loginOn } from "../data.js";
import { uploadTab, explTab, adsTab, textsTab } from "./admin-tabs.js";
import { ordersTab, usersTab, premiumTab } from "./admin-premium.js";

const ERR = {
  wrong_password: "পাসওয়ার্ড ভুল।",
  too_many_attempts: "অনেকবার ভুল পাসওয়ার্ড দেওয়া হয়েছে। ১৫ মিনিট পরে চেষ্টা করুন।",
  admin_not_configured: "Worker-এ ADMIN_PASSWORD ও TOKEN_SECRET সেট করা হয়নি। README-র ধাপগুলো দেখুন।",
  unauthorized: "লগইনের মেয়াদ শেষ। আবার লগইন করুন।",
  token_expired: "লগইনের মেয়াদ শেষ। আবার লগইন করুন।",
  duplicate_options: "দুটি অপশন হুবহু এক হতে পারবে না।",
  need_4_options: "চারটি অপশনই লাগবে।",
  explanation_too_long: "ব্যাখ্যা ২০০০ অক্ষরের বেশি।",
  too_many_items: "একসঙ্গে অনেক বেশি প্রশ্ন।",
  bad_subject: "বিষয়ের কোড ঠিক নয়।",
  added_needs_full_question: "যোগ করা প্রশ্নে প্রশ্ন, চারটি অপশন ও উত্তর লাগবে।",
};
import { ERR_BN } from "../errors.js";
const errText = (e) => ERR[e.message] || ERR_BN[e.message] || (e.message === "Failed to fetch" || e.name === "AbortError" ? "Worker-এ পৌঁছানো যায়নি। API_BASE ঠিক আছে কি না দেখুন।" : "সমস্যা হয়েছে। আবার চেষ্টা করুন।");

export async function admin(root, _p, query) {
  root.append(h("div", { class: "row", style: { marginBottom: "0.6rem" } }, h("span", { class: "sb", style: { "--c": "var(--brand)", width: "44px", height: "44px" }, html: icon("shield") }), h("h1", { style: { fontSize: "1.8rem", margin: 0 } }, "অ্যাডমিন প্যানেল")));
  if (!S.apiOn) return root.append(setupNotice());
  const wrap = h("div");
  root.append(wrap);
  const render = () => { wrap.innerHTML = ""; return adminToken.get() ? panel(wrap, query, render) : loginView(wrap, render); };
  await render();
}

function setupNotice() {
  return h("div", { class: "panel" }, h("h2", {}, "ব্যাকএন্ড সংযুক্ত নেই"),
    h("p", {}, "অ্যাডমিন প্যানেল চালাতে Cloudflare Worker লাগবে। সেটআপ করে js/config.js ফাইলে API_BASE-এ Worker-এর ঠিকানা বসান।"),
    h("ol", {}, h("li", {}, "worker ফোল্ডার থেকে D1 ডেটাবেস ও Worker তৈরি করুন (README-র “Cloudflare setup” অংশ)।"), h("li", {}, "ADMIN_PASSWORD ও TOKEN_SECRET সিক্রেট সেট করুন।"), h("li", {}, "js/config.js-এ API_BASE = \"https://আপনার-worker.workers.dev\" লিখে GitHub-এ আপলোড করুন।")));
}

/* ---------------- login ---------------- */
function loginView(wrap, done) {
  const pw = h("input", { type: "password", id: "pw", autocomplete: "current-password", placeholder: "অ্যাডমিন পাসওয়ার্ড" });
  const msg = h("p", { class: "notice hide" });
  const go = async (e) => {
    e.preventDefault();
    msg.classList.add("hide");
    try {
      const r = await api("/api/login", { method: "POST", body: { password: pw.value } });
      adminToken.set(r.token, r.exp);
      done();
    } catch (err) { msg.textContent = errText(err); msg.classList.remove("hide"); }
  };
  wrap.append(h("form", { class: "panel ink", style: { maxWidth: "420px" }, onsubmit: go }, h("h2", {}, "লগইন"), h("div", { class: "field" }, h("label", { for: "pw" }, "পাসওয়ার্ড"), pw), msg, h("button", { class: "btn btn-primary", type: "submit" }, "লগইন করুন")));
  pw.focus();
}

/* ---------------- main panel with tabs ---------------- */
async function panel(wrap, query, rerender) {
  const state = { tab: query.tab || "overview" };
  const tabs = [["overview", "সারসংক্ষেপ"], ["questions", "প্রশ্ন সম্পাদনা"], ["upload", "প্রশ্ন ও ব্যাখ্যা আপলোড"], ["expl", "ব্যাখ্যা"], ["orders", "অর্ডার"], ["users", "ব্যবহারকারী"], ["premium", "প্রিমিয়াম ও লগইন"], ["reports", "রিপোর্ট"], ["ads", "বিজ্ঞাপন"], ["texts", "লেখা পরিবর্তন"], ["settings", "সাইট সেটিংস"], ["data", "ডেটা ও ব্যাকআপ"]];
  const body = h("div");
  const bar = h("div", { class: "tabs", role: "tablist" });
  const call = async (path, opts = {}) => {
    try { return await api(path, { admin: true, ...opts }); }
    catch (e) { if (e.status === 401) { adminToken.clear(); toast(errText(e), "err"); rerender(); } throw e; }
  };
  const ctx = { call, rerender, errText, goto: (t, opts) => { state.tab = t; state.opts = opts || null; draw(); } };
  const draw = () => {
    bar.innerHTML = "";
    tabs.forEach(([k, t]) => bar.append(h("button", { type: "button", role: "tab", class: state.tab === k ? "on" : "", "aria-selected": String(state.tab === k), onclick: () => { state.tab = k; state.opts = null; draw(); } }, t)));
    bar.append(h("button", { type: "button", style: { marginLeft: "auto" }, onclick: () => { adminToken.clear(); rerender(); } }, "লগআউট"));
    body.innerHTML = "";
    const fn = { overview: overviewTab, questions: questionsTab, upload: uploadTab, expl: explTab, orders: ordersTab, users: usersTab, premium: premiumTab, reports: reportsTab, ads: adsTab, texts: textsTab, settings: settingsTab, data: dataTab }[state.tab];
    fn(body, ctx, state).catch((e) => { console.error(e); body.append(h("p", { class: "notice" }, errText(e))); });
  };
  wrap.append(bar, body);
  draw();
}

/* ---------------- overview ---------------- */
async function overviewTab(box, ctx) {
  const st = await ctx.call("/api/admin/stats");
  const flagCount = S.manifest.subjects.reduce((a, m) => a + m.flagged, 0);
  const eventsPanel = h("section", { class: "section" }, h("h2", {}, "ব্যবহারের হিসাব (গত ১৪ দিন)"));
  if (setting("eventsOn", "") !== "true") eventsPanel.append(h("p", { class: "muted small" }, "বন্ধ আছে। “সাইট সেটিংস” থেকে চালু করলে প্রতিদিন কতজন এলো ও কতটি টেস্ট শুরু হলো তার নামহীন গণনা এখানে দেখা যাবে। কোনো ব্যক্তিগত তথ্য রাখা হয় না।"));
  else {
    try {
      const ev = (await ctx.call("/api/admin/events")).items, days = [];
      for (let i = 13; i >= 0; i--) days.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
      const get = (d, n) => (ev.find((x) => x.day === d && x.name === n) || { n: 0 }).n;
      const rows = [["visit", "সাইটে এসেছে"], ["exam_start", "টেস্ট শুরু"], ["exam_done", "টেস্ট শেষ"], ["ad_view", "বিজ্ঞাপন দেখা"]];
      const max = Math.max(1, ...days.map((d) => get(d, "visit")));
      eventsPanel.append(h("div", { class: "panel" }, h("div", { style: { display: "flex", alignItems: "flex-end", gap: "5px", height: "90px" } }, days.map((d) => h("div", { style: { flex: 1, height: Math.max(3, (get(d, "visit") / max) * 80) + "px", background: "var(--brand)", borderRadius: "5px 5px 2px 2px" }, title: d + ": " + get(d, "visit") }))),
        h("div", { style: { overflowX: "auto", marginTop: "0.8rem" } }, h("table", { class: "tbl" }, h("tbody", {}, rows.map(([n, label]) => h("tr", {}, h("td", {}, label), h("td", {}, bn(days.reduce((a, d) => a + get(d, n), 0))), h("td", { class: "muted small" }, "আজ " + bn(get(days[13], n))))))))));
    } catch { eventsPanel.append(h("p", { class: "muted small" }, "হিসাব আনা যায়নি।")); }
  }
  box.append(
    h("div", { class: "kpis" },
      kpiBtn(bn(st.openReports - (st.explainRequests || 0)), "নতুন রিপোর্ট", () => ctx.goto("reports")),
      kpiBtn(bn(st.explainRequests || 0), "ব্যাখ্যা চাওয়া হয়েছে", () => ctx.goto("expl")),
      kpiBtn(bn(st.overrides), "সংশোধিত প্রশ্ন", () => ctx.goto("data")),
      kpiBtn(bn(flagCount), "যাচাইয়ের অপেক্ষায় (মূল ডেটা)", () => ctx.goto("questions"))),
    h("section", { class: "section" }, h("h2", {}, "বিষয় অনুযায়ী অবস্থা"),
      h("div", { style: { overflowX: "auto" } }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["বিষয়", "মোট", "পরিষ্কার", "যাচাই বাকি"].map((t) => h("th", {}, t)))),
        h("tbody", {}, S.manifest.subjects.map((m) => h("tr", {}, h("td", {}, m.name), h("td", {}, bn(m.total)), h("td", {}, bn(m.clean)), h("td", {}, bn(m.flagged)))))))),
    eventsPanel,
    h("p", { class: "muted small" }, "“যাচাই বাকি” সংখ্যা মূল ফাইলের হিসাব। আপনি যা সংশোধন করেছেন তা সাইটে সঙ্গে সঙ্গে কাজ করে, আর “ডেটা ও ব্যাকআপ” থেকে সংশোধিত ফাইল নামিয়ে GitHub-এ দিলে মূল ফাইলেও স্থায়ী হয়।"),
    h("div", { class: "notice info" }, "বর্তমান নীতি: যাচাই বাকি প্রশ্ন ছাত্রদের " + ({ hide: "কোথাও দেখানো হয় না", learn: "শুধু শিখুন অংশে (সতর্কতাসহ) দেখানো হয়", show: "সব জায়গায় দেখানো হয়" }[suspectPolicy()]) + "। বদলাতে “সাইট সেটিংস” দেখুন."));
}
const kpiBtn = (v, l, fn) => h("button", { class: "kpi rip", type: "button", style: { border: 0, textAlign: "left", cursor: "pointer" }, onclick: fn }, h("b", {}, v), h("span", {}, l));

/* ---------------- questions: review queue and editor ---------------- */
async function questionsTab(box, ctx, state) {
  const note = h("p", { class: "muted" }, "সব বিষয়ের প্রশ্ন লোড হচ্ছে (প্রথমবার কিছুটা সময় লাগে)...");
  box.append(note);
  await loadAll();
  let reported = new Set(), explReq = new Set();
  try { const r = await ctx.call("/api/admin/reports?status=open"); reported = new Set(r.items.filter((x) => x.reason !== "need_explanation").map((x) => x.qid)); explReq = new Set(r.items.filter((x) => x.reason === "need_explanation").map((x) => x.qid)); } catch {}
  note.remove();
  const f = { subject: "all", status: (state && state.opts && state.opts.status) || "flagged", text: "", page: 0 };
  const PAGE = 15;
  const selSubject = h("select", { "aria-label": "বিষয়" }, [h("option", { value: "all" }, "সব বিষয়"), ...subjectKeys().map((k) => h("option", { value: k }, subjectName(k)))]);
  const selStatus = h("select", { "aria-label": "অবস্থা" }, [["flagged", "যাচাই বাকি"], ["reported", "রিপোর্ট করা"], ["explreq", "ব্যাখ্যা চাওয়া"], ["noexpl", "ব্যাখ্যা নেই"], ["added", "নিজে যোগ করা"], ["fixed", "সংশোধিত"], ["hidden", "লুকানো"], ["all", "সব"]].map(([v, t]) => h("option", { value: v, selected: v === f.status }, t)));
  const search = h("input", { type: "search", placeholder: "শব্দ বা নম্বর (যেমন biology-112)", "aria-label": "খুঁজুন" });
  const list = h("div"), pager = h("div", { class: "pager" }), count = h("p", { class: "muted small" });
  const apply = () => { f.subject = selSubject.value; f.status = selStatus.value; f.text = search.value; f.page = 0; draw(); };
  selSubject.onchange = selStatus.onchange = apply;
  let t; search.oninput = () => { clearTimeout(t); t = setTimeout(apply, 250); };

  const match = () => {
    const needle = norm(f.text);
    const out = [];
    for (const k of subjectKeys()) {
      if (f.subject !== "all" && f.subject !== k) continue;
      for (const q of S.subjects[k].list) {
        const ok = f.status === "all" || (f.status === "flagged" && q.f.length) || (f.status === "fixed" && q.fixed && !q.admin) || (f.status === "added" && q.admin) || (f.status === "noexpl" && !q.e && !q.f.length && !q.hidden) || (f.status === "explreq" && explReq.has(q.id)) || (f.status === "hidden" && q.hidden) || (f.status === "reported" && reported.has(q.id));
        if (!ok) continue;
        if (needle && !(q.id.includes(needle) || (q._s || "").includes(needle))) continue;
        out.push(q);
      }
    }
    return out;
  };
  let current = [];
  function draw() {
    current = match();
    const pages = Math.max(1, Math.ceil(current.length / PAGE));
    f.page = Math.min(f.page, pages - 1);
    count.textContent = bn(current.length) + "টি প্রশ্ন পাওয়া গেছে";
    list.innerHTML = "";
    current.slice(f.page * PAGE, f.page * PAGE + PAGE).forEach((q, i) => {
      const idx = f.page * PAGE + i;
      list.append(h("button", { class: "srow rip", type: "button", style: { gridTemplateColumns: "1fr auto", textAlign: "left", width: "100%", border: 0, background: "none", borderBottom: "1px solid var(--line)" }, onclick: () => openEditor(q, current, idx, ctx, reported, draw) },
        h("div", {}, h("div", { class: "row" }, h("b", {}, q.id), q.f.map((c) => h("span", { class: "chip warn" }, c)), q.admin ? h("span", { class: "chip" }, "নিজে যোগ করা") : q.fixed ? h("span", { class: "chip ok" }, "সংশোধিত") : null, q.e ? h("span", { class: "chip" }, "ব্যাখ্যা আছে") : null, q.hidden ? h("span", { class: "chip bad" }, "লুকানো") : null, reported.has(q.id) ? h("span", { class: "chip bad" }, "রিপোর্ট") : null, explReq.has(q.id) ? h("span", { class: "chip warn" }, "ব্যাখ্যা চাওয়া") : null),
          h("div", { class: "muted", style: { fontFamily: "var(--font-paper)" }, lang: q.lang }, q.q.length > 120 ? q.q.slice(0, 120) + "..." : q.q)),
        h("span", { class: "chev", html: icon("pencil") })));
    });
    if (!current.length) list.append(h("div", { class: "empty" }, f.status === "flagged" ? "যাচাইয়ের জন্য আর কোনো প্রশ্ন বাকি নেই।" : "কোনো প্রশ্ন পাওয়া যায়নি।"));
    pager.innerHTML = "";
    pager.append(h("button", { class: "btn btn-sm btn-ghost", type: "button", disabled: f.page === 0, onclick: () => { f.page--; draw(); } }, "আগের"), h("span", { class: "muted" }, bn(f.page + 1) + " / " + bn(pages)), h("button", { class: "btn btn-sm btn-ghost", type: "button", disabled: f.page >= pages - 1, onclick: () => { f.page++; draw(); } }, "পরের"));
  }
  box.append(h("p", { class: "muted" }, "একটি প্রশ্ন বেছে ঠিক করুন। সংরক্ষণ করলেই সেটি সঙ্গে সঙ্গে সাইটে ঠিক অবস্থায় দেখা যাবে এবং ছাত্রদের কাছে পৌঁছাবে।"),
    h("div", { class: "row", style: { marginBottom: "0.6rem" } }, selSubject, selStatus, h("div", { class: "grow" }, search)), count, list, pager);
  draw();
}

function detectFragment(q) {
  const i = Math.max(q.lastIndexOf("?"), q.lastIndexOf("？"));
  return i >= 0 ? q.slice(i + 1).trim() : "";
}

function openEditor(q, list, index, ctx, reported, onChange) {
  const orig = q.orig;
  const qIn = h("textarea", { rows: 4, "aria-label": "প্রশ্ন", style: { fontFamily: "var(--font-paper)" } }); qIn.value = q.q;
  const optIns = q.o.map((t, i) => { const inp = h("input", { type: "text", "aria-label": "অপশন " + LETTERS[i], style: { fontFamily: "var(--font-paper)" } }); inp.value = t; return inp; });
  let correct = q.a;
  const radios = LETTERS.map((l, i) => h("label", { class: "check", title: "সঠিক উত্তর" }, h("input", { type: "radio", name: "ans", checked: i === correct, onchange: () => (correct = i) }), h("span", { class: "bubble" }, h("b", {}, l)), "সঠিক"));
  const hidden = h("input", { type: "checkbox", checked: q.hidden });
  const noteIn = h("input", { type: "text", placeholder: "নোট (ঐচ্ছিক, শুধু আপনার জন্য)" });
  const explIn = h("textarea", { rows: 3, placeholder: "ভুল উত্তর দিলে ছাত্র এটি দেখবে", "aria-label": "ব্যাখ্যা", style: { fontFamily: "var(--font-paper)" } }); let curExpl = explFor(q.id, q.e); if (curExpl && curExpl.locked) curExpl = null;
  explIn.value = (curExpl && curExpl.t) || q.e || ""; explIn.addEventListener("input", () => { explIn.dataset.touched = "1"; });
  const freeQ = h("input", { type: "checkbox", checked: !!q.freeMark });
  const freeX = h("input", { type: "checkbox", checked: !!(curExpl && curExpl.free) });
  const msg = h("p", { class: "notice hide" });
  // the admin always sees the stored explanation (even a Premium-only one) with its status
  ctx.call("/api/admin/bank/x/" + q.key).then((r) => { const e = r.items && r.items[q.n]; if (e) { curExpl = { t: e.t, r: e.r, s: e.s, rv: e.rv, free: !!e.f }; if (!explIn.dataset.touched) explIn.value = e.t; freeX.checked = !!e.f; } }).catch(() => {});
  const frag = detectFragment(q.q);
  const fragBox = q.f.includes("tail") || q.f.includes("multiq") || frag ? (frag ? h("div", { class: "frag", style: { margin: "0.4rem 0 0.8rem" } }, "প্রশ্নের শেষে ছিটকে আসা অংশ: “" + frag + "”  যোগ করুন:", LETTERS.map((l, i) => h("button", { type: "button", title: "অপশন " + l + "-এর শেষে যোগ করুন", onclick: () => { optIns[i].value = (optIns[i].value + " " + frag).trim(); qIn.value = qIn.value.slice(0, Math.max(qIn.value.lastIndexOf("?"), qIn.value.lastIndexOf("？")) + 1); fragBox.remove(); } }, l)), h("button", { type: "button", style: { width: "auto", padding: "0 0.6rem", borderRadius: "999px" }, onclick: () => { qIn.value = qIn.value.slice(0, Math.max(qIn.value.lastIndexOf("?"), qIn.value.lastIndexOf("？")) + 1); fragBox.remove(); } }, "শুধু মুছুন")) : null) : null;
  const flagHelp = S.manifest.flag_help || {};

  const rawBox = h("div", { class: "raw" },
    h("p", { style: { margin: "0 0 0.4rem" } }, h("b", {}, "মূল ফাইলে যা আছে")),
    h("p", { lang: q.lang, style: { margin: "0 0 0.4rem" } }, orig.q),
    h("ul", { style: { margin: 0, paddingLeft: "1.1rem" } }, orig.o.map((t, i) => h("li", { style: i === orig.a ? { fontWeight: 700, color: "var(--ok)" } : {} }, LETTERS[i] + ". " + (t || "(খালি)")))),
    q.f.length ? h("div", { style: { marginTop: "0.6rem" } }, q.f.map((c) => h("div", { class: "small", style: { color: "var(--warn)" } }, "• " + (flagHelp[c] || c)))) : null,
    q.x === "split" ? h("p", { class: "small muted", style: { marginTop: "0.5rem" } }, "একটি অপশন স্বয়ংক্রিয়ভাবে দুই ভাগ করা হয়েছে। মিলিয়ে দেখুন।") : null);

  const readForm = () => ({ q: qIn.value.trim(), o: optIns.map((i) => i.value.trim()), a: correct });
  const validate = (v, needFull) => {
    if (!v.q) return "প্রশ্ন খালি রাখা যাবে না।";
    if (needFull) {
      if (v.o.some((t) => !t)) return "চারটি অপশনই পূরণ করুন।";
      if (new Set(v.o).size !== 4) return "দুটি অপশন হুবহু এক হতে পারবে না।";
    }
    return "";
  };
  async function save(next) {
    const v = readForm();
    const hide = hidden.checked;
    const err = validate(v, !hide);
    if (err) { msg.textContent = err; msg.classList.remove("hide"); return; }
    const changed = v.q !== orig.q || JSON.stringify(v.o) !== JSON.stringify(orig.o) || v.a !== orig.a;
    const payload = { verified: true, note: noteIn.value };
    if (changed || q.admin) Object.assign(payload, v);
    if (q.admin) Object.assign(payload, { added: true, k: q.key, n: q.n });
    const expl = explIn.value.trim();
    if (expl) payload.e = expl;
    if (hide) payload.hidden = true;
    if (freeQ.checked) payload.free = true;
    try {
      await ctx.call("/api/admin/override/" + q.id, { method: "PUT", body: payload });
    } catch (e) { msg.textContent = errText(e); msg.classList.remove("hide"); return; }
    // the explanation also goes to the explanation store (the one students read), keeping its status and reference
    const oldT = (curExpl && curExpl.t) || "";
    if (expl !== oldT || freeX.checked !== !!(curExpl && curExpl.free)) {
      try {
        await ctx.call(`/api/admin/expl/${q.key}/${q.n}`, { method: "PUT", body: { t: expl, r: (curExpl && curExpl.r) || "", s: (curExpl && curExpl.s) || "draft", rv: (curExpl && curExpl.rv) || "", f: freeX.checked } });
        const id = q.id;
        if (expl) S.expl[id] = { t: expl, r: (curExpl && curExpl.r) || "", s: (curExpl && curExpl.s) || "draft", rv: (curExpl && curExpl.rv) || "", f: freeX.checked ? 1 : 0 }; else delete S.expl[id];
      } catch (e) { msg.textContent = errText(e); msg.classList.remove("hide"); return; }
    }
    S.overrides[q.id] = { ...((changed || q.admin) ? v : {}), ...(q.admin ? { added: true, k: q.key, n: q.n } : {}), ...(expl ? { e: expl } : {}), verified: true, ...(hide ? { hidden: true } : {}), ...(freeQ.checked ? { free: true } : {}) };
    refreshOverride(q.id);
    toast("সংরক্ষিত হয়েছে");
    m().close(true);
    onChange();
    if (next && list[index + 1]) openEditor(list[index + 1], list, index + 1, ctx, reported, onChange);
  }
  async function removeAdded() {
    if (!(await confirmBox("প্রশ্নটি মুছে ফেলবেন?", "এই প্রশ্নটি আপনি যোগ করেছিলেন। মুছলে ছাত্রদের কাছ থেকেও সরে যাবে।", "মুছুন", "না", true))) return;
    try { await ctx.call("/api/admin/override/" + q.id, { method: "DELETE" }); } catch (e) { msg.textContent = errText(e); msg.classList.remove("hide"); return; }
    delete S.overrides[q.id]; dropAdminQuestion(q.id); toast("মুছে ফেলা হয়েছে"); m().close(true); onChange();
  }
  async function revert() {
    if (!(await confirmBox("মূল অবস্থায় ফিরবেন?", "এই প্রশ্নের সব সংশোধন মুছে মূল ফাইলের লেখা ফিরে আসবে।", "ফিরুন", "না", true))) return;
    try { await ctx.call("/api/admin/override/" + q.id, { method: "DELETE" }); } catch (e) { msg.textContent = errText(e); msg.classList.remove("hide"); return; }
    delete S.overrides[q.id]; refreshOverride(q.id); toast("মূল অবস্থায় ফেরানো হয়েছে"); m().close(true); onChange();
  }
  let modalEl;
  const m = () => modalEl.closest(".modal");

  modalEl = h("div", {},
    h("div", { class: "row" }, h("span", { class: "chip" }, subjectName(q.key)), h("b", {}, q.id), h("span", { class: "muted small", style: { marginLeft: "auto" } }, bn(index + 1) + " / " + bn(list.length))),
    h("div", { class: "cmp", style: { marginTop: "0.8rem" } },
      rawBox,
      h("div", {}, h("div", { class: "field" }, h("label", {}, "প্রশ্ন"), qIn), fragBox,
        h("div", { class: "field" }, h("label", {}, "অপশন (ডান পাশে সঠিক উত্তর বেছে নিন)"), optIns.map((inp, i) => h("div", { class: "row", style: { flexWrap: "nowrap", marginBottom: "0.4rem" } }, h("span", { class: "bubble", style: { width: "30px", height: "30px" } }, h("b", {}, LETTERS[i])), h("div", { class: "grow" }, inp)))),
        h("div", { class: "checks", style: { marginBottom: "0.8rem" } }, radios),
        h("label", { class: "check", style: { marginBottom: "0.8rem" } }, hidden, h("span", { class: "bubble" }, h("b", {}, "✓")), "প্রশ্নটি সরিয়ে ফেলুন (ছাত্রদের দেখাবে না)"),
        h("div", { class: "field" }, h("label", {}, "ব্যাখ্যা (ঐচ্ছিক)"), explIn),
        h("label", { class: "check", style: { marginBottom: "0.5rem" } }, freeX, h("span", { class: "bubble" }, h("b", {}, "✓")), "এই ব্যাখ্যা ফ্রি নমুনা (ফ্রি ব্যবহারকারীও দেখবে)"),
        h("label", { class: "check", style: { marginBottom: "0.8rem" } }, freeQ, h("span", { class: "bubble" }, h("b", {}, "✓")), "এই প্রশ্ন ফ্রি নমুনা (ফ্রি সীমার “নির্বাচিত” পদ্ধতিতে কাজ করে)"), h("div", { class: "field" }, noteIn))),
    msg,
    h("div", { class: "actions" },
      q.admin ? h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: removeAdded }, "প্রশ্নটি মুছুন") : S.overrides[q.id] ? h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: revert }, "মূল অবস্থায় ফিরুন") : null,
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => m().close(null) }, "বন্ধ করুন"),
      h("button", { class: "btn", type: "button", onclick: () => save(false) }, "সংরক্ষণ"),
      list[index + 1] ? h("button", { class: "btn btn-primary", type: "button", onclick: () => save(true) }, "সংরক্ষণ ও পরেরটি") : null));
  modal({ title: "প্রশ্ন সংশোধন", body: modalEl, wide: true, dismissible: false, actions: [] });
}

/* ---------------- reports ---------------- */
async function reportsTab(box, ctx) {
  let status = "open";
  const REASON = { wrong_answer: "উত্তর ভুল", broken_text: "অসম্পূর্ণ লেখা", typo: "বানান ভুল", need_explanation: "ব্যাখ্যা চেয়েছে", other: "অন্য" };
  const seg = h("div", { class: "seg" }, [["open", "নতুন"], ["resolved", "সমাধান হয়েছে"], ["all", "সব"]].map(([v, t]) => h("button", { type: "button", class: v === status ? "on" : "", onclick: (e) => { status = v; seg.querySelectorAll("button").forEach((b) => b.classList.remove("on")); e.currentTarget.classList.add("on"); load(); } }, t)));
  const list = h("div");
  box.append(seg, h("div", { style: { marginTop: "1rem" } }, list));
  async function load() {
    list.innerHTML = ""; list.append(h("div", { class: "skel" }));
    const r = await ctx.call("/api/admin/reports?status=" + status);
    await loadAll();
    list.innerHTML = "";
    if (!r.items.length) return list.append(h("div", { class: "empty" }, "কোনো রিপোর্ট নেই।"));
    const grouped = new Map();
    for (const it of r.items) { if (!grouped.has(it.qid)) grouped.set(it.qid, []); grouped.get(it.qid).push(it); }
    for (const [qid, items] of grouped) {
      const q = getQ(qid);
      list.append(h("div", { class: "panel", style: { marginBottom: "0.8rem" } },
        h("div", { class: "row" }, h("b", {}, qid), h("span", { class: "chip bad" }, bn(items.length) + "টি রিপোর্ট"), q && q.fixed ? h("span", { class: "chip ok" }, "সংশোধিত") : null),
        q ? h("p", { lang: q.lang, style: { fontFamily: "var(--font-paper)", margin: "0.4rem 0" } }, q.q) : h("p", { class: "muted" }, "প্রশ্নটি ডেটায় পাওয়া যায়নি"),
        h("ul", { style: { margin: "0 0 0.6rem", paddingLeft: "1.1rem" } }, items.map((it) => h("li", { class: "small" }, (REASON[it.reason] || it.reason) + (it.note ? ": " + it.note : "") + " (" + fmtDate(it.created_at * 1000) + ")"))),
        h("div", { class: "row" },
          q ? h("button", { class: "btn btn-sm", type: "button", onclick: () => openEditor(q, [q], 0, ctx, new Set(), () => {}) }, h("span", { html: icon("pencil") }), "ঠিক করুন") : null,
          status !== "resolved" ? h("button", { class: "btn btn-sm btn-brand", type: "button", onclick: async () => { for (const it of items) await ctx.call("/api/admin/reports/" + it.id, { method: "PATCH", body: { status: "resolved" } }); toast("সমাধান হিসেবে চিহ্নিত"); load(); } }, "সমাধান হয়েছে") : null,
          h("button", { class: "btn btn-sm btn-danger", type: "button", onclick: async () => { for (const it of items) await ctx.call("/api/admin/reports/" + it.id, { method: "DELETE" }); load(); } }, "মুছুন"))));
    }
  }
  await load();
}

/* ---------------- site settings ---------------- */
function readFile(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); }); }
async function resizeImage(file, { size, square, mime, quality }) {
  if (file.type === "image/svg+xml") { if (file.size > 250000) throw new Error("svg_too_large"); return readFile(file); }
  const url = await readFile(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  let w = img.width, hgt = img.height, sx = 0, sy = 0, sw = w, sh = hgt;
  if (square) { const s = Math.min(w, hgt); sx = (w - s) / 2; sy = (hgt - s) / 2; sw = sh = s; }
  const scale = Math.min(1, size / Math.max(sw, sh));
  const c = document.createElement("canvas"); c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const ctx = c.getContext("2d");
  if (mime === "image/jpeg") { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL(mime, quality);
}

async function settingsTab(box, ctx) {
  const P = examPattern();
  const vals = {
    brandName: setting("brandName", ""), tagline: setting("tagline", ""), logo: setting("logo", ""), devName: setting("devName", ""), devBio: setting("devBio", ""), devPhoto: setting("devPhoto", ""),
    telegram: setting("telegram", ""), facebook: setting("facebook", ""), announcement: setting("announcement", ""), announcementOn: setting("announcementOn", "") === "true",
    footerNote: setting("footerNote", ""), accent: setting("accent", ""), suspectPolicy: suspectPolicy(),
    examDate: setting("examDate", ""), examDateLabel: setting("examDateLabel", ""), siteNotice: setting("siteNotice", ""), eventsOn: setting("eventsOn", "") === "true",
  };
  const text = (id, label, ph, area) => { const el = h(area ? "textarea" : "input", { id, type: area ? undefined : "text", placeholder: ph || "", rows: area ? 3 : undefined }); el.value = vals[id] || ""; el.oninput = () => (vals[id] = el.value); return h("div", { class: "field" }, h("label", { for: id }, label), el); };
  const imgField = (key, label, opts, fallback, round) => {
    const prev = h("img", { src: vals[key] || fallback, alt: "", class: round ? "round" : "" });
    const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/svg+xml", class: "hide", onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { vals[key] = await resizeImage(f, opts); prev.src = vals[key]; toast("ছবি বেছে নেওয়া হয়েছে। নিচে সংরক্ষণ চাপুন"); }
      catch (er) { toast(er.message === "svg_too_large" ? "SVG ফাইল ২৫০ KB-র বেশি" : "ছবিটি পড়া যায়নি", "err"); }
    } });
    return h("div", { class: "field" }, h("label", {}, label), h("div", { class: "img-pick" }, prev,
      h("button", { class: "btn btn-sm", type: "button", onclick: () => file.click() }, h("span", { html: icon("upload") }), "ছবি বেছে নিন"), file,
      h("button", { class: "btn btn-sm btn-ghost", type: "button", onclick: () => { vals[key] = ""; prev.src = fallback; } }, "ডিফল্ট ছবি")));
  };
  const accent = h("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(vals.accent) ? vals.accent : "#0a8f7c", style: { width: "64px", padding: "2px", minHeight: "42px" }, oninput: (e) => (vals.accent = e.target.value) });
  const policy = h("select", { onchange: (e) => (vals.suspectPolicy = e.target.value) }, [["hide", "কোথাও দেখাবে না (প্রস্তাবিত)"], ["learn", "শুধু শিখুন অংশে, সতর্কতাসহ"], ["show", "সব জায়গায় দেখাবে"]].map(([v, t]) => h("option", { value: v, selected: v === vals.suspectPolicy }, t)));
  const dateIn = h("input", { type: "date", value: vals.examDate || "", onchange: (e) => (vals.examDate = e.target.value) });
  const evOn = h("input", { type: "checkbox", checked: vals.eventsOn, onchange: (e) => (vals.eventsOn = e.target.checked) });
  const ann = h("input", { type: "checkbox", checked: vals.announcementOn, onchange: (e) => (vals.announcementOn = e.target.checked) });
  const pat = { total: P.total, minutes: P.minutes, negative: P.negative, pass: P.pass, split: { ...P.split } };
  const num = (label, get, set, step = 1) => { const el = h("input", { type: "number", step, min: 0 }); el.value = get(); el.oninput = () => set(Number(el.value)); return h("div", { class: "field" }, h("label", {}, label), el); };
  const splitFields = subjectKeys().map((k) => num(subjectName(k) + " এর প্রশ্ন", () => pat.split[k] || 0, (v) => (pat.split[k] = v)));

  const saveBtn = h("button", { class: "btn btn-primary", type: "button", onclick: async () => {
    const splitSum = Object.values(pat.split).reduce((a, b) => a + b, 0);
    if (splitSum !== pat.total && !(await confirmBox("যোগফল মিলছে না", `বিষয়ভিত্তিক প্রশ্নের যোগফল ${bn(splitSum)}, মোট প্রশ্ন ${bn(pat.total)}। তবুও সংরক্ষণ করবেন?`, "সংরক্ষণ করুন", "ফিরে যাই"))) return;
    const body = { brandName: vals.brandName, tagline: vals.tagline, logo: vals.logo, devName: vals.devName, devBio: vals.devBio, devPhoto: vals.devPhoto, telegram: vals.telegram, facebook: vals.facebook, announcement: vals.announcement, announcementOn: String(!!vals.announcementOn), footerNote: vals.footerNote, accent: vals.accent, suspectPolicy: vals.suspectPolicy, examDate: vals.examDate, examDateLabel: vals.examDateLabel, siteNotice: vals.siteNotice, eventsOn: String(!!vals.eventsOn), examPattern: JSON.stringify({ total: pat.total, minutes: pat.minutes, negative: pat.negative, pass: pat.pass, split: pat.split }) };
    try { await ctx.call("/api/admin/settings", { method: "PUT", body }); } catch (e) { return toast(e.message.endsWith("_too_large") ? "ছবিটি অনেক বড়। ছোট ছবি দিন" : errText(e), "err"); }
    Object.assign(S.settings, body);
    window.dispatchEvent(new Event("mpb:settings"));
    toast("সেটিংস সংরক্ষিত হয়েছে");
  } }, "সব সংরক্ষণ করুন");

  box.append(h("div", { class: "cards2" },
    h("div", { class: "panel" }, h("h3", {}, "ওয়েবসাইটের পরিচয়"), text("brandName", "সাইটের নাম", "মেডিকেল প্রস্তুতি"), text("tagline", "ট্যাগলাইন"), imgField("logo", "লোগো (বর্গাকার ছবি ভালো)", { size: 256, square: false, mime: "image/png", quality: 0.92 }, "assets/logo.svg", false),
      h("div", { class: "field" }, h("label", {}, "প্রধান রং"), accent), h("label", { class: "check", style: { marginBottom: "0.8rem" } }, ann, h("span", { class: "bubble" }, h("b", {}, "✓")), "ঘোষণা বার্তা দেখান"), text("announcement", "ঘোষণা (সাইটের উপরে দেখাবে)"), text("footerNote", "ফুটারের নোট", "", true)),
    h("div", { class: "panel" }, h("h3", {}, "ডেভেলপারের তথ্য"), imgField("devPhoto", "ডেভেলপারের ছবি", { size: 400, square: true, mime: "image/jpeg", quality: 0.86 }, "assets/developer.svg", true), text("devName", "নাম"), text("devBio", "পরিচিতি", "", true), text("telegram", "টেলিগ্রাম লিংক", "https://t.me/FahimSRF"), text("facebook", "ফেসবুক লিংক (ঐচ্ছিক)")),
    h("div", { class: "panel" }, h("h3", {}, "মডেল টেস্টের নিয়ম"), h("div", { class: "row", style: { alignItems: "start" } }, num("মোট প্রশ্ন", () => pat.total, (v) => (pat.total = v)), num("সময় (মিনিট)", () => pat.minutes, (v) => (pat.minutes = v)), num("ভুল উত্তরে কাটা", () => pat.negative, (v) => (pat.negative = v), 0.05), num("পাস নম্বর", () => pat.pass, (v) => (pat.pass = v))),
      h("h4", {}, "বিষয়ভিত্তিক বণ্টন"), h("div", { class: "row", style: { alignItems: "start" } }, splitFields)),
    h("div", { class: "panel" }, h("h3", {}, "ভর্তি পরীক্ষার তারিখ ও হোম পাতার বার্তা"), h("p", { class: "muted small" }, "তারিখ দিলে হোম পাতায় “পরীক্ষার আর কত দিন বাকি” ও প্রতিদিনের পড়ার লক্ষ্য দেখাবে। ছাত্র চাইলে নিজের তারিখও দিতে পারে।"),
      h("div", { class: "field" }, h("label", {}, "পরীক্ষার তারিখ"), dateIn), text("examDateLabel", "পরীক্ষার নাম", "যেমন: মেডিকেল ভর্তি পরীক্ষা"), text("siteNotice", "হোম পাতার বিশেষ বার্তা (ঐচ্ছিক)", "", true),
      h("label", { class: "check", style: { marginTop: "0.6rem" } }, evOn, h("span", { class: "bubble" }, h("b", {}, "✓")), "নামহীন ব্যবহারের হিসাব রাখুন (কতজন এলো, কতটি টেস্ট হলো)")),
    h("div", { class: "panel" }, h("h3", {}, "যাচাই বাকি প্রশ্নের নীতি"), h("p", { class: "muted small" }, "ডেটা টুল যে প্রশ্নগুলো ভাঙা বা অসম্পূর্ণ মনে করেছে, সেগুলো ছাত্ররা দেখবে কি না।"), h("div", { class: "field" }, policy))),
    h("div", { style: { marginTop: "1rem" } }, saveBtn));
}

/* ---------------- data and backup ---------------- */
async function dataTab(box, ctx) {
  const ovCount = Object.keys(S.overrides).length;
  const dl = (key) => async () => {
    const sub = S.subjects[key];
    await loadAll();
    const rows = [];
    for (const q of sub.list) {
      if (q.hidden) continue; // admin removed it
      const row = { i: q.n, q: q.q, o: q.o, a: q.a };
      if (q.e) row.e = q.e;
      if (q.f.length) row.f = q.f;
      if (q.x && !q.fixed) row.x = q.x;
      rows.push(row);
    }
    downloadFile(key + ".json", JSON.stringify(rows));
    toast(subjectName(key) + " ফাইল নামানো হয়েছে");
  };
  const fileIn = h("input", { type: "file", accept: "application/json", class: "hide", onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const items = JSON.parse(await f.text()); const r = await ctx.call("/api/admin/overrides/import", { method: "POST", body: { items: items.items || items } }); toast(bn(r.imported) + "টি সংশোধন ফিরিয়ে আনা হয়েছে"); }
    catch (er) { toast("ফাইলটি সঠিক নয়: " + (er.message || ""), "err"); }
  } });
  box.append(h("div", { class: "cards2" },
    h("div", { class: "panel ink" }, h("h3", {}, "সংশোধিত প্রশ্নের ফাইল (GitHub-এর জন্য)"),
      h("p", { class: "muted small" }, "আপনার করা সব সংশোধন মূল ফাইলের সঙ্গে মিলিয়ে নতুন ফাইল বানানো হয়। এগুলো GitHub রিপোজিটরির data ফোল্ডারে আগের ফাইলের জায়গায় আপলোড করলে সংশোধন স্থায়ী হয়ে যায়। লুকানো প্রশ্ন ফাইল থেকে বাদ যায়।"),
      h("div", { class: "row" }, subjectKeys().map((k) => h("button", { class: "btn btn-sm", type: "button", onclick: dl(k) }, h("span", { html: icon("download") }), subjectName(k))))),
    h("div", { class: "panel" }, h("h3", {}, "সংশোধনের ব্যাকআপ"), h("p", { class: "muted small" }, "এখন " + bn(ovCount) + "টি প্রশ্নে সংশোধন আছে। ডেটাবেসের কপি নিজের কাছে রাখুন।"),
      h("div", { class: "row" },
        h("button", { class: "btn btn-sm", type: "button", onclick: async () => { const r = await ctx.call("/api/admin/overrides"); const items = {}; r.items.forEach(({ id, ...rest }) => (items[id] = rest)); downloadFile("overrides-backup.json", JSON.stringify({ items }, null, 1)); } }, h("span", { html: icon("download") }), "ব্যাকআপ নামান"),
        h("button", { class: "btn btn-sm", type: "button", onclick: () => fileIn.click() }, h("span", { html: icon("upload") }), "ব্যাকআপ ফেরান"), fileIn)),
    h("div", { class: "panel" }, h("h3", {}, "সংশোধন মুছে ফেলুন"), h("p", { class: "muted small" }, "সংশোধিত ফাইল GitHub-এ তুলে দেওয়ার পর পুরোনো সংশোধনগুলো আর লাগে না। আগে ব্যাকআপ নিয়ে নিন।"),
      h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: async () => { if (await confirmBox("সব সংশোধন মুছবেন?", "ডেটাবেসের সব প্রশ্ন-সংশোধন মুছে যাবে। মূল ফাইলের লেখা আবার দেখা যাবে।", "মুছুন", "না", true)) { await ctx.call("/api/admin/overrides", { method: "DELETE" }); S.overrides = {}; toast("মুছে ফেলা হয়েছে। পাতা নতুন করে লোড হচ্ছে"); setTimeout(() => location.reload(), 900); } } }, h("span", { html: icon("trash") }), "সব সংশোধন মুছুন"))));
}
