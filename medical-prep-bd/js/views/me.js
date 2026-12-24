import { h, icon, bn, fmt, pct, fmtDate, todayKey, rngFrom, shuffle, confetti, toast, confirmBox, modal, norm, downloadFile, debounce } from "../util.js";
import { S, loadSubject, loadAll, subjectKeys, subjectName, subjectStyle, pool, present, getQ, developer, examPattern, visible, isLocked, featureLocked } from "../data.js";
import { premiumPrompt } from "./premium.js";
import { stats, days, history, bookmarks, mistakes, daily as dailyStore, prefs, exportAll, importAll, resetAll } from "../store.js";
import { questionBlock } from "../qcard.js";
import { CONFIG } from "../config.js";
import { t } from "../texts.js";

const kpi = (v, l) => h("div", { class: "kpi" }, h("b", {}, v), h("span", {}, l));
const head = (t, sub, back) => h("div", { style: { marginBottom: "0.8rem" } }, h("h1", { style: { fontSize: "2rem", marginBottom: "0.1em" } }, t), sub ? h("p", { class: "muted" }, sub) : null);
const emptyBox = (title, text, href, cta) => h("div", { class: "empty" }, h("div", { class: "sb", style: { "--c": "var(--brand)" }, html: icon("book") }), h("h2", {}, title), h("p", {}, text), href ? h("a", { class: "btn btn-primary", href }, cta) : null);

/* ---------------- daily challenge ---------------- */
export async function daily(root) {
  root.append(head(t("দৈনিক চ্যালেঞ্জ"), t("প্রতিদিন ১০টি নতুন প্রশ্ন। সবার জন্য আজকের প্রশ্ন একই।")));
  const keys = subjectKeys();
  await Promise.all(keys.map(loadSubject));
  let d = dailyStore.get();
  if (!d) {
    const rng = rngFrom("daily-" + todayKey());
    const mix = { biology: 3, chemistry: 2, physics: 2, english: 2, gk: 1 };
    const items = [];
    for (const k of keys) {
      const n = mix[k] != null ? mix[k] : 1;
      shuffle(pool(k, "test"), rng).slice(0, n).forEach((q) => items.push(present(q, rng)));
    }
    d = { date: todayKey(), items: items.slice(0, 10) };
    dailyStore.set(d);
  }
  const summary = h("div");
  const list = h("div", { class: "ruled" });
  const refresh = () => {
    const done = d.items.filter((x) => x.pick != null).length, right = d.items.filter((x) => x.pick === x.a).length;
    summary.innerHTML = "";
    summary.append(h("div", { class: "panel", style: { marginBottom: "0.8rem" } },
      h("div", { class: "row" }, h("b", {}, t("আজকের অগ্রগতি: {done} / {length}", { done: bn(done), length: bn(d.items.length) })), days.streak() ? h("span", { class: "chip ok" }, t("{days} দিনের ধারা", { days: bn(days.streak()) })) : null,
        done === d.items.length ? h("span", { class: "chip " + (right >= 7 ? "ok" : "warn") }, t("সঠিক {right}টি", { right: bn(right) })) : null),
      h("div", { class: "bar", style: { maxWidth: "none", "--c": "var(--brand)" } }, h("i", { style: { width: pct(done, d.items.length) + "%" } }))));
  };
  d.items.forEach((item, i) => {
    list.append(questionBlock({ item, number: i + 1, mode: "practice", onPick: (p) => {
      stats.record(item.id, p === item.a); dailyStore.set(d); refresh();
      if (d.items.every((x) => x.pick != null) && d.items.filter((x) => x.pick === x.a).length >= 7) confetti();
    } }));
  });
  refresh();
  root.append(summary, list);
}

