import { h, icon, bn, fmt, pct, fmtTime, fmtDuration, fmtDate, LETTERS, confetti, countUp, shuffle, toast, modal, confirmBox, copyText } from "../util.js";
import { S, loadSubject, subjectKeys, subjectName, subjectStyle, pool, present, getQ, examPattern, loadAll, featureLocked } from "../data.js";
import { premiumPrompt } from "./premium.js";
import { stats, history, liveExam, store } from "../store.js";
import { todayKey } from "../util.js";
import { showInterstitial, adBox } from "../ads.js";
import { ping } from "../data.js";
import { questionBlock } from "../qcard.js";
import { practiceRunner } from "./study.js";
import { subjectBadge } from "./home.js";
import { t } from "../texts.js";

const kpi = (v, l) => h("div", { class: "kpi" }, h("b", {}, v), h("span", {}, l));

/* ---------------- test setup page ---------------- */
export async function setup(root, _p, query) {
  const P = examPattern();
  const keys = subjectKeys();
  const splitSum = Object.values(P.split).reduce((a, b) => a + b, 0);

  const live = liveExam.get();
  root.append(h("h1", { style: { fontSize: "2rem" } }, t("টেস্ট")), h("p", { class: "muted" }, t("আসল পরীক্ষার মতো সময় ও নেগেটিভ মার্কিংসহ অভ্যাস করুন। প্রশ্ন ও অপশনের ক্রম প্রতিবার বদলে যায়।")));
  if (live) root.append(h("a", { class: "notice info", href: "#/exam", style: { display: "block", marginBottom: "1rem", textDecoration: "none" } }, t("একটি পরীক্ষা চলছিল: {title}। চালিয়ে যেতে ট্যাপ করুন।", { title: live.title })));

  // free students: one model test a day and custom tests up to 25 questions (benefit "premiumTests")
  const FREE_CUSTOM = 25;
  const testsLocked = featureLocked("premiumTests");
  const modelUsed = () => { const m = store.read("modeltests", {}); return m.d === todayKey() ? m.n : 0; };
  const limitNote = testsLocked ? h("p", { class: "notice", style: { marginBottom: "0.8rem" } }, h("span", { html: icon("lock") }), " ", t("ফ্রিতে দিনে ১টি মডেল টেস্ট এবং কাস্টম টেস্টে সর্বোচ্চ {n}টি প্রশ্ন। প্রিমিয়ামে আনলিমিটেড।", { n: bn(FREE_CUSTOM) })) : null;

  /* model test */
  const modelCard = h("div", { class: "panel ink" },
    h("h2", {}, t("মডেল টেস্ট")),
    h("p", { class: "muted" }, t("ভর্তি পরীক্ষার ধাঁচে, সব বিষয় মিলিয়ে একটি পূর্ণাঙ্গ পরীক্ষা।")),
    h("div", { class: "pattern" },
      h("div", {}, h("b", {}, bn(P.total)), h("span", {}, t("প্রশ্ন"))), h("div", {}, h("b", {}, t("{minutes} মিনিট", { minutes: bn(P.minutes) })), h("span", {}, t("সময়"))),
      h("div", {}, h("b", {}, bn(P.total * P.markPerQuestion)), h("span", {}, t("পূর্ণমান"))), h("div", {}, h("b", {}, "-" + fmt(P.negative, 2)), h("span", {}, t("প্রতি ভুলে"))), h("div", {}, h("b", {}, bn(P.pass)), h("span", {}, t("পাস নম্বর")))),
    h("div", { class: "row", style: { marginBottom: "0.9rem" } }, keys.filter((k) => P.split[k]).map((k) => h("span", { class: "chip" }, subjectName(k) + " " + bn(P.split[k])))),
    splitSum !== P.total ? h("p", { class: "notice", style: { marginBottom: "0.8rem" } }, t("সতর্কতা: বিষয়ভিত্তিক সংখ্যার যোগফল ({splitSum}) মোট প্রশ্নের ({total}) সমান নয়।", { splitSum: bn(splitSum), total: bn(P.total) })) : null,
    h("button", { class: "btn btn-brand", type: "button", onclick: () => startModel() }, h("span", { html: icon("play") }), t("মডেল টেস্ট শুরু করুন")));

  /* subject tests */
  const rows = keys.filter((k) => P.split[k]).map((k) => {
    const n = P.split[k], min = Math.max(5, Math.round((P.minutes * n) / P.total));
    return h("div", { class: "srow", style: { gridTemplateColumns: "auto 1fr auto", "--c": subjectStyle(k).color, cursor: "default" } },
      subjectBadge(k, 42), h("div", {}, h("b", {}, subjectName(k)), h("div", { class: "meta" }, t("{n}টি প্রশ্ন, {min} মিনিট", { n: bn(n), min: bn(min) }))),
      h("button", { class: "btn btn-sm", type: "button", onclick: () => startExam({ title: t("{k} টেস্ট", { k: subjectName(k) }), kind: "subject", parts: [{ key: k, count: n }], minutes: min, negative: P.negative, markPer: P.markPerQuestion }) }, t("শুরু")));
  });
  const subjectCard = h("div", { class: "panel" }, h("h2", {}, t("বিষয়ভিত্তিক টেস্ট")), h("p", { class: "muted" }, t("একটি বিষয়ের আসল পরীক্ষার অংশের সমান প্রশ্ন, যেমন জীববিজ্ঞান থেকে {biology}টি।", { biology: bn(P.split.biology || 30) })), h("div", {}, rows));

  /* custom test */
  const chosen = new Set(query.subject ? [query.subject] : keys);
  const count = h("select", { id: "c-count" }, [10, 20, 30, 40, 50, 100].map((n) => h("option", { value: n, selected: n === 20 }, t("{n}টি", { n: bn(n) }))));
  const mins = h("input", { type: "range", min: 5, max: 120, step: 5, value: 20, id: "c-min" });
  const minOut = h("b", {}, t("{v} মিনিট", { v: bn(20) }));
  const neg = h("input", { type: "checkbox", checked: true, id: "c-neg" });
  mins.addEventListener("input", () => (minOut.textContent = t("{value} মিনিট", { value: bn(mins.value) })));
  count.addEventListener("change", () => { mins.value = Math.max(5, Math.round(count.value * 0.6 / 5) * 5); minOut.textContent = t("{value} মিনিট", { value: bn(mins.value) }); });
  const checks = keys.map((k) => {
    const inp = h("input", { type: "checkbox", checked: chosen.has(k), onchange: () => (inp.checked ? chosen.add(k) : chosen.delete(k)) });
    return h("label", { class: "check" }, inp, h("span", { class: "bubble" }, h("b", {}, "✓")), subjectName(k));
  });
  const customCard = h("div", { class: "panel" },
    h("h2", {}, t("নিজের মতো টেস্ট")),
    h("div", { class: "field" }, h("label", {}, t("বিষয় (একাধিক বেছে নিতে পারেন)")), h("div", { class: "checks" }, checks)),
    h("div", { class: "field" }, h("label", { for: "c-count" }, t("প্রশ্নের সংখ্যা")), count),
    h("div", { class: "field" }, h("label", { for: "c-min" }, t("সময়")), h("div", { class: "range-row" }, mins, minOut)),
    h("label", { class: "check", style: { marginBottom: "1rem" } }, neg, h("span", { class: "bubble" }, h("b", {}, "✓")), t("নেগেটিভ মার্কিং (-{negative})", { negative: fmt(P.negative, 2) })),
    h("div", {}, h("button", { class: "btn btn-primary", type: "button", onclick: () => {
      const picked = keys.filter((k) => chosen.has(k));
      if (!picked.length) return toast("কমপক্ষে একটি বিষয় বেছে নিন", "err");
      if (testsLocked && Number(count.value) > FREE_CUSTOM) return premiumPrompt(t("ফ্রিতে কাস্টম টেস্টে সর্বোচ্চ {n}টি প্রশ্ন। বেশি প্রশ্নের টেস্ট প্রিমিয়ামে।", { n: bn(FREE_CUSTOM) }));
      const total = Number(count.value), each = Math.floor(total / picked.length);
      const parts = picked.map((k, i) => ({ key: k, count: each + (i < total - each * picked.length ? 1 : 0) }));
      startExam({ title: picked.length === 1 ? t("{picked} কাস্টম টেস্ট", { picked: subjectName(picked[0]) }) : t("কাস্টম টেস্ট"), kind: "custom", parts, minutes: Number(mins.value), negative: neg.checked ? P.negative : 0, markPer: P.markPerQuestion });
    } }, h("span", { html: icon("play") }), t("টেস্ট শুরু করুন"))));

  if (limitNote) root.append(limitNote);
  root.append(h("div", { class: "cards2" }, modelCard, subjectCard, customCard));

  function startModel() {
    if (testsLocked && modelUsed() >= 1) return premiumPrompt(t("আজকের ফ্রি মডেল টেস্ট শেষ। আনলিমিটেড টেস্ট প্রিমিয়ামে।"));
    const parts = keys.filter((k) => P.split[k]).map((k) => ({ key: k, count: P.split[k] }));
    startExam({ title: t("মডেল টেস্ট"), kind: "model", parts, minutes: P.minutes, negative: P.negative, markPer: P.markPerQuestion, pass: P.pass });
  }
}

