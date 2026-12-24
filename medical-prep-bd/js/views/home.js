import { h, icon, bn, fmt, pct, countUp, rngFrom, todayKey } from "../util.js";
import { S, counts, subjectKeys, subjectName, subjectStyle, loadSubject, pool, setsInfo, baseVisible, lockedCount, gateOn, premiumOn, totalCounts, brand, suspectPolicy, setting } from "../data.js";
import { premiumStrip } from "./premium.js";
import { stats, days, bookmarks, mistakes, liveExam, prefs } from "../store.js";
import { CONFIG } from "../config.js";
import { questionBlock } from "../qcard.js";
import { present, examDate } from "../data.js";
import { lastStudy, srs } from "../store.js";
import { adBox } from "../ads.js";
import { t } from "../texts.js";

/** how much of a subject the student has attempted: [answered, total] */
export function progressOf(key) {
  const sub = S.subjects[key];
  const all = stats.all();
  if (sub.list) {
    const list = pool(key, "learn");
    return [list.filter((q) => all[q.id]).length, list.length];
  }
  let n = 0; const prefix = key + "-";
  for (const id in all) if (id.startsWith(prefix)) n++;
  return [n, sub.meta.clean];
}

export function subjectBadge(key, size = 46) {
  const st = subjectStyle(key);
  return h("span", { class: "sb", style: { "--c": st.color, width: size + "px", height: size + "px" }, html: icon(st.icon) });
}

function subjectRow(key) {
  const st = subjectStyle(key);
  const [done, total] = progressOf(key);
  const c = counts().per[key];
  const all = S.subjects[key].meta.clean;
  const meta = gateOn() ? t("ফ্রি {c}টি | প্রিমিয়ামসহ {all}টি", { c: bn(c), all: bn(all) }) : (done ? t("{c}টি প্রশ্ন | অনুশীলন হয়েছে {done}টি", { c: bn(c), done: bn(done) }) : t("{c}টি প্রশ্ন", { c: bn(c) }));
  return h("a", { class: "srow", href: "#/s/" + key, style: { "--c": st.color } },
    subjectBadge(key),
    h("div", {}, h("h3", {}, subjectName(key), gateOn() && c < all ? h("span", { class: "lockmini", html: icon("lock") }) : null), h("div", { class: "meta" }, meta), h("div", { class: "bar" }, h("i", { style: { width: pct(done, total) + "%" } }))),
    h("span", { class: "chev", html: icon("chev") }));
}