/* ---------------- progress dashboard ---------------- */
export async function progress(root) {
  const all = stats.all();
  const ids = Object.keys(all);
  const attempts = ids.reduce((a, id) => a + all[id].a, 0), correct = ids.reduce((a, id) => a + all[id].c, 0);
  root.append(head(t("আপনার অগ্রগতি"), t("সব তথ্য শুধু এই ব্রাউজারে সংরক্ষিত।")),
    h("div", { class: "kpis" }, kpi(bn(attempts), t("মোট উত্তর")), kpi(bn(pct(correct, attempts)) + "%", t("নির্ভুলতা")), kpi(bn(days.streak()), t("দিনের ধারা")), kpi(bn(days.today()) + "/" + bn(prefs.get().goal), t("আজকের লক্ষ্য"))),
    h("div", { class: "quick", style: { marginTop: "1rem" } },
      h("a", { class: "qa", href: "#/mistakes" }, h("span", { class: "sb", style: { "--c": "var(--pulse)" }, html: icon("xcircle") }), h("div", {}, h("b", {}, t("ভুল খাতা")), h("span", { class: "s" }, t("{length}টি প্রশ্ন", { length: bn(mistakes.ids().length) })))),
      h("a", { class: "qa", href: "#/saved" }, h("span", { class: "sb", style: { "--c": "var(--phys)" }, html: icon("bookmark") }), h("div", {}, h("b", {}, t("সংরক্ষিত প্রশ্ন")), h("span", { class: "s" }, t("{length}টি", { length: bn(Object.keys(bookmarks.all()).length) }))))));

  if (!attempts) { root.append(emptyBox(t("এখনও কোনো অনুশীলন নেই"), t("কয়েকটি প্রশ্নের উত্তর দিলেই এখানে আপনার অগ্রগতি দেখা যাবে।"), "#/subjects", t("অনুশীলন শুরু করুন"))); return; }

  // accuracy per subject
  const per = {};
  for (const id of ids) { const k = id.split("-")[0]; const p = per[k] || (per[k] = { a: 0, c: 0, q: 0 }); p.a += all[id].a; p.c += all[id].c; p.q++; }
  root.append(h("section", { class: "section" }, h("h2", {}, t("বিষয়ভিত্তিক নির্ভুলতা")),
    subjectKeys().filter((k) => per[k]).map((k) => h("div", { class: "sbar" }, h("span", {}, subjectName(k)), h("div", { class: "bar", style: { "--c": subjectStyle(k).color } }, h("i", { style: { width: pct(per[k].c, per[k].a) + "%" } })), h("span", { class: "small" }, bn(pct(per[k].c, per[k].a)) + "%")))));

  // last 14 days
  const dd = days.all(), cells = [];
  for (let i = 13; i >= 0; i--) { const dt = new Date(); dt.setDate(dt.getDate() - i); cells.push([dt, dd[todayKey(dt)] || 0]); }
  const max = Math.max(5, ...cells.map((c) => c[1]));
  root.append(h("section", { class: "section" }, h("h2", {}, t("গত ১৪ দিন")),
    h("div", { class: "panel" }, h("div", { style: { display: "flex", alignItems: "flex-end", gap: "6px", height: "110px" } },
      cells.map(([dt, n]) => h("div", { style: { flex: 1, display: "grid", gap: "4px", justifyItems: "center", alignContent: "end", height: "100%" }, title: t("{n}টি প্রশ্ন", { n: bn(n) }) },
        h("div", { style: { width: "100%", maxWidth: "26px", height: Math.max(3, (n / max) * 84) + "px", background: n ? "var(--brand)" : "var(--line)", borderRadius: "6px 6px 2px 2px" } }),
        h("small", { class: "muted", style: { fontSize: "0.7rem" } }, bn(dt.getDate()))))))));

  root.append(proPanel());

  // weak sets
  const sets = {};
  for (const id of ids) { const [k, n] = id.split("-"); const key = k + ":" + Math.ceil(Number(n) / CONFIG.SET_SIZE); const p = sets[key] || (sets[key] = { a: 0, c: 0 }); p.a += all[id].a; p.c += all[id].c; }
  const weak = Object.entries(sets).filter(([, p]) => p.a >= 5 && p.c / p.a < 0.6).sort((a, b) => a[1].c / a[1].a - b[1].c / b[1].a).slice(0, 6);
  if (weak.length) root.append(h("section", { class: "section" }, h("h2", {}, t("দুর্বল অংশ")), h("p", { class: "muted small" }, t("যে সেটগুলোয় নির্ভুলতা ৬০% এর নিচে, সেগুলো আবার অনুশীলন করুন।")),
    h("div", { class: "row" }, weak.map(([key, p]) => { const [k, n] = key.split(":"); return h("a", { class: "chip bad", href: `#/study/${k}/${n}?mode=practice`, style: { textDecoration: "none" } }, t("{k} সেট {n} ({a}%)", { k: subjectName(k), n: bn(n), a: bn(pct(p.c, p.a)) })); }))));

  // history
  const hist = history.all().slice(0, 10);
  if (hist.length) root.append(h("section", { class: "section" }, h("h2", {}, t("সাম্প্রতিক টেস্ট")),
    h("div", { style: { overflowX: "auto" } }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, [t("টেস্ট"), t("তারিখ"), t("নম্বর"), t("ফল")].map((t) => h("th", {}, t)))),
      h("tbody", {}, hist.map((e) => h("tr", {}, h("td", {}, h("a", { href: "#/result/" + e.id }, e.title)), h("td", {}, fmtDate(e.ts)), h("td", {}, fmt(e.marks, 2) + "/" + fmt(e.max)), h("td", {}, e.passed == null ? "-" : e.passed ? t("উত্তীর্ণ") : t("অনুত্তীর্ণ")))))))));
}