/** Choose questions (unseen first), shuffle options, save the exam, and open it. */
let starting = false;
export async function startExam(opts) {
  if (starting) return;
  starting = true;
  try { await doStart(opts); } finally { starting = false; }
}
async function doStart({ title, kind, parts, minutes, negative, markPer = 1, pass = null }) {
  const old = liveExam.get();
  if (old && !(await confirmBox(t("চলমান পরীক্ষা আছে"), t("আগের পরীক্ষাটি বাদ দিয়ে নতুন শুরু করবেন?"), t("নতুন শুরু করুন"), t("না")))) { location.hash = "#/exam"; return; }
  const seen = stats.all();
  const items = [], short = [];
  try {
    await Promise.all(parts.map((p) => loadSubject(p.key)));
  } catch { return toast("প্রশ্ন লোড করা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন", "err"); }
  for (const p of parts) {
    const all = pool(p.key, "test");
    const fresh = shuffle(all.filter((q) => !seen[q.id])), old2 = shuffle(all.filter((q) => seen[q.id]));
    const take = [...fresh, ...old2].slice(0, p.count);
    if (take.length < p.count) short.push(subjectName(p.key) + ": " + bn(take.length) + "/" + bn(p.count));
    take.forEach((q) => items.push(present(q)));
  }
  if (!items.length) return toast("এই বিষয়ে এখন কোনো প্রশ্ন নেই", "err");
  if (kind === "model") { const m = store.read("modeltests", {}); store.write("modeltests", { d: todayKey(), n: (m.d === todayKey() ? m.n : 0) + 1 }); }
  await showInterstitial(); // an ad, only when the admin switched ads on
  ping("exam_start");
  const durationSec = Math.round(minutes * 60 * Math.min(1, items.length / parts.reduce((a, p) => a + p.count, 0)));
  const now = Date.now();
  liveExam.set({ id: "t" + now.toString(36), kind, title, startAt: now, endAt: now + durationSec * 1000, durationSec, negative, markPer, pass, items, idx: 0, short });
  location.hash = "#/exam";
}