/* ---------------- home ---------------- */
export async function home(root) {
  const b = brand();
  const c = { total: totalCounts() };
  const live = liveExam.get();

  const numEl = h("b", {}, "০");
  const tryBox = h("div", { class: "try", id: "try" }, h("div", { class: "try-title" }, h("span", { html: icon("bolt") }), t("আজকের একটি প্রশ্ন, বৃত্তে ট্যাপ করে দেখুন")), h("div", { class: "skel" }), h("div", { class: "skel", style: { width: "70%" } }));
  const notice = setting("siteNotice", "");
  const dueN = srs.due().length;
  const st = days.streak();

  root.append(
    live ? h("a", { class: "notice info", href: "#/exam", style: { display: "block", marginBottom: "1rem", textDecoration: "none" } }, t("একটি পরীক্ষা চলছিল। চালিয়ে যেতে এখানে ট্যাপ করুন।")) : null,
    notice ? h("p", { class: "notice info", style: { marginBottom: "1rem" } }, notice) : null,
    h("section", { class: "hero" },
      h("div", {},
        h("h1", {}, t("প্রতিটি উত্তর, একটি ভরাট বৃত্ত।")),
        h("p", { class: "lead" }, t("ওএমআর শিটে ভরার আগে এখানে অভ্যাস করুন। লগইন ছাড়াই শিখুন, অনুশীলন করুন, আসল পরীক্ষার মতো মডেল টেস্ট দিন।")),
        h("div", { class: "hero-cta" }, h("a", { class: "btn btn-primary", href: "#/tests" }, h("span", { html: icon("play") }), t("মডেল টেস্ট শুরু করুন")), h("a", { class: "btn", href: "#/subjects" }, t("বিষয় বেছে নিন"))),
        h("div", { class: "stat-strip", style: { marginTop: "1.6rem" } },
          h("div", { class: "stat" }, numEl, h("span", {}, t("প্রশ্ন ব্যাংকে"))),
          h("div", { class: "stat" }, h("b", {}, bn(subjectKeys().length)), h("span", {}, t("বিষয়"))),
          h("div", { class: "stat" }, h("b", {}, t("বিনামূল্যে")), h("span", {}, t("লগইন লাগে না"))))),
      tryBox),
    premiumStrip(),
    planSection(dueN, st),
    h("section", { class: "section" },
      h("h2", {}, t("বিষয়সমূহ"), h("a", { class: "link", href: "#/subjects" }, t("সব দেখুন"))),
      h("div", {}, subjectKeys().map(subjectRow))),
    adBox("home"),
    h("section", { class: "section" },
      h("h2", {}, t("দ্রুত শুরু")),
      h("div", { class: "quick" },
        qa("bolt", t("দৈনিক চ্যালেঞ্জ"), st ? t("{days} দিনের ধারা চলছে", { days: bn(st) }) : t("আজ ১০টি প্রশ্ন"), "#/daily", "var(--eng)"),
        qa("xcircle", t("ভুল খাতা"), t("{length}টি প্রশ্ন আবার দেখুন", { length: bn(mistakes.ids().length) }), "#/mistakes", "var(--pulse)"),
        qa("bookmark", t("সংরক্ষিত প্রশ্ন"), t("{length}টি", { length: bn(Object.keys(bookmarks.all()).length) }), "#/saved", "var(--phys)"),
        qa("edit", t("নিজের নোট"), t("প্রশ্নের নিচে লেখা নোটগুলো"), "#/mynotes", "var(--gk)"),
        qa("note", t("সূত্র ও নোট"), t("পদার্থ ও রসায়নের সূত্র"), "#/notes", "var(--chem)"))),
    todayGoal());

  countUp(numEl, c.total, 1100);
  fillTry(tryBox);
  return () => {};
}

/** Countdown to the admission test, "continue where you stopped", and today's spaced review. */
function planSection(dueN, st) {
  const cards = [];
  const ex = (prefs.get().examDate && /^\d{4}-\d{2}-\d{2}$/.test(prefs.get().examDate)) ? { date: prefs.get().examDate, label: "" } : examDate();
  if (ex) {
    const left = Math.ceil((new Date(ex.date + "T00:00:00").getTime() - Date.now()) / 86400000);
    if (left >= 0) {
      const total = counts().total, done = Object.keys(stats.all()).length;
      const per = left > 0 ? Math.ceil(Math.max(0, total - done) / left) : 0;
      cards.push(h("div", { class: "plan-card count" },
        h("span", { class: "sb", style: { "--c": "var(--pulse)" }, html: icon("calendar") }),
        h("div", {}, h("b", { class: "big" }, left === 0 ? t("আজই পরীক্ষা। শুভকামনা!") : t("পরীক্ষার আর {n} দিন বাকি", { n: bn(left) })),
          ex.label ? h("span", { class: "s" }, ex.label) : null,
          left > 0 && total - done > 0 ? h("span", { class: "s" }, t("সব প্রশ্ন একবার দেখতে প্রতিদিন প্রায় {n}টি করুন", { n: bn(per) })) : null)));
    }
  }
  const last = lastStudy.get();
  if (last && S.subjects[last.key]) {
    cards.push(h("a", { class: "plan-card", href: `#/study/${last.key}/${last.set}?mode=${last.mode || "learn"}` },
      h("span", { class: "sb", style: { "--c": subjectStyle(last.key).color }, html: icon("play") }),
      h("div", {}, h("b", {}, t("যেখানে ছিলেন, সেখান থেকে চালিয়ে যান")), h("span", { class: "s" }, t("{key}, সেট {setNo}", { key: subjectName(last.key), setNo: bn(last.set) })))));
  }
  cards.push(h("a", { class: "plan-card", href: "#/review" },
    h("span", { class: "sb", style: { "--c": "var(--brand)" }, html: icon("repeat") }),
    h("div", {}, h("b", {}, t("আজকের রিভিশন")), h("span", { class: "s" }, dueN ? t("{n}টি প্রশ্ন পুনরাবৃত্তির সময় হয়েছে", { n: bn(dueN) }) : t("এখন কোনো রিভিশন বাকি নেই")))));
  if (st) cards.push(h("div", { class: "plan-card streak" }, h("span", { class: "sb flame", style: { "--c": "var(--eng)" }, html: icon("flame") }), h("div", {}, h("b", {}, t("{days} দিনের ধারা", { days: bn(st) })), h("span", { class: "s" }, days.today() ? t("আজকের অনুশীলন শুরু হয়েছে") : t("আজ অনুশীলন করে ধারা ধরে রাখুন")))));
  return h("section", { class: "section" }, h("h2", {}, t("আজকের পরিকল্পনা")), h("div", { class: "plan" }, cards));
}