/** detailed analysis from the test history. A Premium benefit (flag proAnalytics): free students see what it contains. */
function proPanel() {
  const hist = history.all().filter((e) => e.total);
  const locked = featureLocked("proAnalytics");
  const box = h("section", { class: "section" }, h("h2", {}, t("বিস্তারিত বিশ্লেষণ"), locked ? h("span", { class: "chip", style: { marginLeft: "0.6rem" } }, h("span", { class: "lk", html: icon("crown") }), t("প্রিমিয়াম")) : null));
  if (locked) {
    box.append(h("div", { class: "panel locked-panel" }, h("p", {}, t("প্রিমিয়ামে পাবেন: প্রতিটি টেস্টের নম্বরের ধারা, বিষয়ভিত্তিক সঠিক-ভুল-বাদ, নেগেটিভ মার্কিংয়ে হারানো নম্বর এবং প্রতি প্রশ্নে গড় সময়।")),
      h("button", { class: "btn btn-primary", type: "button", onclick: () => premiumPrompt(t("বিস্তারিত বিশ্লেষণ প্রিমিয়াম সুবিধা।")) }, h("span", { html: icon("crown") }), t("প্রিমিয়াম দেখুন"))));
    return box;
  }
  if (hist.length < 2) { box.append(h("div", { class: "panel" }, h("p", { class: "muted" }, t("কমপক্ষে দুটি টেস্ট দিলে এখানে বিশ্লেষণ দেখা যাবে।")))); return box; }
  const recent = hist.slice(0, 10).reverse();
  const bars = h("div", { style: { display: "flex", alignItems: "flex-end", gap: "6px", height: "96px" } }, recent.map((e) => {
    const p = pct(e.marks, e.max);
    return h("div", { style: { flex: 1, display: "grid", alignContent: "end", justifyItems: "center", gap: "4px", height: "100%" }, title: e.title + ": " + bn(p) + "%" },
      h("div", { style: { width: "100%", maxWidth: "30px", height: Math.max(3, Math.max(0, p) * 0.8) + "px", background: e.passed === false ? "var(--pulse)" : "var(--brand)", borderRadius: "6px 6px 2px 2px" } }), h("small", { class: "muted", style: { fontSize: "0.7rem" } }, bn(p)));
  }));
  const per = {};
  let lost = 0, secs = 0, qn = 0;
  for (const e of hist) {
    lost += (e.wrong || 0) * (e.negative || 0); secs += e.used || 0; qn += e.total || 0;
    for (const [k, v] of Object.entries(e.per || {})) { const a = per[k] || (per[k] = { total: 0, correct: 0, wrong: 0, skipped: 0 }); a.total += v.total || 0; a.correct += v.correct || 0; a.wrong += v.wrong || 0; a.skipped += v.skipped || 0; }
  }
  box.append(h("div", { class: "panel" },
    h("h3", { style: { marginTop: 0 } }, t("গত {n}টি টেস্টের নম্বর (শতাংশ)", { n: bn(recent.length) })), bars,
    h("div", { class: "kpis", style: { marginTop: "1rem" } }, kpi(fmt(lost, 2), t("নেগেটিভে হারানো নম্বর")), kpi(qn ? bn(Math.round(secs / qn)) + " " + t("সেকেন্ড") : "-", t("প্রতি প্রশ্নে গড় সময়")), kpi(bn(hist.length), t("মোট টেস্ট"))),
    h("div", { style: { overflowX: "auto", marginTop: "0.8rem" } }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, [t("বিষয়"), t("সঠিক"), t("ভুল"), t("বাদ"), t("নির্ভুলতা")].map((x) => h("th", {}, x)))),
      h("tbody", {}, subjectKeys().filter((k) => per[k]).map((k) => { const v = per[k]; return h("tr", {}, h("td", {}, subjectName(k)), h("td", {}, bn(v.correct)), h("td", {}, bn(v.wrong)), h("td", {}, bn(v.skipped)), h("td", {}, bn(pct(v.correct, v.total)) + "%")); }))))));
  return box;
}