/* ---------------- running the exam ---------------- */
export async function run(root) {
  let ex = liveExam.get();
  if (!ex) { location.hash = "#/tests"; return; }
  let timerId = 0, submitted = false;
  const save = () => liveExam.set(ex);
  const total = ex.items.length;
  const warned = { five: false, one: false };

  const qBox = h("div"), nav = h("div", { class: "navpanel collapsed" });
  const progress = h("span", { class: "muted small" });
  const ring = h("div", { class: "timer", role: "timer", "aria-live": "off", html: '<svg viewBox="0 0 54 54" aria-hidden="true"><circle class="tr" cx="27" cy="27" r="23"/><circle class="tp" cx="27" cy="27" r="23" stroke-dasharray="144.5" stroke-dashoffset="0"/></svg><b>--:--</b>' });
  const bar = h("div", { class: "exam-bar" }, h("div", { class: "grow", style: { minWidth: 0 } }, h("div", { class: "title" }, ex.title), progress), ring);
  root.append(bar, h("div", { class: "exam-grid" }, qBox, nav));
  if (ex.short && ex.short.length) root.prepend(h("p", { class: "notice", style: { marginBottom: "0.8rem" } }, t("পর্যাপ্ত প্রশ্ন না থাকায় কিছু বিষয়ে কম প্রশ্ন আছে: {short}", { short: ex.short.join(", ") })));

  function drawQuestion() {
    const item = ex.items[ex.idx];
    qBox.innerHTML = "";
    const subj = h("span", { class: "chip", style: { color: subjectStyle(item.k).color } }, subjectName(item.k));
    qBox.append(
      h("div", { class: "row", style: { marginTop: "0.4rem" } }, subj, h("span", { class: "muted small" }, t("প্রশ্ন {idx} / {total}", { idx: bn(ex.idx + 1), total: bn(total) }))),
      questionBlock({ item, number: ex.idx + 1, mode: "exam", tools: false, onPick: () => { save(); drawNav(); updateProgress(); } }),
      h("div", { class: "exam-foot" },
        h("button", { class: "btn btn-ghost", type: "button", disabled: ex.idx === 0, onclick: () => go(ex.idx - 1) }, t("আগের")),
        h("button", { class: "btn btn-primary", type: "button", disabled: ex.idx === total - 1, onclick: () => go(ex.idx + 1) }, t("পরের")),
        h("button", { class: "btn btn-ghost" + (item.flag ? " btn-danger" : ""), type: "button", onclick: () => { item.flag = !item.flag; save(); drawQuestion(); drawNav(); } }, h("span", { html: icon("flag") }), item.flag ? t("চিহ্ন সরান") : t("পরে দেখব")),
        item.pick != null ? h("button", { class: "btn btn-ghost", type: "button", onclick: () => { item.pick = null; save(); drawQuestion(); drawNav(); updateProgress(); } }, t("উত্তর মুছুন")) : null,
        h("button", { class: "btn btn-brand navtoggle", type: "button", onclick: () => nav.classList.toggle("collapsed") }, t("প্রশ্ন তালিকা"))));
  }
  function drawNav() {
    nav.innerHTML = "";
    const answered = ex.items.filter((x) => x.pick != null).length;
    nav.append(h("div", { class: "panel" },
      h("h3", {}, t("প্রশ্ন তালিকা")),
      h("div", { class: "navgrid" }, ex.items.map((x, i) => h("button", { type: "button", class: "nb" + (x.pick != null ? " ans" : "") + (x.flag ? " flag" : "") + (i === ex.idx ? " cur" : ""), "aria-label": t("প্রশ্ন {i}", { i: bn(i + 1) }) + (x.pick != null ? t(", উত্তর দেওয়া") : "") + (x.flag ? t(", চিহ্নিত") : ""), onclick: () => { go(i); nav.classList.add("collapsed"); } }, bn(i + 1)))),
      h("div", { class: "legend" }, h("span", {}, h("i", { class: "a" }), t("উত্তর দেওয়া")), h("span", {}, h("i", {}), t("বাকি")), h("span", {}, h("i", { class: "f" }), t("পরে দেখব"))),
      h("button", { class: "btn btn-brand", type: "button", style: { width: "100%", marginTop: "1rem" }, onclick: () => trySubmit() }, t("জমা দিন ({answered}/{total})", { answered: bn(answered), total: bn(total) }))));
  }
  function updateProgress() { progress.textContent = t("উত্তর দেওয়া {length} / {total} | নেগেটিভ মার্কিং -{negative}", { length: bn(ex.items.filter((x) => x.pick != null).length), total: bn(total), negative: fmt(ex.negative, 2) }); }
  function go(i) { ex.idx = Math.max(0, Math.min(total - 1, i)); save(); drawQuestion(); drawNav(); window.scrollTo({ top: 0 }); }

  function tick() {
    const left = Math.round((ex.endAt - Date.now()) / 1000);
    ring.querySelector("b").textContent = fmtTime(left);
    ring.querySelector(".tp").style.strokeDashoffset = String(144.5 * (1 - Math.max(0, left) / ex.durationSec));
    ring.classList.toggle("low", left <= 60);
    if (left <= 300 && !warned.five && ex.durationSec > 600) { warned.five = true; toast("আর মাত্র ৫ মিনিট বাকি", "err"); }
    if (left <= 60 && !warned.one) { warned.one = true; toast("আর ১ মিনিট বাকি। উত্তর যাচাই করে জমা দিন", "err"); }
    if (left <= 0) { clearInterval(timerId); finalize(true); }
  }

  async function trySubmit() {
    const unans = ex.items.filter((x) => x.pick == null).length, flagged = ex.items.filter((x) => x.flag).length;
    const ok = await confirmBox(t("পরীক্ষা জমা দেবেন?"), (flagged ? t("উত্তর দেননি {unans}টি প্রশ্নে, পরে দেখব চিহ্নিত {flagged}টি। জমা দিলে আর বদলানো যাবে না।", { unans: bn(unans), flagged: bn(flagged) }) : t("উত্তর দেননি {unans}টি প্রশ্নে। জমা দিলে আর বদলানো যাবে না।", { unans: bn(unans) })), t("জমা দিন"), t("ফিরে যাই"));
    if (ok) finalize(false);
  }

  function finalize(auto) {
    if (submitted) return; submitted = true;
    clearInterval(timerId);
    window.removeEventListener("beforeunload", warn);
    const used = Math.min(ex.durationSec, Math.round((Date.now() - ex.startAt) / 1000));
    const per = {};
    let correct = 0, wrong = 0, skipped = 0;
    for (const it of ex.items) {
      const p = per[it.k] || (per[it.k] = { total: 0, correct: 0, wrong: 0, skipped: 0 });
      p.total++;
      if (it.pick == null) { p.skipped++; skipped++; }
      else { const ok = it.pick === it.a; if (ok) { p.correct++; correct++; } else { p.wrong++; wrong++; } stats.record(it.id, ok); }
    }
    const marks = Math.round((correct * ex.markPer - wrong * ex.negative * ex.markPer) * 100) / 100;
    const entry = { id: ex.id, ts: Date.now(), kind: ex.kind, title: ex.title, total, correct, wrong, skipped, marks, max: total * ex.markPer, negative: ex.negative, pass: ex.pass, passed: ex.pass != null ? marks >= ex.pass : null, used, duration: ex.durationSec, per };
    history.add(entry, ex.items);
    ping("exam_done");
    liveExam.clear();
    if (auto) toast("সময় শেষ। পরীক্ষা জমা হয়েছে", "err");
    location.hash = "#/result/" + ex.id;
  }
  const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
  window.addEventListener("beforeunload", warn);

  drawQuestion(); drawNav(); updateProgress(); tick();
  timerId = setInterval(tick, 1000);
  const onKey = (e) => {
    if (e.target.closest("input,textarea,select")) return;
    if (/^[1-4]$/.test(e.key)) { const o = qBox.querySelectorAll(".opt")[Number(e.key) - 1]; if (o) o.click(); }
    else if (e.key === "ArrowRight") go(ex.idx + 1); else if (e.key === "ArrowLeft") go(ex.idx - 1);
  };
  document.addEventListener("keydown", onKey);
  return () => { clearInterval(timerId); window.removeEventListener("beforeunload", warn); document.removeEventListener("keydown", onKey); };
}