function qa(ic, title, sub, href, color) {
  return h("a", { class: "qa", href }, h("span", { class: "sb", style: { "--c": color }, html: icon(ic) }), h("div", {}, h("b", {}, title), h("span", { class: "s" }, sub)));
}

function todayGoal() {
  const goal = prefs.get().goal, n = days.today();
  return h("section", { class: "section" }, h("h2", {}, t("আজকের লক্ষ্য")),
    h("div", { class: "panel" }, h("div", { class: "row" }, h("b", {}, t("{goal} / {goal2} প্রশ্ন", { goal: bn(Math.min(n, goal)), goal2: bn(goal) })), h("span", { class: "muted small" }, n >= goal ? t("লক্ষ্য পূরণ হয়েছে। চমৎকার!") : t("আরও {n}টি বাকি", { n: bn(goal - n) }))),
      h("div", { class: "bar", style: { maxWidth: "none", height: "10px" } }, h("i", { style: { width: pct(Math.min(n, goal), goal) + "%", background: "var(--brand)" } }))));
}

async function fillTry(box) {
  try {
    const key = S.subjects.physics ? "physics" : subjectKeys()[0];
    await loadSubject(key);
    const rng = rngFrom("try-" + todayKey());
    const list = pool(key, "test").filter((q) => q.q.length < 150 && q.o.every((t) => t.length < 60));
    const q = list[Math.floor(rng() * list.length)];
    if (!q) { box.remove(); return; }
    const item = present(q, rng);
    box.innerHTML = "";
    box.append(h("div", { class: "try-title" }, h("span", { html: icon("bolt") }), t("আজকের একটি প্রশ্ন, বৃত্তে ট্যাপ করে দেখুন"), h("span", { class: "chip" }, subjectName(key))),
      questionBlock({ item, mode: "practice", tools: false }));
  } catch { box.remove(); }
}

/* ---------------- subjects list ---------------- */
export async function subjects(root) {
  root.append(h("h1", { style: { fontSize: "2rem" } }, t("বিষয়সমূহ")), h("p", { class: "muted" }, t("একটি বিষয় বেছে সেটে সেটে শিখুন বা অনুশীলন করুন।")), h("div", {}, subjectKeys().map(subjectRow)));
}