/* ---------------- saved / mistakes ---------------- */
async function loadFor(ids) { await Promise.all([...new Set(ids.map((i) => i.split("-")[0]))].filter((k) => S.subjects[k]).map(loadSubject)); }

export async function saved(root) {
  const ids = Object.keys(bookmarks.all());
  root.append(head(t("সংরক্ষিত প্রশ্ন"), t("প্রশ্নের নিচের “সংরক্ষণ” চাপলে এখানে জমা হয়।")));
  if (!ids.length) return root.append(emptyBox(t("কিছু সংরক্ষণ করা নেই"), t("পরে দেখতে চান এমন প্রশ্ন সংরক্ষণ করুন।"), "#/subjects", t("প্রশ্ন দেখুন")));
  await loadFor(ids);
  const qs = ids.map(getQ).filter((q) => q && !q.hidden && !isLocked(q));
  root.append(h("div", { class: "hero-cta", style: { marginBottom: "0.8rem" } }, h("a", { class: "btn btn-primary", href: "#/drill/saved" }, h("span", { html: icon("bolt") }), t("অনুশীলন করুন ({length})", { length: bn(qs.length) }))),
    h("div", { class: "ruled" }, qs.map((q) => questionBlock({ item: q, number: q.n, mode: "learn", extra: h("span", { class: "chip" }, subjectName(q.key)) }))));
}

export async function mistakesPage(root) {
  const ids = mistakes.ids();
  root.append(head(t("ভুল খাতা"), t("যে প্রশ্নের শেষ উত্তর ভুল হয়েছে, সেগুলো এখানে থাকে। সঠিক উত্তর দিলেই তালিকা থেকে চলে যায়।")));
  if (!ids.length) return root.append(emptyBox(t("ভুল খাতা খালি"), t("চমৎকার! এখন কোনো ভুল প্রশ্ন জমা নেই।"), "#/tests", t("টেস্ট দিন")));
  await loadFor(ids);
  const qs = ids.map(getQ).filter((q) => q && !q.hidden && !isLocked(q));
  root.append(h("div", { class: "hero-cta", style: { marginBottom: "0.8rem" } }, h("a", { class: "btn btn-primary", href: "#/drill/mistakes" }, h("span", { html: icon("bolt") }), t("ভুলগুলো অনুশীলন ({length})", { length: bn(qs.length) }))),
    h("div", { class: "ruled" }, qs.map((q) => questionBlock({ item: q, number: q.n, mode: "learn", extra: h("span", { class: "chip" }, subjectName(q.key)) }))));
}
export { mistakesPage as mistakes };