/* ---------------- result ---------------- */
export async function result(root, [id]) {
  const entry = history.all().find((e) => e.id === id);
  const snap = history.snap(id);
  if (!entry) return root.append(h("div", { class: "empty" }, h("h2", {}, t("ফলাফল পাওয়া যায়নি")), h("a", { class: "btn", href: "#/tests" }, t("টেস্ট পাতা"))));
  const ratio = Math.max(0, entry.marks) / entry.max;
  const R = 74, C = 2 * Math.PI * R;
  const ring = h("div", { class: "score-ring" + (entry.passed === false ? " fail" : ""), html: `<svg viewBox="0 0 170 170" aria-hidden="true"><circle class="tr" cx="85" cy="85" r="${R}"/><circle class="tp" cx="85" cy="85" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg><div class="num"><b>০</b><span>/ ${fmt(entry.max)}</span></div>` });
  const verdict = entry.passed == null ? null : h("span", { class: "verdict " + (entry.passed ? "pass" : "fail") }, entry.passed ? t("উত্তীর্ণ") : t("অনুত্তীর্ণ"));
  const negMarks = Math.round(entry.wrong * entry.negative * 100) / 100;

  root.append(
    h("div", { class: "row", style: { marginBottom: "0.4rem" } }, h("a", { class: "icon-btn", href: "#/tests", "aria-label": t("টেস্ট"), html: icon("back") }), h("h1", { style: { fontSize: "1.6rem", margin: 0 } }, t("{title}: ফলাফল", { title: entry.title })), verdict),
    h("p", { class: "muted small" }, t("{ts} | সময় লেগেছে {used}", { ts: fmtDate(entry.ts), used: fmtDuration(entry.used) })),
    h("div", { class: "panel ink score-hero", style: { marginTop: "0.8rem" } }, ring,
      h("div", {}, h("div", { class: "kpis" }, kpi(bn(entry.correct), t("সঠিক")), kpi(bn(entry.wrong), t("ভুল")), kpi(bn(entry.skipped), t("উত্তরহীন")), kpi("-" + fmt(negMarks, 2), t("নেগেটিভ নম্বর")), kpi(bn(pct(entry.correct, entry.total)) + "%", t("নির্ভুলতা"))),
        entry.pass != null ? h("p", { class: "muted small", style: { margin: "0.8rem 0 0" } }, t("পাস নম্বর {pass}। আপনার নম্বর {marks}।", { pass: fmt(entry.pass), marks: fmt(entry.marks, 2) })) : null)));
  requestAnimationFrame(() => setTimeout(() => { ring.querySelector(".tp").style.strokeDashoffset = String(C * (1 - ratio)); countUp(ring.querySelector(".num b"), entry.marks, 1200, 2); }, 60));
  if (entry.passed || ratio >= 0.8) setTimeout(confetti, 500);

  const keys = Object.keys(entry.per);
  root.append(h("section", { class: "section" }, h("h2", {}, t("বিষয়ভিত্তিক ফল")),
    keys.map((k) => { const p = entry.per[k], a = pct(p.correct, p.total); return h("div", { class: "sbar" }, h("span", {}, subjectName(k)), h("div", { class: "bar", style: { "--c": subjectStyle(k).color } }, h("i", { style: { width: a + "%" } })), h("span", { class: "small" }, bn(p.correct) + "/" + bn(p.total))); }),
    weakNote(entry)));
  requestAnimationFrame(() => root.querySelectorAll(".sbar .bar i").forEach((i) => { const w = i.style.width; i.style.width = "0"; requestAnimationFrame(() => (i.style.width = w)); }));

  const actions = h("div", { class: "hero-cta", style: { marginTop: "1rem" } },
    h("a", { class: "btn btn-primary", href: "#/tests" }, t("নতুন টেস্ট")),
    h("button", { class: "btn", type: "button", onclick: () => shareResult(entry) }, h("span", { html: icon("share") }), t("শেয়ার")),
    h("button", { class: "btn btn-ghost", type: "button", onclick: () => window.print() }, h("span", { html: icon("print") }), t("প্রিন্ট")));
  root.append(actions, adBox("result"));

  if (!snap) return root.append(h("p", { class: "muted", style: { marginTop: "1.5rem" } }, t("এই ফলাফলের প্রশ্ন-বিশ্লেষণ আর সংরক্ষিত নেই (শুধু সর্বশেষ ৮টি টেস্টের প্রশ্ন রাখা হয়)।")));

  /* review */
  let filter = "all";
  const wrongItems = snap.filter((x) => x.pick != null && x.pick !== x.a);
  const list = h("div", { class: "ruled" });
  const grid = h("div", { class: "navgrid", style: { margin: "0.8rem 0" } }, snap.map((x, i) => h("button", { type: "button", class: "nb " + (x.pick == null ? "skip" : x.pick === x.a ? "ok" : "no"), "aria-label": t("প্রশ্ন {i}", { i: bn(i + 1) }), onclick: () => { filter = "all"; chips(); draw(); const el = list.children[i]; if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); } }, bn(i + 1))));
  const chipBox = h("div", { class: "row" });
  const F = [["all", t("সব")], ["wrong", t("ভুল")], ["skip", t("উত্তরহীন")], ["flag", t("চিহ্নিত")]];
  function chips() { chipBox.innerHTML = ""; F.forEach(([k, t]) => chipBox.append(h("button", { type: "button", class: "chip" + (filter === k ? " on" : ""), onclick: () => { filter = k; chips(); draw(); } }, t))); }
  function draw() {
    list.innerHTML = "";
    snap.forEach((x, i) => {
      const ok = filter === "all" || (filter === "wrong" && x.pick != null && x.pick !== x.a) || (filter === "skip" && x.pick == null) || (filter === "flag" && x.flag);
      if (ok) list.append(questionBlock({ item: x, number: i + 1, mode: "review", tools: true }));
    });
    if (!list.children.length) list.append(h("div", { class: "empty" }, t("এই তালিকায় কোনো প্রশ্ন নেই")));
  }
  const review = h("section", { class: "section", id: "review" }, h("h2", {}, t("প্রশ্ন ধরে ধরে দেখুন")), grid, chipBox, list);
  root.append(review);
  chips(); draw();

  if (wrongItems.length) actions.append(h("button", { class: "btn btn-brand", type: "button", onclick: async () => {
    await loadAll();
    const qs = wrongItems.map((x) => getQ(x.id)).filter(Boolean);
    root.innerHTML = "";
    root.append(h("div", { class: "row", style: { marginBottom: "0.8rem" } }, h("h1", { style: { fontSize: "1.5rem", margin: 0 } }, t("ভুল প্রশ্নগুলো আবার"))), h("div", { id: "again" }));
    practiceRunner(root.querySelector("#again"), qs, { title: t("ভুলগুলো আবার") });
  } }, t("ভুলগুলো আবার অনুশীলন ({length})", { length: bn(wrongItems.length) })));
}

function weakNote(entry) {
  const arr = Object.entries(entry.per).filter(([, p]) => p.total >= 3).map(([k, p]) => [k, p.correct / p.total]).sort((a, b) => a[1] - b[1]);
  if (!arr.length) return null;
  const [k, r] = arr[0];
  if (r >= 0.8) return h("p", { class: "notice info", style: { marginTop: "0.8rem" } }, t("সব বিষয়েই ভালো করেছেন। এভাবেই চালিয়ে যান।"));
  return h("p", { class: "notice", style: { marginTop: "0.8rem" } }, t("{k} বিষয়ে আরও অনুশীলন দরকার (নির্ভুলতা {r}%)। ", { k: subjectName(k), r: bn(Math.round(r * 100)) }));
}

async function shareResult(entry) {
  const text = t("{title}: {marks}/{max} নম্বর। সঠিক {correct}, ভুল {wrong}।", { title: entry.title, marks: fmt(entry.marks, 2), max: fmt(entry.max), correct: bn(entry.correct), wrong: bn(entry.wrong) }) + " " + location.origin + location.pathname;
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === "AbortError") return; } }
  await copyText(text); toast("ফলাফল কপি হয়েছে");
}