/* ---------------- one subject: sets grid ---------------- */
export async function subject(root, [key], query) {
  if (!S.subjects[key]) return root.append(h("div", { class: "empty" }, h("h2", {}, t("বিষয়টি পাওয়া যায়নি")), h("a", { class: "btn", href: "#/subjects" }, t("সব বিষয়"))));
  const st = subjectStyle(key);
  const skel = h("div", {}, h("div", { class: "skel" }), h("div", { class: "skel" }));
  root.append(h("div", { class: "row", style: { marginBottom: "0.8rem" } }, subjectBadge(key, 56), h("div", {}, h("h1", { style: { fontSize: "2rem", margin: 0 } }, subjectName(key)), h("span", { class: "muted" }, t("লোড হচ্ছে...")))), skel);
  await loadSubject(key);
  const all = S.subjects[key].list;
  const sets = setsInfo(key, "learn");
  const visibleCount = pool(key, "test").length;
  const lockedN = lockedCount(key, "learn");
  const hidden = all.length - all.filter((q) => baseVisible(q, "learn")).length;
  const sts = stats.all();
  const info = sets.map((s) => {
    const done = s.items.filter((q) => sts[q.id]).length;
    const wrong = s.items.filter((q) => sts[q.id] && sts[q.id].ok === 0).length;
    const right = s.items.filter((q) => sts[q.id] && sts[q.id].ok === 1).length;
    return { s, done, wrong, right, p: pct(done, s.items.length) };
  });
  const open = info.filter((x) => x.s.items.length);
  const nextSet = open.find((x) => x.p < 100) || open[0];
  let filter = ["all", "new", "going", "done", "wrong"].includes(query.f) ? query.f : "all";
  const grid = h("div", { class: "sets", style: { "--c": st.color } });
  const chipBox = h("div", { class: "row filters" });
  const FILTERS = [["all", t("সব সেট")], ["new", t("শুরু হয়নি")], ["going", t("চলছে")], ["done", t("শেষ")], ["wrong", t("ভুল আছে")]];
  const keep = (x) => filter === "all" || (filter === "new" && x.done === 0) || (filter === "going" && x.done > 0 && x.p < 100) || (filter === "done" && x.p === 100) || (filter === "wrong" && x.wrong > 0);
  function drawFilters() {
    chipBox.innerHTML = "";
    FILTERS.forEach(([k, label]) => {
      const n = info.filter((x) => { const f = filter; filter = k; const r = keep(x); filter = f; return r; }).length;
      chipBox.append(h("button", { type: "button", class: "chip" + (filter === k ? " on" : ""), onclick: () => { filter = k; drawFilters(); drawGrid(); } }, label + " (" + bn(n) + ")"));
    });
  }
  function drawGrid() {
    grid.innerHTML = "";
    const shown = info.filter(keep);
    shown.forEach(({ s, done, wrong, p }) => {
      if (!s.items.length) { // every question of this set is Premium
        grid.append(h("a", { class: "set locked", href: "#/premium", style: { "--c": st.color }, "aria-label": t("সেট {n}, প্রিমিয়ামে খোলে", { n: bn(s.n) }) }, h("span", { class: "ring" }, h("b", {}, bn(s.n))), h("small", {}, h("span", { class: "lk", html: icon("lock") }), t("প্রিমিয়াম"))));
        return;
      }
      grid.append(h("a", { class: "set" + (p === 100 ? " done" : ""), href: `#/study/${key}/${s.n}`, style: { "--p": p, "--c": st.color }, "aria-label": t("সেট {n}, {p} শতাংশ সম্পন্ন", { n: bn(s.n), p: bn(p) }) },
        h("span", { class: "ring" }, h("b", {}, bn(s.n))), h("small", {}, t("{length}টি", { length: bn(s.items.length) })), s.locked ? h("small", { class: "lockn" }, h("span", { class: "lk", html: icon("lock") }), "+" + bn(s.locked)) : null, wrong ? h("small", { class: "wrongn" }, t("ভুল {n}", { n: bn(wrong) })) : null));
    });
    if (!shown.length) grid.append(h("p", { class: "muted" }, t("এই তালিকায় কোনো সেট নেই।")));
  }
  const jump = h("input", { type: "number", min: 1, max: sets.length ? sets[sets.length - 1].n : 1, placeholder: t("সেট নং"), "aria-label": t("সেট নম্বরে যান"), class: "jump" });
  const jumpForm = h("form", { class: "row", onsubmit: (e) => { e.preventDefault(); const n = Number(jump.value); if (open.some((x) => x.s.n === n)) location.hash = `#/study/${key}/${n}`; else jump.setCustomValidity(" "); } }, jump, h("button", { class: "btn btn-sm", type: "submit" }, t("যান")));
  jump.addEventListener("input", () => jump.setCustomValidity(""));
  const totalDone = info.reduce((a, x) => a + x.done, 0), totalQ = info.reduce((a, x) => a + x.s.items.length, 0);
  root.innerHTML = "";
  root.append(
    h("div", { class: "row", style: { marginBottom: "0.6rem" } }, h("a", { class: "icon-btn", href: "#/subjects", "aria-label": t("পিছনে"), html: icon("back") }), subjectBadge(key, 56),
      h("div", {}, h("h1", { style: { fontSize: "2rem", margin: 0 } }, subjectName(key)), h("span", { class: "muted" }, t("{visibleCount}টি প্রশ্ন, {length}টি সেট", { visibleCount: bn(visibleCount), length: bn(sets.length) })))),
    h("div", { class: "bar", style: { maxWidth: "none", "--c": st.color, height: "8px", marginTop: "0.6rem" } }, h("i", { style: { width: pct(totalDone, totalQ) + "%" } })),
    h("p", { class: "muted small", style: { margin: "0.3rem 0 0" } }, t("অনুশীলন হয়েছে {a} / {b}", { a: bn(totalDone), b: bn(totalQ) })),
    h("div", { class: "hero-cta", style: { margin: "1rem 0 1.4rem" } },
      nextSet ? h("a", { class: "btn btn-primary", href: `#/study/${key}/${nextSet.s.n}` }, h("span", { html: icon("play") }), totalDone ? t("পরের সেট ({n})", { n: bn(nextSet.s.n) }) : t("শুরু করুন")) : null,
      h("a", { class: "btn", href: "#/tests?subject=" + key }, h("span", { html: icon("test") }), t("এই বিষয়ের টেস্ট")),
      h("a", { class: "btn", href: `#/study/${key}/${sets.length ? sets[Math.floor(Math.random() * sets.length)].n : 1}?mode=practice` }, h("span", { html: icon("bolt") }), t("এলোমেলো সেটে অনুশীলন"))),
    lockedN > 0 && premiumOn() ? h("a", { class: "notice premium-note", href: "#/premium", style: { display: "flex", marginBottom: "1.2rem", textDecoration: "none" } }, h("span", { html: icon("lock") }), h("span", {}, t("প্রিমিয়ামে আরও {n}টি প্রশ্ন আছে। দেখতে এখানে ট্যাপ করুন।", { n: bn(lockedN) }))) : null,
    hidden > 0 && suspectPolicy() === "hide" ? h("p", { class: "notice", style: { marginBottom: "1.2rem" } }, t("যাচাইয়ের কাজ চলছে। এই বিষয়ের {hidden}টি প্রশ্ন সাময়িকভাবে লুকানো আছে।", { hidden: bn(hidden) })) : null,
    h("div", { class: "row between" }, h("h2", { style: { margin: 0 } }, t("সেট বেছে নিন")), jumpForm),
    h("p", { class: "muted small" }, t("প্রতি সেটে সর্বোচ্চ {n}টি প্রশ্ন। বৃত্ত যত ভরবে, অনুশীলন তত এগোবে।", { n: bn(CONFIG.SET_SIZE) })),
    chipBox, grid);
  drawFilters(); drawGrid();
}