/* ---------------- notes and exam tips ---------------- */
export async function notes(root) {
  root.append(head(t("সূত্র ও নোট"), t("পদার্থবিজ্ঞান ও রসায়নের গুরুত্বপূর্ণ সূত্র এবং পরীক্ষার কৌশল।")));
  const P = examPattern();
  const perQ = Math.round((P.minutes * 60) / P.total);
  const breakEven = P.negative / (1 + P.negative);
  root.append(h("div", { class: "panel ink", style: { marginBottom: "1.4rem" } }, h("h2", {}, t("পরীক্ষার কৌশল")),
    h("ul", { style: { margin: 0, paddingLeft: "1.2rem" } },
      h("li", {}, t("প্রতি প্রশ্নে গড়ে প্রায় {perQ} সেকেন্ড সময় ({total}টি প্রশ্ন, {minutes} মিনিট)।", { perQ: bn(perQ), total: bn(P.total), minutes: bn(P.minutes) })),
      h("li", {}, t("ভুল উত্তরে {negative} নম্বর কাটা যায়। সঠিক হওয়ার সম্ভাবনা ১ ÷ {breakEven} (প্রায় {breakEven2}%) এর বেশি মনে হলে উত্তর দেওয়াই লাভজনক।", { negative: fmt(P.negative, 2), breakEven: bn(Math.round(1 / breakEven) - 1), breakEven2: bn(Math.round(breakEven * 100)) })),
      h("li", {}, t("দুটি অপশন বাদ দিতে পারলে বাকি দুটির একটিতে বৃত্ত ভরাট করা গাণিতিকভাবে ভালো সিদ্ধান্ত।")),
      h("li", {}, t("কঠিন প্রশ্নে আটকে না থেকে “পরে দেখব” চিহ্ন দিয়ে এগিয়ে যান।")))));
  let data;
  try { data = await (await fetch("data/notes.json")).json(); } catch { return root.append(h("p", { class: "notice" }, t("নোট লোড করা যায়নি।"))); }
  for (const g of data.groups) {
    root.append(h("section", { class: "note-group" }, h("h2", {}, g.title), g.note ? h("p", { class: "muted small" }, g.note) : null,
      g.items.map((it) => h("div", { class: "note-item" }, h("b", {}, it.t), it.f ? h("code", {}, it.f) : null, it.d ? h("span", { class: "muted" }, it.d) : null))));
  }
}

/* ---------------- contact ---------------- */
export async function contact(root) {
  const dev = developer();
  root.append(head(t("যোগাযোগ")),
    h("div", { class: "panel ink dev-card" },
      h("img", { class: "dev-photo", src: dev.photo, alt: t("ডেভেলপারের ছবি"), width: 120, height: 120, onerror: (e) => { e.target.onerror = null; e.target.src = "assets/developer.svg"; } }),
      h("div", {}, h("h2", { style: { marginBottom: "0.1em" } }, dev.name), h("p", { class: "muted" }, t("ডেভেলপার")), h("p", {}, dev.bio),
        h("div", { class: "row" }, h("a", { class: "btn btn-brand", href: dev.telegram, target: "_blank", rel: "noopener noreferrer" }, h("span", { html: icon("send") }), t("টেলিগ্রামে মেসেজ করুন")),
          dev.facebook ? h("a", { class: "btn", href: dev.facebook, target: "_blank", rel: "noopener noreferrer" }, t("ফেসবুক")) : null))),
    h("section", { class: "section" }, h("h2", {}, t("ভুল পেলে কী করবেন")),
      h("p", {}, t("প্রতিটি প্রশ্নের নিচে “ভুল রিপোর্ট” বোতাম আছে। সেটি চেপে সমস্যার ধরন লিখে পাঠান, অথবা প্রশ্নের তথ্যসহ সরাসরি টেলিগ্রামে জানান। রিপোর্ট দেখে প্রশ্ন সংশোধন করা হয়।")),
      S.apiOn ? null : h("p", { class: "notice info" }, t("বর্তমানে রিপোর্ট সরাসরি টেলিগ্রামে পাঠাতে হবে।"))));
}

/* ---------------- settings ---------------- */
export async function settings(root) {
  const p = prefs.get();
  const apply = () => window.dispatchEvent(new Event("mpb:prefs"));
  const themeSeg = h("div", { class: "seg" }, [["auto", t("স্বয়ংক্রিয়")], ["light", t("আলো")], ["dark", t("অন্ধকার")]].map(([v, t]) => h("button", { type: "button", class: p.theme === v ? "on" : "", onclick: (e) => { prefs.set({ theme: v }); themeSeg.querySelectorAll("button").forEach((b) => b.classList.remove("on")); e.currentTarget.classList.add("on"); apply(); } }, t)));
  const font = h("input", { type: "range", min: 0.9, max: 1.3, step: 0.05, value: p.font, "aria-label": t("লেখার আকার"), oninput: (e) => { prefs.set({ font: Number(e.target.value) }); apply(); } });
  const goal = h("select", { onchange: (e) => prefs.set({ goal: Number(e.target.value) }) }, [10, 20, 30, 50, 100].map((n) => h("option", { value: n, selected: n === p.goal }, t("{n}টি প্রশ্ন", { n: bn(n) }))));
  const examDateIn = h("input", { type: "date", id: "exam-date", value: p.examDate || "", onchange: (e) => prefs.set({ examDate: e.target.value }) });
  const installBtn = h("button", { class: "btn hide", type: "button", onclick: async () => { const ev = window.__installPrompt; if (!ev) return; ev.prompt(); try { await ev.userChoice; } catch {} window.__installPrompt = null; installBtn.classList.add("hide"); } }, h("span", { html: icon("download") }), t("ফোনে অ্যাপের মতো রাখুন"));
  const showInstall = () => installBtn.classList.toggle("hide", !window.__installPrompt);
  showInstall(); window.addEventListener("mpb:install", showInstall);
  const fileIn = h("input", { type: "file", accept: "application/json", class: "hide", onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { importAll(await f.text()); toast("অগ্রগতি ফিরিয়ে আনা হয়েছে"); apply(); } catch { toast("ফাইলটি সঠিক নয়", "err"); }
  } });
  root.append(head(t("সেটিংস")),
    h("div", { class: "cards2" },
      h("div", { class: "panel" }, h("h3", {}, t("দেখতে কেমন হবে")), h("div", { class: "field" }, h("label", {}, t("থিম")), themeSeg), h("div", { class: "field" }, h("label", {}, t("লেখার আকার")), font), h("div", { class: "field" }, h("label", {}, t("দৈনিক লক্ষ্য")), goal), h("div", { class: "field" }, h("label", { for: "exam-date" }, t("আপনার পরীক্ষার তারিখ")), examDateIn, h("p", { class: "muted small", style: { margin: "0.3rem 0 0" } }, t("তারিখ দিলে হোম পাতায় কত দিন বাকি তা দেখাবে। ফাঁকা রাখলে সাইটের দেওয়া তারিখ (থাকলে) দেখাবে।")))),
      h("div", { class: "panel" }, h("h3", {}, t("অগ্রগতির ব্যাকআপ")), h("p", { class: "muted small" }, t("লগইন নেই, তাই আপনার অগ্রগতি শুধু এই ব্রাউজারে থাকে। ফোন বদলালে বা ব্রাউজার ডেটা মুছলে হারাতে পারেন। ফাইল নামিয়ে রাখুন।")),
        h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => { downloadFile("medical-prep-backup-" + todayKey() + ".json", exportAll()); toast("ব্যাকআপ নামানো হয়েছে"); } }, h("span", { html: icon("download") }), t("ব্যাকআপ নামান")),
          h("button", { class: "btn", type: "button", onclick: () => fileIn.click() }, h("span", { html: icon("upload") }), t("ব্যাকআপ ফেরান")), fileIn),
        h("hr", { style: { border: 0, borderTop: "1px solid var(--line)", margin: "1rem 0" } }),
        h("button", { class: "btn btn-danger", type: "button", onclick: async () => { if (await confirmBox(t("সব অগ্রগতি মুছবেন?"), t("উত্তরের হিসাব, সংরক্ষিত প্রশ্ন ও টেস্টের ইতিহাস সব মুছে যাবে। এটি ফেরানো যাবে না।"), t("মুছে ফেলুন"), t("না"), true)) { resetAll(); toast("সব মুছে ফেলা হয়েছে"); location.hash = "#/"; location.reload(); } } }, h("span", { html: icon("trash") }), t("সব অগ্রগতি মুছুন")))),
    h("div", { class: "panel", style: { marginTop: "0.9rem" } }, h("h3", {}, t("অফলাইনে ব্যবহার")), h("p", { class: "muted small" }, t("ইন্টারনেট ছাড়াও পড়তে চাইলে সব বিষয়ের প্রশ্ন একবার নামিয়ে রাখুন। প্রায় ৫ এমবি ডেটা লাগবে, তাই সম্ভব হলে ওয়াই-ফাই ব্যবহার করুন।")),
      (() => { const b = h("button", { class: "btn", type: "button", onclick: async () => { b.disabled = true; b.textContent = t("নামানো হচ্ছে..."); try { await loadAll(); toast("সব প্রশ্ন ফোনে রাখা হয়েছে। এখন ইন্টারনেট ছাড়াও চলবে"); } catch { toast("নামানো যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন", "err"); } b.disabled = false; b.textContent = t("অফলাইনের জন্য সব প্রশ্ন নামান"); } }, t("অফলাইনের জন্য সব প্রশ্ন নামান")); return b; })()),
    h("div", { class: "row", style: { marginTop: "0.9rem" } }, installBtn),
    h("p", { class: "muted small", style: { marginTop: "1.5rem" } }, t("সংস্করণ {VERSION}", { VERSION: CONFIG.VERSION })));
}

/* ---------------- search ---------------- */
export async function search(root, _p, query) {
  const text = (query.q || "").trim();
  const input = h("input", { type: "search", value: text, placeholder: t("প্রশ্ন বা অপশনের শব্দ লিখুন"), "aria-label": t("প্রশ্ন খুঁজুন"), style: { fontSize: "1.1rem" } });
  const form = h("form", { onsubmit: (e) => { e.preventDefault(); location.hash = "#/search?q=" + encodeURIComponent(input.value.trim()); } }, input);
  root.append(head(t("প্রশ্ন খুঁজুন")), form);
  if (!text) return root.append(h("p", { class: "muted", style: { marginTop: "1rem" } }, t("যেকোনো শব্দ লিখে খুঁজুন, যেমন “মাইটোকন্ড্রিয়া”।")));
  const status = h("p", { class: "muted", style: { marginTop: "1rem" } }, t("সব বিষয়ে খোঁজা হচ্ছে..."));
  root.append(status);
  await loadAll();
  const needle = norm(text);
  const words = needle.split(" ").filter(Boolean);
  const hits = [];
  for (const k of subjectKeys()) for (const q of S.subjects[k].list) if (visible(q, "learn") && words.every((w) => (q._s || "").includes(w))) hits.push(q);
  status.textContent = t("{length}টি প্রশ্ন পাওয়া গেছে", { length: bn(hits.length) });
  const list = h("div", { class: "ruled" }), pager = h("div", { class: "pager" });
  root.append(list, pager);
  let shown = 0;
  const more = () => {
    hits.slice(shown, shown + 20).forEach((q) => list.append(questionBlock({ item: q, number: q.n, mode: "learn", extra: h("span", { class: "chip", style: { color: subjectStyle(q.key).color } }, subjectName(q.key)) })));
    shown = Math.min(hits.length, shown + 20);
    pager.innerHTML = "";
    if (shown < hits.length) pager.append(h("button", { class: "btn", type: "button", onclick: more }, t("আরও দেখুন ({shown})", { shown: bn(hits.length - shown) })));
  };
  more();
}
